import { checkInbox, json } from '../../_lib/auth.js';
import { alPuenteJson, chatPermitido, noDerivado } from '../../_lib/waweb.js';
// POST /api/waweb/leer { jid } → marca el chat como leído en el CRM y en WhatsApp (tildes azules).

export async function onRequestPost({ request, env }) {
  if (!checkInbox(request, env)) return json({ error: 'unauthorized' }, 401);
  let b; try { b = await request.json(); } catch { b = {}; }
  const jid = typeof b.jid === 'string' ? b.jid : '';
  if (!jid) return json({ error: 'falta jid' }, 400);
  if (!(await chatPermitido(request, env, jid))) return noDerivado();
  const c = await env.DB.prepare(`SELECT no_leidos FROM waweb_chats WHERE jid = ?`).bind(jid).first();
  if (!c) return json({ error: 'no existe el chat' }, 404);
  await env.DB.prepare(`UPDATE waweb_chats SET no_leidos = 0, actualizado_en = ? WHERE jid = ?`).bind(Date.now(), jid).run();
  if (c.no_leidos > 0) {
    const ids = (await env.DB.prepare(`SELECT id, autor_jid FROM waweb_mensajes WHERE jid = ? AND de_mi = 0 ORDER BY ts DESC LIMIT ?`).bind(jid, Math.min(50, c.no_leidos)).all()).results || [];
    try { await alPuenteJson(env, '/wa/leer', { method: 'POST', timeout: 8000, body: JSON.stringify({ jid, mensajes: ids }) }); }
    catch (e) { return json({ ok: true, aviso: 'leído en el CRM; en WhatsApp no: ' + e.message }); }
  }
  return json({ ok: true });
}
