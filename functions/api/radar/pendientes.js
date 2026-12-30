// /api/radar/pendientes — reportes de Instagram que la extensión Radar tiene que hacer sola.
//
// GET                                        → los que faltan (los muestra el ícono de la extensión)
// POST { accion: 'tomar' }                   → reserva uno: { pendiente: { manychat_id, lead_id } | null }
// POST { accion: 'fallo', manychat_id, error } → anota por qué no salió (se reintenta solo)
// POST { accion: 'reintentar' }              → vuelve a poner en la lista los que fallaron
//
// Cuando el reporte sale bien no hace falta avisar: /api/radar/reporte lo marca hecho.

import { rolDe, json } from '../../_lib/auth.js';
import { tomarPendiente, anotarFallo, reintentarTodos, resumenPendientes } from '../../_lib/radar-pendientes.js';

export async function onRequestGet({ request, env }) {
  if (!rolDe(request, env)) return json({ error: 'unauthorized' }, 401);
  return json(await resumenPendientes(env.DB));
}

export async function onRequestPost({ request, env }) {
  if (!rolDe(request, env)) return json({ error: 'unauthorized' }, 401);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'body invalido' }, 400); }
  if (body.accion === 'tomar') return json({ pendiente: await tomarPendiente(env.DB) });
  if (body.accion === 'reintentar') { await reintentarTodos(env.DB); return json({ ok: true }); }
  if (body.accion === 'fallo') {
    if (!/^\d{1,20}$/.test(String(body.manychat_id || ''))) return json({ error: 'manychat_id invalido' }, 400);
    await anotarFallo(env.DB, String(body.manychat_id), body.error);
    return json({ ok: true });
  }
  return json({ error: 'accion invalida' }, 400);
}
