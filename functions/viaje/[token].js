// /viaje/<token>: el link del cliente para ventas que no salieron de una propuesta publicada
// (las que sí, siguen usando la URL de la propuesta, que cambia sola de etapa).
import { ventaPorToken, servirViaje } from '../_lib/op-viaje.js';

export async function onRequestGet({ env, params, request }) {
  const v = await ventaPorToken(env, String(params.token || ''));
  return servirViaje(env, v, { crm: new URL(request.url).origin });
}
