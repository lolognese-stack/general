// Banco de fotos y mapa del recorrido (ct-mapa.js). Uso: node crm/probar-mapa.mjs
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { LUGARES, MARCOS, BASE_FOTOS, fotosDe, lugaresDe, lugarDeCiudad, paradasDeActividad, paradasDe, recorridoHtml, mapaSvg, proyectar, fotoSegura } from '../functions/_lib/ct-mapa.js';
import { FUENTES } from './banco-fotos/fuentes.mjs';

let n = 0;
const test = (nombre, fn) => { try { fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e.message); process.exitCode = 1; } };
const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'p-assets');
const ids = (t) => lugaresDe(t).map((x) => x.id);

test('cada foto del banco existe, y no sobra ninguna', () => {
  const esperadas = new Set(LUGARES.flatMap((x) => fotosDe(x.id)).map((u) => u.slice(BASE_FOTOS.length + 1)));
  for (const f of esperadas) assert.ok(existsSync(path.join(raiz, 'fotos', f)), f);
  for (const f of readdirSync(path.join(raiz, 'fotos'))) assert.ok(esperadas.has(f), `sobra ${f}`);
  for (const x of LUGARES) assert.equal(x.n, (FUENTES[x.id] || []).length, x.id);
});
test('los fondos del mapa existen y los lugares caen adentro', () => {
  for (const m of Object.keys(MARCOS)) assert.ok(existsSync(path.join(raiz, `ll-relieve-${m}.svg`)));
  for (const x of LUGARES.filter((y) => y.ll)) { const p = proyectar(MARCOS.peru, ...x.ll); assert.ok(p.x > 0 && p.x < MARCOS.peru.w && p.y > 0 && p.y < MARCOS.peru.h, x.id); }
});
test('cada lugar se reconoce por su nombre', () => { for (const x of LUGARES.filter((y) => y.tipo !== 'detalle')) assert.ok(ids(x.nombre).includes(x.id), x.id); });
test('paradas de una actividad: lo que se visita, no de dónde sale', () => {
  assert.deepEqual(paradasDeActividad('Machu Picchu desde Aguas Calientes (tren Expedition) + regreso a Cusco'), ['machu-picchu']);
  assert.deepEqual(paradasDeActividad('Valle Sagrado VIP + Maras Moray'), ['valle-sagrado']);
  assert.deepEqual(paradasDeActividad('Cuatrimotos Montaña de Colores + Valle Rojo'), ['montana-colores']);
  assert.deepEqual(paradasDeActividad('Montaña de 7 Colores'), ['montana-colores']);
  assert.deepEqual(paradasDeActividad('City Tour Cusco'), ['cusco']);
  assert.deepEqual(paradasDeActividad('Valle Sagrado VIP + Machu Picchu 2D/1N', { parte: 1, de: 2 }), ['valle-sagrado']);
  assert.deepEqual(paradasDeActividad('Valle Sagrado VIP + Machu Picchu 2D/1N', { parte: 2, de: 2 }), ['machu-picchu']);
  assert.deepEqual(paradasDeActividad('Lago Titicaca: Uros y Taquile (full day)'), ['titicaca']);
});
test('un lugar sin foto propia no toma la de otro', () => { for (const t of ['San Blas', 'Mirador de Carmen Alto', 'Mirador de Taray']) assert.deepEqual(ids(t), [], t); });
test('cada lugar de los pasos tiene su foto propia', () => {
  for (const [t, id] of [['Qoricancha', 'qoricancha'], ['Tambomachay', 'tambomachay'], ['Puka Pukara y Cristo Blanco', 'puka-pukara'], ['Huaca Pucllana', 'huaca-pucllana'], ['El Candelabro de Paracas', 'candelabro'],
    ['Lobos marinos en las Islas Ballestas', 'lobos-marinos'], ['Aves y pingüinos de Humboldt', 'pinguino-humboldt'], ['Mirador de la Cruz del Cóndor', 'cruz-condor'], ['Reserva de Salinas y Aguada Blanca', 'salinas-arequipa'],
    ['Plaza, artesanía y museo de Taquile', 'taquile-plaza'], ['Abra La Raya', 'abra-la-raya'], ['Raqchi', 'raqchi'], ['Andahuaylillas', 'andahuaylillas'], ['Pucará', 'pucara'], ['Desayuno en Chivay', 'chivay']]) assert.ok(lugaresDe(t, 'x').some((x) => x.id === id), t);
});
test('"Plaza de Armas" es la de la ciudad del día, no siempre la del Cusco', () => {
  assert.deepEqual(lugaresDe('Plaza de Armas y centro histórico', 'Lima').map((x) => x.id), ['plaza-armas-lima']);
  assert.deepEqual(lugaresDe('Plaza de Armas y Catedral', 'Cusco').map((x) => x.id), ['cusco']);
  assert.ok(!lugaresDe('Plaza de Armas', 'Arequipa').length);
  assert.deepEqual(lugaresDe('Paseo por la Plaza de Armas del Cusco').map((x) => x.id), ['cusco']);
});
test('Taquile y Amantaní no se pisan; Pucllana no es Cusco', () => {
  assert.deepEqual(lugaresDe('Templos de Pachatata y Pachamama').map((x) => x.id), ['amantani']);
  assert.ok(lugaresDe('Plaza de Taquile', 'Puno').some((x) => x.id === 'taquile-plaza'));
  assert.ok(!lugaresDe('Huaca Pucllana', 'Lima').some((x) => x.id === 'cusco'));
});

const dia = (d, lugares, empieza_en, duerme_en, ruta = lugares) => ({ t: 'dia', dia: d, lugares, ruta, empieza_en, duerme_en });
const saul = { ciudades: [{ nombre: 'Cusco', noches: 2, propio: true }, { nombre: 'Aguas Calientes', noches: 1, propio: true }, { nombre: 'Cusco', noches: 2, propio: true }],
  flujo: [dia(1, ['cusco'], 'Cusco', 'Cusco'), dia(2, ['maras'], 'Cusco', 'Cusco'), dia(3, ['valle-sagrado'], 'Cusco', 'Aguas Calientes', ['chinchero', 'moray', 'maras', 'valle-sagrado', 'ollantaytambo']), dia(4, ['machu-picchu'], 'Aguas Calientes', 'Cusco', ['machu-picchu', 'ollantaytambo']), dia(5, ['montana-colores'], 'Cusco', 'Cusco'), dia(6, [], 'Cusco', '')] };
const pais = { ciudades: [['Lima', 2], ['Arequipa', 2], ['Puno', 1], ['Cusco', 3]].map(([nombre, noches]) => ({ nombre, noches, hotel: `Hotel ${nombre}` })),
  flujo: [dia(1, [], 'Lima', 'Lima'), dia(2, [], 'Lima', 'Lima'), dia(3, [], 'Lima', 'Arequipa'), dia(4, ['colca'], 'Arequipa', 'Arequipa'), dia(5, [], 'Arequipa', 'Puno'), dia(6, ['titicaca'], 'Puno', 'Cusco'), dia(7, ['valle-sagrado'], 'Cusco', 'Cusco'), dia(8, ['machu-picchu'], 'Cusco', 'Cusco'), dia(9, [], 'Cusco', '')] };

test('destinos en el orden en que se conocen; la noche en Aguas Calientes va con Machu Picchu', () => {
  const p = paradasDe(saul);
  assert.deepEqual(p.map((x) => x.nombre), ['Cusco', 'Maras', 'Valle Sagrado', 'Machu Picchu', 'Montaña de Colores']);
  assert.deepEqual(p[0].dias, [1, 6]); assert.equal(p[3].estadias[0].ciudad, 'Aguas Calientes');
});
// Desde el 21/12/2026 el recorrido es la lista sin mapa (mapaSvg sigue, por si vuelve).
const mapasDe = (d) => [mapaSvg(d, 'peru', paradasDe(d), ''), mapaSvg(d, 'cusco', paradasDe(d), '')].filter(Boolean).join('');
test('recorrido: lista 1, 2, 3 con cada destino abierto (foto, texto, noches), sin mapa ni nota de OSM', () => {
  const h = recorridoHtml(saul);
  assert.equal((h.match(/<svg/g) || []).length, 0); assert.doesNotMatch(h, /OpenStreetMap|<details/);
  assert.equal((h.match(/class="pa rv"/g) || []).length, 5);
  assert.equal((h.match(/class="pa__f"/g) || []).length, 5, 'cada destino con su foto grande');
  assert.match(h, /1 noche en Aguas Calientes · alojamiento por tu cuenta/);
  assert.equal((recorridoHtml(pais).match(/data-parada="cusco"/g) || []).length, 1, 'una vez, en la lista');
});
test('el mapa (guardado): uno solo en Cusco; Perú y Cusco en un viaje por el país', () => {
  const h = mapasDe(saul);
  assert.equal((h.match(/<svg/g) || []).length, 2);
  assert.equal((mapaSvg(saul, 'cusco', paradasDe(saul), '').match(/class="mp__p"/g) || []).length, 5);
});
test('ningún número ni etiqueta se pisa ni se sale del mapa', () => {
  const humantay = { ...saul, flujo: [...saul.flujo.slice(0, 5), dia(6, ['humantay'], 'Cusco', 'Cusco'), dia(7, ['choquequirao'], 'Cusco', '')] };
  for (const d of [saul, pais, humantay]) for (const svg of mapasDe(d).match(/<svg[\s\S]*?<\/svg>/g)) {
    const [x, y, w, h] = svg.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number), k = Number(svg.match(/--k:([\d.]+)/)[1]);
    const c = [...svg.matchAll(/class="mp__p"[^>]*><circle cx="([\d.-]+)" cy="([\d.-]+)"/g)].map((m) => [Number(m[1]), Number(m[2])]);
    // Con la letra del celular (25) ninguna etiqueta de destino queda cortada.
    for (const m of svg.matchAll(/<\/text><text x="([\d.-]+)" y="([\d.-]+)" text-anchor="(\w+)">([^<]+)</g)) {
      const an = m[4].length * 25 * 0.56 * k, x0 = m[3] === 'start' ? Number(m[1]) : m[3] === 'end' ? Number(m[1]) - an : Number(m[1]) - an / 2;
      assert.ok(x0 > x && x0 + an < x + w, `se corta "${m[4]}"`);
    }
    for (const [i, a] of c.entries()) { assert.ok(a[0] > x && a[0] < x + w && a[1] > y && a[1] < y + h); for (const b of c.slice(i + 1)) assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) > 29 * k, 'números pegados'); }
  }
});
test('una propuesta vieja, sin lugares guardados, también tiene mapa', () => {
  const d = { ciudades: [{ nombre: 'Cusco', noches: 2, hotel: 'H' }], flujo: [{ t: 'dia', dia: 1, lugar: 'Cusco · llegada', titulo: 'Llegada' }, { t: 'dia', dia: 2, lugar: 'Laguna Humantay', titulo: 'Un día de altura' }, { t: 'dia', dia: 3, lugar: 'regreso', titulo: 'Regreso' }] };
  assert.deepEqual(paradasDe(d).map((p) => p.id), ['cusco', 'humantay']);
});
test('propuesta vieja con un 2D/1N: el Valle Sagrado va antes que Machu Picchu', () => {
  const t = 'Machu Picchu 2D/1N Conexion Valle Sagrado · día';
  const d = { ciudades: [{ nombre: 'Cusco', noches: 3 }], flujo: [{ t: 'dia', dia: 1, lugar: 'Cusco · llegada' }, { t: 'dia', dia: 2, lugar: `${t} 1 de 2` }, { t: 'dia', dia: 3, lugar: `${t} 2 de 2` }, { t: 'dia', dia: 4, lugar: 'regreso' }] };
  assert.deepEqual(paradasDe(d).map((p) => p.id), ['cusco', 'valle-sagrado', 'machu-picchu']);
});
test('empezar en Aguas Calientes no pone Machu Picchu primero; Maras y Moray son una salida', () => {
  const d = { ciudades: [{ nombre: 'Aguas Calientes', noches: 1 }], flujo: [dia(1, ['ollantaytambo'], 'Aguas Calientes', 'Aguas Calientes'), dia(2, ['machu-picchu'], 'Aguas Calientes', '')] };
  assert.deepEqual(paradasDe(d).map((p) => p.id), ['ollantaytambo', 'machu-picchu']);
  assert.deepEqual(paradasDeActividad('Cuatrimotos Maras Moray'), ['maras']);
});
test('un destino que no está en el banco se lista igual; si ninguno se puede ubicar, no hay mapa', () => {
  const d = { ciudades: [{ nombre: 'Cusco', noches: 1 }, { nombre: 'Pueblo Nuevo', noches: 1 }], flujo: [dia(1, [], 'Cusco', 'Cusco'), dia(2, [], 'Cusco', 'Pueblo Nuevo'), dia(3, [], 'Pueblo Nuevo', '')] };
  assert.match(recorridoHtml(d, { assets: '' }), /Pueblo Nuevo/);
  assert.equal(recorridoHtml({ ciudades: [{ nombre: 'Pueblo Nuevo', noches: 1 }], flujo: [dia(1, [], 'Pueblo Nuevo', '')] }, { assets: '' }), '');
});
test('la foto vieja de respaldo (Puno) no queda en otro lugar', () => {
  const puno = 'https://lunallenatravel.vercel.app/assets/wp/2023/11/puno1-1024x445.jpg';
  assert.match(fotoSegura(puno, 'Machu Picchu'), /fotos\/machu-picchu-1/); assert.equal(fotoSegura(puno, 'Puno'), puno); assert.equal(fotoSegura('https://x.test/a.jpg', 'Cusco'), 'https://x.test/a.jpg');
});
test('el recorrido muestra una sola foto por parada', () => {
  const html = recorridoHtml(saul);
  for (const li of html.match(/<li[\s\S]*?<\/li>/g)) assert.ok((li.match(/<img/g) || []).length <= 1, li);
});

console.log(`${n} tests ok`);
