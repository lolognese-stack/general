// El día por día que pidió el cliente (ct-lugares.js, wa-radar.js, ct-importar.js). Uso: node crm/probar-lugares.mjs
import assert from 'node:assert/strict';
import { rutaDeItinerario, proximaFecha, vueltaDespues, leerExcursion, conNocheEnAguasCalientes, excursionDe } from '../functions/_lib/ct-lugares.js';
import { armarReporteWa } from '../functions/_lib/wa-radar.js';
import { normalizarLectura } from '../functions/_lib/ct-importar.js';
let n = 0;
const test = (nombre, fn) => { try { fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e.message); process.exitCode = 1; } };
const f = (dia, actividad, duerme_en = null) => ({ dia, actividad, duerme_en });
const saul = [f(1, 'City tour por la tarde'), f(2, 'Mountain View con picnic en Maras'), f(3, 'Valle Sagrado con Maras y Moray', 'Aguas Calientes'), f(4, 'Machu Picchu', 'Cusco'), f(5, 'Montaña de siete colores en cuatrimotos')];
const destinos = ['Cusco', 'Machu Picchu', 'Valle Sagrado', 'Montaña de Colores'];

test('Saul: el orden y los días son los que escribió, no los de la lista de destinos', () => {
  const r = rutaDeItinerario({ itinerario: saul, destinos, dias: 6 });
  assert.deepEqual(r.destinos, [{ ciudad: 'Cusco', noches: 2 }, { ciudad: 'Aguas Calientes', noches: 1 }, { ciudad: 'Cusco', noches: 2 }]);
  assert.deepEqual(r.excursiones, ['City Tour Cusco (día 1)', 'Mountain View con picnic en Maras (día 2)', 'Valle Sagrado Maras Moray (día 3)', 'Machu Picchu (día 4)', 'Cuatrimotos Montaña de Colores (día 5)']);
});
test('una actividad que el análisis metió entre los destinos no rompe la ruta', () => assert.equal(rutaDeItinerario({ itinerario: saul, destinos: [...destinos, 'Otro: Mountain View Maras'], dias: 6 }).destinos.length, 3));
test('la lista desordenada por la IA se ordena por día', () => assert.equal(rutaDeItinerario({ itinerario: [...saul].reverse(), destinos, dias: 6 }).excursiones[0], 'City Tour Cusco (día 1)'));
test('sin día por día, o contando solo una parte del viaje, no inventa la ruta', () => {
  assert.equal(rutaDeItinerario({ itinerario: [], destinos, dias: 6 }), null);
  assert.equal(rutaDeItinerario({ itinerario: saul, destinos: ['Cusco', 'Puno'], dias: 6 }), null);
  assert.equal(rutaDeItinerario({ itinerario: saul, destinos, dias: 4 }), null);
});
test('las noches siempre suman los días menos uno', () => {
  for (const dias of [5, 6, 8]) assert.equal(rutaDeItinerario({ itinerario: saul, destinos, dias }).destinos.reduce((s, d) => s + d.noches, 0), dias - 1);
});
test('"duerme en Machu Picchu" es Aguas Calientes', () => assert.equal(rutaDeItinerario({ itinerario: [f(1, 'Valle Sagrado', 'Machu Picchu'), f(2, 'Machu Picchu')], destinos, dias: 3 }).destinos[0].ciudad, 'Aguas Calientes'));
test('varias ciudades', () => assert.deepEqual(rutaDeItinerario({ itinerario: [f(1, 'City tour', 'Lima'), f(2, 'Vuelo a Cusco', 'Cusco'), f(3, 'Laguna Humantay')], destinos: ['Lima', 'Cusco'], dias: 4 }), { destinos: [{ ciudad: 'Lima', noches: 1 }, { ciudad: 'Cusco', noches: 2 }], excursiones: ['City Tour Lima (día 1)', 'Laguna Humantay (día 3)'] }));
test('"Mountain View en Maras" no es el tour de Maras y Moray', () => { assert.equal(excursionDe('Mountain View con picnic en Maras'), null); assert.equal(excursionDe('Maras y Moray').nombre, 'Valle Sagrado Maras Moray'); });
test('el día se lee y se separa del nombre', () => { assert.deepEqual(leerExcursion('Machu Picchu (día 4)'), { texto: 'Machu Picchu', dia: 4 }); assert.deepEqual(leerExcursion('Cañón del Colca'), { texto: 'Cañón del Colca', dia: null }); });
test('un viaje nuevo nunca empieza en el pasado', () => {
  assert.deepEqual(proximaFecha('2026-01-13', '2026-12-14'), { fecha: '2027-01-13', anios: 1 });
  assert.equal(proximaFecha('2026-12-20', '2026-12-14').anios, 0); assert.equal(proximaFecha('2026-12', '2026-12-14').anios, 0); assert.equal(proximaFecha(null).fecha, null);
});
test('la vuelta cae después de la salida aunque el modelo mezcle los años', () => { assert.equal(vueltaDespues('2027-01-13', '2027-01-18'), '2027-01-18'); assert.equal(vueltaDespues('2027-01-13', '2026-01-18'), '2027-01-18'); assert.equal(vueltaDespues('2026-12-28', '2026-01-04'), '2027-01-04'); });
test('cortar la noche de Aguas Calientes', () => {
  const t = (x) => x.map((d) => `${d.ciudad} ${d.noches}`).join(', ');
  assert.equal(t(conNocheEnAguasCalientes([{ ciudad: 'Cusco', noches: 5 }], 3)), 'Cusco 2, Aguas Calientes 1, Cusco 2');
  assert.equal(t(conNocheEnAguasCalientes([{ ciudad: 'Lima', noches: 1 }, { ciudad: 'Cusco', noches: 2 }], 3)), 'Lima 1, Cusco 1, Aguas Calientes 1');
});
test('el reporte del chat lleva la ruta, el alojamiento propio y el año corregido', () => {
  const d = { destinos, itinerario: saul, alojamiento_propio: true, dias: { min: 6, max: 6 }, fecha: { precision: 'exacta', desde: '2026-01-13', hasta: '2026-01-18' }, personas: 2 };
  const r = armarReporteWa({ d, lead: null, conv: {}, mensajesN: 5, modelo: 'x', hoy: '2026-12-14' });
  assert.equal(r.paraLead.fecha_viaje, '2027-01-13 → 2027-01-18'); assert.equal(r.datos.viaje.ruta.destinos.length, 3); assert.equal(r.datos.viaje.alojamiento_propio, true);
  assert.match(r.texto, /Día 3: Valle Sagrado con Maras y Moray \(duerme en Aguas Calientes\)/);
});
test('un reporte viejo, sin itinerario, sigue andando', () => assert.equal(armarReporteWa({ d: { destinos: ['Cusco'] }, conv: {}, mensajesN: 1, modelo: 'x' }).datos.viaje.ruta, null));
test('pegar chat: usa el día por día', () => {
  const r = normalizarLectura({ pedido: { nombre: 'Saul', pasajeros: 2, dias: 6, fecha_inicio: '2026-01-13', fecha_fin: '2026-01-18', destinos: [{ ciudad: 'Cusco', noches: 5 }], itinerario: saul } }, 'chat', '2026-12-14');
  assert.equal(r.pedido.fecha_inicio, '2027-01-13'); assert.equal(r.pedido.fecha_fin, '2027-01-18'); assert.equal(r.pedido.excursiones.length, 5);
});
console.log(`${n} tests ok`);
