// Fotos de la propuesta (ct-fotos.js): un paso con lugar lleva su foto, un traslado o una comida no, y ninguna se repite.
// Uso: node crm/probar-fotos.mjs
import assert from 'node:assert/strict';
import { pasoConLugar, registroFotos, reservadasDe, refotografiar, fotografiarDia } from '../functions/_lib/ct-fotos.js';
import { fotosDe, paradasDe } from '../functions/_lib/ct-mapa.js';

let n = 0;
const test = (nombre, fn) => { try { fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e.message); process.exitCode = 1; } };
const paso = (title, text = '') => ({ time: '', title, text, image: '' });
const ids = (title, ctx = 'x', text = '') => pasoConLugar({ title, text }, ctx).map((x) => x.id);

test('un paso con un lugar lleva su foto', () => {
  assert.deepEqual(ids('Huaca Pucllana', 'Lima'), ['huaca-pucllana']);
  assert.deepEqual(ids('Plaza de Armas y centro histórico', 'Lima'), ['plaza-armas-lima']);
  assert.deepEqual(ids('Parque del Amor en Miraflores', 'Lima')[0], 'parque-amor');
  assert.deepEqual(ids('Mirador de la Cruz del Cóndor', 'Arequipa'), ['cruz-condor']);
  assert.deepEqual(ids('Plaza, artesanía y museo de Taquile', 'Puno Amantaní')[0], 'taquile-plaza');
  assert.deepEqual(ids('Tiempo libre en la Feria Artesanal El Chaco', 'Ica'), ['el-chaco']);
});
test('traslados, buses, recojos, embarques y check-in no llevan foto', () => {
  for (const t of ['Bus de Lima a Ica', 'De Ica a Paracas', 'Recepción en Ica y check-in', 'Recojo en Puno', 'Embarque en los deslizadores', 'Salida de Arequipa', 'Rumbo a Taquile',
    'Tren Ollantaytambo → Aguas Calientes', 'Bus a la ciudadela', 'Regreso a Puno', 'Llegada a Cusco', 'Fin en la Plaza San Francisco', 'Check-out del hotel', 'Regreso al hotel']) assert.deepEqual(ids(t, 'Lima Ica Puno Cusco'), [], t);
});
test('las comidas no llevan foto, salvo el pueblo donde se come', () => {
  assert.deepEqual(ids('Almuerzo buffet en Urubamba', 'Cusco'), []);
  assert.deepEqual(ids('Almuerzo en Taquile', 'Puno'), []);
  assert.deepEqual(ids('Desayuno en Chivay', 'Arequipa'), ['chivay']);
});
test('una llegada a un sitio concreto sí lleva foto; a una ciudad, no', () => {
  assert.deepEqual(ids('Llegada a Taquile', 'Puno'), ['taquile']);
  assert.deepEqual(ids('Llegada a Amantaní', 'Puno'), ['amantani']);
  assert.deepEqual(ids('Llegada a Cusco', 'Cusco'), []);
});
test('"Plaza de Armas" lleva la foto de la ciudad del día', () => {
  assert.deepEqual(ids('Plaza de Armas y Catedral', 'Cusco'), ['cusco']);
  assert.deepEqual(ids('Plaza de Armas y centro histórico', 'Lima'), ['plaza-armas-lima']);
});

// Excepción del 17/12/2026: en el día de Machu Picchu el tren, el bus de subida y Aguas Calientes llevan foto.
const mp = (title, ctx = 'Cusco') => pasoConLugar({ title, text: '' }, ctx, { mp: true }).map((x) => x.id);
test('camino a Machu Picchu: tren, bus de subida y Aguas Calientes llevan su foto', () => {
  assert.deepEqual(mp('Tren de Ollantaytambo a Aguas Calientes'), ['tren']);
  assert.deepEqual(mp('Tren Ollantaytambo → Aguas Calientes'), ['tren']);
  assert.deepEqual(mp('Tren de regreso a Ollantaytambo'), ['tren']);
  assert.deepEqual(mp('Bus de subida a Machu Picchu'), ['bus-machu-picchu']);
  assert.deepEqual(mp('Bus a la ciudadela'), ['bus-machu-picchu']);
  assert.deepEqual(mp('Subida en bus (Consettur)'), ['bus-machu-picchu']);
  assert.deepEqual(mp('Llegada a Aguas Calientes'), ['aguas-calientes']);
  assert.deepEqual(mp('Almuerzo en Aguas Calientes'), ['aguas-calientes']);
  assert.deepEqual(mp('Noche en Aguas Calientes'), ['aguas-calientes']);
  assert.deepEqual(mp('Visita guiada a Machu Picchu'), ['machu-picchu']);
});
test('camino a Machu Picchu: un traslado común sigue sin foto', () => {
  for (const t of ['Traslado a la estación de tren de Ollantaytambo', 'Recojo en tu hotel', 'Traslado de Ollantaytambo a Cusco', 'Traslado al hotel en Aguas Calientes', 'Regreso a Cusco']) assert.deepEqual(mp(t), [], t);
});
test('fuera del día de Machu Picchu el tren y el bus siguen sin foto', () => {
  for (const t of ['Tren a Puno', 'Bus a la ciudadela', 'Consettur']) assert.deepEqual(ids(t, 'Cusco'), [], t);
});
test('un día de Machu Picchu: tren, bus y ciudadela con foto, ninguna repetida', () => {
  const r = fotografiarDia(registroFotos(new Set(['machu-picchu', 'valle-sagrado'])), {
    momentos: ['Recojo en tu hotel', 'Tren de Ollantaytambo a Aguas Calientes', 'Bus de subida a Machu Picchu', 'Visita guiada a Machu Picchu', 'Almuerzo en Aguas Calientes', 'Tren de regreso a Ollantaytambo', 'Traslado a Cusco'].map((t) => paso(t)),
    delNombre: ['machu-picchu'], propios: ['machu-picchu'], enPasos: [], ctx: 'Cusco',
  });
  const fotos = r.momentos.map((m) => m.image);
  assert.deepEqual(fotos.map((u) => (u ? u.replace(/^.*\//, '').replace(/-\d+\.webp$/, '') : '')), ['', 'tren', 'bus-machu-picchu', 'machu-picchu', 'aguas-calientes', 'tren', '']);
  const todas = [...fotos, r.foto, ...r.galeria.map((g) => g.src)].filter(Boolean);
  assert.equal(new Set(todas).size, todas.length, todas.join());
});

// #40 (21/12/2026): el tren de ida en Vistadome Observatory lleva la foto de su vagón observatorio, no la del tren común.
test('camino a Machu Picchu: el Vistadome Observatory lleva su propia foto', () => {
  assert.deepEqual(mp('Tren Vistadome Observatory a Aguas Calientes'), ['vistadome-observatory']);
  assert.deepEqual(mp('Tren de regreso a Ollantaytambo'), ['tren']);
  assert.deepEqual(fotosDe('vistadome-observatory').map((u) => u.replace(/^.*\//, '')), ['vistadome-observatory-1.webp']);
  for (const t of ['Vistadome Observatory', 'Tren Vistadome Observatory']) assert.deepEqual(ids(t, 'Cusco'), [], t);
});

test('el registro no repite fotos y guarda la primera de cada capítulo', () => {
  const r = registroFotos(new Set(['lima']));
  const sacadas = [];
  for (let i = 0; i < 12; i++) { const u = r.usar(r.nueva(['lima'])); if (u) sacadas.push(u); }
  assert.equal(new Set(sacadas).size, sacadas.length);
  assert.ok(!sacadas.includes(fotosDe('lima')[0]), 'la primera es del capítulo');
  assert.equal(sacadas.length, fotosDe('lima').length - 1);
  assert.equal(r.nueva(['lima'], { capitulo: true }), fotosDe('lima')[0]);
});

// Una propuesta mínima: Lima, un día de city tour, un día libre y la vuelta.
const dia = (n, ciudad, kind, titulo, lugares, momentos = []) => ({ t: 'dia', dia: n, kind, ciudad, empieza_en: ciudad, lugares, ruta: lugares, titulo, lugar: ciudad, momentos, galeria: [], foto: 'https://x/otra.webp' });
const viaje = () => ({
  portada: { foto: fotosDe('machu-picchu')[1] },
  ciudades: [{ nombre: 'Lima', noches: 4, foto: '' }],
  flujo: [{ t: 'cap', ciudad: 'Lima', tramo: 1, foto: '' },
    dia(1, 'Lima', 'llegada', 'Llegas a Lima', []),
    dia(2, 'Lima', 'principal', 'Centro histórico y Miraflores', [], [paso('Recojo en tu hotel'), paso('Huaca Pucllana'), paso('Plaza de Armas y centro histórico'), paso('Parque del Amor en Miraflores'), paso('Almuerzo en Miraflores')]),
    dia(3, 'Lima', 'libre', 'Día libre', []), dia(4, 'Lima', 'regreso', 'Fin del viaje', [])],
});
test('refotografiar: cada paso con lugar, su foto; nada se repite; el texto no cambia', () => {
  const v = viaje(), r = refotografiar(v);
  const d2 = r.flujo[2];
  assert.deepEqual(d2.momentos.map((m) => !!m.image), [false, true, true, true, false]);
  assert.match(d2.momentos[1].image, /huaca-pucllana-/);
  assert.match(d2.momentos[2].image, /plaza-armas-lima-/);
  const todas = [r.ciudades[0].foto, ...r.flujo.flatMap((x) => (x.t === 'dia' ? [x.foto, ...x.momentos.map((m) => m.image), ...x.galeria.map((g) => g.src)] : [])), ...paradasDe(r).map((p) => fotosDe(p.id)[0])].filter(Boolean);
  const dups = todas.filter((u, i) => todas.indexOf(u) !== i);
  // el capítulo, la tarjeta y el mapa comparten la primera de Lima: es la misma foto, no una repetición
  assert.deepEqual([...new Set(dups)], [fotosDe('lima')[0]], dups.join());
  assert.deepEqual(JSON.parse(JSON.stringify(r, (k, x) => (/^(foto|image|src|galeria)$/.test(k) ? undefined : x))), JSON.parse(JSON.stringify(v, (k, x) => (/^(foto|image|src|galeria)$/.test(k) ? undefined : x))));
});
test('refotografiar: el mapa y el capítulo quedan con la primera foto del lugar', () => {
  const r = refotografiar(viaje());
  assert.equal(r.flujo[0].foto, fotosDe('lima')[0]);
  assert.ok(reservadasDe(r).has('lima'));
});

test('refotografiar una propuesta vieja (días sin ciudad ni lugares): toma la ciudad del capítulo', () => {
  const v = { portada: { foto: '' }, ciudades: [{ nombre: 'Aguas Calientes', noches: 1, foto: '' }], flujo: [{ t: 'cap', ciudad: 'Aguas Calientes', foto: '' },
    { t: 'dia', dia: 2, kind: 'principal', titulo: 'Subida a Machu Picchu y visita guiada', momentos: [paso('Bus a la ciudadela'), paso('Visita guiada a Machu Picchu'), paso('Tren de regreso a Cusco')], galeria: [], foto: 'https://x/vieja.webp' }] };
  const r = refotografiar(v), m = r.flujo[1].momentos.map((x) => x.image.replace(/^.*\//, '').replace(/-\d+\.webp$/, ''));
  assert.deepEqual(m, ['bus-machu-picchu', 'machu-picchu', 'tren']);
  assert.equal(r.flujo[1].ciudad, undefined, 'el día no se toca');
});

console.log(`${n} tests ok`);
