import { json } from '../_lib/auth.js';
import { traer, miPago, personaDeClave } from '../_lib/op-finanzas.js';

// Lo que lleva ganado en el mes la persona dueña de la clave (Finanzas › Gastos › Equipo). La clave sirve solo para esto:
// ninguna otra función la acepta, y acá nunca sale el detalle por venta ni la ganancia del dueño.
export async function onRequestGet({ request, env }) {
  const persona = await personaDeClave(env, request.headers.get('x-crm-token'));
  if (!persona) return json({ error: 'Este link ya no sirve. Pide uno nuevo.' }, 401);
  return json(miPago(await traer(env), persona));
}
