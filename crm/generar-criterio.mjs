// Genera functions/_lib/criterio-propuestas.js desde propuestas/CRITERIO.md y los casos de propuestas/casos/.
// Lo suma el generador de textos del CRM (escribirTextos) a sus instrucciones: el mismo criterio que usa Opus en el Proyecto.
// Uso: node crm/generar-criterio.mjs   (deploy-demo.py lo corre solo antes de cada deploy)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const md = fs.readFileSync(path.join(raiz, 'propuestas', 'CRITERIO.md'), 'utf8').replace(/\r\n/g, '\n');
// Del criterio van el objetivo, los principios y el checklist (lo que sirve para redactar); no la explicación del Proyecto.
const seccion = (titulo) => { const m = md.match(new RegExp(`## ${titulo}[^\\n]*\\n([\\s\\S]*?)(?=\\n## |$)`)); return m ? m[1].trim() : ''; };
const plano = (t) => t.replace(/\*\*/g, '').replace(/`/g, '').replace(/^- \[ \] /gm, '- ').replace(/\n{3,}/g, '\n\n');
const criterio = ['OBJETIVO', plano(seccion('Objetivo')), 'PRINCIPIOS', plano(seccion('Principios')), 'CHECKLIST DE DUDAS POR DÍA', plano(seccion('Checklist'))].join('\n');
// De cada caso: el título y "Para la próxima" (lo que se aprendió), como precedentes.
const dir = path.join(raiz, 'propuestas', 'casos');
const casos = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort().map((f) => {
  const t = fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r\n/g, '\n');
  const titulo = (t.match(/^# (.+)$/m) || [, f])[1];
  const prox = (t.match(/\*\*Para la próxima\.\*\*\s*([\s\S]*?)(?=\n\n\*\*|\n*$)/) || [, ''])[1].replace(/\s+/g, ' ').trim();
  return prox ? `- ${titulo}: ${prox}` : '';
}).filter(Boolean) : [];
const texto = `${criterio}\nCASOS DE REFERENCIA (precedentes, no reglas: se usan si la situación se parece)\n${casos.join('\n')}`.slice(0, 12000);
const cuerpo = `// GENERADO por crm/generar-criterio.mjs desde propuestas/CRITERIO.md y propuestas/casos/: no editar a mano.
// El criterio de las propuestas (el mismo que lee Opus en el Proyecto "Propuestas Luna Llena"); escribirTextos lo suma a SISTEMA.
export const CRITERIO_PROPUESTAS = ${JSON.stringify(texto)};
`;
fs.writeFileSync(path.join(raiz, 'functions', '_lib', 'criterio-propuestas.js'), cuerpo);
console.log('criterio-propuestas.js:', Buffer.byteLength(cuerpo), 'bytes,', casos.length, 'casos');
