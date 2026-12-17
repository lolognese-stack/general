// Formulario de pasajeros suelto, cruzado con un lead (17/12/2026).
//
// Para qué: a cada lead que avanza se le manda el formulario de pasajeros (o manda la foto del pasaporte por
// WhatsApp). Que lo complete es la señal de que está cerca de comprar: en Operación > Pipeline de ventas sale en la
// columna "Formulario completado", antes de "Seña pagada".
//
// Cómo: "Generar formulario" (panel) crea una fila en lead_formularios con un token; el cliente abre
// /f/<token>/ (en la web, lunallenatravel.vercel.app/f/<token>/, que Vercel reescribe al CRM) y completa el mismo
// formulario del final de la propuesta (seccionPasajeros: campos del boleto de Machu Picchu y del tren). Los datos
// van a las tablas de la propuesta (propuesta_pasajeros / propuesta_pasajeros_envio) con slug "_f<id>": los slugs de
// propuestas nunca empiezan con "_", así que no chocan, y quedan cifrados y con el mismo borrado a los 30 días del viaje.
// "Ya mandó el pasaporte" (origen 'manual') marca el formulario completado sin link.
// Las propuestas con los datos de pasajeros enviados también cuentan (origen 'propuesta', por ct_propuestas.lead_id).
import { tokenNuevo } from './ventas.js';
import { hayClave } from './cifrado.js';
import { configEfectivo } from './propuesta-pagina.js';
import { asegurarTablas as asegurarPasajeros, validarEnvio, guardarPasajeros, listarPasajeros, seccionPasajeros } from './propuesta-pasajeros.js';
import { webhookDiscord, mandarDiscord } from './propuestas.js';

export const WEB_URL = 'https://lunallenatravel.vercel.app';
const TERMINOS_URL = WEB_URL + '/como-reservar/#condiciones';
const WA_AGENCIA = '51982360927';
const VENDIDA = "('sena_pagada', 'confirmada', 'pagada', 'finalizada')";

const DDL = `CREATE TABLE IF NOT EXISTS lead_formularios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token TEXT NOT NULL UNIQUE,
  lead_id INTEGER NOT NULL,
  personas INTEGER NOT NULL DEFAULT 1,
  viaje_inicio TEXT,
  origen TEXT NOT NULL DEFAULT 'link',
  nota TEXT,
  creado_por TEXT,
  creado_en TEXT NOT NULL,
  abierto_en TEXT,
  completado_en TEXT,
  envios INTEGER NOT NULL DEFAULT 0
)`;
const IDX = 'CREATE INDEX IF NOT EXISTS idx_lead_formularios_lead ON lead_formularios (lead_id)';

export async function asegurarTabla(env) {
  await env.DB.batch([env.DB.prepare(DDL), env.DB.prepare(IDX)]);
}

export const slugDe = (id) => `_f${id}`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const parse = (v, d) => { try { return v ? JSON.parse(v) : d; } catch { return d; } };
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
export const linkDe = (token) => `${WEB_URL}/f/${token}/`;

async function terminosVersion(env) {
  const conf = await env.DB.prepare(`SELECT valor FROM propuestas_config WHERE clave = 'plantilla'`).first().catch(() => null);
  return configEfectivo(parse(conf && conf.valor, null)).terminos.version;
}

// ---------------------------------------------------------------------------------------------
// Panel (con token del CRM)

// Columna del Pipeline: un ítem por lead (el formulario más reciente), sin los leads que ya pagaron la seña.
export async function listar(env) {
  await asegurarTabla(env);
  const { results: forms } = await env.DB.prepare(`
    SELECT f.id, f.token, f.lead_id, f.personas, f.viaje_inicio, f.origen, f.nota, f.creado_por, f.creado_en, f.abierto_en, f.completado_en, f.envios,
      l.nombre AS lead_nombre, l.ig_username AS lead_instagram, l.whatsapp AS lead_whatsapp, l.etapa AS lead_etapa, l.destinos AS lead_destinos, l.fecha_viaje AS lead_fecha_viaje,
      e.pasajeros AS pasajeros_enviados
    FROM lead_formularios f
    LEFT JOIN leads l ON l.id = f.lead_id
    LEFT JOIN propuesta_pasajeros_envio e ON e.slug = '_f' || f.id
    WHERE NOT EXISTS (SELECT 1 FROM ventas v WHERE v.lead_id = f.lead_id AND v.estado IN ${VENDIDA})
    ORDER BY COALESCE(f.completado_en, f.creado_en) DESC`).all().catch(async (e) => {
      // Sin la tabla de envíos todavía (nadie completó nada): la misma consulta sin ese cruce.
      if (!/propuesta_pasajeros_envio/.test(String(e && e.message))) throw e;
      await asegurarPasajeros(env);
      return env.DB.prepare(`SELECT f.*, l.nombre AS lead_nombre, l.ig_username AS lead_instagram, l.whatsapp AS lead_whatsapp, l.etapa AS lead_etapa, l.destinos AS lead_destinos, l.fecha_viaje AS lead_fecha_viaje, NULL AS pasajeros_enviados
        FROM lead_formularios f LEFT JOIN leads l ON l.id = f.lead_id
        WHERE NOT EXISTS (SELECT 1 FROM ventas v WHERE v.lead_id = f.lead_id AND v.estado IN ${VENDIDA}) ORDER BY f.creado_en DESC`).all();
    });

  let props = [];
  try {
    props = (await env.DB.prepare(`
      SELECT p.slug, p.lead_id, e.pasajeros AS pasajeros_enviados, e.enviado_en, e.actualizado_en, e.viaje_inicio,
        l.nombre AS lead_nombre, l.ig_username AS lead_instagram, l.whatsapp AS lead_whatsapp, l.etapa AS lead_etapa, l.destinos AS lead_destinos
      FROM propuesta_pasajeros_envio e
      JOIN ct_propuestas p ON p.slug = e.slug
      LEFT JOIN leads l ON l.id = p.lead_id
      WHERE p.lead_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM ventas v WHERE v.lead_id = p.lead_id AND v.estado IN ${VENDIDA})`).all()).results;
  } catch { props = []; }

  const items = forms.map((f) => ({
    id: f.id, tipo: 'formulario', origen: f.origen, lead_id: f.lead_id, personas: f.personas, viaje_inicio: f.viaje_inicio, nota: f.nota,
    creado_por: f.creado_por, creado_en: f.creado_en, abierto_en: f.abierto_en, completado_en: f.completado_en, envios: f.envios,
    pasajeros_enviados: f.pasajeros_enviados || 0, link: f.origen === 'link' ? linkDe(f.token) : null,
    lead: { id: f.lead_id, nombre: f.lead_nombre || (f.lead_instagram ? '@' + f.lead_instagram : ''), whatsapp: f.lead_whatsapp, etapa: f.lead_etapa, destinos: f.lead_destinos },
  })).concat(props.map((p) => ({
    id: 'p:' + p.slug, tipo: 'propuesta', origen: 'propuesta', slug: p.slug, lead_id: p.lead_id, personas: p.pasajeros_enviados, viaje_inicio: p.viaje_inicio,
    creado_en: p.enviado_en, completado_en: p.actualizado_en || p.enviado_en, pasajeros_enviados: p.pasajeros_enviados, link: null,
    lead: { id: p.lead_id, nombre: p.lead_nombre || (p.lead_instagram ? '@' + p.lead_instagram : ''), whatsapp: p.lead_whatsapp, etapa: p.lead_etapa, destinos: p.lead_destinos },
  })));

  // Un lead con varios: queda el completado más reciente; si ninguno está completo, el link más nuevo.
  const porLead = new Map();
  for (const it of items) {
    const prev = porLead.get(it.lead_id);
    const mejor = !prev || (!!it.completado_en && !prev.completado_en)
      || (!!it.completado_en === !!prev.completado_en && String(it.completado_en || it.creado_en) > String(prev.completado_en || prev.creado_en));
    if (mejor) porLead.set(it.lead_id, { ...it, otros: prev ? (prev.otros || 0) + 1 : 0 });
    else prev.otros = (prev.otros || 0) + 1;
  }
  return [...porLead.values()];
}

// Crea el link para un lead. Si ese lead ya tiene un link sin completar, se reusa (se actualizan pasajeros y fecha).
// manual = "ya mandó el pasaporte por WhatsApp": queda completado sin link.
export async function crear(env, b, por) {
  await asegurarTabla(env);
  const leadId = Number(b.lead_id);
  if (!Number.isInteger(leadId) || leadId <= 0) return json({ error: 'Elige el lead' }, 400);
  const lead = await env.DB.prepare('SELECT id, nombre, whatsapp, fecha_viaje, personas FROM leads WHERE id = ?').bind(leadId).first();
  if (!lead) return json({ error: 'No encontré ese lead' }, 404);
  const personas = Math.min(20, Math.max(1, Number(b.personas) || Number(lead.personas) || 1));
  const inicio = FECHA.test(b.viaje_inicio || '') ? b.viaje_inicio : (FECHA.test(lead.fecha_viaje || '') ? lead.fecha_viaje : null);
  const nota = typeof b.nota === 'string' ? b.nota.trim().slice(0, 300) || null : null;
  const ahora = new Date().toISOString();
  const manual = b.manual === true;

  if (!manual) {
    const abierto = await env.DB.prepare(`SELECT id FROM lead_formularios WHERE lead_id = ? AND origen = 'link' AND completado_en IS NULL ORDER BY id DESC LIMIT 1`).bind(leadId).first();
    if (abierto) {
      await env.DB.prepare('UPDATE lead_formularios SET personas = ?, viaje_inicio = ?, nota = COALESCE(?, nota) WHERE id = ?').bind(personas, inicio, nota, abierto.id).run();
      return json({ ok: true, reusado: true, formulario: await uno(env, abierto.id) });
    }
  }
  const r = await env.DB.prepare(`INSERT INTO lead_formularios (token, lead_id, personas, viaje_inicio, origen, nota, creado_por, creado_en, completado_en)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(tokenNuevo().slice(0, 22), leadId, personas, inicio, manual ? 'manual' : 'link', nota, por || null, ahora, manual ? ahora : null).run();
  return json({ ok: true, formulario: await uno(env, r.meta.last_row_id) });
}

async function uno(env, id) {
  const f = await env.DB.prepare('SELECT * FROM lead_formularios WHERE id = ?').bind(id).first();
  if (!f) return null;
  const { token, ...resto } = f;
  return { ...resto, link: f.origen === 'link' ? linkDe(token) : null };
}

// Detalle con los datos descifrados (los ve el equipo para emitir boletos).
export async function detalle(env, id) {
  if (String(id).startsWith('p:')) {
    const slug = String(id).slice(2);
    const { envio, pasajeros } = await listarPasajeros(env, slug);
    if (!envio) return json({ error: 'No encontré esos datos' }, 404);
    return json({ formulario: { id, tipo: 'propuesta', origen: 'propuesta', slug, completado_en: envio.actualizado_en, viaje_inicio: envio.viaje_inicio }, envio, pasajeros });
  }
  await asegurarTabla(env);
  const f = await uno(env, Number(id));
  if (!f) return json({ error: 'No encontré ese formulario' }, 404);
  const { envio, pasajeros } = await listarPasajeros(env, slugDe(f.id));
  return json({ formulario: f, envio, pasajeros });
}

// El cliente mandó el pasaporte por WhatsApp en vez de usar el link.
export async function completarAMano(env, id) {
  await asegurarTabla(env);
  const r = await env.DB.prepare(`UPDATE lead_formularios SET completado_en = ? WHERE id = ? AND completado_en IS NULL`).bind(new Date().toISOString(), Number(id)).run();
  if (!r.meta.changes) return json({ error: 'Ese formulario ya estaba completo o no existe' }, 409);
  return json({ ok: true, formulario: await uno(env, Number(id)) });
}

// Borra el formulario y los datos que haya mandado el cliente.
export async function borrar(env, id) {
  await asegurarTabla(env);
  const f = await env.DB.prepare('SELECT id FROM lead_formularios WHERE id = ?').bind(Number(id)).first();
  if (!f) return json({ error: 'No encontré ese formulario' }, 404);
  const slug = slugDe(f.id);
  await asegurarPasajeros(env);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM propuesta_pasajeros WHERE slug = ?').bind(slug),
    env.DB.prepare('DELETE FROM propuesta_pasajeros_envio WHERE slug = ?').bind(slug),
    env.DB.prepare('DELETE FROM lead_formularios WHERE id = ?').bind(f.id),
  ]);
  return json({ ok: true });
}

// ---------------------------------------------------------------------------------------------
// Público (el cliente)

async function porToken(env, token) {
  if (!/^[\w-]{16,40}$/.test(token || '')) return null;
  await asegurarTabla(env).catch(() => {});
  return env.DB.prepare(`SELECT f.*, l.nombre AS lead_nombre FROM lead_formularios f LEFT JOIN leads l ON l.id = f.lead_id WHERE f.token = ? AND f.origen = 'link'`).bind(token).first().catch(() => null);
}

const PAGINA_CSS = `
:root{--paper:#FBF8F3;--ink:#161616;--ink-2:#3D3832;--muted:#7A7066;--line:#E8DFD3;--line-2:#D6CBBD;--orange:#FF7A00;--orange-soft:#FFF1E3;--orange-ink:#A34A00;--wa:#1F9D55;--head:Inter,system-ui,sans-serif;--serif:Fraunces,Georgia,serif}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}body{margin:0;background:var(--paper);color:var(--ink);font:400 16px/1.55 var(--head)}
.top{background:#fff;border-bottom:1px solid var(--line)}.top .shell{display:flex;align-items:center;gap:10px;padding-top:14px;padding-bottom:14px}
.top img{width:34px;height:34px}.top b{font:700 1.05rem/1 var(--serif)}.top small{display:block;font:600 .62rem/1 var(--head);letter-spacing:.18em;color:var(--muted);margin-top:3px}
.shell{max-width:860px;margin:0 auto;padding-left:20px;padding-right:20px}
.sec{padding:40px 0 56px}.head{margin:0 0 22px}.eyebrow{display:block;font:700 .72rem/1 var(--head);letter-spacing:.14em;text-transform:uppercase;color:var(--orange-ink);margin:0 0 10px}
.h2{font:600 clamp(1.8rem,5vw,2.6rem)/1.08 var(--serif);margin:0}.hola{margin:14px 0 0;color:var(--ink-2);max-width:60ch}
.pie{padding:24px 0 40px;color:var(--muted);font-size:.85rem;border-top:1px solid var(--line)}.pie a{color:inherit}
.vacio{max-width:560px;margin:60px auto;padding:28px;background:#fff;border:1px solid var(--line);text-align:center}.vacio a{color:var(--orange-ink);font-weight:600}
`;

function pagina(titulo, cuerpo) {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive"><meta name="referrer" content="no-referrer"><title>${esc(titulo)} · Luna Llena Travel</title>
<link rel="icon" href="${WEB_URL}/assets/logo.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600;9..144,700&family=Inter:wght@400;600;700&display=swap" rel="stylesheet">
<style>${PAGINA_CSS}</style></head><body>
<header class="top"><div class="shell"><img src="${WEB_URL}/assets/logo.svg" alt=""><div><b>Luna Llena</b><small>TRAVEL</small></div></div></header>
${cuerpo}
<footer class="pie"><div class="shell">Luna Llena Travel · Full Moon Travel Agency E.I.R.L. · RUC 20603319428 · <a href="${WEB_URL}/como-reservar/">Cómo reservar y pagar</a></div></footer>
</body></html>`;
}

const html = (s, status = 200) => new Response(s, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow, noarchive', 'referrer-policy': 'no-referrer' } });

export async function servirFormulario(env, token) {
  const f = await porToken(env, token);
  if (!f) {
    return html(pagina('Formulario', `<div class="vacio"><h1 class="h2">No encontramos este formulario</h1><p>Puede que el link esté incompleto. Escríbenos por WhatsApp y te mandamos uno nuevo.</p><p><a href="https://wa.me/${WA_AGENCIA}">Escribir por WhatsApp</a></p></div>`), 404);
  }
  if (!f.abierto_en) await env.DB.prepare('UPDATE lead_formularios SET abierto_en = ? WHERE id = ?').bind(new Date().toISOString(), f.id).run().catch(() => {});
  const primer = String(f.lead_nombre || '').trim().split(/\s+/)[0] || '';
  const okCuerpo = `<p>Con estos datos validamos la disponibilidad y te confirmamos la reserva por WhatsApp. El siguiente paso es la seña: elige la forma de pago que te quede más cómoda.</p>
        <p><a class="pm__wa" href="${WEB_URL}/como-reservar/#pagos" target="_blank" rel="noopener">Ver las formas de pago</a></p>`;
  const seccion = seccionPasajeros({}, {
    slug: token, personas: Math.max(1, f.personas || 1), sena: 0, pago: {}, terminos: { url: TERMINOS_URL, version: await terminosVersion(env) },
    logos: '', waPago: '', vencida: false, vista: false, mp: { tren: true, entrada: true }, inicio: f.viaje_inicio || null,
    api: '/api/formulario-pasajeros/', okCuerpo,
  });
  const hola = `<p class="hola">${primer ? `Hola ${esc(primer)}! ` : ''}Completa los datos de cada viajero tal como figuran en su documento. Con esto reservamos las entradas y el tren antes de que se agoten los cupos.</p>`;
  return html(pagina('Datos de los viajeros', seccion.replace(/(<h2 class="h2 rv">[\s\S]*?<\/h2>)/, `$1${hola}`)));
}

export async function recibir(env, b, waitUntil) {
  if (!hayClave(env)) return json({ error: 'Todavía no podemos recibir los datos por acá. Escríbenos por WhatsApp y los tomamos por ahí.' }, 503);
  const f = await porToken(env, typeof b.slug === 'string' ? b.slug : '');
  if (!f) return json({ error: 'No encontramos este formulario. Escríbenos por WhatsApp y te mandamos uno nuevo.' }, 404);
  const v = validarEnvio(b, { terminosVersion: await terminosVersion(env) });
  if (v.error) return json({ error: v.error }, v.cambioTerminos ? 409 : 400);
  const slug = slugDe(f.id);
  const r = await guardarPasajeros(env, { slug, pasajeros: v.pasajeros, d: { viaje: { inicio: f.viaje_inicio, pasajeros: f.personas } }, terminosVersion: await terminosVersion(env) });
  await env.DB.prepare('UPDATE lead_formularios SET completado_en = COALESCE(completado_en, ?), envios = envios + 1 WHERE id = ?').bind(r.enviado_en, f.id).run();

  const n = v.pasajeros.length;
  const texto = `${f.lead_nombre || 'Un lead'} ${r.primera ? 'completó' : 'corrigió y volvió a enviar'} el formulario con los datos de ${n} ${n === 1 ? 'pasajero' : 'pasajeros'}`;
  const tareas = (async () => {
    const url = await webhookDiscord(env).catch(() => null);
    if (url) await mandarDiscord(url, `**${texto}** · está en Operación › Pipeline de ventas, columna "Formulario completado"`).catch(() => {});
  })();
  if (waitUntil) waitUntil(tareas); else await tareas;
  return json({ ok: true, pasajeros: n });
}
