// Qué se avisa al celular. Lo corre el Worker app-avisos cada minuto (POST /api/app/tick):
// - Inbox: mensajes nuevos que entraron por WhatsApp (se mira wa_mensajes desde el último id visto,
//   así no hace falta tocar el setter-worker).
// - WhatsApp por QR: no espera al reloj. Lo avisa la ingesta del puente apenas entra el mensaje
//   (avisarEntrantes), y abre ese chat en la pestaña WhatsApp. Como el número está en los dos lados,
//   el mismo mensaje llega también por Kapso: el Inbox calla lo que el QR ya avisó. Con el puente
//   apagado no entra nada por el QR y el Inbox avisa solo.
// - Propuestas: cada alerta nueva de propuesta_alertas (abrió, reservó, aceptó…).
// - Diario, una vez por día desde las 8:00 de Lima: cobros vencidos (equipo) y servicios del día
//   (resumen al equipo y a cada guía o chofer los suyos).
// - Operación: cada venta nueva y, desde las 7:00 de Lima, quién llega, quién va a Machu Picchu y qué falta (Goat y Álvaro).
import { avisar } from './push.js';
import { listaVentas, hoyLima } from './op.js';
import { formatoMonto } from './ventas.js';
import { vistaPrevia } from './waweb.js';
import { publicarAvisos } from './chat-sistema.js';

const APP = '/panel-4c1f6a?app=1';
const corto = (t, n = 110) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

async function leer(env, clave, def = null) { const r = await env.DB.prepare('SELECT valor FROM app_estado WHERE clave = ?').bind(clave).first(); return r ? r.valor : def; }
const guardar = (env, clave, valor) => env.DB.prepare(`INSERT INTO app_estado (clave, valor, actualizado_en) VALUES (?, ?, datetime('now')) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor, actualizado_en = excluded.actualizado_en`).bind(clave, String(valor)).run();
// La misma etiqueta para el mismo número venga por donde venga: un aviso reemplaza al otro.
const sufijo = (n) => String(n || '').replace(/\D/g, '').slice(-9);
const tagChat = (numero, resto) => 'chat-' + (sufijo(numero).length >= 8 ? sufijo(numero) : resto);
// Avisos de chats: los derivados a Álvaro (migración 092) le llegan a él y al equipo; el resto, solo al equipo.
export const EQUIPO = ['admin', 'cliente'];
const ESPERA_QR_MS = 20000;      // lo que se le da al puente para subir el mismo mensaje antes de avisar por Kapso
const VENTANA_QR_SEG = 300;

// Números (últimos 9 dígitos) con un mensaje entrante reciente por el WhatsApp del QR.
async function recienPorQr(env) {
  try {
    const { results } = await env.DB.prepare(`SELECT DISTINCT c.numero FROM waweb_mensajes m JOIN waweb_chats c ON c.jid = m.jid
      WHERE m.de_mi = 0 AND m.ts >= ? AND c.es_grupo = 0 AND c.numero IS NOT NULL`).bind(Math.floor(Date.now() / 1000) - VENTANA_QR_SEG).all();
    return new Set(results.map((r) => sufijo(r.numero)).filter((s) => s.length >= 8));
  } catch { return new Set(); }   // CRM sin el WhatsApp por QR (sin las tablas)
}

// Mensajes entrantes en vivo del WhatsApp por QR (los devuelve ingerir): un aviso por chat.
export async function avisosEntrantes(env, entrantes) {
  const porChat = new Map();
  for (const m of entrantes) { if (!porChat.has(m.jid)) porChat.set(m.jid, []); porChat.get(m.jid).push(m); }
  const jids = [...porChat.keys()].slice(0, 50);
  if (!jids.length) return [];
  const { results } = await env.DB.prepare(`SELECT c.jid, c.nombre, c.numero, c.asignado_a, l.nombre AS lead_nombre FROM waweb_chats c LEFT JOIN leads l ON l.id = c.lead_id
    WHERE c.jid IN (${jids.map(() => '?').join(',')})`).bind(...jids).all();
  const datos = new Map(results.map((c) => [c.jid, c]));
  return jids.map((jid) => {
    const ms = porChat.get(jid).sort((a, b) => Number(a.ts) - Number(b.ts)); const u = ms[ms.length - 1]; const c = datos.get(jid) || {};
    const quien = c.lead_nombre || c.nombre || u.autor_nombre || (c.numero ? '+' + c.numero : 'WhatsApp');
    const texto = corto(vistaPrevia(u)) || 'Mensaje nuevo';
    return { tipo: 'inbox', titulo: quien, texto: ms.length > 1 ? `${ms.length} mensajes · ${texto}` : texto, url: `${APP}#/whatsapp?c=${encodeURIComponent(jid)}`, tag: tagChat(c.numero, jid.split('@')[0].slice(-20)), ...(c.asignado_a ? {} : { roles: EQUIPO }) };
  });
}
export async function avisarEntrantes(env, entrantes, fetchImpl) {
  const avisos = await avisosEntrantes(env, entrantes);
  return avisos.length ? avisar(env, avisos, fetchImpl) : { avisos: 0 };
}

const horaLima = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Lima', hour: '2-digit', hour12: false }).format(new Date())) % 24;

export async function avisosInbox(env) {
  const crudo = await leer(env, 'ultimo_mensaje', null); const desde = Number(crudo);
  if (crudo === null || !Number.isFinite(desde)) {   // primera vez: arranca desde el último, sin historial
    const m = await env.DB.prepare('SELECT COALESCE(MAX(id), 0) AS n FROM wa_mensajes').first();
    await guardar(env, 'ultimo_mensaje', m.n); return [];
  }
  const { results: todos } = await env.DB.prepare(`SELECT m.id, m.conversacion_id, m.tipo, m.texto, m.creado_en, c.alias, c.nombre_perfil, c.wa_id, c.espera_persona, l.nombre AS lead_nombre
    FROM wa_mensajes m JOIN wa_conversaciones c ON c.id = m.conversacion_id LEFT JOIN leads l ON l.id = c.lead_id
    WHERE m.id > ? AND m.direccion = 'in' ORDER BY m.id LIMIT 200`).bind(desde).all();
  // Los de los últimos segundos esperan a la próxima vuelta: así el puente del QR llega a subirlos y no se avisa dos veces.
  const corte = new Date(Date.now() - ESPERA_QR_MS).toISOString();
  const joven = todos.find((m) => String(m.creado_en || '') > corte);
  const results = joven ? todos.filter((m) => m.id < joven.id) : todos;
  const max = joven
    ? await env.DB.prepare('SELECT COALESCE(MAX(id), 0) AS n FROM wa_mensajes WHERE id > ? AND id < ?').bind(desde, joven.id).first()
    : await env.DB.prepare('SELECT COALESCE(MAX(id), 0) AS n FROM wa_mensajes WHERE id > ?').bind(desde).first();
  if (max.n > desde) await guardar(env, 'ultimo_mensaje', max.n);
  const yaPorQr = results.length ? await recienPorQr(env) : new Set();
  const porConv = new Map();
  for (const m of results) {
    if (yaPorQr.has(sufijo(m.wa_id))) continue;   // ya lo avisó el WhatsApp del QR
    if (!porConv.has(m.conversacion_id)) porConv.set(m.conversacion_id, []); porConv.get(m.conversacion_id).push(m);
  }
  return [...porConv.values()].map((ms) => {
    const u = ms[ms.length - 1];
    const quien = u.lead_nombre || u.alias || u.nombre_perfil || '+' + u.wa_id;
    const texto = u.texto ? corto(u.texto) : ({ image: '📷 Foto', audio: '🎤 Audio', video: '🎬 Video', document: '📎 Archivo', sticker: 'Sticker', location: '📍 Ubicación' }[u.tipo] || 'Mensaje nuevo');
    return { tipo: 'inbox', titulo: `${u.espera_persona ? '🙋 ' : ''}${quien}`, texto: ms.length > 1 ? `${ms.length} mensajes · ${texto}` : texto, url: `${APP}#/inbox?c=${u.conversacion_id}`, tag: tagChat(u.wa_id, u.conversacion_id), roles: EQUIPO };   // Álvaro: solo lo derivado, por el QR
  });
}

const TITULO_ALERTA = { apertura: 'Abrió la propuesta', reabrio: 'Volvió a abrir la propuesta', reserva: 'Reservó desde la propuesta', aceptada: 'Aceptó la propuesta', cta: 'Tocó un botón de la propuesta', pdf: 'Bajó el PDF de la propuesta', seguimientos: 'Seguimientos de hoy' };
export async function avisosPropuestas(env) {
  const crudo = await leer(env, 'ultima_alerta', null); const desde = Number(crudo);
  if (crudo === null || !Number.isFinite(desde)) { const m = await env.DB.prepare('SELECT COALESCE(MAX(id), 0) AS n FROM propuesta_alertas').first(); await guardar(env, 'ultima_alerta', m.n); return []; }
  const { results } = await env.DB.prepare('SELECT id, slug, tipo, texto FROM propuesta_alertas WHERE id > ? ORDER BY id LIMIT 100').bind(desde).all();
  if (results.length) await guardar(env, 'ultima_alerta', results[results.length - 1].id);
  return results.map((a) => ({
    tipo: 'propuesta', titulo: TITULO_ALERTA[a.tipo] || 'Propuestas', texto: corto(a.texto, 180),
    url: `${APP}#/propuestas`, tag: `prop-${a.slug}-${a.tipo}`,
  }));
}

export async function avisosDiario(env, { forzar = false } = {}) {
  const hoy = hoyLima();
  if (!forzar && (horaLima() < 8 || (await leer(env, 'ultimo_diario')) === hoy)) return [];
  await guardar(env, 'ultimo_diario', hoy);
  const avisos = [];
  // Cobros vencidos: solo el equipo de ventas.
  const ventas = await listaVentas(env, { filtro: 'proximas' });
  const vencidos = ventas.filter((v) => v.plata && v.plata.vencido > 0);
  if (vencidos.length) {
    const total = vencidos.reduce((a, v) => a + v.plata.vencido, 0);
    avisos.push({ tipo: 'cobros', titulo: `${vencidos.length} cobro${vencidos.length === 1 ? '' : 's'} vencido${vencidos.length === 1 ? '' : 's'} · ${formatoMonto(total)}`, texto: vencidos.slice(0, 4).map((v) => `${v.nombre} ${formatoMonto(v.plata.vencido)}`).join(' · '), url: `${APP}#/op/ventas`, tag: 'cobros-' + hoy });
  }
  // Servicios del día: se sacó el 16/12/2026 junto con lo de operar en destino.
  return avisos;
}

// "Falta cotizar" de la pestaña WhatsApp (migración 096): un aviso cuando vence la hora que se le puso.
// Los de chats derivados a Álvaro le llegan también a él; el resto, solo al equipo.
export async function avisosPendientes(env, ahora = Date.now()) {
  const { results } = await env.DB.prepare(`SELECT p.id, p.jid, p.texto, c.nombre, c.numero, c.asignado_a, l.nombre AS lead_nombre
    FROM waweb_pendientes p LEFT JOIN waweb_chats c ON c.jid = p.jid LEFT JOIN leads l ON l.id = c.lead_id
    WHERE p.estado = 'pendiente' AND p.vence IS NOT NULL AND p.vence <= ? AND p.avisado_en IS NULL ORDER BY p.vence LIMIT 50`).bind(ahora).all();
  if (!results.length) return [];
  await env.DB.prepare(`UPDATE waweb_pendientes SET avisado_en = ? WHERE id IN (${results.map(() => '?').join(',')})`).bind(ahora, ...results.map((p) => p.id)).run();
  return results.map((p) => ({
    tipo: 'inbox', titulo: `Falta cotizarle a ${p.lead_nombre || p.nombre || (p.numero ? '+' + p.numero : 'un chat')}`, texto: corto(p.texto, 180),
    url: `${APP}#/whatsapp?c=${encodeURIComponent(p.jid)}`, tag: 'pend-' + p.id, ...(p.asignado_a ? {} : { roles: EQUIPO }),
  }));
}

export async function revisar(env, { forzarDiario = false, fetchImpl } = {}) {
  // Chat del equipo: los avisos que publica "Sistema" en los canales. Va primero y aparte: si falla, lo del celular sigue.
  let chat = null;
  try { chat = await publicarAvisos(env, { forzarDiario }); if (chat.publicados) await (await import('./chat-vivo.js')).repartir(env, fetchImpl); } catch (e) { chat = { fallas: [String((e && e.message) || e)] }; }
  // Primer seguimiento de la cotización, a las 23 h (sin la migración 081 no hace nada).
  try { await (await import('./fup-propuesta.js')).correrFup(env); } catch (e) { if (!/no such table/.test(String(e.message))) console.log('fup propuesta:', e.message); }
  // Chats de WhatsApp que esperan a una persona: repaso cada 5 min y aviso a los 30 min, solo en horario (sin la migración 089 no hace nada).
  let espera = [];
  try {
    const w = await import('./wa-espera.js');
    const ult = Number(await leer(env, 'ultimo_repaso_espera', 0)) || 0;
    if (Date.now() - ult >= 5 * 60000) { await guardar(env, 'ultimo_repaso_espera', Date.now()); await w.repasoEspera(env); }
    espera = await w.avisosEspera(env);
  } catch (e) { if (!/no such (table|column)/.test(String(e.message))) console.log('espera persona:', e.message); }
  // Propuestas armadas por la IA que esperan aprobación: un aviso a las 9 (lunes a sábado). Sin la migración 090 no hace nada.
  let ia9 = [];
  try { ia9 = await (await import('./ia-armado.js')).avisoNueve(env, { leer, guardar }); } catch (e) { if (!/no such (table|column)/.test(String(e.message))) console.log('aviso ia 9:', e.message); }
  let pend = [];
  try { pend = await avisosPendientes(env); } catch (e) { if (!/no such table/.test(String(e.message))) console.log('falta cotizar:', e.message); }
  // Operación (migración 107): venta nueva al momento y el resumen de la mañana desde las 7, una vez por día.
  let oper = [];
  try {
    const o = await import('./operacion.js');
    oper = await o.avisosVentaNueva(env);
    const hoy = hoyLima();
    if (forzarDiario || (horaLima() >= 7 && (await leer(env, 'ultima_manana_op')) !== hoy)) { const m = await o.avisoManana(env); await guardar(env, 'ultima_manana_op', hoy); oper.push(...m); }
  } catch (e) { if (!/no such (table|column)/.test(String(e.message))) console.log('operación:', e.message); }
  const avisos = [...(await avisosInbox(env)), ...(await avisosPropuestas(env)), ...(await avisosDiario(env, { forzar: forzarDiario })), ...espera, ...ia9, ...pend, ...oper];
  if (!avisos.length) return { avisos: 0, chat };
  return { ...(await avisar(env, avisos, fetchImpl)), chat };
}
