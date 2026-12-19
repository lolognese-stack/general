import { checkInbox, checkToken, json } from '../../_lib/auth.js';
import { chatDeNumero, crearLeadDeChat, soloDerivados, DERIVADO_A, noDerivado } from '../../_lib/waweb.js';
// POST /api/waweb/chat { numero } → { chat, nuevo }
// El chat de WhatsApp de un número (botón "Abrir WhatsApp" de un lead). Si el número nunca
// escribió, crea el chat vacío para poder escribirle; no manda nada.
// POST /api/waweb/chat { numero, nombre, crear_lead: true } → "+ Contacto" de la pestaña WhatsApp: además
// le pone el nombre y crea su lead (solo el equipo; si ya hay un lead con ese número, lo une). Devuelve también { lead }.

export async function onRequestPost({ request, env }) {
  if (!checkInbox(request, env)) return json({ error: 'unauthorized' }, 401);
  let b; try { b = await request.json(); } catch { b = {}; }
  // Álvaro abre solo chats que ya le derivaron (no crea chats nuevos).
  if (soloDerivados(request, env)) {
    const d = String(b.numero || '').replace(/\D/g, '');
    const ya = d.length >= 8 ? await env.DB.prepare(`SELECT jid FROM waweb_chats WHERE es_grupo = 0 AND asignado_a = ? AND substr(numero, -9) = ? LIMIT 1`).bind(DERIVADO_A, d.slice(-9)).first() : null;
    if (!ya) return noDerivado();
  }
  try {
    const r = await chatDeNumero(env, b.numero, b.nombre);
    if (b.crear_lead && r.chat && checkToken(request, env)) {
      r.lead = await crearLeadDeChat(env, r.chat.jid, b.nombre);
      r.chat.lead_id = r.lead.lead_id;
    }
    return json(r);
  }
  catch (e) { return json({ error: e.message, sin_whatsapp: !!e.sin_whatsapp }, e.status || 502); }
}
