// Traslados aeropuerto ↔ hotel en cada vuelo (21/12/2026) y días del paquete con su título y actividades en el Itinerario.
import assert from 'node:assert/strict';
import { trasladosDeVuelos, vuelosDeLineas, vueloDeTexto, incluyePorDia, cubreAeropuerto, armarItinerario, indexarReglas } from '../functions/_lib/ct-armado.js';
import { armarDesdePlan } from '../functions/_lib/ct-plan.js';
import { actividadesDePasos } from '../functions/_lib/ct-cotizaciones.js';
import { baseCompleta, TOKENS } from './banco/base.mjs';
import { onRequest as ct } from '../functions/api/ct/[[ruta]].js';

let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error('FALLA:', nombre, '\n', e); process.exit(1); } };

const serv = (id, nombre, ciudad, tipo = 'traslado', extra = {}) => ({ id, nombre, ciudad, tipo, activo: 1, duracion: 'Privado', tarifas: [{ es_ilustrativa: 0 }], ...extra });
const catalogo = { servicios: [
  serv(23, 'Recojo aeropuerto de Lima', 'Lima'), serv(24, 'Traslado aeropuerto de Lima', 'Lima'),
  serv(25, 'Recojo aeropuerto de Cusco', 'Cusco'), serv(26, 'Traslado aeropuerto de Cusco', 'Cusco'),
], hoteles: [] };
const pax = 2;

await test('vueloDeTexto lee "Avión X → Y (privado)" y "Vuelo X → Y"', async () => {
  assert.deepEqual(vueloDeTexto('Avión Lima → Cusco (privado)'), { desde: 'Lima', hasta: 'Cusco' });
  assert.deepEqual(vueloDeTexto('Vuelo Cusco → Lima'), { desde: 'Cusco', hasta: 'Lima' });
  assert.equal(vueloDeTexto('Traslado aeropuerto de Cusco'), null);
  assert.equal(vueloDeTexto('Bus Cusco → Puno'), null);
});

await test('día 1 en Lima: recojo del aeropuerto de Lima con su tarifa', async () => {
  const r = trasladosDeVuelos({ vuelos: [{ dia: 1, desde: null, hasta: 'Lima' }], catalogo, pax });
  assert.deepEqual(r.lineas.map((l) => [l.dia, l.descripcion, l.servicio_id]), [[1, 'Recojo aeropuerto de Lima', 23]]);
  assert.equal(r.lineas[0].origen_precio, 'tarifario');
});

await test('vuelo interno Lima → Cusco: salida en Lima y llegada en Cusco, alrededor del vuelo', async () => {
  const lineas = [{ dia: 3, orden: 5, descripcion: 'Vuelo Lima → Cusco', tipo: 'manual' }];
  const r = trasladosDeVuelos({ vuelos: vuelosDeLineas(lineas, { ultimoDia: 8 }), lineas, catalogo, pax });
  assert.deepEqual(r.lineas.map((l) => l.descripcion), ['Traslado aeropuerto de Lima', 'Recojo aeropuerto de Cusco']);
  assert.ok(r.lineas[0].orden < 5 && r.lineas[1].orden > 5, 'hotel → aeropuerto antes del vuelo, aeropuerto → hotel después');
});

await test('vuelta a Lima el último día: solo la salida (no duerme en Lima)', async () => {
  const lineas = [{ dia: 6, orden: 1, descripcion: 'Vuelo Cusco → Lima', tipo: 'manual' }];
  const r = trasladosDeVuelos({ vuelos: vuelosDeLineas(lineas, { ultimoDia: 6 }), lineas, catalogo, pax });
  assert.deepEqual(r.lineas.map((l) => l.descripcion), ['Traslado aeropuerto de Cusco']);
});

await test('ciudad sin tarifa: línea A confirmar en 0, fuera del total, con aviso', async () => {
  const r = trasladosDeVuelos({ vuelos: [{ dia: 4, desde: 'Cusco', hasta: 'Arequipa' }], catalogo, pax });
  const l = r.lineas.find((x) => /Arequipa/.test(x.descripcion));
  assert.equal(l.descripcion, 'Traslado aeropuerto de Arequipa → hotel');
  assert.equal(l.tipo, 'manual'); assert.equal(l.sin_confirmar, 1); assert.equal(l.venta_cent, 0); assert.equal(l.origen_precio, 'pedido');
  assert.ok(r.avisos.some((a) => /Arequipa.*A confirmar/.test(a)));
});

await test('no duplica: ya hay recojo ese día, o el paquete del día trae el aeropuerto de esa ciudad', async () => {
  const ya = [{ dia: 1, descripcion: 'Recojo aeropuerto de Cusco', tipo: 'traslado' }];
  assert.equal(trasladosDeVuelos({ vuelos: [{ dia: 1, desde: null, hasta: 'Cusco' }], lineas: ya, catalogo, pax }).lineas.length, 0);
  const web = [{ id: 'full', ciudad_base: 'Cusco', ciudades: '["Cusco"]', incluye: '["Traslados aeropuerto – hotel – aeropuerto","Recojo en tu hotel para cada tour"]' }];
  const dias = [{ dia: 1, tipo: 'manual', web_producto_id: 'full', web_dia: 1, descripcion: 'Full · día 1' }];
  const m = incluyePorDia(dias, { catalogo, web });
  // Lima → Cusco el día 1 con el paquete de Cusco: el de Cusco ya va; el de Lima no lo cubre el paquete.
  const r = trasladosDeVuelos({ vuelos: [{ dia: 1, desde: 'Lima', hasta: 'Cusco' }], lineas: dias, catalogo, pax, incluyeDia: (d) => m.get(d) || [] });
  assert.deepEqual(r.lineas.map((l) => l.descripcion), ['Traslado aeropuerto de Lima']);
  assert.ok(!cubreAeropuerto([{ texto: 'Recojo en tu hotel', ciudades: ['Cusco'] }], 'Cusco'), '"Recojo en tu hotel" no es el aeropuerto');
});

await test('armado a medida (sin Pre-pedido): llegada el día 1 y salida con la vuelta a Lima', async () => {
  const reglas = indexarReglas([{ tipo: 'ciudad', clave: 'Cusco', datos: { altura_m: 3399 } }]);
  const r = await armarItinerario({ pedido: { pasajeros: 2, dias: 4, fecha_inicio: '2027-03-01', destinos: [{ ciudad: 'Cusco', noches: 3 }], excursiones: [] }, catalogo, web: [], reglas });
  const ls = r.variantes[0].lineas;
  const d1 = ls.filter((l) => l.dia === 1 && l.tipo !== 'hotel').map((l) => l.descripcion);
  const d4 = ls.filter((l) => l.dia === 4 && l.tipo !== 'hotel').map((l) => l.descripcion);
  assert.deepEqual(d1, ['Recojo aeropuerto de Cusco']);
  assert.deepEqual(d4, ['Traslado aeropuerto de Cusco', 'Vuelo Cusco → Lima']);
});

await test('Pre-pedido: el paquete del día que ya trae el aeropuerto no suma otro traslado', async () => {
  const web = [{ id: 'full', tipo: 'paquete', nombre: 'Full', ciudad_base: 'Cusco', ciudades: ['Cusco'], dias: 2, noches: 1, incluye: '["Traslados aeropuerto – hotel – aeropuerto"]',
    dias_detalle: [{ dia: 1, ciudad: 'Cusco', titulo: 'Llegada' }, { dia: 2, ciudad: 'Cusco', titulo: 'Salida' }] }];
  const plan = { hoteles: false, nivel: 'confort', dias: [
    { dia: 1, desde: 'Lima', hasta: 'Cusco', medio: 'avion', tours: [{ web_id: 'full', web_dia: 1 }] },
    { dia: 2, desde: 'Cusco', hasta: 'Salida', medio: 'avion', tours: [{ web_id: 'full', web_dia: 2 }] },
  ] };
  const r = armarDesdePlan({ pedido: { pasajeros: 2, fecha_inicio: '2027-03-01' }, plan, catalogo, web });
  const aero = r.lineas.filter((l) => /aeropuerto/i.test(l.descripcion)).map((l) => `${l.dia} ${l.descripcion}`);
  assert.deepEqual(aero, ['1 Traslado aeropuerto de Lima'], aero.join(' | '));
});

await test('actividades de un día de la ficha: títulos de los pasos, sin horarios ni repetidos', async () => {
  assert.deepEqual(actividadesDePasos(JSON.stringify([{ hora: '09:00', titulo: 'Plaza de Armas' }, { hora: '10:00', titulo: 'Qoricancha' }, { titulo: 'Plaza de Armas' }, { titulo: '' }])), ['Plaza de Armas', 'Qoricancha']);
  assert.deepEqual(actividadesDePasos(null), []);
});

// ---------- por la API: vuelo cargado a mano + días de la ficha en la vista ----------
const { DB, env } = baseCompleta();
for (const [id, nombre, ciudad] of [[9001, 'Recojo aeropuerto de Cusco', 'Cusco'], [9002, 'Traslado aeropuerto de Lima', 'Lima']]) {
  DB.sqlite.prepare(`INSERT INTO ct_servicios (id, clave, nombre, ciudad, tipo, duracion, activo) VALUES (?, ?, ?, ?, 'traslado', 'Privado', 1)`).run(id, `traslado|x|${id}`, nombre, ciudad);
}
const llamar = async (metodo, ruta, body) => {
  const r = await ct({ request: new Request(`http://x/api/ct/${ruta}`, { method: metodo, headers: { 'x-crm-token': TOKENS.admin, 'x-crm-usuario': 'Lorenzo', 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env, params: { ruta: ruta.split('/') } });
  const j = await r.json(); if (r.status >= 400) throw new Error(`${metodo} ${ruta}: ${j.error}`); return j;
};
const plan = { hoteles: false, nivel: 'confort', dias: [
  { desde: 'Llegada', hasta: 'Lima', medio: 'propio', tours: [] },
  { desde: 'Lima', hasta: 'Lima', tours: [] },
  { desde: 'Lima', hasta: 'Cusco', medio: 'propio', tours: [] },
  { desde: 'Cusco', hasta: 'Cusco', tours: [] },
  { desde: 'Cusco', hasta: 'Salida', medio: 'propio', tours: [] },
] };
const ped = await llamar('POST', 'pedidos', { nombre: 'Prueba vuelos', adultos: 2, fecha_inicio: '2027-03-15', plan, origen: 'manual' });

await test('vuelo a mano (Avión Lima → Cusco): suma los dos traslados y avisa cuáles', async () => {
  const v = await llamar('POST', `cotizaciones/${ped.cotizacion_id}/lineas`, { tipo: 'traslado', dia: 3, que: 'Avión Lima → Cusco' });
  assert.equal(v.traslados_sumados.length, 2, JSON.stringify(v.traslados_sumados));
  const d3 = v.lineas.filter((l) => l.dia === 3).sort((a, b) => a.orden - b.orden).map((l) => l.descripcion);
  assert.deepEqual(d3, ['Traslado aeropuerto de Lima', 'Avión Lima → Cusco (privado)', 'Recojo aeropuerto de Cusco']);
  // otra vez el mismo vuelo: los traslados ya están, no se duplican
  const v2 = await llamar('POST', `cotizaciones/${ped.cotizacion_id}/lineas`, { tipo: 'traslado', dia: 3, que: 'Avión Lima → Cusco' });
  assert.equal(v2.traslados_sumados.length, 0);
});

await test('vuelo a mano el último día: solo la salida; sin tarifa en Cusco sale A confirmar', async () => {
  const v = await llamar('POST', `cotizaciones/${ped.cotizacion_id}/lineas`, { tipo: 'traslado', dia: 5, que: 'Vuelo Cusco → Lima' });
  assert.deepEqual(v.traslados_sumados, ['Traslado hotel → aeropuerto de Cusco']);
  const l = v.lineas.find((x) => x.descripcion === 'Traslado hotel → aeropuerto de Cusco');
  assert.equal(l.sin_confirmar, 1); assert.equal(l.venta_cent, 0); assert.ok(!l.problema, 'no bloquea');
});

await test('Itinerario: una línea de paquete con ficha trae el título y las actividades de cada día', async () => {
  DB.sqlite.prepare(`INSERT INTO ct_web_productos (id, tipo, nombre, ciudades, ciudad_base, dias, noches, activo) VALUES ('paq-x', 'paquete', 'Paquete X', '["Cusco"]', 'Cusco', 2, 1, 1)`).run();
  DB.sqlite.prepare(`INSERT INTO ct_web_dias (producto_id, dia, ciudad, titulo, pasos) VALUES ('paq-x', 1, 'Cusco', 'City tour', ?), ('paq-x', 2, 'Cusco', 'Valle Sagrado', ?)`)
    .run(JSON.stringify([{ hora: '14:00', titulo: 'Plaza de Armas' }, { hora: '15:00', titulo: 'Qoricancha' }]), JSON.stringify([{ hora: '07:00', titulo: 'Pisac' }, { hora: '12:00', titulo: 'Ollantaytambo' }]));
  DB.sqlite.prepare(`INSERT INTO ct_servicios (id, clave, nombre, ciudad, tipo, duracion, web_id, activo) VALUES (9010, 'paquete|x', 'Paquete X 2D/1N', 'Cusco', 'paquete', '2D/1N', 'paq-x', 1)`).run();
  const v = await llamar('POST', `cotizaciones/${ped.cotizacion_id}/lineas`, { tipo: 'servicio', servicio_id: 9010, dia: 2 });
  const l = v.lineas.find((x) => x.servicio_id === 9010);
  assert.deepEqual(l.dias_ficha, [{ titulo: 'City tour', actividades: ['Plaza de Armas', 'Qoricancha'] }, { titulo: 'Valle Sagrado', actividades: ['Pisac', 'Ollantaytambo'] }]);
});

console.log(`${n} tests ok`);
