import { rolDe, json } from '../../_lib/auth.js';
import { usuarioDe } from '../../_lib/waweb.js';
import { listaTareas, marcarTarea } from '../../_lib/tareas.js';
// Pestaña "Tareas" del Inbox (tareas-4c1f6a.js, migración 111). Solo el equipo.
//   GET  /api/waweb/tareas                          el último resumen y las tareas
//   POST /api/waweb/tareas { clave, hecha: true|false }

export async function onRequestGet({ request, env }) {
  if (!rolDe(request, env)) return json({ error: 'unauthorized' }, 401);
  return json(await listaTareas(env));
}

export async function onRequestPost({ request, env }) {
  if (!rolDe(request, env)) return json({ error: 'unauthorized' }, 401);
  let b; try { b = await request.json(); } catch { b = {}; }
  try { return json(await marcarTarea(env, { clave: b.clave, hecha: b.hecha === true, por: usuarioDe(request) })); }
  catch (e) { if (e.status) return json({ error: e.message }, e.status); throw e; }
}
