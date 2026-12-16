// Un full day cuya ficha web viene en dos secciones es UN día (caso real: Stiven, pedido 33, 16/12/2026).
// Ica-Paracas-Huacachina desde Lima: Paracas de mañana y Ica de tarde, vuelta a Lima a la noche. Uso: node crm/probar-full-day.mjs
import assert from 'node:assert/strict';
import { armarDatos } from '../functions/_lib/ct-propuesta-datos.js';

let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e.message); process.exitCode = 1; } };
const paso = (hora, titulo, texto) => ({ hora, titulo, texto, foto: '' });
const dia = (d, pasos) => ({ dia: d, ciudad: 'Ica', titulo: `Día ${d}`, relato: '', foto: '', pasos: JSON.stringify(pasos) });
const web = [
  { id: 'ica-full', tipo: 'tour', nombre: 'Ica, Paracas y Huacachina Full Day desde Lima', dias: 2, ciudad_base: 'Ica', activo: 1, resumen: '', incluye: '[]', fotos: '[]',
    dias_detalle: [dia(1, [paso('4:30 am', 'Salimos de Lima', 'Rumbo al sur.'), paso('', 'Islas Ballestas', 'Lobos marinos.')]),
      dia(2, [paso('Tarde', 'Rumbo a Ica', 'Seguimos a Ica.'), paso('', 'El oasis de Huacachina', 'Dunas.'), paso('7:30 pm', 'Regreso a Lima', 'Volvemos.')])] },
  { id: 'city-tour', tipo: 'tour', nombre: 'City Tour Cusco', dias: 1, ciudad_base: 'Cusco', activo: 1, resumen: '', incluye: '[]', fotos: '[]',
    dias_detalle: [dia(1, [paso('13:30', 'Qoricancha', 'El templo del sol.')])] },
];
const catalogo = { hoteles: [], servicios: [
  { id: 91, nombre: 'ICA - PARACAS HUACACHINA FULL DAY (SALIDA DESDE LIMA)', ciudad: 'Ica', tipo: 'tour', duracion: 'FULL DAY', web_id: 'ica-full' },
  { id: 1, nombre: 'City Tour Cusco', ciudad: 'Cusco', tipo: 'tour', duracion: 'Medio día', web_id: 'city-tour' },
] };
const L = (id, d, x) => ({ id, dia: d, orden: id, tipo: 'tour', cantidad: 1, venta_cent: 5000, ...x });
const vista = {
  cotizacion: { id: 1, version: 1, estado: 'borrador', config: {} },
  pedido: { id: 33, nombre: 'Stiven', pasajeros: 2, fecha_inicio: '2026-12-23', fecha_fin: '2026-12-26', dias: 4, categoria_hotel: 'sin_hotel',
    destinos: [{ ciudad: 'Lima', noches: 2 }, { ciudad: 'Cusco', noches: 1 }] },
  lineas: [
    L(1, 2, { servicio_id: 91, descripcion: 'ICA - PARACAS HUACACHINA FULL DAY (SALIDA DESDE LIMA)' }),
    L(2, 3, { tipo: 'manual', descripcion: 'Avión Lima → Cusco', venta_cent: 9000 }),
    L(3, 3, { servicio_id: 1, descripcion: 'City Tour Cusco' }),
  ],
  totales: { modo: 'componentes', venta_cent: 20000, problemas: 0 }, pendientes: {},
};
const datos = armarDatos({ vista, catalogo, web, hoy: '2026-12-14' });
const D = (k) => datos.flujo.find((x) => x.t === 'dia' && x.dia === k);
const titulos = (k) => (D(k).momentos || []).map((m) => m.title);

await test('el full day entero cae en su día: Paracas de mañana y Huacachina de tarde', () => {
  assert.deepEqual(titulos(2), ['Salimos de Lima', 'Islas Ballestas', 'Rumbo a Ica', 'El oasis de Huacachina', 'Regreso a Lima']);
});
await test('el día siguiente no arrastra la tarde de Ica', () => {
  assert.ok(!titulos(3).some((t) => /Ica|Huacachina|Lima/.test(t)), titulos(3).join(' | '));
  assert.ok(titulos(3).includes('Qoricancha'));
});
await test('el full day no se titula "día 1 de 2"', () => {
  assert.ok(!/de 2/.test(D(2).lugar || ''), D(2).lugar);
});
await test('Cusco empieza después del día de Ica, cuando el pedido tiene 2 noches en Lima', () => {
  const orden = datos.flujo.filter((x) => x.t === 'cap' || x.t === 'dia').map((x) => (x.t === 'cap' ? x.ciudad : `d${x.dia}`));
  assert.ok(orden.indexOf('Cusco') > orden.indexOf('d2'), orden.join(' '));
});
console.log(`${n} tests ok`);
