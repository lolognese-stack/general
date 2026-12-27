// Guía del setter: la fila de trabajo del día, en un solo cálculo (27/12/2026).
//
// El setter ve siempre un solo paso siguiente (guia-4c1f6a.js). Acá se decide cuál, con el orden que eligió Goat:
//   1 ya reservó o pagó y espera respuesta      2 quiere reservar             3 chats en rojo, del más viejo al más nuevo
//   4 falta cotizar                             5 por contactar               6 seguimientos de propuestas
// - Cada cliente aparece una sola vez, en su paso más urgente.
// - Los chats derivados a Álvaro, los grupos, los archivados y los números del equipo no entran.
// - Nada se da por hecho a mano: un paso sale de la fila cuando los datos del CRM dicen que se hizo.
// - "No puedo ahora" lo esconde hasta vuelve_en, o antes si el cliente vuelve a escribir (guia_saltos, migración 109).
// - Los seguimientos (6) se piden aparte: su lista hace varias consultas por propuesta.
import { COLS_CHAT, DE_CHATS, porContactar } from './waweb.js';
import { esNumeroEquipo } from './wa-espera.js';

const HORA = 3600e3, DIA = 24 * HORA;
export const PASOS = ['Ya reservaron', 'Quieren reservar', 'En rojo', 'Falta cotizar', 'Por contactar', 'Seguimientos'];
export const DIAS_PEDIDO = 14;     // un pedido sin terminar más viejo que esto no entra solo (si no, vuelve todo el historial)
export const DIAS_SIN_MANDAR = 3;  // propuesta publicada cuyo link nunca salió por el chat
export const DIAS_RESERVAR = 7;    // cuánto vale el clic en "Reservar" de la propuesta

// Dice que quiere reservar o pagar. Preguntar el precio no alcanza: eso es paso 3.
export const RE_RESERVA = new RegExp([
  '(quier[oe]|queremos|quisiera|quisi[eé]ramos|vamos a|voy a|podemos|puedo|c[oó]mo|para|me gustar[ií]a) (hacer la |hacer mi )?reserv', '\\breserv(amos|emos)\\b',
  'c[oó]mo (te |les |se |lo |la )*(pag|abon|transfer)', '(link|enlace|datos|cuenta) (de|del|para( el)?|para hacer el) (pago|pagar|dep[oó]sito|transfer)',
  '(quier[oe]|queremos|voy a|vamos a|puedo|podemos) (pagar|abonar|transferir|dejar la se[ñn]a)', 'ya (pagu[eé]|pagamos|transfer[ií]|transferimos|deposit[eé]|depositamos)',
  '\\bse[ñn]a(r|mos)?\\b', '(ready|want|like) to (book|pay)', 'how (do|can) (i|we) (book|pay)',
].join('|'), 'i');

const fechaMs = (v) => { if (!v) return 0; const s = String(v); const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s.replace(' ', 'T') + (s.length > 10 ? 'Z' : 'T00:00:00Z')); return Number.isFinite(t) ? t : 0; };
const suf = (n) => { const d = String(n || '').replace(/\D/g, ''); return d.length >= 8 ? d.slice(-9) : null; };

// La próxima vez que son las 8 en Lima (UTC-5, sin horario de verano). El domingo no se trabaja: pasa al lunes.
export function proximas8(ahora) {
  const d = new Date(ahora - 5 * HORA);
  const base = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 8);
  let t = base > d.getTime() ? base : base + DIA;
  if (new Date(t).getUTCDay() === 0) t += DIA;
  return t + 5 * HORA;
}

async function saltosDe(env) {
  try { return new Map((await env.DB.prepare(`SELECT * FROM guia_saltos`).all()).results.map((s) => [s.clave, s])); }
  catch (e) { if (/no such table/.test(String(e.message))) return new Map(); throw e; }
}

// Quita lo que está en "No puedo ahora" y le agrega la respuesta de Goat o Álvaro a lo que vuelve.
function aplicarSaltos(items, saltos, ahora) {
  const visibles = [], luego = [];
  for (const i of items) {
    const s = saltos.get(i.clave);
    const escribio = s && s.motivo !== 'sin_whatsapp' && i.escribio_ms > s.creado_en;
    if (s && s.vuelve_en > ahora && !escribio) { luego.push({ clave: i.clave, nombre: i.nombre, motivo: s.motivo, nota: s.nota, vuelve_en: s.vuelve_en }); continue; }
    if (s && s.respuesta && s.respondido_en > ahora - DIA) i.respuesta = { valor: s.respuesta, por: s.respondio_por, nota: s.nota };
    visibles.push(i);
  }
  return { visibles, luego };
}

export async function filaGuia(env, { ahora = Date.now() } = {}) {
  const seg = Math.floor(ahora / 1000);
  const hace = (d) => new Date(ahora - d * DIA).toISOString().slice(0, 19).replace('T', ' ');
  const [chats, textos, clics, pendientes, pedidos, ia] = (await env.DB.batch([
    env.DB.prepare(`SELECT ${COLS_CHAT} FROM ${DE_CHATS} WHERE c.es_grupo = 0 AND c.archivado = 0 AND c.asignado_a IS NULL AND c.espera_desde IS NOT NULL AND c.necesita IS NOT NULL
      ORDER BY c.espera_desde LIMIT 300`),
    // Lo último que escribieron los que esperan: de acá sale "quiere reservar" y la frase que se muestra.
    env.DB.prepare(`SELECT m.jid, m.ts, m.texto, m.tipo FROM waweb_mensajes m JOIN waweb_chats c ON c.jid = m.jid
      WHERE c.es_grupo = 0 AND c.asignado_a IS NULL AND c.espera_desde IS NOT NULL AND m.de_mi = 0 AND m.borrado = 0 AND m.tipo <> 'sistema'
        AND m.ts >= MIN(c.espera_desde, ?) ORDER BY m.ts LIMIT 3000`).bind(seg - 3 * 86400),
    // Tocó "Reservar" en su propuesta y todavía nadie del equipo le escribió después.
    env.DB.prepare(`SELECT c.jid, MAX(e.creado_en) AS clic FROM propuesta_eventos e JOIN ct_propuestas p ON p.slug = e.slug JOIN ct_pedidos pe ON pe.id = p.pedido_id
      JOIN waweb_chats c ON c.lead_id = COALESCE(p.lead_id, pe.lead_id) AND c.lead_id > 0 AND c.es_grupo = 0 AND c.asignado_a IS NULL
      WHERE ((e.evento = 'cta' AND e.detalle = 'reservar') OR e.evento = 'reserva') AND replace(e.creado_en, 'T', ' ') >= ? GROUP BY c.jid`).bind(hace(DIAS_RESERVAR)),
    env.DB.prepare(`SELECT p.id, p.texto, p.vence, p.creado_en, c.jid, c.nombre, c.numero, c.lead_id, l.nombre AS lead_nombre, c.ultimo_ts, c.ultimo_de_mi FROM waweb_pendientes p
      JOIN waweb_chats c ON c.jid = p.jid LEFT JOIN leads l ON l.id = c.lead_id
      WHERE p.estado = 'pendiente' AND c.asignado_a IS NULL AND (p.vence IS NULL OR p.vence <= ?) ORDER BY COALESCE(p.vence, p.creado_en), p.id LIMIT 200`).bind(ahora),
    // Solo el último pedido de cada lead: los anteriores quedaron reemplazados.
    env.DB.prepare(`SELECT pe.id, pe.nombre, pe.estado, pe.creado_en, pe.propuesta_en, pe.lead_id, c.jid, c.numero, c.ultimo_ts, c.ultimo_de_mi, c.asignado_a FROM ct_pedidos pe
      JOIN leads l ON l.id = pe.lead_id AND l.unido_a IS NULL
      LEFT JOIN waweb_chats c ON c.jid = (SELECT x.jid FROM waweb_chats x WHERE x.lead_id = pe.lead_id AND x.es_grupo = 0 ORDER BY x.ultimo_ts DESC LIMIT 1)
      WHERE pe.id = (SELECT MAX(u.id) FROM ct_pedidos u WHERE u.lead_id = pe.lead_id)
        AND NOT EXISTS (SELECT 1 FROM ventas v WHERE v.lead_id = pe.lead_id AND v.estado NOT IN ('cancelada', 'anulada'))
        AND ((pe.estado IN ('nuevo', 'borrador_listo', 'en_revision', 'aprobada') AND replace(pe.creado_en, 'T', ' ') >= ?1)
          OR (pe.estado = 'enviada' AND replace(pe.propuesta_en, 'T', ' ') >= ?2 AND c.jid IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM ct_propuestas p JOIN waweb_mensajes m ON m.jid = c.jid AND m.de_mi = 1 AND instr(m.texto, p.slug) > 0 WHERE p.pedido_id = pe.id)
            AND NOT EXISTS (SELECT 1 FROM ct_propuestas p JOIN wa_mensajes w ON w.conversacion_id = pe.conversacion_id AND w.direccion = 'out' AND instr(w.texto, p.slug) > 0 WHERE p.pedido_id = pe.id)))
      ORDER BY pe.creado_en LIMIT 200`).bind(hace(DIAS_PEDIDO), hace(DIAS_SIN_MANDAR)),
    // Las que la IA armó y mandó sola: se revisan antes que los demás rojos.
    env.DB.prepare(`SELECT p.id, p.pedido_id, pe.nombre, COALESCE(p.lead_id, pe.lead_id) AS lead_id, p.ia_enviada_en FROM ct_propuestas p JOIN ct_pedidos pe ON pe.id = p.pedido_id
      WHERE p.ia_pendiente = 1 AND p.estado <> 'retirada' AND p.ia_enviada_en IS NOT NULL ORDER BY p.ia_enviada_en LIMIT 50`),
  ])).map((r) => r.results || []);

  // Los que tocaron "Reservar" pueden no estar en rojo: se traen con cuándo les escribió una persona por última vez.
  const clicDe = new Map(clics.map((c) => [c.jid, fechaMs(c.clic)]));
  let deClic = [];
  if (clicDe.size) {
    const js = [...clicDe.keys()].slice(0, 80);
    deClic = (await env.DB.prepare(`SELECT ${COLS_CHAT}, (SELECT MAX(m.ts) FROM waweb_mensajes m WHERE m.jid = c.jid AND m.de_mi = 1 AND m.borrado = 0 AND COALESCE(m.enviado_por, '') <> 'IA') AS persona_ts
      FROM ${DE_CHATS} WHERE c.jid IN (${js.map(() => '?').join(',')})`).bind(...js).all()).results
      .filter((c) => !c.archivado && (c.persona_ts || 0) * 1000 < clicDe.get(c.jid));
  }

  const porJid = new Map();
  for (const t of textos) { if (!porJid.has(t.jid)) porJid.set(t.jid, []); porJid.get(t.jid).push(t); }
  const nombreDe = (c) => c.lead_nombre || c.nombre || (c.numero ? '+' + c.numero : 'Cliente');
  const items = [];
  const deChat = (c, paso, extra = {}) => {
    const suyos = porJid.get(c.jid) || [], sin = suyos.filter((t) => t.ts >= (c.espera_desde || 0) && t.texto), u = sin[sin.length - 1];
    items.push({ paso, tipo: 'chat', clave: 'chat:' + c.jid, jid: c.jid, numero: c.numero, lead_id: c.lead_id > 0 ? c.lead_id : null, nombre: nombreDe(c),
      frase: u ? String(u.texto).replace(/\s+/g, ' ').trim().slice(0, 140) : null, desde: c.espera_desde ? c.espera_desde * 1000 : null,
      escribio_ms: suyos.length ? suyos[suyos.length - 1].ts * 1000 : 0, orden: c.espera_desde ? c.espera_desde * 1000 : clicDe.get(c.jid) || 0, ...extra });
  };
  const vistosChat = new Set();
  for (const c of [...chats, ...deClic]) {
    if (vistosChat.has(c.jid) || esNumeroEquipo(c.numero)) continue;
    vistosChat.add(c.jid);
    const espera = !!(c.espera_desde && c.necesita);
    if (c.compro) { if (espera) deChat(c, 1); continue; }
    const clic = clicDe.has(c.jid), dijo = (porJid.get(c.jid) || []).some((t) => RE_RESERVA.test(t.texto || ''));
    if (clic || dijo) deChat(c, 2, { clic });
    else if (espera) deChat(c, 3);
  }
  for (const p of ia) items.push({ paso: 3, tipo: 'ia', clave: 'ia:' + p.id, id: p.id, pedido_id: p.pedido_id, lead_id: p.lead_id || null, nombre: p.nombre, desde: fechaMs(p.ia_enviada_en), escribio_ms: 0, orden: -1 });

  const pedidoDe = new Map(pedidos.map((p) => [p.lead_id, p]));
  for (const p of pendientes) {
    if (esNumeroEquipo(p.numero)) continue;
    const ped = p.lead_id > 0 ? pedidoDe.get(p.lead_id) : null;
    items.push({ paso: 4, tipo: 'pendiente', clave: 'pend:' + p.id, id: p.id, jid: p.jid, numero: p.numero, lead_id: p.lead_id > 0 ? p.lead_id : null, nombre: nombreDe(p), falta: p.texto,
      pedido_id: ped ? ped.id : null, desde: p.creado_en, escribio_ms: p.ultimo_de_mi ? 0 : (p.ultimo_ts || 0) * 1000, orden: p.vence || p.creado_en });
  }
  for (const p of pedidos) {
    if (p.asignado_a) continue;
    items.push({ paso: 4, tipo: 'pedido', clave: 'ped:' + p.id, id: p.id, pedido_id: p.id, estado: p.estado, jid: p.jid, numero: p.numero, lead_id: p.lead_id, nombre: p.nombre,
      desde: fechaMs(p.creado_en), escribio_ms: p.jid && !p.ultimo_de_mi ? (p.ultimo_ts || 0) * 1000 : 0, orden: fechaMs(p.creado_en) });
  }
  // El más nuevo primero, igual que en la lista del chat: un formulario recién llegado contesta mucho más.
  for (const l of await porContactar(env)) items.push({ paso: 5, tipo: 'contactar', clave: 'lead:' + l.lead_id, lead_id: l.lead_id, numero: l.numero, nombre: l.nombre || '+' + l.numero,
    instagram: l.origen === 'instagram', desde: fechaMs(l.creado_en), escribio_ms: 0, orden: -fechaMs(l.creado_en) });

  items.sort((a, b) => a.paso - b.paso || a.orden - b.orden);
  // Un cliente, un paso. Los varios "Falta cotizar" de un mismo chat van de a uno: al terminar uno aparece el otro.
  const vistos = new Set(), unicos = [];
  for (const i of items) {
    const ks = [i.jid && 'j' + i.jid, i.lead_id && 'l' + i.lead_id, suf(i.numero) && 'n' + suf(i.numero)].filter(Boolean);
    if (i.tipo !== 'ia' && ks.some((k) => vistos.has(k))) continue;
    if (i.tipo !== 'ia') ks.forEach((k) => vistos.add(k));
    unicos.push(i);
  }
  return armar(unicos, await saltosDe(env), ahora);
}

function armar(items, saltos, ahora) {
  const { visibles, luego } = aplicarSaltos(items, saltos, ahora);
  const cuenta = [0, 0, 0, 0, 0, 0];
  for (const i of visibles) { cuenta[i.paso - 1]++; delete i.orden; delete i.escribio_ms; }
  return { ahora, pasos: PASOS, cuenta, items: visibles, luego };
}

// Paso 6. Un CRM sin las tablas de seguimientos no tiene paso 6.
export async function seguimientosGuia(env, { ahora = Date.now() } = {}) {
  let lista = [];
  try { lista = (await (await import('../api/seguimientos.js')).listaHoy(env)).items; }
  catch (e) { if (!/no such table/.test(String(e.message))) throw e; }
  const items = lista.map((s) => ({ paso: 6, tipo: 'seguimiento', clave: 'seg:' + s.slug, slug: s.slug, conversacion_id: s.conversacion_id || null, lead_id: s.lead_id || null,
    nombre: s.nombre || s.cliente || s.slug, toque: s.toque ? s.toque.titulo : null, dia: s.toque ? s.toque.dia : null, caliente: !!s.caliente, desde: null, escribio_ms: 0 }));
  return armar(items, await saltosDe(env), ahora);
}

// ---------- "No puedo ahora" ----------
const CLAVE = /^(chat|pend|ped|lead|ia|seg):[^\s]{1,100}$/;
export const claveOk = (c) => typeof c === 'string' && CLAVE.test(c);
const mal = (m, status = 400) => Object.assign(new Error(m), { status });

export async function saltar(env, { clave, motivo, nota, nombre, por, ahora = Date.now() }) {
  if (!claveOk(clave)) throw mal('falta qué paso es');
  const n = String(nota || '').replace(/\s+/g, ' ').trim().slice(0, 200) || null;
  const [zona, ...r] = clave.split(':'), id = r.join(':');
  let vuelve;
  if (motivo === 'cliente') {
    // Un chat en rojo espera al equipo, no al cliente: esconderlo así sería dejarlo sin respuesta.
    if (zona === 'chat') throw mal('Este cliente te está esperando a vos: contestale primero.', 409);
    vuelve = proximas8(ahora);
  } else if (motivo === 'tarifa') {
    if (!n) throw mal('Escribí qué tarifa falta');
    vuelve = ahora + 3 * HORA;
    // En un chat queda además anotado en "Falta cotizar", con aviso al celular a esa hora.
    if (zona === 'chat') {
      const ya = await env.DB.prepare(`SELECT id FROM waweb_pendientes WHERE jid = ? AND texto = ? AND estado = 'pendiente'`).bind(id, n).first();
      if (ya) await env.DB.prepare(`UPDATE waweb_pendientes SET vence = ?, avisado_en = NULL WHERE id = ?`).bind(vuelve, ya.id).run();
      else await env.DB.prepare(`INSERT INTO waweb_pendientes (jid, texto, vence, creado_por, creado_en) VALUES (?, ?, ?, ?, ?)`).bind(id, n, vuelve, por, ahora).run();
    }
    if (zona === 'pend') await env.DB.prepare(`UPDATE waweb_pendientes SET vence = ?, avisado_en = NULL WHERE id = ? AND estado = 'pendiente'`).bind(vuelve, Number(id)).run();
  } else if (motivo === 'ok') {
    if (!n) throw mal('Escribí qué tienen que aprobar');
    vuelve = proximas8(ahora);   // si nadie contesta, vuelve igual a la mañana siguiente
  } else if (motivo === 'sin_whatsapp') {
    if (zona !== 'lead') throw mal('Ese motivo es solo para "Por contactar"');
    vuelve = ahora + 30 * DIA;
  } else throw mal('motivo inválido');
  await env.DB.prepare(`INSERT INTO guia_saltos (clave, motivo, nombre, nota, por, creado_en, vuelve_en) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
    ON CONFLICT (clave) DO UPDATE SET motivo = ?2, nombre = ?3, nota = ?4, por = ?5, creado_en = ?6, vuelve_en = ?7, respuesta = NULL, respondio_por = NULL, respondido_en = NULL`)
    .bind(clave, motivo, String(nombre || '').trim().slice(0, 120) || null, n, por, ahora, vuelve).run();
  return { ok: true, vuelve_en: vuelve };
}

// Los OK que esperan a Goat o a Álvaro (de los últimos 3 días).
export async function pedidosDeOk(env, { ahora = Date.now() } = {}) {
  try {
    return (await env.DB.prepare(`SELECT clave, nombre, nota, por, creado_en FROM guia_saltos WHERE motivo = 'ok' AND respuesta IS NULL AND creado_en > ? ORDER BY creado_en LIMIT 20`)
      .bind(ahora - 3 * DIA).all()).results;
  } catch (e) { if (/no such table/.test(String(e.message))) return []; throw e; }
}

export async function responderOk(env, { clave, valor, por, ahora = Date.now() }) {
  if (!claveOk(clave) || !['si', 'no'].includes(valor)) throw mal('falta la respuesta');
  const r = await env.DB.prepare(`UPDATE guia_saltos SET respuesta = ?, respondio_por = ?, respondido_en = ?, vuelve_en = ? WHERE clave = ? AND motivo = 'ok' AND respuesta IS NULL`)
    .bind(valor, por, ahora, ahora, clave).run();
  if (!r.meta || !r.meta.changes) throw mal('Ya lo contestó otra persona', 409);
  return { ok: true };
}
