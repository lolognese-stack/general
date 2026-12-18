// POST /api/formulario-pasajeros: el cliente envía los datos de los viajeros desde /f/<token>/ (público, sin token del CRM).
// Lo valida todo de nuevo el servidor; no se loguea el body ni se devuelve ningún dato de los pasajeros.
import { recibir } from '../_lib/formulario-pasajeros.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export async function onRequestPost({ request, env, waitUntil }) {
  const crudo = await request.text();
  if (crudo.length > 20000) return json({ error: 'Solicitud demasiado grande' }, 413);
  let b;
  try { b = JSON.parse(crudo); } catch { return json({ error: 'Solicitud inválida' }, 400); }
  if (!b || typeof b !== 'object') return json({ error: 'Solicitud inválida' }, 400);
  return recibir(env, b, waitUntil);
}
