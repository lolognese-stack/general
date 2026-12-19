import { checkInbox, json } from '../../_lib/auth.js';
import { usuarioDe, chatPermitido, noDerivado } from '../../_lib/waweb.js';
// POST /api/waweb/atendido { jid } → botón "Ya no hace falta que responda una persona": el chat deja de estar en rojo
// hasta que el cliente vuelva a escribir (wa-espera.js).

export async function onRequestPost({ request, env }) {
  if (!checkInbox(request, env)) return json({ error: 'unauthorized' }, 401);
  let b; try { b = await request.json(); } catch { b = {}; }
  const jid = typeof b.jid === 'string' ? b.jid : '';
  if (!jid) return json({ error: 'falta jid' }, 400);
  if (!(await chatPermitido(request, env, jid))) return noDerivado();
  const ahora = Date.now();
  const r = await env.DB.prepare(`UPDATE waweb_chats SET atendido_ts = ?, espera_desde = NULL, necesita = NULL, actualizado_en = ? WHERE jid = ?`)
    .bind(Math.floor(ahora / 1000), ahora, jid).run();
  if (!r.meta || !r.meta.changes) return json({ error: 'no existe el chat' }, 404);
  console.log('atendido sin respuesta:', jid, usuarioDe(request) || '');
  return json({ ok: true });
}
