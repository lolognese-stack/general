// El orden y el contenido de la propuesta (caso real: Saul, 14/12/2026). Uso: node crm/probar-propuesta-orden.mjs
// City tour -> Valle Sagrado terminando en Aguas Calientes -> Machu Picchu -> cuatrimotos, con alojamiento propio.
import assert from 'node:assert/strict';
import { armarDatos, datosParaIA, validarTextos, FOTO_RESPALDO } from '../functions/_lib/ct-propuesta-datos.js';
import { fotosDe, paradasDe } from '../functions/_lib/ct-mapa.js';
import { renderPagina } from '../functions/_lib/propuesta-pagina.js';

let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e.message); process.exitCode = 1; } };
const paso = (hora, titulo, texto, foto = '') => ({ hora, titulo, texto, foto });
const dia = (d, pasos, foto = '', ciudad = 'Cusco') => ({ dia: d, ciudad, titulo: `Día ${d}`, relato: '', foto, pasos: JSON.stringify(pasos) });
const tour = (id, nombre, dias, fotos, dias_detalle, extra = {}) => ({ id, tipo: 'tour', nombre, dias, ciudad_base: 'Cusco', activo: 1, resumen: '', incluye: '[]', fotos: JSON.stringify(fotos), dias_detalle, ...extra });
const web = [
  tour('city-tour', 'City Tour Cusco', 1, ['https://x.test/cusco.jpg'], [dia(1, [paso('08:30', 'Qoricancha', 'El templo del sol.')])]),
  tour('valle-sagrado-tradicional', 'Valle Sagrado Tradicional', 1, ['https://x.test/valle.jpg'], [dia(1, [paso('7:00', '', 'Te recogemos.'), paso('', '', 'Visitamos Pisac.'), paso('', '', 'Visitamos Ollantaytambo.'), paso('', '', 'Es hora de regresar a Cusco por un camino diferente, con parada en Chinchero.'), paso('6:30 pm', '', 'Llegamos a Cusco a las 6:30 pm.')])]),
  tour('mapi-2d', 'Machu Picchu 2D/1N', 2, ['https://x.test/mp0.jpg'], [dia(1, [paso('', 'Tren', 'Vamos a Aguas Calientes.')]), dia(2, [paso('', 'Bus a la ciudadela', 'Subimos en zigzag.', 'https://x.test/mp2.jpg?a=1&amp;b=2'), paso('', 'Visita guiada', 'Plaza Principal y Reloj Solar.')], 'https://x.test/mp2.jpg?a=1&amp;b=2')], { incluye: '["Programa de 2 días y 1 noche"]' }),
  tour('cuatri', 'Cuatrimotos en Valle Rojo + Montaña de Colores', 1, ['https://x.test/cuatri.jpg'], []),
];
const catalogo = { hoteles: [], servicios: [
  { id: 1, nombre: 'City Tour Cusco', ciudad: 'Cusco', tipo: 'tour', duracion: 'Medio día', web_id: 'city-tour', incluye: 'Guía' },
  { id: 34, nombre: 'Valle Sagrado Tradicional', ciudad: 'Cusco', tipo: 'tour', duracion: 'Full day', web_id: 'valle-sagrado-tradicional' },
  { id: 92, nombre: 'Machu Picchu desde Aguas Calientes (tren Expedition) + regreso a Cusco', ciudad: 'Aguas Calientes', tipo: 'paquete', duracion: 'Día completo', web_id: 'mapi-2d', web_dia: 2, incluye: 'Bus subida y bajada, entrada a Machu Picchu, guía inglés-español, tren Expedition' },
  { id: 54, nombre: 'Cuatrimotos Montaña de Colores + Valle Rojo', ciudad: 'Cusco', tipo: 'tour', duracion: 'Full day', web_id: 'cuatri' },
] };
const L = (id, d, x) => ({ id, dia: d, orden: id, tipo: 'tour', cantidad: 1, venta_cent: 5000, ...x });
const vista = (extra = {}) => ({
  cotizacion: { id: 1, version: 1, estado: 'borrador', config: {} },
  pedido: { id: 32, nombre: 'Saul', pasajeros: 2, fecha_inicio: '2027-01-13', fecha_fin: '2027-01-18', dias: 6, categoria_hotel: 'sin_hotel',
    destinos: [{ ciudad: 'Cusco', noches: 2 }, { ciudad: 'Aguas Calientes', noches: 1 }, { ciudad: 'Cusco', noches: 2 }], ...extra },
  lineas: [
    L(1, 1, { servicio_id: 1, descripcion: 'City Tour Cusco' }),
    L(2, 3, { servicio_id: 34, descripcion: 'Valle Sagrado Tradicional' }),
    L(3, 3, { tipo: 'manual', descripcion: 'Tren Ollantaytambo → Aguas Calientes (compartido)', venta_cent: 0, sin_confirmar: 1 }),
    L(4, 4, { tipo: 'paquete', servicio_id: 92, descripcion: 'Machu Picchu desde Aguas Calientes (tren Expedition) + regreso a Cusco' }),
    L(5, 5, { servicio_id: 54, descripcion: 'Cuatrimotos Montaña de Colores + Valle Rojo' }),
  ],
  totales: { modo: 'componentes', venta_cent: 20000, problemas: 0 }, pendientes: {},
});
const armar = (v = vista(), extra = {}) => armarDatos({ vista: v, catalogo, web, hoy: '2026-12-14', ...extra });
const D = (d, k) => d.flujo.find((x) => x.t === 'dia' && x.dia === k);

await test('el Valle Sagrado se lee antes de Aguas Calientes y Machu Picchu antes de volver a Cusco', () => {
  const orden = armar().flujo.map((x) => (x.t === 'cap' ? x.ciudad : `d${x.dia}`));
  assert.deepEqual(orden, ['Cusco', 'd1', 'd2', 'd3', 'Aguas Calientes', 'd4', 'Cusco', 'd5', 'd6']);
});
await test('el día de Machu Picchu trae el cronograma y la foto del día 2 de su ficha', () => {
  const d = D(armar(), 4);
  assert.deepEqual(d.momentos.map((m) => m.title), ['Bus a la ciudadela', 'Visita guiada']);
  assert.ok(fotosDe('machu-picchu').includes(d.foto), d.foto);
  assert.ok(d.momentos.every((m) => !m.image || /fotos\/(machu-picchu|bus-machu-picchu|tren)-/.test(m.image)));
  assert.ok(!d.chips.includes('Programa de 2 días y 1 noche'));
  assert.ok(d.chips.includes('entrada a Machu Picchu'));
});
await test('si esa noche duerme en Aguas Calientes, el Valle Sagrado no vuelve a Cusco y el tren va al final', () => {
  const m = D(armar(), 3).momentos.map((x) => x.title || x.text);
  assert.ok(!m.some((x) => /regresar a Cusco|Llegamos a Cusco/.test(x)), m.join(' | '));
  assert.equal(m[m.length - 1], 'Tren Ollantaytambo → Aguas Calientes');
  assert.ok(fotosDe('valle-sagrado').includes(D(armar(), 3).foto));
});
await test('el Valle Sagrado que sigue en tren termina en Ollantaytambo, sin saltar a otro pueblo después', () => {
  const w = web.map((x) => (x.id !== 'valle-sagrado-tradicional' ? x : { ...x, dias_detalle: [dia(1, [paso('06:30 am', 'Recojo', ''), paso('', 'Moray', ''), paso('14:00', 'Ollantaytambo', ''), paso('15:45', 'Pisac', ''), paso('17:00', 'Regreso a Cusco', '')])] }));
  const ver = (v) => D(armarDatos({ vista: v, catalogo, web: w, hoy: '2026-12-14' }), 3).momentos.map((m) => m.title);
  assert.deepEqual(ver(vista()), ['Recojo', 'Moray', 'Ollantaytambo', 'Tren Ollantaytambo → Aguas Calientes']);
  const v = vista({ destinos: [{ ciudad: 'Cusco', noches: 5 }] }); v.lineas = v.lineas.filter((l) => l.id === 2);
  assert.equal(ver(v).length, 5);
});
await test('el city tour del día de llegada va en el turno tarde de su ficha; otro día, a la mañana', () => {
  const w = web.map((x) => (x.id !== 'city-tour' ? x : { ...x, dias_detalle: [dia(1, [paso('08:30', 'Plaza', 'Recojo en tu hotel (turno tarde: 13:30). Empezamos.'), paso('', 'Qoricancha', ''), paso('13:00', 'Fin', '')])] }));
  const ver = (v, k) => D(armarDatos({ vista: v, catalogo, web: w, hoy: '2026-12-14' }), k).momentos;
  assert.deepEqual(ver(vista(), 1).map((m) => m.time), ['13:30', '', '18:00']); assert.equal(ver(vista(), 1)[0].text, 'Recojo en tu hotel. Empezamos.');
  const v = vista(); v.lineas[0].dia = 2; assert.equal(ver(v, 2)[0].time, '08:30');
});
await test('una fila de precio entera sin cargar dice "A confirmar", no "USD 0"', () => {
  const v = vista(); v.lineas.push(L(20, 6, { tipo: 'manual', descripcion: 'Vuelo Cusco → Lima', venta_cent: 0, sin_confirmar: 1 }));
  assert.ok(!/USD 0\b/.test(renderPagina(armar(v), { slug: 'x', hoy: '2026-12-14' })));
});
await test('sin noche afuera, el Valle Sagrado conserva el regreso a Cusco', () => {
  const v = vista({ destinos: [{ ciudad: 'Cusco', noches: 5 }] }); v.lineas = v.lineas.filter((l) => l.id === 2);
  assert.ok(D(armar(v), 3).momentos.some((m) => /regresar a Cusco/.test(m.text)));
});
await test('un recojo del aeropuerto o del hotel va antes del tour', () => {
  const v = vista(); v.lineas.push(L(9, 1, { tipo: 'traslado', descripcion: 'Recojo aeropuerto de Cusco' }));
  assert.equal(D(armar(v), 1).momentos[0].title, 'Recojo aeropuerto de Cusco');
});
await test('ningún capítulo usa la foto de otro lugar: Aguas Calientes muestra Machu Picchu', () => {
  const d = armar();
  for (const x of [...d.ciudades, ...d.flujo.filter((y) => y.t === 'cap')]) assert.notEqual(x.foto, FOTO_RESPALDO, x.nombre || x.ciudad);
  assert.match(d.flujo.find((x) => x.t === 'cap' && x.ciudad === 'Aguas Calientes').foto, /fotos\/machu-picchu-/);
});
await test('con un destino desconocido se usa la foto de lo que se hace ahí', () => {
  const v = vista({ destinos: [{ ciudad: 'Cusco', noches: 2 }, { ciudad: 'Pueblo Nuevo', noches: 1 }, { ciudad: 'Cusco', noches: 2 }] });
  assert.equal(armar(v).ciudades[1].foto, 'https://x.test/valle.jpg');   // no está en el banco: la de la ficha de esa estadía
});
await test('alojamiento propio: ni "Hotel a confirmar" ni alojamiento entre lo incluido', () => {
  const d = armar(); const html = renderPagina(d, { slug: 'x', hoy: '2026-12-14' });
  assert.ok(!/Hotel a confirmar/.test(html)); assert.match(html, /<b>No incluye:<\/b> Alojamiento/); assert.match(d.incluye.no_incluye, /Alojamiento/);
});
await test('el último día no promete un traslado al aeropuerto que no está en la cotización', () => {
  assert.ok(!/aeropuerto|traslado/i.test(D(armar(), 6).relato), D(armar(), 6).relato);
  const v = vista(); v.lineas.push(L(9, 6, { tipo: 'traslado', descripcion: 'Traslado aeropuerto de Cusco' }));
  assert.match(D(armar(v), 6).titulo, /aeropuerto/);
});
await test('los destinos son lo que se conoce, en orden: Cusco dos veces es uno y Aguas Calientes va con Machu Picchu', () => {
  const d = armar();
  assert.deepEqual(paradasDe(d).map((p) => p.nombre), ['Cusco', 'Valle Sagrado', 'Machu Picchu', 'Montaña de Colores']);
  assert.equal(d.viaje.destinos, 4); assert.match(d.final.stats, /4 destinos/);
});
await test('un lugar sin ficha de la web igual tiene su foto', () => { const v = vista(); v.lineas[1] = L(2, 3, { tipo: 'manual', descripcion: 'Laguna Humantay' }); assert.ok(fotosDe('humantay').includes(D(armar(v), 3).foto)); });
await test('lo que no tiene precio dice "A confirmar", no "Incluido"', () => {
  const html = renderPagina(armar(), { slug: 'x', hoy: '2026-12-14' });
  const li = html.match(/<li><span>Tren Ollantaytambo[\s\S]*?<\/li>/)[0];
  assert.match(li, /A confirmar/); assert.ok(!/Incluido/.test(li));
});
await test('la IA recibe los pasos reales de cada día, dónde empieza y dónde duerme', () => {
  const ia = datosParaIA(armar());
  const d3 = ia.dias.find((x) => x.dia === 3), d4 = ia.dias.find((x) => x.dia === 4);
  assert.match(d3.pasos.join(' '), /Pisac/); assert.equal(d3.empieza_en, 'Cusco'); assert.equal(d3.duerme_en, 'Aguas Calientes');
  assert.match(d4.pasos.join(' '), /Visita guiada/); assert.equal(d4.empieza_en, 'Aguas Calientes');
  assert.deepEqual(ia.ciudades.map((c) => c.tramo), [1, 2, 3]);
});
await test('los textos de la IA van por tramo: dos estadías en Cusco no comparten texto', () => {
  const base = armar();
  const textos = validarTextos({ recorrido: 'r', final: { titulo: 't', nota: '' }, dias: [], ciudades: [{ tramo: 1, nombre: 'Cusco', titulo: 'Llegar', linea: '', copy: '' }, { tramo: 2, nombre: 'Aguas Calientes', titulo: 'Al pie', linea: '', copy: '' }, { tramo: 3, nombre: 'Cusco', titulo: 'Volver', linea: '', copy: '' }] }, base);
  const d = armar(vista(), { textos });
  assert.deepEqual(d.ciudades.map((c) => c.titulo), ['Llegar', 'Al pie', 'Volver']);
  assert.deepEqual(d.flujo.filter((x) => x.t === 'cap').map((x) => x.titulo), ['Llegar', 'Al pie', 'Volver']);
});
console.log(`${n} tests ok`);
