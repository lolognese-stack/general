// Prueba en navegador de la basurita del diálogo de la línea del pedido: un clic borra la línea,
// sin confirmar (pedido de Lorenzo, 17/12/2026), con el estilo nuevo prendido y apagado.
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
const confirms = [];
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
  pg.on('dialog', (d) => { confirms.push(d.message()); d.dismiss(); });
  await pg.evaluateOnNewDocument((on) => { try { localStorage.setItem('crm_token', 'tok-admin'); localStorage.setItem('ct_usuario', 'Lorenzo'); localStorage.setItem('estilo_nuevo', on ? '1' : '0'); } catch (e) {} }, estiloNuevo);
  await pg.goto(`${base}/panel-4c1f6a.html#/cotizaciones/pedido/1`, { waitUntil: 'networkidle2' });
  await pg.waitForSelector('[data-ed-lin]', { timeout: 15000 });
  return pg;
}
// Abre el diálogo de la primera línea visible y toca la basurita una vez.
async function borrarUna(pg, nombreFoto) {
  await pg.waitForSelector('[data-ed-lin]', { visible: true });
  const visibles = await pg.$$eval('[data-ed-lin]', (bs) => bs.map((x, i) => (x.offsetParent ? i : -1)).filter((i) => i >= 0));
  await (await pg.$$('[data-ed-lin]'))[visibles[0]].click();
  await pg.waitForSelector('#ct-dlg[open] #ct-borrar-lin', { visible: true });
  if (nombreFoto) await foto(pg, nombreFoto);
  const antes = await lineas();
  await pg.click('#ct-borrar-lin');
  await pg.waitForFunction(() => !document.querySelector('#ct-dlg[open]'), { timeout: 5000 });
  await pausa(300);
  assert.equal(await lineas(), antes - 1, 'no se borró la línea');
  assert.equal(await pg.$('.mv-dlg-fondo'), null, 'apareció una confirmación');
  assert.deepEqual(confirms, [], 'apareció un confirm nativo');
}

await paso('estilo nuevo: la basurita borra con un clic, sin confirmar', async () => {
  p = await pagina(true);
  assert.ok(await p.evaluate(() => document.documentElement.classList.contains('estilo-nuevo')));
  await borrarUna(p, 'dialogo-nuevo');
  await foto(p, 'despues');
});

await paso('estilo viejo: igual, un clic y listo', async () => {
  p = await pagina(false);
  await borrarUna(p, 'dialogo-viejo');
});

// Sacar día sí lleva fricción: mantener apretado en el mismo botón (barra que se llena), sin ventana.
for (const estilo of [true, false]) {
  await paso(`sacar día (${estilo ? 'estilo nuevo' : 'estilo viejo'}): clic corto no saca, mantener sí; va al final del ⋯ del día, separado`, async () => {
    p = await pagina(estilo);
    const dias = () => p.$$eval('.it-dia', (x) => x.length);
    const antes = await dias();
    const sel = '.it-dia:last-of-type [data-quitar-dia]';
    // Desde el plan del cotizador en el celular, Sacar día vive en el ⋯ del día: último y separado de lo demás.
    await p.click('.it-dia:last-of-type [data-dia-mas]');
    await p.waitForSelector(sel, { visible: true });
    assert.equal(await p.$eval(sel, (b) => b === b.parentElement.lastElementChild && !!b.previousElementSibling && b.previousElementSibling.matches('[role=separator]')), true, 'Sacar día al final del menú, después de una línea');
    await p.$eval(sel, (b) => b.scrollIntoView({ block: 'center' }));
    const centro = await p.$eval(sel, (b) => { const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    // Clic corto: no pasa nada y el botón avisa.
    await p.mouse.move(centro.x, centro.y); await p.mouse.down(); await pausa(150); await p.mouse.up(); await pausa(250);
    assert.equal(await dias(), antes, 'un clic corto sacó el día');
    assert.match(await p.$eval(sel, (b) => b.textContent), /Mantené apretado/);
    assert.equal(await p.$('.mv-dlg-fondo'), null, 'se abrió una ventana');
    // Mantener: la barra se llena y saca el día.
    await p.mouse.down(); await pausa(500);
    if (estilo) await foto(p, 'sacar-dia-llenando');
    await pausa(900); await p.mouse.up();
    await p.waitForFunction((n) => document.querySelectorAll('.it-dia').length === n - 1, { timeout: 5000 }, antes);
    assert.equal(await p.$('.mv-dlg-fondo'), null, 'se abrió una ventana');
    assert.deepEqual(confirms, [], 'apareció un confirm nativo');
  });
}

await navegador.close();
if (errores.length) { console.error('errores en la página:', errores); process.exit(1); }
console.log(`${n} pasos ok`);
process.exit(0);   // cierra también el banco (process.on('exit'))
