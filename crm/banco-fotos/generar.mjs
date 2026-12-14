// Genera p-assets/fotos/<lugar>-<n>.webp desde fuentes.mjs. Solo hace falta al cambiar una foto.
// Uso: node crm/banco-fotos/generar.mjs <carpeta de lunallenatravel-web> <package.json de un proyecto con sharp>
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FUENTES } from './fuentes.mjs';

const [, , web, conSharp] = process.argv;
const sharp = createRequire(path.resolve(conSharp))('sharp');
const salida = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'p-assets', 'fotos');
mkdirSync(salida, { recursive: true });
let total = 0, n = 0;
for (const [lugar, fuentes] of Object.entries(FUENTES)) {
  for (const [i, f] of fuentes.entries()) {
    const ref = f.slice(2);
    let buf;
    if (f.startsWith('w:')) buf = readFileSync(path.join(web, 'assets', ref));
    else {
      const r = await fetch(`https://images.unsplash.com/photo-${ref}?auto=format&fit=max&w=1800&q=85`);
      if (!r.ok) throw new Error(`${lugar} ${f}: ${r.status}`);
      buf = Buffer.from(await r.arrayBuffer());
    }
    const out = await sharp(buf).rotate().resize({ width: 1360, height: 1100, fit: 'inside', withoutEnlargement: true }).webp({ quality: 60 }).toBuffer();
    writeFileSync(path.join(salida, `${lugar}-${i + 1}.webp`), out);
    total += out.length; n++;
  }
}
console.log(`${n} fotos de ${Object.keys(FUENTES).length} lugares, ${(total / 1e6).toFixed(1)} MB`);
