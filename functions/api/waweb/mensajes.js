import { checkInbox, json } from '../../_lib/auth.js';
import { COLS_MSJ, chatPermitido, noDerivado } from '../../_lib/waweb.js';
// GET /api/waweb/mensajes?jid=&antes=<ts segundos> → 60 mensajes anteriores (para subir en el chat).

export async function onRequestGet({ request, env }) {
  if (!checkInbox(request, env)) return json({ error: 'unauthorized' }, 401);
  const u = new URL(request.url);
  const jid = u.searchParams.get('jid') || '';
  const antes = Number(u.searchParams.get('antes')) || 0;
  if (!jid || !antes) return json({ error: 'falta jid o antes' }, 400);
  if (!(await chatPermitido(request, env, jid))) return noDerivado();
  const r = await env.DB.prepare(`SELECT * FROM (SELECT ${COLS_MSJ} FROM waweb_mensajes WHERE jid = ? AND ts < ? ORDER BY ts DESC LIMIT 60) ORDER BY ts`).bind(jid, antes).all();
  return json({ mensajes: r.results || [], hay_mas: (r.results || []).length === 60 });
}
