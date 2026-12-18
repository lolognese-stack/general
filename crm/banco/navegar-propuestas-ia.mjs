// Prueba en navegador de lo del Proyecto de propuestas en el panel: #número del pedido, buscador "#N", Exportar #N y Pegar de Opus.
// Uso: node crm/banco/navegar-propuestas-ia.mjs <carpeta-de-capturas> [carpeta-del-panel]
// Levanta su propio banco (servidor.mjs). Necesita puppeteer-core (PUPPETEER_DIR o repo/Guia Peru) y Chrome.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const salida = process.argv[2] || '.';
const panel = process.argv[3] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const puerto = 8600 + Math.floor(Math.random() * 90);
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
const foto = (pg, nombre) => pg.screenshot({ path: path.join(salida, 'pia-' + nombre + '.png') });
const paso = async (nombre, fn) => { try { await fn(); n++; console.log('ok  ', nombre); } catch (e) { console.error('FALLA', nombre, '\n', e); await foto(p, 'falla'); await navegador.close(); process.exit(1); } };
const apiCt = async (ruta) => (await fetch(`${base}/api/ct/${ruta}`, { headers: { 'x-crm-token': 'tok-admin' } })).json();

const p = await (await navegador.createBrowserContext()).newPage();
await p.setViewport({ width: 1440, height: 900 });
p.on('pageerror', (e) => errores.push(e.message));
p.on('dialog', (d) => { console.log('  diálogo:', d.message()); d.dismiss(); });
p.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource|fonts\.g/.test(m.text())) errores.push('consola: ' + m.text()); });
await p.evaluateOnNewDocument(() => { try { localStorage.setItem('crm_token', 'tok-admin'); localStorage.setItem('ct_usuario', 'Lorenzo'); } catch (e) {} });

await paso('el tablero muestra el número de cada pedido', async () => {
  await p.goto(`${base}/panel-4c1f6a.html#/cotizaciones/pedidos`, { waitUntil: 'networkidle2' });
  await p.waitForSelector('#ct-raiz .ped');
  const nums = await p.$$eval('#ct-raiz .ped .ped-num', (xs) => xs.map((x) => x.textContent));
  assert.ok(nums.includes('#1') && nums.includes('#2'), nums.join());
  await foto(p, 'tablero');
});

await paso('el buscador del tablero acepta "#2"', async () => {
  await p.type('#ct-ped-q', '#2');
  const visibles = await p.$$eval('#ct-raiz .ped', (xs) => xs.filter((x) => !x.hidden).map((x) => x.dataset.id));
  assert.deepEqual(visibles, ['2']);
});

await paso('el buscador general acepta "#2" y abre el pedido', async () => {
  await p.goto(`${base}/panel-4c1f6a.html#/leads`, { waitUntil: 'networkidle2' });
  await p.waitForSelector('#search', { visible: true });
  await p.type('#search', '#2');
  await p.waitForSelector('#gs-pop .gs-item');
  assert.match(await p.$eval('#gs-pop .gs-item', (x) => x.textContent), /Pedido #2/);
  await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter');
  await pausa(800);
  assert.match(await p.evaluate(() => location.hash), /^#\/cotizaciones\/pedido\/2/);
});

await paso('la cabecera del pedido lleva el número y "Exportar #1" abre el contexto', async () => {
  await p.goto(`${base}/panel-4c1f6a.html#/cotizaciones/pedido/1`, { waitUntil: 'networkidle2' });
  await p.waitForSelector('.pd-nombre .pd-num');
  assert.equal(await p.$eval('.pd-nombre .pd-num', (x) => x.textContent), '#1');
  assert.equal(await p.$eval('#ct-exportar', (x) => x.textContent.trim()), 'Exportar #1');
  await p.click('#ct-exportar');
  await p.waitForSelector('dialog.ct-export textarea');
  const md = await p.$eval('dialog.ct-export textarea', (x) => x.value);
  assert.match(md, /^# Pedido #1 · Familia Roldán/);
  await foto(p, 'exportar');
  await p.click('dialog.ct-export button[value="cerrar"]');
  await pausa(200);
  assert.equal(await p.$('dialog.ct-export'), null);
});

await paso('Pegar de Opus: un monto da error y no guarda; un JSON bueno queda como borrador', async () => {
  await p.click('#ct-pegar-opus');
  await p.waitForSelector('dialog.ct-export textarea');
  await p.$eval('dialog.ct-export textarea', (x) => { x.value = JSON.stringify({ dias: [{ dia: 1, relato: 'Cuesta 30 soles' }] }); });
  await p.click('dialog.ct-export [data-a="guardar"]');
  await p.waitForFunction(() => { const u = document.querySelector('dialog.ct-export .ct-bloq'); return u && !u.hidden && u.textContent.length; });
  assert.match(await p.$eval('dialog.ct-export .ct-bloq', (x) => x.textContent), /tiene un monto/);
  await foto(p, 'pegar-error');
  await p.$eval('dialog.ct-export textarea', (x) => { x.value = '```json\n' + JSON.stringify({ modelo: 'claude-opus-5-5', recorrido: 'Cusco en familia, sin apuro.' }) + '\n```'; });
  await p.click('dialog.ct-export [data-a="guardar"]');
  await p.waitForFunction(() => !document.querySelector('dialog.ct-export'));
  const j = await apiCt('pedidos/1/propuesta');
  assert.equal(j.propuesta.textos, 'ia');
  await p.waitForSelector('.pd-prop .pd-rot');
  assert.match(await p.$eval('.pd-prop .pd-rot', (x) => x.textContent), /Propuesta para el cliente · #1/);
  await foto(p, 'pedido');
});

await navegador.close();
if (errores.length) { console.error('errores en la página:\n' + errores.join('\n')); process.exit(1); }
console.log(`navegar-propuestas-ia: ${n} pasos OK`);
process.exit(0);
