// Buscador de trenes: lo copiado de PeruRail, el control de fecha y tramo, los menores y el tren elegido.
// Correr: node crm/probar-trenes.mjs
import assert from 'node:assert/strict';
import { baseCompleta, TOKENS } from './banco/base.mjs';
import { onRequest as ct } from '../functions/api/ct/[[ruta]].js';
import { armarDatos } from '../functions/_lib/ct-propuesta-datos.js';
import { leerPeruRail, tramoDeTexto, totalTren } from '../functions/_lib/trenes.js';
import { IDA_OLLANTA, IDA_CUSCO, VUELTA_CUSCO, CARGANDO, FORMULARIO, EXT_UN_TREN } from './fixtures/perurail-trenes.mjs';

let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e); process.exit(1); } };
const { env } = baseCompleta();
globalThis.fetch = async (u) => { throw new Error('No tiene que salir a internet: ' + u); };
const pedir = async (method, ruta, body, token = TOKENS.admin) => {
  const request = new Request(`http://x/api/ct/${ruta}`, { method, headers: { 'x-crm-token': token, 'x-crm-usuario': 'Lorenzo', 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const r = await ct({ request, env, params: { ruta: ruta.split('/') } });
  return { status: r.status, j: await r.json() };
};
const api = async (...a) => { const r = await pedir(...a); assert.ok(r.status < 400, `${a[0]} ${a[1]}: ${r.j.error}`); return r.j; };
const pedido = async (x) => (await api('POST', 'pedidos', { nombre: 'Prueba', pasajeros: 2, destinos: [{ ciudad: 'Cusco', noches: 3 }], fecha_inicio: '2027-02-10', dias: 4, categoria_hotel: 'sin_hotel', ...x })).cotizacion_id;
const id = await pedido({});
const linea = async (descripcion, extra = {}, cot = id) => (await api('POST', `cotizaciones/${cot}/lineas`, { tipo: 'manual', dia: 1, descripcion, ...extra })).lineas.filter((l) => l.descripcion === descripcion).pop();
const leer = (l, texto, cot = id) => pedir('POST', `cotizaciones/${cot}/trenes/${l.id}`, { texto });
const resumen = (t) => [t.sale, t.llega, t.clase, t.numero, t.precio_pp];

await test('ida: horarios, clases y precios; dos clases en el mismo horario son dos opciones', () => {
  const r = leerPeruRail(IDA_OLLANTA);
  assert.deepEqual(r.trenes.map(resumen), [['05:05', '06:37', 'Expedition', '71', 70], ['07:45', '09:15', 'Expedition', '83', 70], ['07:45', '09:15', 'Vistadome Observatory', '83', 144], ['10:53', '12:24', 'Hiram Bingham', '11', 630]]);
  assert.deepEqual([r.fecha, r.personas, r.sentido, r.sin_leer], [{ dia: 10, mes: 2, semana: 3 }, 2, 'ida', 0]);
  assert.equal(r.trenes[0].con_bus, false);
});
await test('desde Cusco con un tren ya tocado: el detalle del servicio no ensucia la lista', () => {
  const r = leerPeruRail(IDA_CUSCO);
  assert.deepEqual(r.trenes.map(resumen), [['03:20', '07:40', 'Expedition', '81', 75], ['05:40', '09:54', 'Expedition', '33', 83], ['05:40', '09:54', 'Vistadome Observatory', '33', 163]]);
  assert.ok(r.trenes.every((t) => t.con_bus && t.desde.clave === 'cusco'));
});
await test('lo que manda la extensión, con un solo tren ya marcado por la página', () => {
  const r = leerPeruRail(EXT_UN_TREN);
  assert.deepEqual([r.trenes.map(resumen), r.fecha.dia, r.fecha.mes, r.personas, r.sin_leer], [[['06:06', '09:15', 'Vistadome Observatory', '83', 160]], 20, 6, 2, 0]);
});
await test('retorno: usa la segunda fecha y marca el que llega al otro día', () => {
  const r = leerPeruRail(VUELTA_CUSCO);
  assert.deepEqual([r.sentido, r.fecha.dia, r.trenes.length], ['vuelta', 11, 2]);
  assert.deepEqual(r.trenes.map((t) => [t.desde.clave, t.hasta.clave, t.otro_dia]), [['machupicchu', 'cusco', false], ['machupicchu', 'cusco', true]]);
});
await test('saltos de línea de Windows, USD en otro renglón y miles con coma', () => {
  assert.equal(leerPeruRail(IDA_OLLANTA.replace(/\n/g, '\r\n')).trenes.length, 4);
  assert.deepEqual(leerPeruRail(IDA_OLLANTA.replace(/USD /g, 'USD\n').replace('630.00', '1,630.00')).trenes.map((t) => t.precio_pp), [70, 70, 144, 1630]);
});
await test('lo que no es la lista: mensaje claro', () => {
  const cod = (t) => { try { leerPeruRail(t); return null; } catch (e) { return e.codigo; } };
  assert.deepEqual([cod(''), cod('hola'), cod(FORMULARIO), cod(CARGANDO), cod(IDA_OLLANTA.replace(/^mié 10 feb - .*$/m, ''))], ['formato', 'formato', 'otra_pagina', 'cargando', 'fecha']);
});
await test('un precio que no se entiende se avisa, no se pierde callado', () => assert.equal(leerPeruRail(IDA_OLLANTA.replace('Hiram Bingham 11.', 'Servicio nuevo')).sin_leer, 1));
await test('tramo de la línea', () => {
  const t = (d) => { const x = tramoDeTexto(d); return x && [x.desde.clave, x.hasta.clave, x.ambos]; };
  assert.deepEqual(t('Tren Ollantaytambo → Aguas Calientes'), ['ollantaytambo', 'machupicchu', false]);
  assert.deepEqual(t('Tren PeruRail Vistadome · Aguas Calientes → Ollantaytambo'), ['machupicchu', 'ollantaytambo', false]);
  assert.deepEqual(t('Tren Ollantaytambo ↔ Aguas Calientes'), ['ollantaytambo', 'machupicchu', true]);
  assert.deepEqual(t('Tren Ollantaytambo → Aguas Calientes (PeruRail Expedition 83)'), ['ollantaytambo', 'machupicchu', false]);
  assert.equal(t('Tren a Machu Picchu'), null);
});
const tren = await linea('Tren Ollantaytambo → Aguas Calientes', { venta: 150 });
await test('fecha y tramo de la línea: si coinciden se puede elegir', async () => {
  const { j } = await leer(tren, IDA_OLLANTA);
  assert.deepEqual([j.no, j.avisos, j.trenes.length], [[], [], 4]);
  assert.deepEqual([j.trenes[1].total, j.trenes[1].descripcion], [140, 'Tren Ollantaytambo → Aguas Calientes (PeruRail Expedition 83)']);
});
await test('otra fecha, otro año u otro tramo: no se puede elegir', async () => {
  assert.match((await leer(tren, IDA_CUSCO)).j.no.join(), /Cusco → Aguas Calientes y la línea es Ollantaytambo → Aguas Calientes/);
  assert.match((await leer(await linea('Tren Ollantaytambo → Aguas Calientes', { dia: 2 }), IDA_OLLANTA)).j.no.join(), /10\/02 y la línea es del 11\/02/);
  const otro = await pedido({ fecha_inicio: '2028-02-10' });
  assert.match((await leer(await linea('Tren Ollantaytambo → Aguas Calientes', {}, otro), IDA_OLLANTA, otro)).j.no.join(), /otro año/);
});
await test('menores: 0 a 2 gratis, 3 a 11 el 75 %, desde 12 adulto; y avisa si se buscó para menos', async () => {
  assert.equal(totalTren(70, { adultos: 2, edades: [1, 7, 12] }), 26250);
  const fam = await pedido({ pasajeros: 5, adultos: 2, menores: [1, 7, 12] });
  const { j } = await leer(await linea('Tren Ollantaytambo → Aguas Calientes', {}, fam), IDA_OLLANTA, fam);
  assert.equal(j.trenes[0].total, 262.5); assert.match(j.avisos.join(' '), /para 2 y viajan 4.*75 %/);
});
await test('elegido: precio público sin margen, horario y descripción', async () => {
  const x = (await leer(tren, IDA_OLLANTA)).j.trenes[1];
  const l = (await api('PUT', `cotizaciones/${id}/lineas/${tren.id}`, { descripcion: x.descripcion, horario: '07:45 a 09:15', neto: '140.00', venta: '140.00' })).lineas.find((y) => y.id === tren.id);
  assert.deepEqual([l.neto_cent, l.venta_cent, l.horario, l.descripcion], [14000, 14000, '07:45 a 09:15', x.descripcion]);
  assert.deepEqual((await leer(l, IDA_OLLANTA)).j.no, []);   // se puede volver a buscar
});
await test('la propuesta muestra el horario del tren, venga del tarifario o a mano', () => {
  for (const tipo of ['tren', 'manual']) {
    const l = { tipo, dia: 2, descripcion: 'Tren Ollantaytambo → Aguas Calientes (PeruRail Expedition 83)', horario: '07:45 a 09:15', pasajeros: 2, cantidad: 1, unidades: 1, neto_cent: 14000, venta_cent: 14000 };
    const d = armarDatos({ vista: { cotizacion: { id: 1, version: 1, estado: 'aprobada' }, pedido: { id: 1, nombre: 'Ana', pasajeros: 2, fecha_inicio: '2027-02-10', dias: 3, destinos: [{ ciudad: 'Cusco', noches: 1 }, { ciudad: 'Aguas Calientes', noches: 1 }] }, lineas: [l], totales: { modo: 'componentes', venta_cent: 14000, problemas: 0 }, pendientes: {} }, catalogo: { hoteles: [], servicios: [] }, web: [], hoy: '2026-12-23' });
    assert.deepEqual(d.flujo.filter((x) => x.t === 'dia').flatMap((x) => x.momentos).map((m) => [m.time, m.title]), [[l.horario, l.descripcion]], tipo);
  }
});
await test('línea que no existe y sin permiso', async () => {
  assert.equal((await leer({ id: 99999 }, IDA_OLLANTA)).status, 404);
  assert.equal((await pedir('POST', `cotizaciones/${id}/trenes/${tren.id}`, { texto: IDA_OLLANTA }, 'otro')).status, 401);
  assert.equal((await leer(tren, 'hola')).status, 400);
});
await test('paquete con tren adentro: el tramo y la fecha los dice la ventana, no la línea', async () => {
  const l = await linea('Machu Picchu 2D/1N en tren', { neto: 100 });
  const pide = (x) => pedir('POST', `cotizaciones/${id}/trenes/${l.id}`, { texto: IDA_OLLANTA, ...x });
  assert.deepEqual((await pide({ tramo: 'Ollantaytambo → MachuPicchu', fecha: '2027-02-10' })).j.no, []);
  assert.match((await pide({ tramo: 'Ollantaytambo → MachuPicchu', fecha: '2027-02-11' })).j.no.join(), /Buscaste el 10\/02 y acá pusiste el 11\/02/);
  assert.match((await pide({ tramo: 'MachuPicchu → Ollantaytambo', fecha: '2027-02-10' })).j.no.join(), /acá pusiste Aguas Calientes → Ollantaytambo/);
});

console.log(`${n} tests ok`);
