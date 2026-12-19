import { checkToken, json } from '../../_lib/auth.js';
import { derivarChat, usuarioDe } from '../../_lib/waweb.js';
// POST /api/waweb/derivar { jid | lead_id, a: 'alvaro' | null }
// "Derivar a Álvaro" (pestaña WhatsApp y ficha del lead) y "Quitar derivación". Solo el equipo.
// Álvaro ve en su celular solo los chats derivados; la IA de ese chat queda en pausa mientras tanto.

export async function onRequestPost({ request, env }) {
  if (!checkToken(request, env)) return json({ error: 'unauthorized' }, 401);
  let b; try { b = await request.json(); } catch { b = {}; }
  const jid = typeof b.jid === 'string' ? b.jid : '';
  const leadId = Number(b.lead_id) || 0;
  if (!jid && !leadId) return json({ error: 'falta el chat' }, 400);
  if (b.a && b.a !== 'alvaro') return json({ error: 'solo se deriva a Álvaro' }, 400);
  try { return json(await derivarChat(env, { jid, lead_id: leadId, a: b.a || null, por: usuarioDe(request) })); }
  catch (e) { return json({ error: e.message }, e.status || 500); }
}
