// Formularios de pasajeros cruzados con leads (panel: Operación › Pipeline de ventas, columna "Formulario completado").
//   GET    /api/formularios                 lista para la columna (un ítem por lead, sin los que ya pagaron la seña)
//   POST   /api/formularios                 { lead_id, personas, viaje_inicio, nota, manual } → crea el link (o lo reusa)
//   GET    /api/formularios/:id             detalle con los datos descifrados (:id = número, o "p:<slug>" de una propuesta)
//   POST   /api/formularios/:id/completar   lo marca completo a mano (mandó el pasaporte por WhatsApp)
//   DELETE /api/formularios/:id             borra el formulario y lo que haya mandado el cliente
import { rolDe, json } from '../../_lib/auth.js';
import { listar, crear, detalle, completarAMano, borrar } from '../../_lib/formulario-pasajeros.js';

export async function onRequest({ request, env, params }) {
  if (!rolDe(request, env)) return json({ error: 'unauthorized' }, 401);
  const partes = [].concat(params.ruta || []).map((x) => decodeURIComponent(x));
  const [id, sub] = partes;
  const metodo = request.method;
  const por = decodeURIComponent(request.headers.get('x-crm-usuario') || '') || null;
  try {
    if (!id && metodo === 'GET') return json(await listar(env));
    if (!id && metodo === 'POST') return crear(env, await request.json().catch(() => ({})), por);
    if (id && !sub && metodo === 'GET') return detalle(env, id);
    if (id && sub === 'completar' && metodo === 'POST' && /^\d+$/.test(id)) return completarAMano(env, id);
    if (id && !sub && metodo === 'DELETE' && /^\d+$/.test(id)) return borrar(env, id);
    return json({ error: 'Ruta desconocida' }, 404);
  } catch (e) {
    return json({ error: 'No se pudo: ' + (e && e.message ? e.message : e) }, 500);
  }
}
