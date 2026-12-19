// Prueba en navegador del número de vuelo en el pedido (19/12/2026): campo en el Itinerario (vuelo sin número),
// en el diálogo de la línea y en la vista Excel; se guarda en mayúsculas y sin espacios.
// Uso: node crm/banco/navegar-numero-vuelo.mjs <carpeta-de-capturas> [carpeta-del-panel]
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
const H = { 'x-crm-token': 'tok-admin', 'content-type': 'application/json' };
const cot = async () => (await fetch(`${base}/api/ct/cotizaciones/1`, { headers: H })).json();
const errores = [];
let p;
const paso = async (nombre, fn) => { try { await fn(); console.log('ok  ', nombre); } catch (e) { console.error('FALLA', nombre, '\n', e); await p.screenshot({ path: path.join(salida, 'nv-falla.png') }); await navegador.close(); process.exit(1); } };

const r = await fetch(`${base}/api/ct/cotizaciones/1/lineas`, { method: 'POST', headers: H, body: JSON.stringify({ tipo: 'manual', dia: 1, descripcion: 'Vuelo Lima → Cusco', neto: 100 }) });
if (!r.ok) throw new Error(await r.text());
const vueloId = () => cot().then((c) => c.lineas.find((l) => /^Vuelo Lima/.test(l.descripcion)).id);
const r2 = await fetch(`${base}/api/ct/cotizaciones/1/lineas`, { method: 'POST', headers: H, body: JSON.stringify({ tipo: 'manual', dia: 1, descripcion: 'Traslado aeropuerto de Cusco → hotel', neto: 20 }) });
if (!r2.ok) throw new Error(await r2.text());

p = await (await navegador.createBrowserContext()).newPage();
await p.setViewport({ width: 1440, height: 1400 });
p.on('pageerror', (e) => errores.push(e.message));
p.on('dialog', (d) => { errores.push('dialog: ' + d.message()); d.dismiss(); });
await p.evaluateOnNewDocument(() => { try { localStorage.setItem('crm_token', 'tok-admin'); localStorage.setItem('ct_usuario', 'Lorenzo'); } catch (e) {} });
await p.goto(`${base}/panel-4c1f6a.html#/cotizaciones/pedido/1`, { waitUntil: 'networkidle2' });

await paso('Itinerario: el vuelo muestra el campo Nº de vuelo', async () => {
  await p.waitForSelector('[data-aer] input[data-k="numero_vuelo"]', { visible: true, timeout: 15000 });
  await p.screenshot({ path: path.join(salida, 'nv-1-itinerario.png') });
});
await paso('se guarda en mayúsculas y sin espacios', async () => {
  await p.type('[data-aer] input[data-k="aerolinea"]', 'LATAM');
  await p.$eval('[data-aer] input[data-k="aerolinea"]', (x) => x.dispatchEvent(new Event('change')));
  await pausa(800);
  await p.waitForSelector('[data-aer] input[data-k="numero_vuelo"]', { visible: true });
  await p.type('[data-aer] input[data-k="numero_vuelo"]', 'la 2047');
  await p.$eval('[data-aer] input[data-k="numero_vuelo"]', (x) => x.dispatchEvent(new Event('change')));
  await pausa(800);
  const id = await vueloId();
  const l = (await cot()).lineas.find((x) => x.id === id);
  assert.equal(l.numero_vuelo, 'LA2047'); assert.equal(l.aerolinea, 'LATAM');
  assert.equal(await p.$('[data-aer]'), null, 'con aerolínea y número el recuadro se va');
  const txt = await p.$eval(`#ct-it-${id}`, (x) => x.innerText);
  assert.match(txt, /LATAM LA2047/);
  await p.screenshot({ path: path.join(salida, 'nv-2-guardado.png') });
});
await paso('diálogo de la línea: edita el número', async () => {
  const id = await vueloId();
  await p.click(`#ct-it-${id} [data-ed-lin]`);
  await p.waitForSelector('dialog[open] input[name="numero_vuelo"]', { visible: true });
  await p.screenshot({ path: path.join(salida, 'nv-3-dialogo.png') });
  await p.$eval('dialog[open] input[name="numero_vuelo"]', (x) => { x.value = 'h2 1234'; });
  await p.click('dialog[open] button.prim');
  await pausa(900);
  assert.equal((await cot()).lineas.find((x) => x.id === id).numero_vuelo, 'H21234');
});
await paso('traslado al aeropuerto: Nº de vuelo para el recojo', async () => {
  const t = (await cot()).lineas.find((l) => /aeropuerto/.test(l.descripcion));
  await p.click(`#ct-it-${t.id} [data-ed-lin]`);
  await p.waitForSelector('dialog[open] input[name="numero_vuelo"]', { visible: true });
  await p.$eval('dialog[open] input[name="numero_vuelo"]', (x) => { x.value = 'LA2047'; });
  await p.click('dialog[open] button.prim');
  await pausa(900);
  assert.equal((await cot()).lineas.find((x) => x.id === t.id).numero_vuelo, 'LA2047');
  assert.match(await p.$eval(`#ct-it-${t.id}`, (x) => x.innerText), /Vuelo LA2047/);
});
await paso('vista Excel: celda del número', async () => {
  await p.evaluate(() => { const b = [...document.querySelectorAll('button,a')].find((x) => /^\s*Excel\s*$/.test(x.textContent)); b && b.click(); });
  await p.waitForSelector('[data-col="nvue"]', { visible: true, timeout: 8000 });
  const id = await vueloId();
  assert.equal(await p.$eval(`[data-cell="${id}:nvue"]`, (x) => x.value), 'H21234');
  await p.screenshot({ path: path.join(salida, 'nv-4-excel.png') });
});
assert.deepEqual(errores, []);
console.log('todo ok');
await navegador.close();
process.exit(0);
