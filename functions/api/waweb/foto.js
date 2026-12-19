import { checkInbox, json } from '../../_lib/auth.js';
import { alPuente, chatPermitido, noDerivado } from '../../_lib/waweb.js';
// GET /api/waweb/foto?jid= → foto de perfil del contacto o del grupo (204 si no tiene).

export async function onRequestGet({ request, env }) {
  if (!checkInbox(request, env)) return json({ error: 'unauthorized' }, 401);
  const jid = new URL(request.url).searchParams.get('jid') || '';
  if (!jid) return json({ error: 'falta jid' }, 400);
  if (!(await chatPermitido(request, env, jid))) return noDerivado();
  try {
    const r = await alPuente(env, `/wa/foto?jid=${encodeURIComponent(jid)}`, { timeout: 15000 });
    if (r.status === 204 || !r.ok) return new Response(null, { status: 204, headers: { 'cache-control': 'private, max-age=3600' } });
    return new Response(r.body, { headers: { 'content-type': r.headers.get('content-type') || 'image/jpeg', 'cache-control': 'private, max-age=86400' } });
  } catch (e) { return new Response(null, { status: 204 }); }
}
