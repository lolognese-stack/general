// Un documento del viaje (ticket, entrada, voucher) para el cliente, con el token de su link.
import { archivoCliente } from '../_lib/op-viaje.js';

export async function onRequestGet({ request, env }) {
  const u = new URL(request.url);
  return archivoCliente(env, u.searchParams.get('t') || '', Number(u.searchParams.get('a')));
}
