import { checkInbox, json } from '../../_lib/auth.js';
import { vincularLeads } from '../../_lib/waweb.js';
// POST /api/waweb/lead { jid } → vuelve a buscar el lead del CRM con el número de este chat.

export async function onRequestPost({ request, env }) {
  if (!checkInbox(request, env)) return json({ error: 'unauthorized' }, 401);
  let b; try { b = await request.json(); } catch { b = {}; }
  if (typeof b.jid !== 'string') return json({ error: 'falta jid' }, 400);
  const id = await vincularLeads(env, b.jid);
  return json({ lead_id: id || null });
}
