// Inbox "WhatsApp" por QR: el WhatsApp Web del número de Luna Llena, tal cual (chats, grupos,
// fotos, audios), a través del puente (repo/wa-puente) que corre en la PC de Luna Llena.
// El puente escribe todo lo que pasa en POST /api/waweb/ingesta; el panel lee de D1 y manda
// por el puente. El Inbox de Kapso (wa_*) no se toca: queda de respaldo cuando se cae el QR.
import { puenteUrl, BIENVENIDA_DEFECTO } from './puente.js';
import { ETIQUETAS_LEAD, CALIFICADO_DE, evento } from './setter.js';
import { rolDeCotizaciones, rolDe, json } from './auth.js';

export const COLS_MSJ = `jid, id, de_mi, autor_jid, autor_nombre, ts, tipo, texto, media_mime, media_nombre, media_seg,
  cita_id, cita_texto, cita_autor, estado, editado, borrado, reacciones, enviado_por`;

// Lo que el panel necesita de cada chat para la lista y la cabecera. Con el estado del lead, igual que
// en el Inbox (ibColorDe en el panel): etiqueta, etapa, último pedido y si ya compró.
// El último pedido y las ventas se juntan una sola vez por consulta (no una subconsulta por chat).
export const COLS_CHAT = `c.jid, c.nombre, c.numero, c.es_grupo, c.ultimo_ts, c.ultimo_texto, c.ultimo_de_mi, c.ultimo_estado,
  c.no_leidos, c.archivado, c.fijado, c.lead_id, l.nombre AS lead_nombre, c.espera_desde, c.necesita, c.asignado_a,
  l.etapa, l.ia_calificacion, l.ia_calificacion_por, pe.estado AS pedido_estado, pe.creado_en AS pedido_en, (vv.lead_id IS NOT NULL) AS compro,
  pe.id AS pedido_id, pe.propuesta_en AS pedido_propuesta_en, pe.probabilidad`;
export const DE_CHATS = `waweb_chats c LEFT JOIN leads l ON l.id = c.lead_id
  LEFT JOIN (SELECT lead_id, MAX(id) AS pid FROM ct_pedidos WHERE lead_id IS NOT NULL GROUP BY lead_id) up ON up.lead_id = c.lead_id
  LEFT JOIN ct_pedidos pe ON pe.id = up.pid
  LEFT JOIN (SELECT DISTINCT lead_id FROM ventas WHERE lead_id IS NOT NULL AND estado NOT IN ('cancelada', 'anulada')) vv ON vv.lead_id = c.lead_id`;

export const ahoraMs = () => Date.now();

// ---------- chats derivados a Álvaro (migración 092) ----------
// El equipo deriva un chat ("Derivar a Álvaro"): Álvaro lo atiende desde su celular con el número de Luna Llena
// (el mismo puente), la IA de ese chat queda en pausa y le llegan los avisos. El rol cotizador ve solo esos chats:
// cualquier /api/waweb/* con un jid que no le derivaron le da 403.
export const DERIVADO_A = 'alvaro';
export const NOMBRE_DERIVADO = { alvaro: 'Álvaro' };
export const soloDerivados = (request, env) => !rolDe(request, env) && rolDeCotizaciones(request, env) === 'cotizador';
export async function chatPermitido(request, env, jid) {
  if (!soloDerivados(request, env)) return true;
  const c = await env.DB.prepare(`SELECT asignado_a FROM waweb_chats WHERE jid = ?`).bind(String(jid || '')).first();
  return !!(c && c.asignado_a === DERIVADO_A);
}
export const noDerivado = () => json({ error: 'Ese chat no está derivado a ti' }, 403);

// Deriva (a = 'alvaro') o devuelve (a = null) un chat. Pausa la IA de las conversaciones del Inbox con ese número
// (o del mismo lead) y, al devolverlo, la vuelve a prender solo si la había pausado la derivación.
export async function derivarChat(env, { jid, lead_id, a, por }) {
  let c = null;
  if (jid) c = await env.DB.prepare(`SELECT jid, numero, lead_id, es_grupo FROM waweb_chats WHERE jid = ?`).bind(String(jid)).first();
  else if (lead_id > 0) {
    c = await env.DB.prepare(`SELECT jid, numero, lead_id, es_grupo FROM waweb_chats WHERE lead_id = ? AND es_grupo = 0 ORDER BY ultimo_ts DESC LIMIT 1`).bind(Number(lead_id)).first();
    if (!c) {   // el lead nunca escribió por el QR: se abre su chat con el número del lead
      const l = await env.DB.prepare(`SELECT whatsapp FROM leads WHERE id = ?`).bind(Number(lead_id)).first();
      if (!l || String(l.whatsapp || '').replace(/\D/g, '').length < 8) throw Object.assign(new Error('El lead no tiene WhatsApp cargado'), { status: 400 });
      const r = await chatDeNumero(env, l.whatsapp);
      c = { jid: r.chat.jid, numero: r.chat.numero, lead_id: r.chat.lead_id, es_grupo: 0 };
    }
  }
  if (!c) throw Object.assign(new Error('no existe el chat'), { status: 404 });
  if (c.es_grupo) throw Object.assign(new Error('Los grupos no se derivan'), { status: 400 });
  const valor = a ? DERIVADO_A : null;
  await env.DB.prepare(`UPDATE waweb_chats SET asignado_a = ?, actualizado_en = ? WHERE jid = ?`).bind(valor, ahoraMs(), c.jid).run();
  let ia = 0;
  try {
    const suf = String(c.numero || '').replace(/\D/g, '').slice(-9);
    const { results } = await env.DB.prepare(`SELECT * FROM wa_conversaciones WHERE (length(?1) >= 8 AND substr(wa_id, -9) = ?1) OR (?2 > 0 AND lead_id = ?2)`)
      .bind(suf, c.lead_id > 0 ? c.lead_id : 0).all();
    const ahora = new Date().toISOString(), quien = por ? ` (${por})` : '';
    for (const conv of results) {
      if (valor && conv.ia_activa) {
        await env.DB.prepare(`UPDATE wa_conversaciones SET ia_activa = 0, ia_pausa_motivo = 'derivado', actualizado_en = ? WHERE id = ?`).bind(ahora, conv.id).run();
        await evento(env.DB, conv, 'pausa', `derivado a ${NOMBRE_DERIVADO[valor]}${quien}`); ia++;
      } else if (!valor && !conv.ia_activa && conv.ia_pausa_motivo === 'derivado') {
        await env.DB.prepare(`UPDATE wa_conversaciones SET ia_activa = 1, ia_pausa_motivo = NULL, actualizado_en = ? WHERE id = ?`).bind(ahora, conv.id).run();
        await evento(env.DB, conv, 'reanuda', `se quitó la derivación${quien}`); ia++;
      }
    }
  } catch (e) { if (!/no such table/.test(String(e.message))) throw e; }   // CRM sin el Inbox de Kapso
  return { ok: true, jid: c.jid, asignado_a: valor, ia_cambiada: ia };
}

export function usuarioDe(request) {
  try { return decodeURIComponent(request.headers.get('x-crm-usuario') || '').trim().slice(0, 60) || null; }
  catch { return null; }
}

// Llamada cruda al puente (para medios y fotos devuelve la Response tal cual).
export async function alPuente(env, ruta, init = {}) {
  const base = await puenteUrl(env);
  if (!base) throw Object.assign(new Error('el puente no está conectado (¿la PC de Luna Llena está prendida?)'), { status: 503 });
  try {
    return await fetch(base + ruta, {
      ...init,
      headers: { 'content-type': 'application/json', 'x-puente-secret': env.PUENTE_SECRET, ...(init.headers || {}) },
      signal: AbortSignal.timeout(init.timeout || 25000),
    });
  } catch (e) {
    // sin_respuesta: no se sabe si el pedido llegó. Quien manda un mensaje no debe repetirlo por otro lado.
    throw Object.assign(new Error('no responde la PC del puente (¿está prendida?)'), { status: 503, sin_respuesta: true });
  }
}

export async function alPuenteJson(env, ruta, init = {}) {
  const r = await alPuente(env, ruta, init);
  const d = await r.json().catch(() => ({ error: `el puente respondió ${r.status}` }));
  if (!r.ok) throw Object.assign(new Error(d.error || `el puente respondió ${r.status}`), { status: r.status });
  return d;
}

const num = (v) => (v === undefined || v === null || v === '' ? null : Number(v));
const txt = (v, max = 8000) => (v === undefined || v === null ? null : String(v).slice(0, max));
const bool = (v) => (v === undefined || v === null ? null : v ? 1 : 0);
const jidOk = (j) => typeof j === 'string' && /^[0-9A-Za-z.:_-]{3,80}@(s\.whatsapp\.net|g\.us|lid|broadcast|newsletter)$/.test(j);
const numeroDe = (jid) => (/@s\.whatsapp\.net$/.test(jid) ? jid.split('@')[0].split(':')[0] : null);

export function vistaPrevia(m) {
  if (m.borrado) return 'Se eliminó este mensaje';
  const t = (m.texto || '').replace(/\s+/g, ' ').trim();
  const pre = { imagen: '📷 Foto', video: '🎥 Video', audio: '🎤 Audio', documento: '📄 ' + (m.media_nombre || 'Documento'), sticker: 'Sticker', ubicacion: '📍 Ubicación', contacto: '👤 Contacto', encuesta: '📊 Encuesta' }[m.tipo];
  if (pre) return t ? `${pre.split(' ')[0]} ${t}`.slice(0, 200) : pre;
  return t.slice(0, 200);
}

// Guarda lo que manda el puente. Todo en lotes (D1 batch) para no gastar de más.
export async function ingerir(env, b) {
  const t = ahoraMs();
  const stmts = [];
  const chatsVistos = new Set();

  const asegurarChat = (jid) => {
    if (chatsVistos.has(jid)) return;
    chatsVistos.add(jid);
    stmts.push(env.DB.prepare(
      `INSERT OR IGNORE INTO waweb_chats (jid, numero, es_grupo, actualizado_en) VALUES (?, ?, ?, ?)`
    ).bind(jid, numeroDe(jid), jid.endsWith('@g.us') ? 1 : 0, t));
  };

  for (const c of (Array.isArray(b.chats) ? b.chats : []).slice(0, 2000)) {
    if (!jidOk(c.jid) || c.jid.endsWith('@broadcast')) continue;
    chatsVistos.add(c.jid);
    stmts.push(env.DB.prepare(
      `INSERT INTO waweb_chats (jid, nombre, numero, es_grupo, no_leidos, archivado, fijado, ultimo_ts, actualizado_en)
       VALUES (?1, ?2, ?3, ?4, COALESCE(?5, 0), COALESCE(?6, 0), COALESCE(?7, 0), ?8, ?9)
       ON CONFLICT(jid) DO UPDATE SET
         nombre = COALESCE(excluded.nombre, nombre),
         numero = COALESCE(excluded.numero, numero),
         no_leidos = COALESCE(?5, no_leidos),
         archivado = COALESCE(?6, archivado),
         fijado = COALESCE(?7, fijado),
         ultimo_ts = CASE WHEN ?8 IS NOT NULL AND (ultimo_ts IS NULL OR ?8 > ultimo_ts) THEN ?8 ELSE ultimo_ts END,
         actualizado_en = ?9`
    ).bind(c.jid, txt(c.nombre, 120), c.numero ? String(c.numero).replace(/\D/g, '').slice(0, 20) : numeroDe(c.jid),
      c.jid.endsWith('@g.us') ? 1 : 0, num(c.no_leidos), bool(c.archivado), bool(c.fijado), num(c.ultimo_ts), t));
  }

  const msjs = (Array.isArray(b.mensajes) ? b.mensajes : []).slice(0, 3000);
  // El último mensaje de cada chat en este lote: para la vista previa de la lista.
  const ultimos = new Map();
  const primeros = new Map();
  // Entrantes en vivo de chats 1 a 1 (ni grupos, ni propios, ni historial): los que se avisan.
  const entrantes = [];
  const nombrados = new Set();
  for (const m of msjs) {
    if (!jidOk(m.jid) || !m.id || !m.ts || m.jid.endsWith('@broadcast')) continue;
    asegurarChat(m.jid);
    stmts.push(env.DB.prepare(
      `INSERT INTO waweb_mensajes (jid, id, de_mi, autor_jid, autor_nombre, ts, tipo, texto, media_mime, media_nombre, media_seg,
         cita_id, cita_texto, cita_autor, estado, editado, borrado, enviado_por, actualizado_en)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, 0, 0, ?16, ?17)
       ON CONFLICT(jid, id) DO UPDATE SET
         autor_nombre = COALESCE(excluded.autor_nombre, autor_nombre),
         texto = COALESCE(excluded.texto, texto),
         estado = MAX(COALESCE(estado, 0), COALESCE(excluded.estado, 0)),
         actualizado_en = ?17`
    ).bind(m.jid, String(m.id).slice(0, 80), m.de_mi ? 1 : 0, txt(m.autor_jid, 80), txt(m.autor_nombre, 120), Number(m.ts),
      txt(m.tipo, 20) || 'texto', txt(m.texto), txt(m.media_mime, 100), txt(m.media_nombre, 200), num(m.media_seg),
      txt(m.cita_id, 80), txt(m.cita_texto, 300), txt(m.cita_autor, 120), num(m.estado), txt(m.enviado_por, 60), t));
    if (m.tipo !== 'sistema') {
      const u = ultimos.get(m.jid);
      if (!u || Number(m.ts) >= Number(u.ts)) ultimos.set(m.jid, m);
      const p = primeros.get(m.jid);
      if (p == null || Number(m.ts) < p) primeros.set(m.jid, Number(m.ts));
    }
    // Chats de un usuario de WhatsApp sin número a la vista (@lid): el nombre que puso la persona, para no mostrar el id.
    if (!m.de_mi && m.autor_nombre && !m.jid.endsWith('@g.us') && !nombrados.has(m.jid)) {
      nombrados.add(m.jid);
      stmts.push(env.DB.prepare(`UPDATE waweb_chats SET nombre = ? WHERE jid = ? AND (nombre IS NULL OR nombre = '')`).bind(txt(m.autor_nombre, 120), m.jid));
    }
    if (m.nuevo && !m.de_mi) stmts.push(env.DB.prepare(`UPDATE waweb_chats SET no_leidos = no_leidos + 1, actualizado_en = ? WHERE jid = ?`).bind(t, m.jid));
    if (m.nuevo && !m.de_mi && m.tipo !== 'sistema' && /@(s\.whatsapp\.net|lid)$/.test(m.jid) && Number(m.ts) * 1000 > t - 600000) entrantes.push(m);
    if (m.de_mi && m.nuevo) stmts.push(env.DB.prepare(`UPDATE waweb_chats SET no_leidos = 0, actualizado_en = ? WHERE jid = ?`).bind(t, m.jid));
  }
  for (const [jid, m] of ultimos) {
    stmts.push(env.DB.prepare(
      `UPDATE waweb_chats SET ultimo_ts = ?1, ultimo_texto = ?2, ultimo_de_mi = ?3, ultimo_estado = ?4, actualizado_en = ?5
       WHERE jid = ?6 AND (ultimo_ts IS NULL OR ultimo_ts <= ?1 OR ultimo_texto IS NULL)`
    ).bind(Number(m.ts), vistaPrevia(m), m.de_mi ? 1 : 0, num(m.estado), t, jid));
  }
  // Primer mensaje conocido del chat: de acá sale "Consulta" en Objetivos (migración 098). Uno por chat y por lote.
  for (const [jid, ts] of primeros) {
    stmts.push(env.DB.prepare(`UPDATE waweb_chats SET primer_ts = ?1 WHERE jid = ?2 AND (primer_ts IS NULL OR primer_ts > ?1)`).bind(ts, jid));
  }

  for (const c of (Array.isArray(b.cambios) ? b.cambios : []).slice(0, 3000)) {
    if (!jidOk(c.jid) || !c.id) continue;
    if (c.estado != null) {
      stmts.push(env.DB.prepare(`UPDATE waweb_mensajes SET estado = MAX(COALESCE(estado, 0), ?), actualizado_en = ? WHERE jid = ? AND id = ?`).bind(Number(c.estado), t, c.jid, c.id));
      stmts.push(env.DB.prepare(
        `UPDATE waweb_chats SET ultimo_estado = MAX(COALESCE(ultimo_estado, 0), ?1), actualizado_en = ?2
         WHERE jid = ?3 AND ultimo_de_mi = 1 AND ultimo_ts = (SELECT ts FROM waweb_mensajes WHERE jid = ?3 AND id = ?4)`
      ).bind(Number(c.estado), t, c.jid, c.id));
    }
    if (typeof c.texto === 'string') stmts.push(env.DB.prepare(`UPDATE waweb_mensajes SET texto = ?, editado = 1, actualizado_en = ? WHERE jid = ? AND id = ?`).bind(txt(c.texto), t, c.jid, c.id));
    if (c.borrado) stmts.push(env.DB.prepare(`UPDATE waweb_mensajes SET borrado = 1, texto = NULL, actualizado_en = ? WHERE jid = ? AND id = ?`).bind(t, c.jid, c.id));
    if (c.reaccion && c.reaccion.autor) {
      const autor = String(c.reaccion.autor).slice(0, 80);
      const emoji = c.reaccion.emoji ? String(c.reaccion.emoji).slice(0, 16) : null;
      stmts.push(env.DB.prepare(
        emoji
          ? `UPDATE waweb_mensajes SET reacciones = json_set(COALESCE(reacciones, '{}'), '$."' || ?1 || '"', ?2), actualizado_en = ?3 WHERE jid = ?4 AND id = ?5`
          : `UPDATE waweb_mensajes SET reacciones = json_remove(COALESCE(reacciones, '{}'), '$."' || ?1 || '"'), actualizado_en = ?3 WHERE jid = ?4 AND id = ?5`
      ).bind(autor.replace(/"/g, ''), emoji, t, c.jid, c.id));
    }
  }

  if (Array.isArray(b.chats_borrados)) {
    for (const jid of b.chats_borrados.slice(0, 200)) {
      if (!jidOk(jid)) continue;
      stmts.push(env.DB.prepare(`DELETE FROM waweb_mensajes WHERE jid = ?`).bind(jid));
      stmts.push(env.DB.prepare(`DELETE FROM waweb_chats WHERE jid = ?`).bind(jid));
    }
  }

  if (b.estado && typeof b.estado === 'object') {
    const e = { conectado: !!b.estado.conectado, numero: txt(b.estado.numero, 20), error: txt(b.estado.error, 300), sincronizando: !!b.estado.sincronizando, en: new Date(t).toISOString() };
    stmts.push(env.DB.prepare(
      `INSERT INTO setter_config (clave, valor, actualizado_en) VALUES ('waweb_estado', ?1, ?2)
       ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor, actualizado_en = excluded.actualizado_en`
    ).bind(JSON.stringify(e), new Date(t).toISOString()));
  }

  for (let i = 0; i < stmts.length; i += 400) await env.DB.batch(stmts.slice(i, i + 400));
  await vincularLeads(env).catch(() => {});
  // Chats que esperan a una persona (wa-espera.js): solo con lo que entra en vivo, no con el historial.
  const vivos = msjs.filter((m) => m.nuevo && jidOk(m.jid) && /@(s\.whatsapp\.net|lid)$/.test(m.jid));
  if (vivos.length) {
    try {
      const { marcarBot, recalcularEspera } = await import('./wa-espera.js');
      await marcarBot(env, vivos.map((m) => ({ ...m, id: String(m.id).slice(0, 80), enviado_por: m.enviado_por || null })));
      await recalcularEspera(env, [...new Set(vivos.map((m) => m.jid))]);
    } catch (e) { console.log('espera persona:', e.message); }
  }
  // Si salió el link de una propuesta, queda programado el seguimiento de las 23 h. Se importa acá porque fup-propuesta usa este archivo.
  if (msjs.some((m) => m.de_mi && /vercel\.app\//.test(m.texto || ''))) {
    try { await (await import('./fup-propuesta.js')).programarDesdeMensajes(env, msjs); } catch (e) { console.log('fup propuesta:', e.message); }
  }
  return { ok: true, escritos: stmts.length, entrantes };
}

// Chats de personas sin lead: se busca el lead por los últimos 9 dígitos del número.
// Se marca lead_id = 0 si no hay, para no volver a buscar en cada ingesta.
export async function vincularLeads(env, soloJid) {
  const pend = soloJid
    ? await env.DB.prepare(`SELECT jid, numero FROM waweb_chats WHERE jid = ? AND numero IS NOT NULL`).bind(soloJid).all()
    : await env.DB.prepare(`SELECT jid, numero FROM waweb_chats WHERE lead_id IS NULL AND es_grupo = 0 AND numero IS NOT NULL LIMIT 300`).all();
  const filas = pend.results || [];
  if (!filas.length) return null;
  const leads = (await env.DB.prepare(`SELECT id, whatsapp FROM leads WHERE whatsapp IS NOT NULL AND whatsapp != ''`).all()).results || [];
  const porSufijo = new Map();
  for (const l of leads) {
    const d = String(l.whatsapp).replace(/\D/g, '');
    if (d.length >= 8) porSufijo.set(d.slice(-9), l.id);
  }
  const t = ahoraMs();
  const st = filas.map((c) => env.DB.prepare(`UPDATE waweb_chats SET lead_id = ?, actualizado_en = ? WHERE jid = ?`)
    .bind(porSufijo.get(String(c.numero).slice(-9)) || 0, t, c.jid));
  for (let i = 0; i < st.length; i += 400) await env.DB.batch(st.slice(i, i + 400));
  return soloJid ? (porSufijo.get(String(filas[0].numero).slice(-9)) || 0) : null;
}

// Manda un mensaje por el puente (el WhatsApp del QR, sin ventana de 24 h) y lo guarda al toque;
// el eco del puente después le actualiza las tildes. por = quién del equipo lo mandó.
export async function enviarWaweb(env, { jid, texto = '', cita_id = null, archivo = null, por = null }) {
  const r = await alPuenteJson(env, '/wa/enviar', { method: 'POST', timeout: 60000, body: JSON.stringify({ jid, texto, cita_id, archivo }) });
  const m = r.mensaje || null;
  if (m && m.cita_id && !m.cita_texto) {
    const c = await env.DB.prepare(`SELECT texto, tipo, de_mi, autor_nombre FROM waweb_mensajes WHERE jid = ? AND id = ?`).bind(jid, m.cita_id).first();
    if (c) Object.assign(m, { cita_texto: (c.texto || '(' + c.tipo + ')').slice(0, 300), cita_autor: c.de_mi ? 'Tú' : c.autor_nombre });
  }
  if (m) await ingerir(env, { mensajes: [{ ...m, enviado_por: por, nuevo: true }] });
  return m;
}

// El jid de WhatsApp de un número. Se lo pregunta al puente porque no siempre es "<número>@…"
// (Argentina, México y Brasil cambian dígitos). Con un puente viejo, sin la ruta, se arma a mano.
export async function jidDeNumero(env, numero) {
  const d = String(numero || '').replace(/\D/g, '').replace(/^00/, '');
  if (d.length < 8 || d.length > 15) throw Object.assign(new Error('número inválido'), { status: 400 });
  let r;
  try { r = await alPuenteJson(env, '/wa/existe?numero=' + d, { timeout: 12000 }); }
  catch (e) { if (e.status === 404) return d + '@s.whatsapp.net'; throw e; }
  if (!r.existe || !jidOk(r.jid)) throw Object.assign(new Error(`+${d} no tiene WhatsApp`), { status: 404, sin_whatsapp: true });
  return r.jid;
}

// El chat de un número (el botón "Abrir WhatsApp" de un lead). Si ese número nunca escribió, se
// crea el chat vacío: no se le manda nada, queda listo para escribirle.
// nombre (opcional, "+ Contacto"): queda como nombre del chat si WhatsApp todavía no le puso uno.
export async function chatDeNumero(env, numero, nombre) {
  const d = String(numero || '').replace(/\D/g, '').replace(/^00/, '');
  const nom = String(nombre || '').trim().slice(0, 120) || null;
  if (d.length < 8 || d.length > 15) throw Object.assign(new Error('número inválido'), { status: 400 });
  const ya = await env.DB.prepare(`SELECT ${COLS_CHAT} FROM ${DE_CHATS} WHERE c.es_grupo = 0 AND c.numero IS NOT NULL AND substr(c.numero, -9) = ?
    ORDER BY c.ultimo_ts DESC LIMIT 1`).bind(d.slice(-9)).first();
  if (ya) {
    if (nom && !ya.nombre) { await env.DB.prepare(`UPDATE waweb_chats SET nombre = ?, actualizado_en = ? WHERE jid = ?`).bind(nom, ahoraMs(), ya.jid).run(); ya.nombre = nom; }
    return { chat: ya, nuevo: false };
  }
  const jid = await jidDeNumero(env, d);
  await env.DB.prepare(`INSERT OR IGNORE INTO waweb_chats (jid, nombre, numero, es_grupo, actualizado_en) VALUES (?, ?, ?, 0, ?)`).bind(jid, nom, numeroDe(jid) || d, ahoraMs()).run();
  await vincularLeads(env, jid).catch(() => {});
  const chat = await env.DB.prepare(`SELECT ${COLS_CHAT} FROM ${DE_CHATS} WHERE c.jid = ?`).bind(jid).first();
  return { chat, nuevo: true };
}

// Cuando cambia algo del lead que se ve en la lista, sus chats se marcan como cambiados: el panel los vuelve a pedir.
export const tocarChatsDeLead = (env, leadId) => env.DB.prepare(`UPDATE waweb_chats SET actualizado_en = ? WHERE lead_id = ?`).bind(ahoraMs(), leadId).run().catch(() => {});

// Etiqueta comercial del lead de un chat. Es la misma del Inbox: vive en el lead, y la IA ya no la cambia.
export async function calificarLeadDeChat(env, jid, valor, por) {
  const v = valor || null;
  if (v !== null && !ETIQUETAS_LEAD.includes(v)) throw Object.assign(new Error('calificación inválida'), { status: 400 });
  const c = await env.DB.prepare(`SELECT lead_id FROM waweb_chats WHERE jid = ?`).bind(String(jid || '')).first();
  if (!c) throw Object.assign(new Error('no existe el chat'), { status: 404 });
  if (!(c.lead_id > 0)) throw Object.assign(new Error('el chat no tiene lead'), { status: 400 });
  const ahora = new Date().toISOString();
  await env.DB.prepare(`UPDATE leads SET ia_calificacion = ?, ia_calificacion_por = ?, calificado = coalesce(?, calificado), actualizado_en = ? WHERE id = ?`)
    .bind(v, v ? 'persona' : null, CALIFICADO_DE[v] || null, ahora, c.lead_id).run();
  await env.DB.prepare('INSERT INTO setter_eventos (conversacion_id, lead_id, tipo, detalle, creado_en) VALUES (NULL, ?, ?, ?, ?)')
    .bind(c.lead_id, 'calificacion_manual', `${v || 'sin etiqueta'} · desde WhatsApp${por ? ' · ' + por : ''}`, ahora).run().catch(() => {});
  await tocarChatsDeLead(env, c.lead_id);
  return { lead_id: c.lead_id, ia_calificacion: v };
}

// Lead nuevo desde un chat que no tiene (botón "Crear lead"). Antes busca uno con ese número, para no duplicar.
export async function crearLeadDeChat(env, jid, nombre, whatsapp) {
  const c = await env.DB.prepare(`SELECT jid, nombre, numero, es_grupo FROM waweb_chats WHERE jid = ?`).bind(String(jid || '')).first();
  if (!c) throw Object.assign(new Error('no existe el chat'), { status: 404 });
  if (c.es_grupo) throw Object.assign(new Error('un grupo no puede ser un lead'), { status: 400 });
  // Quien escribe desde un usuario de WhatsApp (@lid) no deja ver su número: se puede cargar a mano o dejarlo vacío.
  const escrito = String(whatsapp || '').replace(/\D/g, '').replace(/^00/, '');
  if (escrito && (escrito.length < 8 || escrito.length > 15)) throw Object.assign(new Error('el WhatsApp tiene que tener entre 8 y 15 dígitos, con el código de país'), { status: 400 });
  const numero = c.numero || escrito || null;
  if (c.numero) {
    const ya = await vincularLeads(env, c.jid);
    if (ya) return { lead_id: ya, creado: false };
  } else if (numero) {
    const ya = await env.DB.prepare(`SELECT id FROM leads WHERE whatsapp IS NOT NULL AND substr(replace(replace(replace(whatsapp, '+', ''), ' ', ''), '-', ''), -9) = ? AND unido_a IS NULL ORDER BY id LIMIT 1`)
      .bind(numero.slice(-9)).first();
    if (ya) {
      await env.DB.prepare(`UPDATE waweb_chats SET lead_id = ?, numero = COALESCE(numero, ?), actualizado_en = ? WHERE jid = ?`).bind(ya.id, numero, ahoraMs(), c.jid).run();
      return { lead_id: ya.id, creado: false };
    }
  }
  let nom = String(nombre || '').trim().slice(0, 120) || c.nombre;
  if (!nom) {
    const m = await env.DB.prepare(`SELECT autor_nombre FROM waweb_mensajes WHERE jid = ? AND de_mi = 0 AND autor_nombre IS NOT NULL ORDER BY ts DESC LIMIT 1`).bind(c.jid).first();
    nom = (m && m.autor_nombre) || (numero ? '+' + numero : 'Contacto de WhatsApp');
  }
  const ahora = new Date().toISOString();
  const r = await env.DB.prepare(`INSERT INTO leads (nombre, whatsapp, fuente, etapa, fecha_alta, creado_en, actualizado_en) VALUES (?, ?, 'WhatsApp', 'lead_nuevo', ?, ?, ?)`)
    .bind(nom, numero ? '+' + numero : null, ahora, ahora, ahora).run();
  const id = r.meta.last_row_id;
  await env.DB.prepare(`INSERT INTO eventos (lead_id, etapa_desde, etapa_hasta, quien, creado_en) VALUES (?, NULL, 'lead_nuevo', 'whatsapp', ?)`).bind(id, ahora).run().catch(() => {});
  await env.DB.prepare(`UPDATE waweb_chats SET lead_id = ?, numero = COALESCE(numero, ?), actualizado_en = ? WHERE jid = ?`).bind(id, numero, ahoraMs(), c.jid).run();
  return { lead_id: id, creado: true };
}

// "Por contactar": los que completaron el formulario de la web (o lo dejaron pasado el paso del WhatsApp)
// y los de Instagram (Radar de ManyChat) que dejaron su número en el chat aunque no hayan llenado el formulario,
// siguen como lead nuevo y todavía nadie les escribió, ni por el WhatsApp del QR ni por el Inbox de Kapso.
// Salen solos de la lista cuando se les manda el primer mensaje o cuando el lead cambia de etapa.
// mensaje = el texto que se precarga al abrirles el chat (no se manda solo): la bienvenida de siempre
// (setter_config.bienvenida_texto), si dejó el formulario a medias una invitación a terminarlo por chat,
// y si viene de Instagram uno que retoma esa charla (setter_config.contacto_ig_texto o el de abajo).
const INSTAGRAM_DEFECTO = 'Hola {nombre}! 👋 Te escribimos de Luna Llena Travel por lo que conversamos en Instagram sobre tu viaje. Seguimos por aquí con tu cotización.';
const A_MEDIAS_DEFECTO = 'Hola {nombre}! 👋 Te escribimos de Luna Llena Travel. Vimos que empezaste a armar tu viaje a Perú en nuestra web. Si quieres, lo terminamos por aquí: cuéntanos qué tienes en mente y te ayudamos.';
export async function porContactar(env) {
  const { results } = await env.DB.prepare(`SELECT id, nombre, whatsapp, creado_en, destinos, personas, pais, meta_json, fuente FROM leads
    WHERE fuente IN ('Formulario viaje', 'Instagram') AND etapa = 'lead_nuevo' AND unido_a IS NULL AND whatsapp IS NOT NULL AND whatsapp != ''
    ORDER BY creado_en DESC LIMIT 90`).all();
  const cand = results.map((l) => ({ ...l, numero: String(l.whatsapp).replace(/\D/g, '').replace(/^00/, '') })).filter((l) => l.numero.length >= 8 && l.numero.length <= 15);
  if (!cand.length) return [];
  const sufs = [...new Set(cand.map((l) => l.numero.slice(-9)))];
  const qr = await env.DB.prepare(`SELECT DISTINCT substr(c.numero, -9) AS s FROM waweb_chats c
    WHERE c.es_grupo = 0 AND c.numero IS NOT NULL AND substr(c.numero, -9) IN (${sufs.map(() => '?').join(',')})
      AND EXISTS (SELECT 1 FROM waweb_mensajes m WHERE m.jid = c.jid AND m.de_mi = 1)`).bind(...sufs).all();
  const kapso = await env.DB.prepare(`SELECT DISTINCT lead_id FROM wa_conversaciones WHERE lead_id IN (${cand.map(() => '?').join(',')}) AND ultimo_out_en IS NOT NULL`)
    .bind(...cand.map((l) => l.id)).all().catch(() => ({ results: [] }));
  const yaQr = new Set(qr.results.map((r) => r.s)), yaKapso = new Set(kapso.results.map((r) => r.lead_id));
  const { results: cfgs } = await env.DB.prepare(`SELECT clave, valor FROM setter_config WHERE clave IN ('bienvenida_texto', 'contacto_ig_texto')`).all().catch(() => ({ results: [] }));
  const cfg = Object.fromEntries(cfgs.filter((c) => c.valor).map((c) => [c.clave, c.valor]));
  const vistos = new Set();
  return cand.filter((l) => !yaQr.has(l.numero.slice(-9)) && !yaKapso.has(l.id) && !vistos.has(l.numero.slice(-9)) && vistos.add(l.numero.slice(-9))).map((l) => {
    let meta = {}; try { meta = JSON.parse(l.meta_json || '{}') || {}; } catch {}
    const instagram = l.fuente === 'Instagram';
    const aMedias = !instagram && meta.completo === false;
    const nombre = String(l.nombre || '').trim().split(/\s+/)[0].replace(/^\+?\d+$/, '');
    const base = instagram ? cfg.contacto_ig_texto || INSTAGRAM_DEFECTO : aMedias ? A_MEDIAS_DEFECTO : cfg.bienvenida_texto || BIENVENIDA_DEFECTO;
    const mensaje = base.replace(/\{nombre\}/g, nombre).replace(/Hola !/, 'Hola!');
    return { lead_id: l.id, nombre: l.nombre || '', numero: l.numero, creado_en: l.creado_en, destinos: String(l.destinos || '').replace(/Otro:\s*/g, ''), personas: l.personas || null, pais: l.pais || '', a_medias: aMedias, origen: instagram ? 'instagram' : 'formulario', mensaje };
  });
}

export async function estadoGuardado(env) {
  const f = await env.DB.prepare(`SELECT valor FROM setter_config WHERE clave = 'waweb_estado'`).first().catch(() => null);
  try { return f && f.valor ? JSON.parse(f.valor) : null; } catch { return null; }
}
