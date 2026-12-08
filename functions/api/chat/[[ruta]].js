// API del chat interno del equipo (sección "Equipo"). Detrás del token del CRM; entran los cuatro roles.
//   GET    inicio                         quién soy, personas, canales con no leídos, rev
//   GET    sync?rev=N                     lo que cambió desde la rev N (sin cambios: solo { rev })
//   GET    mensajes?canal=ID[&antes=ID]   50 mensajes del canal, del más viejo al más nuevo
//   GET    hilo?id=ID                     un mensaje y sus respuestas
//   POST   mensajes { canal_id, hilo_id?, texto }
//   PATCH  mensajes/:id { texto }         DELETE mensajes/:id        (solo los propios)
//   POST   leer { canal_id, hasta }       POST directos { persona_id }
//   GET|POST personas · PATCH personas/:id   (solo admin y equipo)
//   GET    objeto?tipo=pedido|lead|venta&id=   la conversación de ese objeto (para su ficha)   POST objeto { tipo, id, texto }
//   POST   aprobaciones { cotizacion_id, a_id, nota, urgente }        "Pedir aprobación a…" (solo el equipo)
//   POST   aprobaciones/:id/aprobar { huella, nota } | /pedir-cambios { huella, texto }
//   GET    metoca                         POST menciones/:id/listo
//   POST   mensajes { …, archivos: [{ nombre, mime, datos(base64), ancho, alto }] }      GET archivos/:id (el archivo en sí)
//   POST   mensajes/:id/tarea { para_id, vence, titulo }      POST tareas/:id/cerrar
//   POST   pase                           pase de un solo uso para abrir la conexión en vivo (WebSocket a la Sala)
// Apagado si falta el secret CHAT_ACTIVO = 1 o las tablas (migración 075): inicio responde { activo: false }.
import { rolDeOperacion, json } from '../../_lib/auth.js';
import { chatActivo, personaDe, inicio, sync, mensajes, hilo, enviar, editar, borrar, leer, directo, listarPersonas, guardarPersona } from '../../_lib/chat.js';
import { verObjeto, escribirEnObjeto, pedirAprobacion, resolverAprobacion, meToca, mencionLista } from '../../_lib/chat-objetos.js';
import { bajarArchivo, crearTareaDeMensaje, cerrarTareaChat } from '../../_lib/chat-extras.js';
import { paseNuevo, repartir } from '../../_lib/chat-vivo.js';

const leerJson = async (request) => { try { return (await request.json()) || {}; } catch { return {}; } };
const entero = (v) => (/^\d+$/.test(String(v ?? '')) ? Number(v) : NaN);

// Todo lo que cambia algo en el chat termina avisándole a la Sala, para que las pantallas abiertas se enteren ya.
export async function onRequest(context) {
  const r = await atender(context);
  const m = context.request.method;
  if (m !== 'GET' && r.status < 400 && !/\/(leer|pase)$/.test(new URL(context.request.url).pathname)) {
    const aviso = repartir(context.env);
    if (context.waitUntil) context.waitUntil(aviso); else await aviso;
  }
  return r;
}

async function atender(context) {
  const { request, env, params } = context;
  const partes = [].concat(params.ruta || []);
  const ruta = partes.join('/');
  const m = request.method;
  const url = new URL(request.url);
  const rol = rolDeOperacion(request, env);
  if (!rol) return json({ error: 'unauthorized' }, 401);
  if (!chatActivo(env)) return ruta === 'inicio' && m === 'GET' ? json({ activo: false }) : json({ error: 'El chat no está activado en este CRM' }, 404);
  const esperar = context.waitUntil ? (p) => context.waitUntil(p) : null;

  try {
    if (ruta === 'inicio' && m === 'GET') return await inicio(env, request, rol);
    if (ruta === 'sync' && m === 'GET') return await sync(env, request, rol, entero(url.searchParams.get('rev')));
    if (partes[0] === 'personas') {
      if (!partes[1] && m === 'GET') return await listarPersonas(env, rol);
      if (!partes[1] && m === 'POST') return await guardarPersona(env, rol, null, await leerJson(request));
      if (partes[1] && m === 'PATCH') return await guardarPersona(env, rol, entero(partes[1]), await leerJson(request));
    }

    const persona = await personaDe(env, request, rol);
    if (!persona) return json({ error: 'Elegí quién sos', elegir: true }, 403);

    if (ruta === 'pase' && m === 'POST') return await paseNuevo(env, rol, persona);
    if (ruta === 'mensajes' && m === 'GET') return await mensajes(env, rol, persona, { canal: entero(url.searchParams.get('canal')), antes: entero(url.searchParams.get('antes')) });
    if (ruta === 'hilo' && m === 'GET') return await hilo(env, rol, persona, entero(url.searchParams.get('id')));
    if (ruta === 'mensajes' && m === 'POST') return await enviar(env, rol, persona, await leerJson(request), esperar);
    if (partes[0] === 'mensajes' && partes[1] && partes[2] === 'tarea' && m === 'POST') return await crearTareaDeMensaje(env, rol, persona, entero(partes[1]), await leerJson(request), esperar);
    if (partes[0] === 'tareas' && partes[1] && partes[2] === 'cerrar' && m === 'POST') return await cerrarTareaChat(env, rol, persona, entero(partes[1]));
    if (partes[0] === 'archivos' && partes[1] && m === 'GET') return await bajarArchivo(env, rol, persona, entero(partes[1]));
    if (partes[0] === 'mensajes' && partes[1] && m === 'PATCH') return await editar(env, rol, persona, entero(partes[1]), await leerJson(request), esperar);
    if (partes[0] === 'mensajes' && partes[1] && m === 'DELETE') return await borrar(env, rol, persona, entero(partes[1]));
    if (ruta === 'leer' && m === 'POST') return await leer(env, rol, persona, await leerJson(request));
    if (ruta === 'directos' && m === 'POST') return await directo(env, rol, persona, await leerJson(request));
    const origen = url.origin;
    if (ruta === 'objeto' && m === 'GET') return await verObjeto(env, rol, persona, url.searchParams.get('tipo') || '', url.searchParams.get('id') || '');
    if (ruta === 'objeto' && m === 'POST') return await escribirEnObjeto(env, rol, persona, await leerJson(request), esperar);
    if (ruta === 'aprobaciones' && m === 'POST') return await pedirAprobacion(env, rol, persona, await leerJson(request), { origen, esperar });
    if (partes[0] === 'aprobaciones' && partes[1] && (partes[2] === 'aprobar' || partes[2] === 'pedir-cambios') && m === 'POST') return await resolverAprobacion(env, rol, persona, entero(partes[1]), partes[2], await leerJson(request), { origen, esperar });
    if (ruta === 'metoca' && m === 'GET') return await meToca(env, rol, persona);
    if (partes[0] === 'menciones' && partes[1] && partes[2] === 'listo' && m === 'POST') return await mencionLista(env, persona, entero(partes[1]));
    return json({ error: 'Ruta desconocida' }, 404);
  } catch (e) {
    const txt = String((e && e.message) || e);
    if (/no such table/i.test(txt)) return ruta === 'inicio' ? json({ activo: false }) : json({ error: 'Falta aplicar la migración del chat' }, 503);
    return json({ error: txt }, 500);
  }
}
