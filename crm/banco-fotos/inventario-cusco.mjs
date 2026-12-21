// Lista los pasos de las fichas de Cusco (ct_web_dias.pasos) que se quedan sin foto, ordenados por cuántas veces aparecen.
// Uso: wrangler d1 execute crm-plantilla --remote --json --command "SELECT d.producto_id p, d.dia, d.ciudad, p.ciudad_base cb, p.zona, d.pasos FROM ct_web_dias d JOIN ct_web_productos p ON p.id=d.producto_id WHERE d.pasos IS NOT NULL AND (d.ciudad LIKE '%usco%' OR p.ciudad_base LIKE '%usco%' OR p.zona LIKE '%usco%')" > pasos.json
//      node crm/banco-fotos/inventario-cusco.mjs pasos.json <carpeta del repo>
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
const [, , archivo, repo] = process.argv;
const { pasoConLugar, esLogistica, esDiaMachuPicchu } = await import(pathToFileURL(repo + '/functions/_lib/ct-fotos.js').href);
const { lugaresDe } = await import(pathToFileURL(repo + '/functions/_lib/ct-mapa.js').href);
const filas = JSON.parse(fs.readFileSync(archivo, 'utf8'))[0].results;
const sin = new Map(); let total = 0, conFoto = 0;
for (const f of filas) {
  let pasos; try { pasos = JSON.parse(f.pasos); } catch { continue; }
  if (!Array.isArray(pasos)) continue;
  const ctx = [f.ciudad, f.cb].filter(Boolean).join(' ');
  const mp = esDiaMachuPicchu(pasos.flatMap((m) => lugaresDe(`${m.title || m.titulo || ''} ${m.text || m.texto || ''}`, ctx).map((x) => x.id)), ctx);
  for (const p of pasos) {
    const m = { title: p.title || p.titulo || p.t || '', text: p.text || p.texto || p.d || '' };
    if (!m.title && !m.text) continue;
    if (esLogistica(m.title || m.text)) continue;
    total++;
    if (pasoConLugar(m, ctx, { mp }).length) { conFoto++; continue; }
    const k = (m.title || m.text).slice(0, 70);
    const e = sin.get(k) || { n: 0, ej: f.p };
    e.n++; sin.set(k, e);
  }
}
console.log(`${filas.length} días · ${total} pasos que no son logística · ${conFoto} con foto · ${total - conFoto} sin foto (${sin.size} distintos)`);
for (const [k, e] of [...sin].sort((a, b) => b[1].n - a[1].n)) console.log(`${String(e.n).padStart(3)}  ${k}   [${e.ej}]`);
