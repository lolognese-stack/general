import { checkInbox, json } from '../../_lib/auth.js';
import { COLS_MSJ, COLS_CHAT, DE_CHATS, DERIVADO_A, soloDerivados, chatPermitido, noDerivado } from '../../_lib/waweb.js';
// GET /api/waweb/cambios?desde=<ms>&jid=<chat abierto>
// → { cursor, chats: [...cambiados], mensajes: [...del chat abierto, cambiados], quitados?: [jid...] }
// desde=0 trae la lista entera (los 600 chats más recientes) y los últimos 60 mensajes del chat.
// El cursor vuelve 5 s para atrás a propósito: lo que se escribió justo mientras se leía no se pierde
// (el panel junta por id, así que lo repetido no molesta).
// Álvaro (rol cotizador) recibe solo los chats que le derivaron (migración 092); en "quitados" van los que
// cambiaron y ya no son suyos (le sacaron la derivación), para que su celular los borre de la lista.

export async function onRequestGet({ request, env }) {
  if (!checkInbox(request, env)) return json({ error: 'unauthorized' }, 401);
  const u = new URL(request.url);
  const desde = Math.max(0, Number(u.searchParams.get('desde')) || 0);
  const jid = u.searchParams.get('jid') || '';
  const ahora = Date.now();
  const solo = soloDerivados(request, env);
  if (jid && solo && !(await chatPermitido(request, env, jid))) return noDerivado();
  const suyo = solo ? ` AND c.asignado_a = '${DERIVADO_A}'` : '';
  const chats = desde
    ? await env.DB.prepare(`SELECT ${COLS_CHAT} FROM ${DE_CHATS} WHERE c.actualizado_en > ?${suyo} ORDER BY c.actualizado_en LIMIT 500`).bind(desde).all()
    : solo   // los de Álvaro, aunque todavía no tengan mensajes (derivado desde la ficha de un lead que nunca escribió)
      ? await env.DB.prepare(`SELECT ${COLS_CHAT} FROM ${DE_CHATS} WHERE c.asignado_a = ? ORDER BY COALESCE(c.ultimo_ts, 0) DESC LIMIT 600`).bind(DERIVADO_A).all()
      : await env.DB.prepare(`SELECT ${COLS_CHAT} FROM ${DE_CHATS} WHERE c.ultimo_ts IS NOT NULL ORDER BY c.ultimo_ts DESC LIMIT 600`).all();
  const quitados = solo && desde
    ? ((await env.DB.prepare(`SELECT jid FROM waweb_chats WHERE actualizado_en > ? AND (asignado_a IS NULL OR asignado_a <> ?) LIMIT 500`).bind(desde, DERIVADO_A).all()).results || []).map((r) => r.jid)
    : [];
  let mensajes = { results: [] };
  if (jid) {
    mensajes = desde
      ? await env.DB.prepare(`SELECT ${COLS_MSJ} FROM waweb_mensajes WHERE jid = ? AND actualizado_en > ? ORDER BY ts LIMIT 300`).bind(jid, desde).all()
      : await env.DB.prepare(`SELECT * FROM (SELECT ${COLS_MSJ} FROM waweb_mensajes WHERE jid = ? ORDER BY ts DESC LIMIT 60) ORDER BY ts`).bind(jid).all();
  }
  return json({ cursor: ahora - 5000, chats: chats.results || [], mensajes: mensajes.results || [], ...(solo ? { quitados } : {}) });
}
