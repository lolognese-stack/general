// Prueba en navegador de "Borrar línea" en el pedido, con el estilo nuevo prendido y apagado.
// La confirmación del estilo nuevo ("Mantener para borrar") tiene que verse y poder usarse
// encima del diálogo de la línea, que es un <dialog> modal.
// Uso: node crm/banco/navegar-borrar-linea.mjs <carpeta-de-capturas> [carpeta-del-panel]
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const salida = process.argv[2] || '.';
const panel = process.argv[3] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const puerto = 8500 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${puerto}`;
const banco = spawn(process.execPath, [fileURLToPath(new URL('./servidor.mjs', import.meta.url)), String(puerto), panel], { stdio: ['ignore', 'ignore', 'inherit'] });
process.on('exit', () => banco.kill());
for (let i = 0; i < 100; i++) { try { await fetch(base + '/api/yo'); break; } catch { await new Promise((r) => setTimeout(r, 150)); } }

const require = createRequire(path.join(process.env.PUPPETEER_DIR || 'C:/Users/lala/repo/Guia Peru', 'x.js'));
const puppeteer = require('puppeteer-core');
const navegador = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const errores = [];
let n = 0;
const foto = (pg, nombre) => pg.screenshot({ path: path.join(salida, 'bl-' + nombre + '.png') });
let p;
const paso = async (nombre, fn) => { try { await fn(); n++; console.log('ok  ', nombre); } catch (e) { console.error('FALLA', nombre, '\n', e); await foto(p, 'falla'); await navegador.close(); process.exit(1); } };
const apiCt = async (ruta) => (await fetch(`${base}/api/ct/${ruta}`, { headers: { 'x-crm-token': 'tok-admin' } })).json();
const lineas = async () => (await apiCt('cotizaciones/1')).lineas.length;
// El pedido del banco trae una sola línea: se suman otras para poder borrar varias veces.
for (let i = 1; i <= 3; i++) {
  const r = await fetch(`${base}/api/ct/cotizaciones/1/lineas`, { method: 'POST', headers: { 'x-crm-token': 'tok-admin', 'content-type': 'application/json' }, body: JSON.stringify({ tipo: 'manual', dia: i, descripcion: 'Línea de prueba ' + i, neto: 10 }) });
  if (!r.ok) throw new Error('no se pudo agregar la línea: ' + (await r.text()));
}

async function pagina(estiloNuevo) {
  const pg = await (await navegador.createBrowserContext()).newPage();
  await pg.setViewport({ width: 1440, height: 900 });
  pg.on('pageerror', (e) => errores.push(e.message));
  pg.on('dialog', (d) => { console.log('  confirm nativo:', d.message()); d.accept(); });
  await pg.evaluateOnNewDocument((on) => { try { localStorage.setItem('crm_token', 'tok-admin'); localStorage.setItem('ct_usuario', 'Lorenzo'); localStorage.setItem('estilo_nuevo', on ? '1' : '0'); } catch (e) {} }, estiloNuevo);
  await pg.goto(`${base}/panel-4c1f6a.html#/cotizaciones/pedido/1`, { waitUntil: 'networkidle2' });
  await pg.waitForSelector('[data-ed-lin]', { timeout: 15000 });
  return pg;
}
// Abre el diálogo de la primera línea visible y toca "Borrar línea".
async function abrirYBorrar(pg) {
  await pg.waitForSelector('[data-ed-lin]', { visible: true });
  const visibles = await pg.$$eval('[data-ed-lin]', (bs) => bs.map((x, i) => (x.offsetParent ? i : -1)).filter((i) => i >= 0));
  await (await pg.$$('[data-ed-lin]'))[visibles[0]].click();
  await pg.waitForSelector('#ct-dlg[open] #ct-borrar-lin', { visible: true });
  await pg.click('#ct-borrar-lin');
  await pausa(300);
}

await paso('estilo nuevo: la confirmación queda arriba del diálogo y se puede mantener', async () => {
  p = await pagina(true);
  assert.ok(await p.evaluate(() => document.documentElement.classList.contains('estilo-nuevo')));
  const antes = await lineas();
  await abrirYBorrar(p);
  await p.waitForSelector('.mv-mantener', { timeout: 3000 });
  await foto(p, 'confirmacion');
  // Lo que hay en el centro del botón tiene que ser el botón mismo (no tapado por el <dialog> modal).
  const arriba = await p.$eval('.mv-mantener', (b) => { const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!(e && b.contains(e)); });
  assert.ok(arriba, 'el botón "Mantener para borrar" está tapado por el diálogo de la línea');
  const r = await p.$eval('.mv-mantener', (b) => { const x = b.getBoundingClientRect(); return { x: x.left + x.width / 2, y: x.top + x.height / 2 }; });
  await p.mouse.move(r.x, r.y); await p.mouse.down(); await pausa(1400); await p.mouse.up();
  await p.waitForFunction(() => !document.querySelector('#ct-dlg[open]'), { timeout: 5000 });
  await pausa(400);
  assert.equal(await lineas(), antes - 1, 'no se borró la línea');
  assert.equal(await p.$('.mv-dlg-fondo'), null, 'la confirmación quedó en pantalla');
  await foto(p, 'despues');
});

await paso('estilo nuevo: Cancelar deja el diálogo de la línea abierto y usable', async () => {
  const antes = await lineas();
  await abrirYBorrar(p);
  await p.waitForSelector('.mv-no', { visible: true });
  await p.click('.mv-no');
  await pausa(300);
  assert.equal(await lineas(), antes);
  assert.ok(await p.$('#ct-dlg[open]'), 'Cancelar cerró también el diálogo de la línea');
  assert.equal(await p.$('.mv-dlg-fondo'), null);
  // Escape en la confirmación tampoco cierra el diálogo de la línea.
  await p.click('#ct-borrar-lin'); await p.waitForSelector('.mv-no', { visible: true });
  await p.keyboard.press('Escape'); await pausa(300);
  assert.ok(await p.$('#ct-dlg[open]'), 'Escape cerró también el diálogo de la línea');
  assert.equal(await p.$('.mv-dlg-fondo'), null);
  assert.equal(await lineas(), antes);
});

await paso('estilo viejo: confirm de siempre', async () => {
  const pv = await pagina(false);
  const antes = await lineas();
  await abrirYBorrar(pv);
  await pv.waitForFunction(() => !document.querySelector('#ct-dlg[open]'), { timeout: 5000 });
  await pausa(300);
  assert.equal(await lineas(), antes - 1);
});

await navegador.close();
if (errores.length) { console.error('errores en la página:', errores); process.exit(1); }
console.log(`${n} pasos ok`);
process.exit(0);   // cierra también el banco (process.on('exit'))
