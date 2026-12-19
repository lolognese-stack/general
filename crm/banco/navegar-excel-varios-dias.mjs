// Prueba en navegador: en la vista Excel (y en el .xlsx) una actividad de 2 días aparece también en su día 2
// como "día 2 de 2", sin precio, en vez de "Libre" (pedido de Lorenzo, 19/12/2026, pedido #34).
// Uso: node crm/banco/navegar-excel-varios-dias.mjs <carpeta-de-capturas> [carpeta-del-panel]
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
const H = { 'x-crm-token': 'tok-admin', 'content-type': 'application/json' };
const errores = [];
let p;
const paso = async (nombre, fn) => { try { await fn(); console.log('ok  ', nombre); } catch (e) { console.error('FALLA', nombre, '\n', e); await p.screenshot({ path: path.join(salida, 'xd-falla.png') }); await navegador.close(); process.exit(1); } };

const r = await fetch(`${base}/api/ct/cotizaciones/1/lineas`, { method: 'POST', headers: H, body: JSON.stringify({ tipo: 'manual', dia: 2, descripcion: 'Puno 2D/1N (Uros, Amantaní, Taquile)', neto: 75 }) });
if (!r.ok) throw new Error(await r.text());

p = await (await navegador.createBrowserContext()).newPage();
await p.setViewport({ width: 1440, height: 1200 });
p.on('pageerror', (e) => errores.push(e.message));
p.on('dialog', (d) => { errores.push('dialog: ' + d.message()); d.dismiss(); });
await p.evaluateOnNewDocument(() => { try { localStorage.setItem('crm_token', 'tok-admin'); localStorage.setItem('ct_usuario', 'Lorenzo'); } catch (e) {} });
// La hoja se lee de lo que copia "Copiar para Google Sheets" (mismo modelo que el .xlsx); sheets.new no se abre.
await p.evaluateOnNewDocument(() => { window.__copiado = {}; const o = DataTransfer.prototype.setData; DataTransfer.prototype.setData = function (t, v) { window.__copiado[t] = v; return o.call(this, t, v); }; window.open = () => null; });
await p.goto(`${base}/panel-4c1f6a.html#/cotizaciones/pedido/1`, { waitUntil: 'networkidle2' });
await p.waitForSelector('[data-ed-lin]', { timeout: 15000 });

await paso('vista Excel: el día 3 muestra el día 2 de 2 en vez de Libre', async () => {
  await p.evaluate(() => { const b = [...document.querySelectorAll('button,a')].find((x) => /^\s*Excel\s*$/.test(x.textContent)); b && b.click(); });
  await p.waitForSelector('tr.xl-sigue', { visible: true, timeout: 8000 });
  const filas = await p.$$eval('table.xl tbody tr', (trs) => trs.map((t) => t.innerText.replace(/\s+/g, ' ').trim()));
  const i3 = filas.findIndex((t) => /^DÍA 03/.test(t));
  assert.ok(i3 >= 0, 'no está el día 3');
  assert.match(filas[i3], /Puno 2D\/1N.*día 2 de 2/);
  assert.doesNotMatch(filas[i3], /Libre/);
  assert.match(filas[i3], /Sigue del día 2/);
  assert.equal(await p.$$eval('tr.xl-sigue input', (x) => x.length), 0, 'el día 2 de 2 no lleva precio');
  await p.screenshot({ path: path.join(salida, 'xd-1-excel.png') });
});
await paso('xlsx: la hoja lleva el día 2 de 2 y no "Día libre" ese día', async () => {
  await p.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /Google Sheets/i.test(x.textContent)); b.click(); });
  await new Promise((r) => setTimeout(r, 800));
  const filas = String(await p.evaluate(() => window.__copiado['text/plain'] || '')).split('\n');
  const i = filas.findIndex((t) => /^DÍA 03/.test(t));
  assert.ok(i >= 0, 'no está el DÍA 03 en la hoja');
  assert.match(filas[i], /Puno 2D\/1N.*día 2 de 2/);
  assert.doesNotMatch(filas[i], /Día libre/);
});
assert.deepEqual(errores, []);
console.log('todo ok');
await navegador.close();
process.exit(0);
