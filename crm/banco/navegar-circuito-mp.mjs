// Prueba en navegador del circuito de Machu Picchu (opcional) en el pedido (19/12/2026): selector en el Itinerario
// y en el diálogo de la línea; solo en líneas de Machu Picchu.
// Uso: node crm/banco/navegar-circuito-mp.mjs <carpeta-de-capturas> [carpeta-del-panel]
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
const paso = async (nombre, fn) => { try { await fn(); console.log('ok  ', nombre); } catch (e) { console.error('FALLA', nombre, '\n', e); await p.screenshot({ path: path.join(salida, 'cm-falla.png') }); await navegador.close(); process.exit(1); } };

const r = await fetch(`${base}/api/ct/cotizaciones/1/lineas`, { method: 'POST', headers: H, body: JSON.stringify({ tipo: 'manual', dia: 2, descripcion: 'Entrada a Machu Picchu', neto: 60 }) });
if (!r.ok) throw new Error(await r.text());
const mpId = () => cot().then((c) => c.lineas.find((l) => /Machu Picchu/.test(l.descripcion)).id);

p = await (await navegador.createBrowserContext()).newPage();
await p.setViewport({ width: 1440, height: 1400 });
p.on('pageerror', (e) => errores.push(e.message));
p.on('dialog', (d) => { errores.push('dialog: ' + d.message()); d.dismiss(); });
await p.evaluateOnNewDocument(() => { try { localStorage.setItem('crm_token', 'tok-admin'); localStorage.setItem('ct_usuario', 'Lorenzo'); } catch (e) {} });
await p.goto(`${base}/panel-4c1f6a.html#/cotizaciones/pedido/1`, { waitUntil: 'networkidle2' });

await paso('solo la línea de Machu Picchu trae el selector, vacío por defecto', async () => {
  await p.waitForSelector('[data-circ]', { visible: true, timeout: 15000 });
  assert.equal((await p.$$('[data-circ]')).length, 1);
  assert.equal(await p.$eval('[data-circ]', (s) => s.value), '');
  await p.screenshot({ path: path.join(salida, 'cm-1-itinerario.png') });
});
await paso('elegir el circuito lo guarda', async () => {
  await p.select('[data-circ]', '2-A');
  await pausa(800);
  assert.equal((await cot()).lineas.find((l) => /Machu/.test(l.descripcion)).circuito_mp, '2-A');
});
await paso('diálogo de la línea: cambiar y dejar sin aclarar', async () => {
  const id = await mpId();
  await p.click(`#ct-it-${id} [data-ed-lin]`);
  await p.waitForSelector('dialog[open] select[name="circuito_mp"]', { visible: true });
  assert.equal(await p.$eval('dialog[open] select[name="circuito_mp"]', (s) => s.value), '2-A');
  await p.screenshot({ path: path.join(salida, 'cm-2-dialogo.png') });
  await p.select('dialog[open] select[name="circuito_mp"]', '');
  await p.click('dialog[open] button.prim');
  await pausa(900);
  assert.equal((await cot()).lineas.find((l) => l.id === id).circuito_mp, null);
});
await paso('ruta con montaña: suma 10 USD por persona a la vista y se saca al cambiarla', async () => {
  const antes = await cot(), lin = antes.lineas.find((l) => /Machu/.test(l.descripcion));
  await p.select('[data-circ]', '3-A');
  await p.waitForFunction(() => /por la montaña/.test((document.querySelector('.it-circ') || {}).textContent || ''), { timeout: 5000 });
  const con = await cot();
  assert.equal(con.totales.venta_cent - antes.totales.venta_cent, 1000 * lin.pasajeros);
  await p.screenshot({ path: path.join(salida, 'cm-3-montana.png') });
  await p.select('[data-circ]', '2-A');
  await pausa(900);
  assert.equal((await cot()).totales.venta_cent, antes.totales.venta_cent);
});
await paso('la API rechaza un circuito inventado', async () => {
  const id = await mpId();
  const x = await fetch(`${base}/api/ct/cotizaciones/1/lineas/${id}`, { method: 'PUT', headers: H, body: JSON.stringify({ circuito_mp: '4-Z' }) });
  assert.equal(x.status, 400);
});
assert.deepEqual(errores, []);
console.log('todo ok');
await navegador.close();
process.exit(0);
