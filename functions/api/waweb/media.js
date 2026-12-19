import { checkInbox, json } from '../../_lib/auth.js';
import { alPuente, chatPermitido, noDerivado } from '../../_lib/waweb.js';
// GET /api/waweb/media?jid=&id= → foto, audio, video o documento del mensaje, bajado por el puente.
// El panel lo pide con fetch (lleva el token) y lo muestra como blob.

export async function onRequestGet({ request, env }) {
  if (!checkInbox(request, env)) return json({ error: 'unauthorized' }, 401);
  const u = new URL(request.url);
  const jid = u.searchParams.get('jid') || '', id = u.searchParams.get('id') || '';
  if (!(await chatPermitido(request, env, jid))) return noDerivado();
  const m = await env.DB.prepare(`SELECT media_mime FROM waweb_mensajes WHERE jid = ? AND id = ?`).bind(jid, id).first();
  if (!m || !m.media_mime) return json({ error: 'ese mensaje no tiene archivo' }, 404);
  try {
    const r = await alPuente(env, `/wa/media?jid=${encodeURIComponent(jid)}&id=${encodeURIComponent(id)}`, { timeout: 60000 });
    if (!r.ok) return json({ error: (await r.json().catch(() => ({}))).error || 'no se pudo bajar' }, r.status === 404 ? 404 : 502);
    return new Response(r.body, { headers: { 'content-type': r.headers.get('content-type') || m.media_mime, 'cache-control': 'private, max-age=86400' } });
  } catch (e) { return json({ error: e.message }, e.status || 502); }
}
