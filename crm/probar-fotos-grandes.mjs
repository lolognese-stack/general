// Fotos a pantalla completa. Uso: node crm/probar-fotos-grandes.mjs
// Si falla el primero: node crm/banco-fotos/generar-grandes.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { armar, texto } from './banco-fotos/generar-grandes.mjs';
import { GRANDES, CHICAS } from '../functions/_lib/fotos-grandes.js';
import { conFotosNitidas, idFoto } from '../functions/_lib/ct-fotos.js';
import { renderPagina, FRANJAS } from '../functions/_lib/propuesta-pagina.js';

// La lista generada está al día con el banco.
assert.equal(readFileSync(new URL('../functions/_lib/fotos-grandes.js', import.meta.url), 'utf8'), texto(armar()));
for (const id of CHICAS) assert.ok(!GRANDES[id], id);

// Una portada con foto chica (cusco-2, 1.024 px) pasa a otra del mismo lugar con versión grande.
const d = JSON.parse(readFileSync(new URL('./fixtures/ulises-datos.json', import.meta.url), 'utf8'));
const chica = [...CHICAS].find((id) => Object.keys(GRANDES).some((g) => g.replace(/-\d+$/, '') === id.replace(/-\d+$/, '')));
d.portada = { ...d.portada, foto: `https://x.pages.dev/p-assets/fotos/${chica}.webp` };
const nueva = idFoto(conFotosNitidas(d).portada.foto);
assert.ok(GRANDES[nueva], nueva);
assert.equal(nueva.replace(/-\d+$/, ''), chica.replace(/-\d+$/, ''));

// Las cuatro marcas de día renderizan todos los días, y el desglose está siempre a la vista.
const dias = d.flujo.filter((x) => x.t === 'dia').length;
const clase = { negra: 'dband"', calendario: 'dcal', linea: 'dlin', foto: 'dfot' };
for (const franja of FRANJAS) {
  const h = renderPagina(d, { slug: 'x', vista: true, franja });
  assert.ok(h.split(`class="${clase[franja]}`).length - 1 >= dias, franja);
  assert.doesNotMatch(h, /Ver desglose/i);
}
console.log('fotos grandes: ok');
