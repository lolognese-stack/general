// GET /api/propuesta-pasajeros?slug=  (con token del CRM: equipo y Álvaro)
// Los datos de pasajeros (Machu Picchu / tren) que el cliente completó en su propuesta, ya descifrados, para verlos en el CRM
// y copiarlos al emitir las entradas. Sin envío todavía: { envio: null, pasajeros: [] }.
import { rolDeCotizaciones, json } from '../_lib/auth.js';
import { SLUG } from '../_lib/propuestas.js';
import { listarPasajeros, purgarPasajerosMP, PROCEDENCIAS, TARIFAS, DOCUMENTOS, SEXOS } from '../_lib/propuesta-pasajeros.js';

export async function onRequestGet({ request, env, waitUntil }) {
  if (!rolDeCotizaciones(request, env)) return json({ error: 'unauthorized' }, 401);
  const slug = new URL(request.url).searchParams.get('slug') || '';
  if (!SLUG.test(slug)) return json({ error: 'Propuesta inválida' }, 400);
  const purga = purgarPasajerosMP(env);
  if (waitUntil) waitUntil(purga); else await purga;
  const { envio, pasajeros } = await listarPasajeros(env, slug);
  const nombre = (lista, id) => (lista.find((x) => x.id === id) || {}).nombre || id;
  return json({
    envio,
    pasajeros: pasajeros.map((p) => ({
      orden: p.orden, procedencia: nombre(PROCEDENCIAS, p.procedencia), pais: p.pais, tarifa: nombre(TARIFAS, p.tarifa),
      doc_tipo: DOCUMENTOS[p.doc_tipo] || p.doc_tipo, doc_numero: p.doc_numero, nombre: p.nombre, apellido1: p.apellido1, apellido2: p.apellido2,
      nacimiento: p.nacimiento, sexo: nombre(SEXOS, p.sexo), correo: p.correo, avisos: p.avisos,
    })),
  });
}
