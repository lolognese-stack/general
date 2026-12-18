// Genera p-assets/fotos/<lugar>-<n>.webp desde fuentes.mjs. Solo hace falta al cambiar una foto (o sumar una: con ONLY=<lugar>,<lugar> solo esos).
// Uso: node crm/banco-fotos/generar.mjs <carpeta de lunallenatravel-web> <package.json de un proyecto con sharp>
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FUENTES } from './fuentes.mjs';

const [, , web, conSharp] = process.argv;
const sharp = createRequire(path.resolve(conSharp))('sharp');
const salida = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'p-assets', 'fotos');
mkdirSync(salida, { recursive: true });
let total = 0, n = 0;
const SOLO = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;
for (const [lugar, fuentes] of Object.entries(FUENTES)) {
  if (SOLO && !SOLO.has(lugar)) continue;
  for (const [i, f] of fuentes.entries()) {
    // Un archivo que ya está NO se reemplaza (las propuestas publicadas lo tienen en su dirección): FORCE=1 para rehacerlo.
    if (existsSync(path.join(salida, `${lugar}-${i + 1}.webp`)) && !process.env.FORCE) continue;
    const ref = f.slice(2);
    let buf;
    if (f.startsWith('w:')) buf = readFileSync(path.join(web, 'assets', ref));
    else if (f.startsWith('c:')) {
      // Wikimedia Commons: el archivo por su nombre exacto (sus créditos están en creditos.json).
      const url = `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(ref)}?width=1800`;
      for (let k = 0; k < 6 && !buf; k++) {
        const r = await fetch(url, { headers: { 'User-Agent': 'PhotoBankBuilder/1.0' } });
        if (r.ok) buf = Buffer.from(await r.arrayBuffer());
        else {   // 429: Commons dice cuánto esperar (Retry-After); se espera eso y se reintenta
          const seg = Number(r.headers.get('retry-after')) || 20 * (k + 1);
          console.log(`${lugar}: ${r.status}, espero ${seg} s`);
          await new Promise((res) => setTimeout(res, (seg + 5) * 1000));
        }
      }
      if (!buf) throw new Error(`${lugar} ${f}: no se pudo bajar de Commons`);
      await new Promise((res) => setTimeout(res, 1500));
    } else {
      const r = await fetch(`https://images.unsplash.com/photo-${ref}?auto=format&fit=max&w=1800&q=85`);
      if (!r.ok) throw new Error(`${lugar} ${f}: ${r.status}`);
      buf = Buffer.from(await r.arrayBuffer());
    }
    const out = await sharp(buf).rotate().resize({ width: 1360, height: 1100, fit: 'inside', withoutEnlargement: true }).webp({ quality: 60 }).toBuffer();
    writeFileSync(path.join(salida, `${lugar}-${i + 1}.webp`), out);
    console.log(`${lugar}-${i + 1}`);
    total += out.length; n++;
  }
}
console.log(`${n} fotos de ${Object.keys(FUENTES).length} lugares, ${(total / 1e6).toFixed(1)} MB`);
