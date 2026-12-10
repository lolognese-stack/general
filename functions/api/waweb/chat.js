import { checkInbox, checkToken, json } from '../../_lib/auth.js';
import { chatDeNumero, crearLeadDeChat } from '../../_lib/waweb.js';
// POST /api/waweb/chat { numero } → { chat, nuevo }
// El chat de WhatsApp de un número (botón "Abrir WhatsApp" de un lead). Si el número nunca
// escribió, crea el chat vacío para poder escribirle; no manda nada.
// POST /api/waweb/chat { numero, nombre, crear_lead: true } → "+ Contacto" de la pestaña WhatsApp: además
// le pone el nombre y crea su lead (solo el equipo; si ya hay un lead con ese número, lo une). Devuelve también { lead }.

export async function onRequestPost({ request, env }) {
  if (!checkInbox(request, env)) return json({ error: 'unauthorized' }, 401);
  let b; try { b = await request.json(); } catch { b = {}; }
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
