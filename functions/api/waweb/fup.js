import { checkInbox, json } from '../../_lib/auth.js';
import { usuarioDe, chatPermitido, noDerivado } from '../../_lib/waweb.js';
import { cancelarFup } from '../../_lib/fup-propuesta.js';
// GET  /api/waweb/fup?jid=   el seguimiento automático programado en ese chat, o null
// POST /api/waweb/fup { jid }  no mandarlo

export async function onRequestGet({ request, env }) {
  if (!checkInbox(request, env)) return json({ error: 'unauthorized' }, 401);
  const jid = new URL(request.url).searchParams.get('jid') || '';
  if (!jid) return json({ error: 'falta jid' }, 400);
  if (!(await chatPermitido(request, env, jid))) return noDerivado();
  const fup = await env.DB.prepare(`SELECT slug, vence FROM propuesta_fup WHERE jid = ? AND estado = 'pendiente' ORDER BY vence LIMIT 1`).bind(jid).first().catch(() => null);
  return json({ fup: fup || null });
}

export async function onRequestPost({ request, env }) {
  if (!checkInbox(request, env)) return json({ error: 'unauthorized' }, 401);
  let b; try { b = await request.json(); } catch { b = {}; }
  if (typeof b.jid !== 'string' || !b.jid) return json({ error: 'falta jid' }, 400);
  if (!(await chatPermitido(request, env, b.jid))) return noDerivado();
  return json({ ok: true, frenados: await cancelarFup(env, { jid: b.jid }, usuarioDe(request) || 'el equipo') });
}
