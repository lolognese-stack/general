// Buscador de vuelos (SerpApi simulado): lectura, caché, errores y vuelo elegido "sin reservar".
// Correr: node crm/probar-vuelos.mjs
import assert from 'node:assert/strict';
import { baseCompleta, TOKENS } from './banco/base.mjs';
import { onRequest as ct } from '../functions/api/ct/[[ruta]].js';
import { aeropuertoDe, fechaValida, leerVuelos, buscarVuelos } from '../functions/_lib/vuelos.js';
import { respuestaSerpApi } from './fixtures/serpapi-vuelos.mjs';

let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e); process.exit(1); } };
const { DB, env } = baseCompleta();
const pedidos = [];
let responder = (q) => Response.json(respuestaSerpApi(q));
globalThis.fetch = async (url) => { const u = new URL(url); assert.equal(u.host, 'serpapi.com'); pedidos.push(u.searchParams); return responder(u.searchParams); };
const pedir = async (method, ruta, body, token = TOKENS.admin) => {
  const request = new Request(`http://x/api/ct/${ruta}`, { method, headers: { 'x-crm-token': token, 'x-crm-usuario': 'Lorenzo', 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const r = await ct({ request, env, params: { ruta: ruta.split('?')[0].split('/') } });
  return { status: r.status, j: await r.json() };
};
const api = async (...a) => { const r = await pedir(...a); assert.ok(r.status < 400, `${a[0]} ${a[1]}: ${r.j.error}`); return r.j; };
const id = (await api('POST', 'pedidos', { nombre: 'Prueba', pasajeros: 2, destinos: [{ ciudad: 'Cusco', noches: 3 }], fecha_inicio: '2099-03-14', dias: 4, categoria_hotel: 'sin_hotel' })).cotizacion_id;
const linea = async (descripcion, extra = {}) => (await api('POST', `cotizaciones/${id}/lineas`, { tipo: 'manual', dia: 1, descripcion, ...extra })).lineas.filter((l) => l.descripcion === descripcion).pop();
const vuelo = await linea('Vuelo Lima → Cusco', { venta: 500 });
const elegido = { aerolinea: 'LATAM', numero_vuelo: 'LA2047', hora_salida: '05:10', hora_llegada: '06:35', neto: '134.00', venta_auto: true, vuelo_estimado: 1 };

await test('ciudades y fechas', () => {
  assert.equal(aeropuertoDe('Cuzco').iata, 'CUZ'); assert.equal(aeropuertoDe('Puno').iata, 'JUL'); assert.equal(aeropuertoDe('Miami'), null);
  assert.ok(fechaValida('2028-02-29')); assert.ok(!fechaValida('2027-02-29')); assert.ok(!fechaValida('hoy'));
});
await test('sin clave: lo dice y deja el link a Google Flights', async () => {
  const r = await pedir('GET', `cotizaciones/${id}/vuelos/${vuelo.id}`);
  assert.equal(r.status, 503); assert.equal(r.j.codigo, 'sin_clave'); assert.match(r.j.url_google, /^https:\/\/www\.google\.com\/travel\/flights\?/); assert.equal(pedidos.length, 0);
});
env.SERPAPI_KEY = 'clave-de-prueba';
await test('busca con la ruta y la fecha de la línea; solo directos con precio, del más barato al más caro', async () => {
  const r = await api('GET', `cotizaciones/${id}/vuelos/${vuelo.id}`);
  const q = pedidos[0];
  assert.deepEqual(['departure_id', 'arrival_id', 'outbound_date', 'type', 'adults', 'currency'].map((k) => q.get(k)), ['LIM', 'CUZ', '2099-03-14', '2', '1', 'USD']);
  assert.deepEqual(r.vuelos.map((v) => v.numero), ['JA7313', 'LA2047', 'H25007', 'LA2399']);
  assert.deepEqual(r.vuelos[1], { aerolinea: 'LATAM', numero: 'LA2047', sale: '05:10', llega: '06:35', otro_dia: false, minutos: 85, precio_pp: 67 });
  assert.equal(r.vuelos[3].otro_dia, true);
  assert.ok(!JSON.stringify(r).includes('clave-de-prueba'));
});
await test('caché: 6 horas; Actualizar no gasta otra búsqueda antes de 10 minutos', async () => {
  const antes = pedidos.length, b = { desde: 'LIM', hasta: 'CUZ', fecha: '2099-03-14' }, t = Date.now();
  assert.equal((await api('GET', `cotizaciones/${id}/vuelos/${vuelo.id}?fresco=1`)).guardado, true);
  assert.equal((await buscarVuelos(env, { ...b, ahora: t + 5 * 3600e3 })).guardado, true);
  assert.equal(pedidos.length, antes);
  assert.equal((await buscarVuelos(env, { ...b, fresco: true, ahora: t + 20 * 60e3 })).guardado, false);
  assert.equal(pedidos.at(-1).get('no_cache'), 'true');
  assert.equal((await buscarVuelos(env, { ...b, ahora: t + 7 * 3600e3 })).guardado, false);
});
await test('vuelta: Cusco → Lima', async () => {
  const v = await linea('Avión Cusco → Lima (privado)');
  await api('GET', `cotizaciones/${id}/vuelos/${v.id}?fecha=2099-03-17`);
  assert.deepEqual(['departure_id', 'arrival_id', 'outbound_date'].map((k) => pedidos.at(-1).get(k)), ['CUZ', 'LIM', '2099-03-17']);
});
await test('línea, ruta o fecha que no sirven', async () => {
  const est = async (l, q = '') => (await pedir('GET', `cotizaciones/${id}/vuelos/${l}${q}`)).status;
  assert.equal(await est(99999), 404);
  assert.equal(await est((await linea('City tour')).id), 400);
  assert.equal(await est((await linea('Vuelo Lima → Miami')).id), 400);
  assert.equal(await est(vuelo.id, '?fecha=2020-01-01'), 400);
  assert.equal(await est(vuelo.id, '?fecha=2099-02-31'), 400);
  assert.equal((await pedir('GET', `cotizaciones/${id}/vuelos/${vuelo.id}`, undefined, 'otro')).status, 401);
});
await test('errores de SerpApi: mensaje claro, no se guardan y nunca dicen "sin vuelos"', async () => {
  const f = (i) => `?fecha=2099-04-0${i}`, casos = [[() => Response.json({ error: 'Invalid API key' }, { status: 401 }), 502, 'clave'], [() => Response.json({ error: 'x' }, { status: 429 }), 429, 'cupo'],
    [() => Response.json({ error: 'x' }, { status: 500 }), 502, 'error'], [() => { throw new Error('red api_key=clave-de-prueba'); }, 502, 'sin_respuesta'], [() => Response.json({}), 502, 'formato']];
  for (const [i, [fn, status, codigo]] of casos.entries()) {
    responder = fn;
    const r = await pedir('GET', `cotizaciones/${id}/vuelos/${vuelo.id}${f(i + 1)}`);
    assert.deepEqual([r.status, r.j.codigo], [status, codigo]); assert.ok(!JSON.stringify(r.j).includes('clave-de-prueba'));
  }
  assert.equal(DB.sqlite.prepare(`SELECT COUNT(*) n FROM ct_vuelos_busquedas WHERE clave LIKE '%2099-04%'`).get().n, 0);
  responder = () => Response.json({ error: "Google Flights hasn't returned any results for this query." });
  assert.deepEqual((await api('GET', `cotizaciones/${id}/vuelos/${vuelo.id}${f(9)}`)).vuelos, []);
});
await test('elegir: carga el vuelo, la venta a mano vuelve a neto + margen y queda sin reservar', async () => {
  const c = await api('PUT', `cotizaciones/${id}/lineas/${vuelo.id}`, elegido), l = c.lineas.find((x) => x.id === vuelo.id);
  assert.deepEqual([l.aerolinea, l.numero_vuelo, l.horario, l.neto_cent, l.pisado_venta, l.vuelo_estimado], ['LATAM', 'LA2047', '05:10 a 06:35', 13400, 0, 1]);
  assert.equal(l.venta_cent, Math.round(13400 * (1 + c.cotizacion.config.margen_pct / 100)));
});
await test('reservado: con el botón, o al escribir otro número; el mismo número no lo cambia', async () => {
  const poner = async (body) => (await api('PUT', `cotizaciones/${id}/lineas/${vuelo.id}`, body)).lineas.find((x) => x.id === vuelo.id).vuelo_estimado;
  assert.equal(await poner({ numero_vuelo: 'la 2047' }), 1);
  assert.equal(await poner({ vuelo_estimado: 0 }), 0);
  assert.equal(await poner(elegido), 1);
  assert.equal(await poner({ numero_vuelo: 'LA2049' }), 0);
});
await test('la versión nueva conserva la marca', async () => {
  await api('PUT', `cotizaciones/${id}/lineas/${vuelo.id}`, elegido);
  await api('POST', `cotizaciones/${id}/nueva-version`, {});
  const l = DB.sqlite.prepare(`SELECT vuelo_estimado FROM ct_lineas WHERE numero_vuelo = 'LA2047' ORDER BY id DESC LIMIT 1`).get();
  assert.equal(l.vuelo_estimado, 1);
});
await test('leerVuelos aguanta respuestas raras', () => assert.deepEqual(leerVuelos({ best_flights: [null, {}, { flights: [{}], price: 5 }] }, { desde: 'LIM', hasta: 'CUZ', fecha: '2099-01-01' }), []));
console.log(`${n} tests ok`);
