import { checkInbox, json } from '../../_lib/auth.js';
import { chatDeNumero } from '../../_lib/waweb.js';
// POST /api/waweb/chat { numero } → { chat, nuevo }
// El chat de WhatsApp de un número (botón "Abrir WhatsApp" de un lead). Si el número nunca
// escribió, crea el chat vacío para poder escribirle; no manda nada.

export async function onRequestPost({ request, env }) {
  if (!checkInbox(request, env)) return json({ error: 'unauthorized' }, 401);
  let b; try { b = await request.json(); } catch { b = {}; }
  try { return json(await chatDeNumero(env, b.numero)); }
  catch (e) { return json({ error: e.message, sin_whatsapp: !!e.sin_whatsapp }, e.status || 502); }
}
