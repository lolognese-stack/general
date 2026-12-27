// Primer seguimiento automático: 23 h después de mandar la cotización (pedido de Lorenzo, 14/12/2026).
//
// Arranca solo cuando el link de una propuesta sale por el WhatsApp del QR, lo mande el botón del CRM, alguien que lo
// pega en el chat o alguien desde el teléfono: todo pasa por ingerir() (waweb.js). Si el link se vuelve a mandar
// (versión corregida), las 23 h cuentan desde el último envío. Lo despacha el reloj de la app, cada minuto.
//
// No pide permiso, así que se frena solo: no sale si la charla siguió, si hay un mensaje del cliente sin contestar,
// si reservó o si el seguimiento está pausado. Un "gracias, mañana lo veo" no es una respuesta: ahí es donde más sirve.
import { enviarWaweb } from './waweb.js';
import { estadoPuente } from './puente.js';

const HORA = 3600e3;
export const HORAS_FUP = 23;
export const DESDE_H = 8, HASTA_H = 21;      // hora de Lima (UTC-5, sin horario de verano)
export const CHARLA_INICIAL = 2 * 3600;             // segundos: lo que se escribe al mandar la propuesta es parte del envío
const VENCE_DEL_TODO = 24 * HORA;            // con la PC apagada se reintenta un día; después queda para hacerlo a mano
const LINK = /https?:\/\/(?:luna-llena-propuestas\.vercel\.app|lunallenatravel\.vercel\.app\/p)\/([a-z0-9][a-z0-9-]{2,60})(?=[/?#\s]|$)/gi;

// Tres mensajes separados: saludo, las dos preguntas y la invitación a contar (Lorenzo, 14/12/2026).
// Sin signos de apertura: solo el del final, porque el doble signo se lee a IA. {n} = " Nombre" o nada.
export const VARIANTES = [
  ['Hola{n}!', 'Qué te pareció tu propuesta? Qué parte te generó dudas?', 'Cuéntame, así ajustamos tu viaje juntos!'],
  ['Hola{n}!', 'Cómo viste la propuesta? Qué te gustaría que te explique mejor?', 'Cuéntame, quiero que este viaje a Perú quede a tu medida!'],
  ['Buenas{n}!', 'Qué dudas te quedaron de la propuesta? Y qué te pareció el recorrido?', 'Dime y ajustamos tu viaje juntos!'],
  ['Hola{n}!', 'Qué fue lo que más te gustó de tu propuesta y qué le cambiarías? Qué parte no te quedó del todo clara?', 'Cuéntame y la ajustamos, así queda como tu viaje!'],
  ['Hola{n}, cómo estás?', 'Cómo te imaginas haciendo ese recorrido? Qué parte quedó poco clara?', 'Cuéntame, así terminamos de armar juntos tu viaje a Perú!'],
];
export const SIN_ABRIR = ['Hola{n}!', 'Pudiste ver la propuesta de tu viaje? Se te abre bien el link?', 'Cuéntame qué te parece y la ajustamos juntos!'];

export const mensajesFup = (variante, nombre) => variante.map((t) => t.replace('{n}', nombre ? ' ' + nombre : ''));

// "masiel moran" → "Masiel"; "Carlota 🪼" → "Carlota"; "+51 983…" o "." → null.
export function primerNombre(s) {
  const p = String(s || '').replace(/[^\p{L}\p{M}'\-\s]/gu, ' ').trim().split(/\s+/)[0] || '';
  if (p.length < 2 || /^(hola|cliente|prueba|sin|lead)$/i.test(p)) return null;
  return p === p.toLowerCase() || p === p.toUpperCase() ? p[0].toUpperCase() + p.slice(1).toLowerCase() : p;
}

export function slugsDe(texto) { return [...new Set([...String(texto || '').matchAll(LINK)].map((m) => m[1].toLowerCase()))]; }

const horaLima = (ms) => new Date(ms - 5 * HORA).getUTCHours();
// 23 h después; si cae entre las 21 y las 8 de Lima, espera a las 8.
export function venceDe(enviadaMs) {
  const t = enviadaMs + HORAS_FUP * HORA, h = horaLima(t);
  if (h >= DESDE_H && h < HASTA_H) return new Date(t).toISOString();
  const dia = new Date(t - 5 * HORA); dia.setUTCHours(DESDE_H, 0, 0, 0);
  return new Date(dia.getTime() + 5 * HORA + (h >= HASTA_H ? 24 * HORA : 0)).toISOString();
}

// Si el último mensaje del cliente es solo un acuse ("Gracias! Se lo paso a mi compañero y les digo algo")?
// Con una pregunta o un pedido de cambio alguien tiene que contestarle: ahí el seguimiento no va.
export function esAcuse(texto) {
  const t = String(texto || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  if (!t) return true;                                   // un sticker, un emoji
  if (t.length > 160 || t.includes('?')) return false;
  if (/\b(pero|cambi\w*|modific\w*|quit\w*|sac\w*|agreg\w*|sum\w*|sin|falt\w*|precio|caro|cara|costo|hotel|airbnb|fecha\w*|no|en vez|reserv\w*|pag\w*)\b/.test(t)) return false;
  return !/[a-z]/.test(t) || /\b(gracias|ok|okey|oki|dale|listo|perfecto|genial|excelente|buenisimo|recibido|bueno|lo veo|la veo|ver|veo|veer|vemos|leo|leemos|reviso|revisar|revisamos|miro|mirar|miramos|hablo|converso|consulto|aviso|avisare|digo|comento|paso|pasare)\b/.test(t);
}

const cfgDe = async (env) => Object.fromEntries((await env.DB.prepare(`SELECT clave, valor FROM setter_config WHERE clave IN ('fup1_activo', 'fup1_desde', 'kill_switch')`).all()).results.map((r) => [r.clave, r.valor]));
const sufijo = (n) => { const d = String(n || '').replace(/\D/g, ''); return d.length >= 8 ? d.slice(-8) : null; };

// La llama ingerir() con los mensajes recién guardados. No corta la ingesta si algo falla.
export async function programarDesdeMensajes(env, mensajes) {
  const con = (mensajes || []).filter((m) => m.de_mi && m.ts && /@(s\.whatsapp\.net|lid)$/.test(m.jid || '') && slugsDe(m.texto).length);
  if (!con.length) return 0;
  const cfg = await cfgDe(env);
  if (cfg.fup1_activo !== '1' || !cfg.fup1_desde) return 0;
  let n = 0;
  for (const m of con.sort((a, b) => a.ts - b.ts)) {
    if (Number(m.ts) * 1000 < Date.parse(cfg.fup1_desde)) continue;
    for (const slug of slugsDe(m.texto)) if (await programar(env, slug, m.jid, Number(m.ts))) n++;
  }
  return n;
}

async function programar(env, slug, jid, ts) {
  const p = await env.DB.prepare(`SELECT p.slug, p.cliente, coalesce(x.lead_id, ped.lead_id, s.lead_id) AS lead_id, coalesce(s.conversacion_id, ped.conversacion_id) AS conversacion_id
    FROM propuestas p LEFT JOIN ct_propuestas x ON x.slug = p.slug LEFT JOIN ct_pedidos ped ON ped.id = x.pedido_id LEFT JOIN propuesta_seguimientos s ON s.slug = p.slug WHERE p.slug = ?`).bind(slug).first();
  if (!p) return false;
  const chat = await env.DB.prepare(`SELECT numero, nombre FROM waweb_chats WHERE jid = ?`).bind(jid).first();
  const lead = p.lead_id ? await env.DB.prepare(`SELECT nombre, whatsapp FROM leads WHERE id = ?`).bind(p.lead_id).first() : null;
  const suyo = sufijo(chat && chat.numero);
  // El link también se le manda a Álvaro o a un compañero para que lo revise: si el número es de otro, no es el envío al cliente.
  if (suyo && sufijo(lead && lead.whatsapp) && suyo !== sufijo(lead.whatsapp)) return false;
  let conv = p.conversacion_id;
  if (suyo) {
    const c = await env.DB.prepare(`SELECT id, rol FROM wa_conversaciones WHERE substr(wa_id, -8) = ? ORDER BY ultimo_en DESC LIMIT 1`).bind(suyo).first().catch(() => null);
    if (c && c.rol) return false;
    conv = (c && c.id) || conv;
  }
  const nombre = primerNombre(lead && lead.nombre) || primerNombre(p.cliente) || primerNombre(chat && chat.nombre);
  // Si ya salió el seguimiento no se repite. Si se había frenado y mandaron una versión nueva, vuelve a empezar.
  const r = await env.DB.prepare(`INSERT INTO propuesta_fup (slug, jid, conversacion_id, nombre, enviada_ts, vence) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (slug) DO UPDATE SET jid = excluded.jid, conversacion_id = excluded.conversacion_id, nombre = excluded.nombre, enviada_ts = excluded.enviada_ts, vence = excluded.vence,
      estado = 'pendiente', motivo = NULL, reintentar = NULL, partes = 0, actualizado_en = datetime('now')
    WHERE excluded.enviada_ts > propuesta_fup.enviada_ts AND propuesta_fup.estado IN ('pendiente', 'cancelado', 'vencido')`)
    .bind(slug, jid, conv ?? null, nombre, ts, venceDe(ts * 1000)).run();
  // La secuencia de los días 5, 8, 12… arranca acá si al publicar no había chat del Inbox. Si ya existe, no se toca.
  await env.DB.prepare(`INSERT OR IGNORE INTO propuesta_seguimientos (slug, conversacion_id, lead_id, dia0, estado, estado_motivo, creado_en) VALUES (?, ?, ?, ?, 'activa', 'enviada por WhatsApp', ?)`)
    .bind(slug, conv ?? null, p.lead_id ?? null, new Date(ts * 1000 - 5 * HORA).toISOString().slice(0, 10), new Date(ts * 1000).toISOString().slice(0, 19).replace('T', ' ')).run();
  return r.meta.changes > 0;
}

// Por qué no tiene que salir, o null si va.
export async function motivoParaNoMandar(env, f) {
  const uno = (sql, ...a) => env.DB.prepare(sql).bind(...a).first();
  const x = await uno(`SELECT estado, aceptada_en FROM ct_propuestas WHERE slug = ?`, f.slug);
  if (x && x.estado !== 'publicada') return 'la propuesta se retiró';
  if (x && x.aceptada_en) return 'ya aceptó la propuesta';
  if (await uno(`SELECT 1 FROM ventas WHERE propuesta_slug = ? AND estado <> 'cancelada' LIMIT 1`, f.slug)) return 'ya reservó';
  const s = await uno(`SELECT estado FROM propuesta_seguimientos WHERE slug = ?`, f.slug);
  if (s && ['pausada', 'perdida', 'terminada'].includes(s.estado)) return `el seguimiento está en "${s.estado}"`;
  const corte = f.enviada_ts + CHARLA_INICIAL;
  const despues = await uno(`SELECT de_mi FROM waweb_mensajes WHERE jid = ? AND ts > ? AND tipo NOT IN ('sistema', 'otro') AND borrado = 0 ORDER BY ts LIMIT 1`, f.jid, corte);
  if (despues) return despues.de_mi ? 'el equipo siguió la charla' : 'el cliente ya escribió';
  const ult = await uno(`SELECT de_mi, tipo, texto FROM waweb_mensajes WHERE jid = ? AND tipo NOT IN ('sistema', 'otro') AND borrado = 0 ORDER BY ts DESC, rowid DESC LIMIT 1`, f.jid);
  if (ult && !ult.de_mi && !(ult.tipo === 'sticker' || (ult.tipo === 'texto' && esAcuse(ult.texto)))) return 'hay un mensaje del cliente sin contestar';
  return null;
}

async function contestoDespues(env, f) {
  const m = await env.DB.prepare(`SELECT 1 FROM waweb_mensajes WHERE jid = ? AND de_mi = 0 AND ts > ? AND tipo NOT IN ('sistema', 'otro') LIMIT 1`).bind(f.jid, f.enviada_ts + CHARLA_INICIAL).first();
  return m ? 'el cliente contestó el saludo' : null;
}

// Cierra el toque del día 2 de la secuencia manual: este mensaje lo reemplaza.
async function cerrarDia2(env, slug, accion, texto, hoy) {
  await env.DB.prepare(`INSERT INTO propuesta_toques (slug, dia, accion, texto, por, fecha)
    SELECT s.slug, 2, ?, ?, 'Setter IA', ? FROM propuesta_seguimientos s WHERE s.slug = ? AND NOT EXISTS (SELECT 1 FROM propuesta_toques t WHERE t.slug = s.slug AND t.dia = 2)`)
    .bind(accion, texto, hoy, slug).run();
}
const cerrar = (env, slug, estado, motivo) => env.DB.prepare(`UPDATE propuesta_fup SET estado = ?, motivo = ?, actualizado_en = datetime('now') WHERE slug = ?`).bind(estado, motivo, slug).run();

// Alguien lo frena desde el chat o el Inbox.
export async function cancelarFup(env, { slug = null, jid = null }, por) {
  const { results } = await env.DB.prepare(`SELECT slug FROM propuesta_fup WHERE estado = 'pendiente' AND (slug = ? OR jid = ?)`).bind(slug, jid).all();
  for (const f of results) {
    await cerrar(env, f.slug, 'cancelado', `lo frenó ${por || 'el equipo'}`);
    await cerrarDia2(env, f.slug, 'salteado', null, new Date(Date.now() - 5 * HORA).toISOString().slice(0, 10));
  }
  return results.length;
}

// Un paso del reloj. Una consulta chica por minuto; solo trabaja si hay algo vencido.
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
export async function correrFup(env, { ahora = new Date(), enviar = enviarWaweb, puente = estadoPuente, pausa = dormir } = {}) {
  const ms = ahora.getTime(), iso = ahora.toISOString(), hoy = new Date(ms - 5 * HORA).toISOString().slice(0, 10);
  // El seguimiento de 20 h del setter saltea el chat mientras espera este (si el cliente dice "gracias" vuelve a entrar en la cola).
  if (ahora.getUTCMinutes() % 10 === 0) {
    await env.DB.prepare(`INSERT INTO setter_eventos (conversacion_id, lead_id, tipo, detalle, creado_en)
      SELECT c.id, c.lead_id, 'seguimiento_omitido', 'seguimiento de propuesta a las 23 h', ? FROM propuesta_fup f JOIN wa_conversaciones c ON c.id = f.conversacion_id
      WHERE f.estado = 'pendiente' AND NOT EXISTS (SELECT 1 FROM setter_eventos e WHERE e.conversacion_id = c.id AND e.tipo = 'seguimiento_omitido' AND e.creado_en > coalesce(c.ultimo_in_en, ''))`).bind(iso).run().catch(() => {});
  }
  const h = horaLima(ms);
  if (h < DESDE_H || h >= HASTA_H) return { fuera_de_horario: true };
  const { results } = await env.DB.prepare(`SELECT * FROM propuesta_fup WHERE estado = 'pendiente' AND vence <= ? AND (reintentar IS NULL OR reintentar <= ?) ORDER BY vence LIMIT 3`).bind(iso, iso).all();
  if (!results.length) return { enviados: 0 };
  const cfg = await cfgDe(env);
  if (cfg.fup1_activo !== '1' || cfg.kill_switch === '1') return { apagado: true };
  let enviados = 0, conectado = null;
  for (const f of results) {
    if (ms - Date.parse(f.vence) > VENCE_DEL_TODO) { await cerrar(env, f.slug, 'vencido', 'el WhatsApp del QR estuvo desconectado: queda para mandarlo a mano'); continue; }
    // Si ya salió el saludo, nuestro propio mensaje no cuenta como charla: solo se corta si el cliente contestó.
    const motivo = f.partes ? await contestoDespues(env, f) : await motivoParaNoMandar(env, f);
    if (motivo) { await cerrar(env, f.slug, 'cancelado', motivo); await cerrarDia2(env, f.slug, 'salteado', null, hoy); continue; }
    const luego = () => env.DB.prepare(`UPDATE propuesta_fup SET estado = 'pendiente', reintentar = ? WHERE slug = ?`).bind(new Date(ms + 10 * 60e3).toISOString(), f.slug).run();
    // Se pregunta antes de mandar: con la PC apagada espera, en vez de quedar como "puede haber salido".
    if (conectado === null) conectado = !!(await puente(env)).conectado;
    if (!conectado) { await luego(); continue; }
    let variante = f.variante;
    if (!f.partes) {
      const abrio = await env.DB.prepare(`SELECT 1 FROM propuesta_eventos WHERE slug = ? AND evento = 'apertura' LIMIT 1`).bind(f.slug).first();
      const { n } = await env.DB.prepare(`SELECT count(*) AS n FROM propuesta_fup WHERE estado = 'enviado' AND variante > 0`).first();
      variante = abrio ? (n % VARIANTES.length) + 1 : 0;
    }
    const mensajes = mensajesFup(variante ? VARIANTES[variante - 1] : SIN_ABRIR, f.nombre), texto = mensajes.join('\n');
    // Se reserva antes de mandar: si dos pasos del reloj se pisan, sale uno solo.
    const mio = await env.DB.prepare(`UPDATE propuesta_fup SET estado = 'enviando', variante = ?, texto = ?, actualizado_en = datetime('now') WHERE slug = ? AND estado = 'pendiente'`).bind(variante, texto, f.slug).run();
    if (!mio.meta.changes) continue;
    let salieron = f.partes;
    try {
      for (; salieron < mensajes.length; salieron++) {
        if (salieron) await pausa(Math.min(5000, 1500 + mensajes[salieron].length * 30));   // lo que tarda una persona en escribirlo
        await enviar(env, { jid: f.jid, texto: mensajes[salieron], por: 'Setter IA' });
      }
    } catch (e) {
      await env.DB.prepare(`UPDATE propuesta_fup SET partes = ? WHERE slug = ?`).bind(salieron, f.slug).run();
      if (!e.sin_respuesta && [429, 503].includes(e.status)) await luego();                       // el puente avisó que no salió
      else await cerrar(env, f.slug, 'dudoso', `puede no haber salido: ${String(e.message || e).slice(0, 160)}`);   // no se repite
      continue;
    }
    enviados++;
    await env.DB.prepare(`UPDATE propuesta_fup SET partes = ? WHERE slug = ?`).bind(salieron, f.slug).run();
    await cerrar(env, f.slug, 'enviado', null);
    await cerrarDia2(env, f.slug, 'enviado', texto, hoy);
    await env.DB.prepare(`INSERT INTO setter_eventos (conversacion_id, lead_id, tipo, detalle, creado_en) VALUES (?, (SELECT lead_id FROM wa_conversaciones WHERE id = ?), 'fup_propuesta', ?, ?)`)
      .bind(f.conversacion_id, f.conversacion_id, `${f.slug} · variante ${variante}`, iso).run().catch(() => {});
  }
  return { enviados };
}
