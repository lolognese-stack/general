// Acciones del cliente desde su link (sin login, con el token del link): confirmar datos,
// pedir una corrección y dejar la reseña. CORS abierto: la página puede venir del dominio de propuestas.
import { accionCliente } from '../_lib/op-viaje.js';

export const onRequestPost = ({ request, env }) => accionCliente(request, env);
export const onRequestOptions = ({ request, env }) => accionCliente(request, env);
