// Genera functions/_lib/fotos-grandes.js: qué fotos del banco tienen versión grande y cuáles son chicas de origen.
// Correr al sumar o cambiar una foto (crm/probar-fotos-grandes.mjs avisa si quedó viejo). Uso: node crm/banco-fotos/generar-grandes.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FUENTES } from './fuentes.mjs';

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// Originales de la web de 1.500 px o más y menos de 700 KB (medidos el 22/12/2026); el resto de los 'w:' no gana nada.
const WEB_GRANDES = ['ollantaytambo-2', 'cachiccata-1', 'montana-colores-1', 'montana-colores-2', 'ausangate-1',
  'huchuy-qosqo-2', 'pallay-punchu-1', 'queswachaca-1', 'lares-1'];
// Por debajo de este ancho, una foto a pantalla completa se ve borrosa.
const ANCHO_MIN = 1200;

// Ancho de un .webp leyendo su cabecera (VP8, VP8L o VP8X).
export function anchoWebp(archivo) {
  const b = readFileSync(archivo), tipo = b.toString('latin1', 12, 16);
  if (tipo === 'VP8 ') return b.readUInt16LE(26) & 0x3fff;
  if (tipo === 'VP8L') return (b.readUInt32LE(21) & 0x3fff) + 1;
  return b.readUIntLE(24, 3) + 1;
}

export function armar() {
  const grandes = {}, chicas = [];
  for (const [lugar, fuentes] of Object.entries(FUENTES)) for (const [i, f] of fuentes.entries()) {
    const id = `${lugar}-${i + 1}`;
    if (f.startsWith('u:') || WEB_GRANDES.includes(id)) grandes[id] = f;
    else if (anchoWebp(path.join(raiz, 'p-assets', 'fotos', `${id}.webp`)) < ANCHO_MIN) chicas.push(id);
  }
  return { grandes, chicas };
}
export const texto = ({ grandes, chicas }) => `// GENERADO por crm/banco-fotos/generar-grandes.mjs: no editar a mano.
// GRANDES: fotos del banco con versión grande ('u:' = Unsplash, 'w:' = web de la agencia). CHICAS: las que no llegan a ${ANCHO_MIN} px de ancho
// y no tienen una más grande: no van a pantalla completa.
export const GRANDES = ${JSON.stringify(grandes, null, 2)};
export const CHICAS = new Set(${JSON.stringify(chicas)});
`;
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = armar();
  writeFileSync(path.join(raiz, 'functions', '_lib', 'fotos-grandes.js'), texto(r));
  console.log(`${Object.keys(r.grandes).length} con versión grande, ${r.chicas.length} chicas`);
}
