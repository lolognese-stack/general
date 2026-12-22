// Prueba del cotizador en el celular (390x844, táctil, ?app=1) contra el banco local con los datos reales.
// Cubre el plan PLAN-cotizador-movil.md: una bandeja a la vez, búsqueda que perdona, barra fija del pedido con el precio,
// ⋯ del día, hoja de Agregar con el botón a la vista, recientes, cabecera y pestañas pegadas, volver a la misma bandeja.
// Uso: node crm/banco/navegar-cotizador-movil.mjs <carpeta-de-capturas> <carpeta con los .json de ct_*> [carpeta-del-panel]
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const salida = process.argv[2] || '.';
const reales = process.argv[3];
if (!reales) { console.error('falta la carpeta con los .json de ct_*'); process.exit(1); }
const panel = process.argv[4] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const puerto = 8800 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${puerto}`;
const banco = spawn(process.execPath, [fileURLToPath(new URL('./servidor.mjs', import.meta.url)), String(puerto), panel], { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, REALES: reales } });
process.on('exit', () => banco.kill());
for (let i = 0; i < 100; i++) { try { await fetch(base + '/api/yo'); break; } catch { await new Promise((r) => setTimeout(r, 150)); } }

const require = createRequire(path.join(process.env.PUPPETEER_DIR || 'C:/Users/lala/repo/Guia Peru', 'x.js'));
const puppeteer = require('puppeteer-core');
const navegador = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const errores = [];
let n = 0;
const foto = (nombre) => p.screenshot({ path: path.join(salida, 'cm-' + nombre + '.png') });
const paso = async (nombre, fn) => { try { await fn(); n++; console.log('ok  ', nombre); } catch (e) { console.error('FALLA', nombre, '\n', e); await foto('falla'); await navegador.close(); process.exit(1); } };
const apiCt = async (ruta) => (await fetch(`${base}/api/ct/${ruta}`, { headers: { 'x-crm-token': 'tok-admin' } })).json();

const p = await navegador.newPage();
await p.emulate({ viewport: { width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' });
p.on('pageerror', (e) => errores.push(e.message));
p.on('dialog', (d) => { errores.push('confirm/alert nativo: ' + d.message()); d.dismiss(); });
p.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource|fonts\.g/.test(m.text())) errores.push('consola: ' + m.text()); });
await p.evaluateOnNewDocument(() => { try { localStorage.setItem('crm_token', 'tok-admin'); localStorage.setItem('ct_usuario', 'Lorenzo'); localStorage.removeItem('ct_recientes'); } catch (e) {} });

// ¿El centro del elemento se ve y es tocable (no lo tapa el menú de abajo ni otra barra)?
const tocable = (sel) => p.$eval(sel, (x) => {
  const r = x.getBoundingClientRect();
  if (!r.width || r.bottom > innerHeight || r.top < 0) return `fuera de pantalla: ${Math.round(r.top)}–${Math.round(r.bottom)}`;
  const arriba = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  return arriba && (arriba === x || x.contains(arriba)) ? true : 'lo tapa ' + (arriba ? arriba.tagName + '.' + arriba.className : 'nada');
});
// Como un dedo: primero lo trae al medio de la pantalla (no debajo de la barra fija) y después lo toca.
const tocar = async (sel) => { await p.$eval(sel, (x) => x.scrollIntoView({ block: 'center' })); await pausa(150); await p.click(sel); };
const pedidos = (await apiCt('pedidos')).pedidos;
const ped = pedidos.find((x) => x.estado !== 'cerrado' && x.estado !== 'perdido') || pedidos[0];

await paso('Pedidos: una bandeja a la vez, con pestañas y contador', async () => {
  await p.goto(`${base}/panel-4c1f6a.html?app=1#/cotizaciones/pedidos`, { waitUntil: 'networkidle2' });
  await p.waitForSelector('.ct-bandejas [data-bandeja-tab]');
  await pausa(500);
  const visibles = await p.$$eval('.tablero .col', (cs) => cs.filter((c) => getComputedStyle(c).display !== 'none').length);
  assert.equal(visibles, 1, 'se ve una sola bandeja');
  assert.equal(await p.$eval('#ct-nuevo-ped', (x) => getComputedStyle(x).display !== 'none'), true, '"+ Pedido" a la vista');
  assert.equal(await p.$eval('#ct-pegar-chat', (x) => getComputedStyle(x).display), 'none', 'Pegar chat va al ⋯');
  const tabs = await p.$$eval('[data-bandeja-tab]', (bs) => bs.map((b) => b.dataset.bandejaTab));
  assert.ok(tabs.length >= 3);
  const otra = tabs.find((k) => k !== '' && k !== (/** abierta */ undefined)) && tabs[1];
  await p.click(`[data-bandeja-tab="${otra}"]`);
  await pausa(300);
  assert.equal(await p.$eval('.tablero', (x) => x.dataset.abierta), otra);
  assert.equal(await p.$eval(`.tablero .col[data-bandeja="${otra}"]`, (x) => getComputedStyle(x).display !== 'none'), true);
  await foto('1-bandeja');
});

await paso('el ⋯ de la lista trae Pegar chat y Pegar Excel', async () => {
  await p.click('#ct-ped-mas');
  await p.waitForSelector('dialog.cm-menu[open]');
  assert.match(await p.$eval('dialog.cm-menu[open]', (x) => x.textContent), /Pegar chat[\s\S]*Excel/);
  await p.keyboard.press('Escape');
  await pausa(250);
});

await paso('la búsqueda perdona errores y busca en todas las bandejas', async () => {
  const palabra = ped.nombre.split(/\s+/).sort((a, b) => b.length - a.length)[0];
  const conError = palabra.length > 4 ? palabra.slice(0, 2) + palabra.slice(3) : palabra;   // le falta una letra
  await p.type('#ct-ped-q', conError);
  await pausa(300);
  const vistos = await p.$$eval('.tablero .ped', (as) => as.filter((a) => a.offsetParent).map((a) => a.dataset.id));
  assert.ok(vistos.includes(String(ped.id)), `"${conError}" encuentra #${ped.id} ${ped.nombre}: ${vistos}`);
  await p.$eval('#ct-ped-q', (x) => { x.value = ''; x.dispatchEvent(new Event('input', { bubbles: true })); });
});

let bandejaAntes = '';
await paso('el pedido: barra fija con el precio y el botón, encima del menú de abajo', async () => {
  // Se abre desde la bandeja donde está, para después volver a la misma.
  bandejaAntes = await p.evaluate((id) => { const a = document.querySelector(`.tablero .ped[data-id="${id}"]`); const k = a.closest('[data-bandeja]').dataset.bandeja; document.querySelector(`[data-bandeja-tab="${k}"]`).click(); return k; }, ped.id);
  await pausa(200);
  await p.click(`.tablero .ped[data-id="${ped.id}"]`);
  await p.waitForSelector('.pd-barra');
  await pausa(600);
  assert.equal(await tocable('#ct-barra-precio'), true, 'precio');
  assert.equal(await tocable('.pd-barra .prim, #ct-barra-acc, #ct-barra-sig'), true, 'botón de la barra');
  assert.match(await p.$eval('.pd-cab-fila', (x) => x.textContent), new RegExp(ped.nombre.split(' ')[0]));
  assert.match(await p.$eval('.pd', (x) => x.textContent), /Paso \d de 6/);
  await foto('2-pedido');
});

await paso('tocar el precio abre la hoja con total y ganancia; se cierra', async () => {
  await p.click('#ct-barra-precio');
  await p.waitForSelector('dialog.pd-hoja-precio[open]');
  await pausa(350);
  assert.match(await p.$eval('dialog.pd-hoja-precio', (x) => x.textContent), /Total|total/);
  await foto('3-hoja-precio');
  await p.keyboard.press('Escape');
  await pausa(350);
  assert.equal(await p.$('dialog.pd-hoja-precio[open]'), null);
  assert.ok(await p.$('.pd-rail .pd-precio, .pd-precio'), 'el precio volvió a su lugar');
});

await paso('el ⋯ del día abre Paquete desde este día y Sacar día', async () => {
  await tocar('[data-dia-mas]');
  await pausa(250);
  const menu = await p.$eval('.it-dia-menu:not([hidden])', (x) => ({ paq: !!x.querySelector('[data-paq-dia]'), sacar: !!x.querySelector('[data-quitar-dia]') }));
  assert.deepEqual(menu, { paq: true, sacar: true });
  await foto('4-menu-dia');
  await tocar('[data-dia-mas]');
  await pausa(200);
  assert.equal(await p.$('.it-dia-menu:not([hidden])'), null, 'se cierra con el mismo botón');
});

await paso('"+ Agregar": hoja con el buscador; "machupichu" encuentra Machu Picchu; el botón se ve', async () => {
  await tocar('[data-mas]');
  await p.waitForSelector('dialog[open] #ct-sv-q');
  await pausa(300);
  await p.type('dialog[open] #ct-sv-q', 'machupichu');
  await pausa(300);
  const ops = await p.$$eval('dialog[open] .sv-op', (bs) => bs.map((b) => b.textContent));
  assert.ok(ops.some((t) => /Machu Picchu/i.test(t)), 'encontró Machu Picchu: ' + ops.slice(0, 4).join(' | '));
  await p.click('dialog[open] .sv-op');
  const boton = await p.evaluateHandle(() => [...document.querySelectorAll('dialog[open] button')].find((b) => /^\s*Agregar\s*$/.test(b.textContent)));
  assert.ok(boton.asElement(), 'hay botón Agregar');
  await boton.evaluate((b) => b.setAttribute('data-prueba-ok', ''));
  assert.equal(await tocable('[data-prueba-ok]'), true, 'el botón de Agregar se ve sin scrollear');
  await foto('5-agregar');
  await p.click('[data-prueba-ok]');
  await p.waitForFunction(() => !document.querySelector('dialog[open] #ct-sv-q'), { timeout: 10000 });
  await pausa(600);
});

await paso('Recientes: lo recién agregado aparece arriba sin escribir', async () => {
  await tocar('[data-mas]');
  await p.waitForSelector('dialog[open] #ct-sv-q');
  await pausa(300);
  const txt = await p.$eval('dialog[open] #ct-sv-lista', (x) => x.textContent);
  assert.match(txt, /Recientes[\s\S]*Machu Picchu/i);
  await p.keyboard.press('Escape');
  await pausa(300);
});

await paso('tocar una línea abre su hoja con mover ↑↓ y Borrar', async () => {
  await tocar('[data-ed-lin]');
  await p.waitForSelector('dialog[open] .ed-mover');
  assert.match(await p.$eval('dialog[open]', (x) => x.textContent), /Borrar/);
  await foto('6-linea');
  await p.keyboard.press('Escape');
  await pausa(300);
});

await paso('cabecera y pestañas quedan pegadas arriba al scrollear', async () => {
  await p.evaluate(() => { document.querySelector('section#view-cotizaciones').scrollTop = 1400; });
  await pausa(400);
  const r = await p.evaluate(() => ({ cab: document.querySelector('.pd-cab-fila').getBoundingClientRect().top, tabs: document.querySelector('#ct-cot > .pd-tabs').getBoundingClientRect().top }));
  assert.ok(r.cab >= -1 && r.cab < 140, 'cabecera arriba: ' + r.cab);
  assert.ok(r.tabs > r.cab && r.tabs < 220, 'pestañas debajo de la cabecera: ' + r.tabs);
  await foto('7-pegadas');
});

await paso('volver a Pedidos deja la misma bandeja', async () => {
  await p.click('.pd-volver');
  await p.waitForSelector('.tablero');
  await pausa(300);
  assert.equal(await p.$eval('.tablero', (x) => x.dataset.abierta), bandejaAntes);
});

await paso('estilo viejo: la barra del pedido también se ve y se toca', async () => {
  await p.evaluate(() => localStorage.setItem('estilo_nuevo', '0'));
  await p.goto(`${base}/panel-4c1f6a.html?app=1#/cotizaciones/pedido/${ped.id}`, { waitUntil: 'networkidle2' });
  await p.reload({ waitUntil: 'networkidle2' });   // cambiar solo el # no recarga la página
  await p.waitForSelector('.pd-barra');
  await pausa(600);
  assert.equal(await p.evaluate(() => document.documentElement.classList.contains('estilo-nuevo')), false);
  assert.equal(await tocable('#ct-barra-precio'), true);
  await foto('8-estilo-viejo');
  await p.evaluate(() => localStorage.removeItem('estilo_nuevo'));
});

await paso('Pre-pedido en la app: sin menú de abajo, la barra con el estimado y "Crear pedido" a la vista', async () => {
  // Encima de un pedido abierto: ni el menú de abajo ni la barra del pedido tapan la del Pre-pedido.
  await p.reload({ waitUntil: 'networkidle2' });
  await p.waitForSelector('.pd-barra');
  await p.waitForFunction(() => window.prePedido);
  await p.evaluate(() => window.prePedido.abrir({ datos: { nombre: 'Celular', pasajeros: 2, fecha_inicio: '2027-05-02', dias: 4, destinos: [{ ciudad: 'Cusco', noches: 3 }] } }));
  await p.waitForSelector('#pp .pp-card');
  await p.waitForFunction(() => /US\$|fecha/.test(document.getElementById('pp-total')?.textContent || ''), { timeout: 15000 });
  assert.equal(await tocable('#pp-ok'), true, 'Crear pedido');
  assert.match(await p.$eval('#pp-total', (x) => x.textContent), /Estimado p\/p/);
  await p.click('#pp-dias .pp-card [data-dia-menu]');
  assert.ok(await p.$('#pp-dias .pp-dia-menu:not([hidden]) [data-pop="paquete"]'), 'Paquete desde este día en el ⋯');
  await foto('9-prepedido');
});

await navegador.close();
if (errores.length) { console.error('Errores en la página:\n' + errores.join('\n')); process.exit(1); }
console.log(`\n${n} pasos ok`);
process.exit(0);
