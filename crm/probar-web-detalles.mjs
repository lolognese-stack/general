// Detalles de cada tour (resumen, no incluye, horarios, qué llevar) desde la ficha de la web hasta la propuesta.
// Uso: node crm/probar-web-detalles.mjs [carpeta de lunallenatravel-web]  (sin carpeta usa una ficha de ejemplo)
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { parseFicha, aProducto } from '../functions/_lib/ct-web.js';
import { armarDatos } from '../functions/_lib/ct-propuesta-datos.js';
import { renderPagina } from '../functions/_lib/propuesta-pagina.js';

let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e); process.exit(1); } };

const EJEMPLO = `<h1>Islas Uros, Amantaní y Taquile 2D/1N</h1>
<section class="reveal"><h2>Resumen</h2>
<p style="max-width:70ch">Dos días en el lago: los Uros, una noche con una familia de Amantaní y Taquile.</p></section>
<article class="day"><header class="day__head"><span class="day__label">Día 1</span><h3>Puno – Uros – Amantaní</h3></header><ol class="isteps">
<li class="step step--text reveal"><div class="step__body"><time class="step__time">6:30 am</time><h4 class="step__title">Recojo en la terminal de Puno</h4><p class="step__text">Te esperamos.</p></div></li></ol></article>
<article class="day"><header class="day__head"><span class="day__label">Día 2</span><h3>Amantaní – Taquile – Puno</h3></header><ol class="isteps">
<li class="step step--text reveal"><div class="step__body"><time class="step__time">8:00 am</time><h4 class="step__title">Rumbo a Taquile</h4></div></li></ol></article>
<div class="inc"><div class="yes"><ul><li><i data-i="check"></i>Transporte en lancha</li></ul></div>
<div class="no"><h3>No incluido</h3><ul><li><i data-i="x"></i>Almuerzo en Taquile del segundo día</li><li><i data-i="x"></i>Bus de Cusco a Puno</li></ul></div></div>
<div class="acc"><details><summary>Horarios y salidas</summary><div class="acc__body"><ul><li>Recojo a las 6:30 am</li></ul></div></details>
<details><summary>Qué llevar</summary><div class="acc__body"><ul><li>Ropa abrigada</li><li>Efectivo en soles</li></ul></div></details>
<details><summary>Política de cancelación</summary><div class="acc__body"><p>NO SHOW</p></div></details></div>`;

const carpeta = process.argv[2];
const archivo = carpeta && `${carpeta}/tours/uros-amantani-taquile-2d-1n/index.html`;
const html = archivo && existsSync(archivo) ? readFileSync(archivo, 'utf8') : EJEMPLO;

await test('la ficha da resumen (sin clase lead), no incluye, horarios y qué llevar', () => {
  const f = parseFicha(html);
  assert.ok(f.resumen.startsWith('Dos días en el lago'), f.resumen);
  assert.ok(f.noIncluye.includes('Almuerzo en Taquile del segundo día'));
  assert.ok(f.info.horarios.length >= 1);
  assert.ok(f.info.llevar.some((x) => /abrigada/i.test(x)));
  assert.equal(f.dias.length, 2);
});

await test('el producto guarda info y cambia de hash si cambia qué llevar', () => {
  const c = { id: 'uros-amantani-taquile-2d-1n', tipo: 'tour', nombre: 'Uros 2D/1N', zona: 'Puno', duracion: { dias: 2, noches: 1 }, tarifas: [], consultar: true, url: '/tours/x/' };
  const f = parseFicha(html);
  const p = aProducto(c, f);
  assert.deepEqual(p.info.llevar, f.info.llevar);
  const otro = aProducto(c, { ...f, info: { ...f.info, llevar: ['Otra cosa'] } });
  assert.notEqual(p.hash, otro.hash);
});

await test('la propuesta lleva no incluye y qué llevar en el día del tour, y los dibuja', () => {
  const f = parseFicha(html);
  const p = aProducto({ id: 'uros2', tipo: 'tour', nombre: 'Uros 2D/1N', zona: 'Puno', duracion: { dias: 2, noches: 1 }, tarifas: [], consultar: true, url: '/tours/x/' }, f);
  const web = [{ ...p, incluye: JSON.stringify(p.incluye), no_incluye: JSON.stringify(p.no_incluye), info: JSON.stringify(p.info), fotos: '[]', dias_detalle: p.dias_detalle }];
  const vista = {
    cotizacion: { id: 1, version: 1, estado: 'aprobada', usa_prueba: 0 },
    pedido: { id: 1, nombre: 'Ana', pais: 'Chile', pasajeros: 2, fecha_inicio: '2027-03-10', fecha_fin: '2027-03-13', dias: 4, destinos: [{ ciudad: 'Puno', noches: 3 }] },
    lineas: [{ tipo: 'tour', dia: 2, descripcion: 'Uros, Amantaní y Taquile 2D/1N', web_producto_id: 'uros2', cantidad: 1, unidades: 1, venta_cent: 20000 }],
    totales: { modo: 'componentes', venta_cent: 20000, problemas: 0 },
    pendientes: { ilustrativas: 0, sin_confirmar: 0, paquete_web: 0, total: 0 },
  };
  const d = armarDatos({ vista, catalogo: { hoteles: [], servicios: [] }, web, hoy: '2027-01-01' });
  const dias = d.flujo.filter((x) => x.t === 'dia');
  assert.ok(dias[1].no_incluye.includes('Bus de Cusco a Puno'), JSON.stringify(dias[1].no_incluye));
  assert.ok(dias[1].llevar.length >= 2);
  assert.deepEqual(dias[2].no_incluye, [], 'el día 2 del 2D/1N no repite');
  assert.match(d.incluye.no_incluye, /Uros, Amantaní y Taquile 2D\/1N: .*Bus de Cusco a Puno/);
  assert.match(d.incluye.items[0].detail, /lancha/i);
  const pagina = renderPagina(d, { crm: 'https://crm.test' });
  assert.match(pagina, /<details class="dsp"><summary>No incluye<\/summary>.*?Bus de Cusco a Puno/s);
  assert.match(pagina, /Qué llevar/);
});

console.log(`${n} tests ok${html === EJEMPLO ? ' (ficha de ejemplo)' : ' (ficha real)'}`);
