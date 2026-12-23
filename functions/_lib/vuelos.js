// Buscador de vuelos del cotizador: Google Flights leído por SerpApi (https://serpapi.com/google-flights-api).
//   GET /api/ct/cotizaciones/:id/vuelos/:lid?fecha=AAAA-MM-DD[&fresco=1]
// Solo muestra: elegir un vuelo guarda la línea con el PUT de siempre. No reserva ni emite.
//
// La clave va en el secret SERPAPI_KEY y nunca sale al navegador. Lo buscado queda en ct_vuelos_busquedas 6 horas, para
// no gastar el cupo del mes (250 búsquedas gratis). Se pide siempre para 1 adulto: el precio es por persona sin ambigüedad.
import { json } from './auth.js';
import { vueloDeTexto } from './ct-armado.js';

const HORAS_CACHE = 6;
const MIN_REFRESCO = 10;       // "Actualizar" no vuelve a gastar una búsqueda antes de estos minutos
const ESPERA_MS = 45000;
const AEROPUERTOS = [
  ['LIM', 'Lima', /\blima\b|callao/], ['CUZ', 'Cusco', /cusco|cuzco/], ['AQP', 'Arequipa', /arequipa/],
  ['JUL', 'Juliaca', /juliaca|\bpuno\b/], ['PEM', 'Puerto Maldonado', /maldonado|tambopata/], ['IQT', 'Iquitos', /iquitos/],
  ['TRU', 'Trujillo', /trujillo/], ['PIU', 'Piura', /piura/], ['TPP', 'Tarapoto', /tarapoto/], ['CIX', 'Chiclayo', /chiclayo/],
  ['CJA', 'Cajamarca', /cajamarca/], ['TCQ', 'Tacna', /tacna/], ['AYP', 'Ayacucho', /ayacucho/], ['PCL', 'Pucallpa', /pucallpa/],
  ['TBP', 'Tumbes', /tumbes/], ['JAE', 'Jaén', /\bjaen\b/],
];

const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function aeropuertoDe(ciudad) {
  const c = norm(ciudad), a = AEROPUERTOS.find(([, , re]) => re.test(c));
  return a ? { iata: a[0], ciudad: a[1] } : null;
}

export function fechaValida(f) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(f || ''))) return false;
  const d = new Date(`${f}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === f;
}
const hoyLima = (ahora) => new Date(ahora - 5 * 3600e3).toISOString().slice(0, 10);

// Link a la misma búsqueda en Google Flights, para mirar o copiar a mano.
export const linkGoogle = (desde, hasta, fecha) =>
  `https://www.google.com/travel/flights?${new URLSearchParams({ q: `Flights from ${desde} to ${hasta} on ${fecha} oneway`, curr: 'USD', hl: 'es-419', gl: 'PE' })}`;

// Respuesta de SerpApi -> vuelos directos con precio, del más barato al más caro.
export function leerVuelos(r, { desde, hasta, fecha }) {
  const vistos = new Set(), vuelos = [];
  for (const o of [...(r.best_flights || []), ...(r.other_flights || [])]) {
    const t = Array.isArray(o && o.flights) ? o.flights : [];
    if (t.length !== 1) continue;
    const s = t[0], sal = s.departure_airport || {}, lle = s.arrival_airport || {};
    const [fSal, hSal] = String(sal.time || '').split(' '), [fLle, hLle] = String(lle.time || '').split(' ');
    const precio = Number(o.price), numero = String(s.flight_number || '').toUpperCase().replace(/\s+/g, '');
    if (sal.id !== desde || lle.id !== hasta || fSal !== fecha || !(precio > 0) || !numero) continue;
    if (!/^\d{2}:\d{2}$/.test(hSal || '') || !/^\d{2}:\d{2}$/.test(hLle || '')) continue;
    if (vistos.has(numero + hSal)) continue;
    vistos.add(numero + hSal);
    vuelos.push({ aerolinea: String(s.airline || '').slice(0, 60), numero: numero.slice(0, 12), sale: hSal, llega: hLle, otro_dia: fLle !== fSal, minutos: Number(s.duration) || null, precio_pp: precio });
  }
  return vuelos.sort((a, b) => a.precio_pp - b.precio_pp || a.sale.localeCompare(b.sale));
}

const falla = (error, codigo, status) => Object.assign(new Error(error), { codigo, status });

async function pedirSerpApi(env, { desde, hasta, fecha, fresco }) {
  const q = new URLSearchParams({ engine: 'google_flights', departure_id: desde, arrival_id: hasta, outbound_date: fecha, type: '2', stops: '1',
    adults: '1', travel_class: '1', currency: 'USD', gl: 'pe', hl: 'es-419', deep_search: 'true', show_hidden: 'true', api_key: env.SERPAPI_KEY });
  if (fresco) q.set('no_cache', 'true');
  let r, j;
  // El error de red no se copia: podría traer la dirección con la clave.
  try { r = await fetch(`https://serpapi.com/search.json?${q}`, { signal: AbortSignal.timeout(ESPERA_MS) }); j = await r.json(); }
  catch { throw falla('SerpApi no respondió. Probá de nuevo en un rato.', 'sin_respuesta', 502); }
  if (r.status === 401 || r.status === 403) throw falla('SerpApi no acepta la clave. Revisá el secret SERPAPI_KEY.', 'clave', 502);
  if (r.status === 429) throw falla('Se terminaron las búsquedas de SerpApi por ahora (cupo del mes o de la hora).', 'cupo', 429);
  // Sin vuelos ese día, SerpApi contesta 200 con este texto en "error".
  if (r.ok && j.error && /returned any results/i.test(j.error)) return [];
  if (!r.ok || j.error) throw falla('SerpApi devolvió un error. Probá de nuevo o abrí Google Flights.', 'error', 502);
  if (!Array.isArray(j.best_flights) && !Array.isArray(j.other_flights)) throw falla('SerpApi contestó algo que no se pudo leer. Abrí Google Flights.', 'formato', 502);
  return leerVuelos(j, { desde, hasta, fecha });
}

// La tabla es la de la migración 105: se crea sola si falta. Una vez por instancia.
let tabla = null;
const asegurarTabla = (env) => tabla || (tabla = env.DB.prepare(`CREATE TABLE IF NOT EXISTS ct_vuelos_busquedas (clave TEXT PRIMARY KEY, vuelos TEXT NOT NULL, creado_ms INTEGER NOT NULL)`).run().catch((e) => { tabla = null; throw e; }));

export async function buscarVuelos(env, { desde, hasta, fecha, fresco = false, ahora = Date.now() }) {
  await asegurarTabla(env);
  const clave = `${desde}-${hasta}-${fecha}`;
  const g = await env.DB.prepare(`SELECT vuelos, creado_ms FROM ct_vuelos_busquedas WHERE clave = ?`).bind(clave).first();
  const edad = g ? ahora - g.creado_ms : Infinity;
  if (edad < (fresco ? MIN_REFRESCO * 60e3 : HORAS_CACHE * 3600e3)) return { vuelos: JSON.parse(g.vuelos), consultado_ms: g.creado_ms, guardado: true };
  if (!env.SERPAPI_KEY) throw falla('Falta conectar SerpApi: cargá el secret SERPAPI_KEY en Cloudflare.', 'sin_clave', 503);
  const vuelos = await pedirSerpApi(env, { desde, hasta, fecha, fresco });
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO ct_vuelos_busquedas (clave, vuelos, creado_ms) VALUES (?, ?, ?) ON CONFLICT(clave) DO UPDATE SET vuelos = excluded.vuelos, creado_ms = excluded.creado_ms`).bind(clave, JSON.stringify(vuelos), ahora),
    env.DB.prepare(`DELETE FROM ct_vuelos_busquedas WHERE creado_ms < ?`).bind(ahora - 48 * 3600e3),
  ]);
  return { vuelos, consultado_ms: ahora, guardado: false };
}

// La ruta sale de la línea ("Vuelo Lima → Cusco"); la fecha, de la línea o de ?fecha=.
export async function vuelosDeLinea(env, cotId, lid, params) {
  const l = await env.DB.prepare(`SELECT descripcion, fecha FROM ct_lineas WHERE id = ? AND cotizacion_id = ?`).bind(lid, cotId).first();
  if (!l) return json({ error: 'No existe la línea' }, 404);
  const v = vueloDeTexto(l.descripcion);
  if (!v) return json({ error: 'La línea no dice de dónde a dónde es el vuelo. Escribila como "Vuelo Lima → Cusco".' }, 400);
  const a = aeropuertoDe(v.desde), b = aeropuertoDe(v.hasta);
  if (!a || !b) return json({ error: `No conozco el aeropuerto de ${!a ? v.desde : v.hasta}. El buscador es para vuelos dentro de Perú.` }, 400);
  if (a.iata === b.iata) return json({ error: 'El vuelo sale y llega al mismo aeropuerto' }, 400);
  const fecha = params.get('fecha') || l.fecha;
  if (!fechaValida(fecha)) return json({ error: 'Falta la fecha del vuelo' }, 400);
  const url_google = linkGoogle(a.iata, b.iata, fecha);
  if (fecha < hoyLima(Date.now())) return json({ error: 'Esa fecha ya pasó' }, 400);
  try { return json({ desde: a, hasta: b, fecha, url_google, ...(await buscarVuelos(env, { desde: a.iata, hasta: b.iata, fecha, fresco: params.get('fresco') === '1' })) }); }
  catch (e) { if (!e.codigo) throw e; return json({ error: e.message, codigo: e.codigo, url_google }, e.status); }
}
