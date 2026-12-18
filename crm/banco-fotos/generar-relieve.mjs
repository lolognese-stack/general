// Genera los fondos del mapa de la propuesta: p-assets/ll-relieve-cusco.svg y ll-relieve-peru.svg.
// Elevación real (AWS Terrain Tiles, dominio público) -> curvas de nivel; ríos, lagos y límites de Natural Earth (dominio público).
// El Urubamba / Vilcanota no está en Natural Earth: sale de OpenStreetMap (rio-urubamba.geojson, © OpenStreetMap, ODbL).
// Solo hace falta correrlo si cambian los marcos (MARCOS en functions/_lib/ct-mapa.js).
// Uso: node crm/banco-fotos/generar-relieve.mjs <package.json con sharp> <carpeta con d3-contour, simplify-js y los .geojson de Natural Earth>
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { MARCOS, proyectar } from '../../functions/_lib/ct-mapa.js';

const [, , conSharp, geo] = process.argv;
const sharp = createRequire(path.resolve(conSharp))('sharp');
const req = createRequire(path.resolve(geo, 'package.json'));
const { contours } = await import(pathToFileURL(path.resolve(geo, 'node_modules/d3-contour/dist/d3-contour.mjs')));
const simplify = req('simplify-js');
const leer = (f) => JSON.parse(readFileSync(path.join(geo, f + '.geojson'), 'utf8')).features;

const CFG = {
  cusco: { z: 9, celda: 5, blur: 2, paso: 200, fuerte: 1000, tol: 0.7, rio: 5 },
  peru: { z: 6, celda: 5, blur: 2.4, paso: 500, fuerte: 2000, tol: 0.8, rio: 3 },
};
const n1 = (x) => String(Math.round(x * 10) / 10);

async function elevacion(m, z, ancho, alto) {
  const N = 2 ** z * 256;
  const px = (lon) => ((lon + 180) / 360) * N;
  const py = (lat) => { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * N; };
  const x0 = px(m.lon[0]), x1 = px(m.lon[1]), y0 = py(m.lat[1]), y1 = py(m.lat[0]);
  const tiles = new Map();
  for (let tx = Math.floor(x0 / 256); tx <= Math.floor(x1 / 256); tx++) for (let ty = Math.floor(y0 / 256); ty <= Math.floor(y1 / 256); ty++) {
    const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${tx}/${ty}.png`);
    if (!r.ok) throw new Error(`tesela ${z}/${tx}/${ty}: ${r.status}`);
    tiles.set(`${tx}/${ty}`, await sharp(Buffer.from(await r.arrayBuffer())).removeAlpha().raw().toBuffer());
  }
  const out = new Float64Array(ancho * alto);
  for (let j = 0; j < alto; j++) for (let i = 0; i < ancho; i++) {
    const gx = Math.min(x1 - 1, x0 + ((i + 0.5) / ancho) * (x1 - x0)), gy = Math.min(y1 - 1, y0 + ((j + 0.5) / alto) * (y1 - y0));
    const t = tiles.get(`${Math.floor(gx / 256)}/${Math.floor(gy / 256)}`), k = (Math.floor(gy % 256) * 256 + Math.floor(gx % 256)) * 3;
    out[j * ancho + i] = t[k] * 256 + t[k + 1] + t[k + 2] / 256 - 32768;
  }
  return out;
}
function suavizar(a, w, h, s) {
  const R = Math.ceil(s * 3), g = Array.from({ length: 2 * R + 1 }, (_, i) => Math.exp(-((i - R) ** 2) / (2 * s * s))), sum = g.reduce((x, y) => x + y, 0);
  const pasada = (src, dx, dy) => { const o = new Float64Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let k = -R; k <= R; k++) v += g[k + R] * src[Math.min(h - 1, Math.max(0, y + dy * k)) * w + Math.min(w - 1, Math.max(0, x + dx * k))]; o[y * w + x] = v / sum; } return o; };
  return pasada(pasada(a, 1, 0), 0, 1);
}
const trazo = (pts, cerrar) => 'M' + pts.map((p) => `${n1(p.x)} ${n1(p.y)}`).join('L') + (cerrar ? 'Z' : '');

for (const [id, m] of Object.entries(MARCOS)) {
  const c = CFG[id], w = Math.round(m.w / c.celda), h = Math.round(m.h / c.celda);
  let z = suavizar(await elevacion(m, c.z, w, h), w, h, c.blur);
  const esc = (p) => ({ x: p[0] * c.celda, y: p[1] * c.celda });
  const borde = (p) => p.x <= 1 || p.y <= 1 || p.x >= m.w - 1 || p.y >= m.h - 1;
  const max = Math.max(...z), niveles = [];
  for (let v = c.paso; v < max; v += c.paso) niveles.push(v);
  const finas = [], fuertes = [];
  for (const iso of contours().size([w, h]).thresholds(niveles)(Array.from(z))) for (const pol of iso.coordinates) for (const anillo of pol) {
    let pts = simplify(anillo.map(esc), c.tol, true);
    if (pts.length < 8) continue;
    // El marco corta las curvas: no se dibuja el borde.
    const tramos = [[]];
    for (const p of pts) { if (borde(p)) { if (tramos[tramos.length - 1].length) tramos.push([]); } else tramos[tramos.length - 1].push(p); }
    for (const t of tramos) if (t.length > 5) (iso.value % c.fuerte === 0 ? fuertes : finas).push(trazo(t, tramos.length === 1));
  }
  const dentro = (lon, lat) => lon > m.lon[0] - 1 && lon < m.lon[1] + 1 && lat > m.lat[0] - 1 && lat < m.lat[1] + 1;
  const lineas = (g) => (!g ? [] : g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []);
  const rios = leer('ne_10m_rivers_lake_centerlines').flatMap((f) => lineas(f.geometry).map((l) => ({ l, r: f.properties.scalerank })))
    .filter(({ l, r }) => l.some(([x, y]) => dentro(x, y)) && (id === 'cusco' || r <= 7))
    .map(({ l }) => simplify(l.filter(([x, y]) => dentro(x, y)).map(([x, y]) => proyectar(m, x, y)), 0.8, true)).filter((l) => l.length > 2).map((l) => trazo(l));
  const urubamba = id !== 'cusco' ? [] : leer('rio-urubamba').flatMap((f) => lineas(f.geometry)).map((l) => trazo(simplify(l.map(([x, y]) => proyectar(m, x, y)), 0.9, true)));
  const anillos = (g) => (!g ? [] : g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map((p) => p[0]) : []);
  const lagos = leer('ne_10m_lakes').flatMap((f) => anillos(f.geometry)).filter((a) => a.some(([x, y]) => dentro(x, y))).map((a) => trazo(simplify(a.map(([x, y]) => proyectar(m, x, y)), 0.8, true), true));
  let pais = '';
  if (id === 'peru') {
    const paises = leer('ne_10m_admin_0_countries');
    const tierra = paises.flatMap((f) => anillos(f.geometry)).filter((a) => a.some(([x, y]) => dentro(x, y))).map((a) => trazo(simplify(a.map(([x, y]) => proyectar(m, x, y)), 1.2, true), true)).join('');
    const peru = paises.filter((f) => f.properties.ADM0_A3 === 'PER').flatMap((f) => anillos(f.geometry)).filter((a) => a.length > 60).map((a) => trazo(simplify(a.map(([x, y]) => proyectar(m, x, y)), 1.2, true), true)).join('');
    pais = { tierra, peru };
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${m.w} ${m.h}" fill="none" stroke-linejoin="round" stroke-linecap="round">`
    + (pais ? `<defs><clipPath id="t"><path d="${pais.tierra}"/></clipPath></defs><rect width="${m.w}" height="${m.h}" fill="#1A2224"/><path d="${pais.tierra}" fill="#171411"/><path d="${pais.peru}" fill="#231E1A"/><g clip-path="url(#t)">` : `<rect width="${m.w}" height="${m.h}" fill="#171411"/><g>`)
    + `<path d="${finas.join('')}" stroke="#C9A98A" stroke-opacity=".27" stroke-width="1.1"/><path d="${fuertes.join('')}" stroke="#C9A98A" stroke-opacity=".42" stroke-width="1.3"/></g>`
    + `<path d="${rios.join('')}" stroke="#4A6468" stroke-opacity=".9" stroke-width="${id === 'cusco' ? 2.6 : c.rio}"/><path d="${urubamba.join('')}" stroke="#4F6F74" stroke-width="${c.rio}"/><path d="${lagos.join('')}" fill="#2C3E42" stroke="#4A6468" stroke-width="1.5"/>`
    + (pais ? `<path d="${pais.peru}" stroke="#C9A98A" stroke-opacity=".75" stroke-width="2.2"/>` : '') + '</svg>';
  const f = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), '..', '..', 'p-assets', `ll-relieve-${id}.svg`);
  writeFileSync(f, svg);
  console.log(id, `${m.w}x${m.h}`, (svg.length / 1024).toFixed(0) + ' KB', 'ríos', rios.length, 'lagos', lagos.length, 'altura máx', Math.round(max));
}
