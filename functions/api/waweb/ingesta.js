import { json } from '../../_lib/auth.js';
import { esElPuente } from '../../_lib/puente.js';
import { ingerir } from '../../_lib/waweb.js';
// POST /api/waweb/ingesta (x-puente-secret): el puente manda en lotes lo que pasa en el WhatsApp
// vinculado por QR: { chats, mensajes, cambios, chats_borrados, estado }. Ver _lib/waweb.js.

export async function onRequestPost({ request, env }) {
  if (!esElPuente(request, env)) return json({ error: 'unauthorized' }, 401);
  let b;
  try { b = await request.json(); } catch { return json({ error: 'body no es json' }, 400); }
  try { return json(await ingerir(env, b || {})); }
  catch (e) { return json({ error: e.message }, 500); }
}
