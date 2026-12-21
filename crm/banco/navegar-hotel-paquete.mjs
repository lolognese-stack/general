// Prueba en navegador del hotel del paquete (21/12/2026, pedido 42): en Editar línea de un paquete con hotel se elige otro
// hotel de la misma ciudad; el Itinerario lo muestra y el precio suma la diferencia de tarifa.
// Uso: REALES=<carpeta con ct_*.json> node crm/banco/navegar-hotel-paquete.mjs <carpeta-de-capturas> [carpeta-del-panel]
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

if (!process.env.REALES) { console.error('Falta REALES=<carpeta>: hace falta el tarifario real (Vista y Luz Garden)'); process.exit(1); }
const salida = process.argv[2] || '.';
const panel = process.argv[3] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const puerto = 8500 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${puerto}`;
const banco = spawn(process.execPath, [fileURLToPath(new URL('./servidor.mjs', import.meta.url)), String(puerto), panel], { stdio: ['ignore', 'ignore', 'inherit'], env: process.env });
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
const paso = async (nombre, fn) => { try { await fn(); console.log('ok  ', nombre); } catch (e) { console.error('FALLA', nombre, '\n', e); await p.screenshot({ path: path.join(salida, 'hp-falla.png') }); await navegador.close(); process.exit(1); } };

// Machu Picchu Conexión 2D/1N (servicio 2): duerme en el Vista (34). Luz Garden = 31.
const r = await fetch(`${base}/api/ct/cotizaciones/1/lineas`, { method: 'POST', headers: H, body: JSON.stringify({ servicio_id: 2, dia: 2 }) });
if (!r.ok) throw new Error(await r.text());
const linea = async () => (await cot()).lineas.find((l) => l.servicio_id === 2);
const antes = await linea();

p = await (await navegador.createBrowserContext()).newPage();
await p.setViewport({ width: 1440, height: 1400 });
p.on('pageerror', (e) => errores.push(e.message));
p.on('dialog', (d) => { errores.push('dialog: ' + d.message()); d.dismiss(); });
await p.evaluateOnNewDocument(() => { try { localStorage.setItem('crm_token', 'tok-admin'); localStorage.setItem('ct_usuario', 'Lorenzo'); } catch (e) {} });
await p.goto(`${base}/panel-4c1f6a.html#/cotizaciones/pedido/1`, { waitUntil: 'networkidle2' });

await paso('el Itinerario dice en qué hotel duerme el paquete', async () => {
  await p.waitForSelector(`#ct-it-${antes.id}`, { visible: true, timeout: 15000 });
  const t = await p.$eval(`#ct-it-${antes.id} .it-que`, (e) => e.innerText);
  assert.match(t, /Vista Machupicchu · 1 noche/);
  assert.doesNotMatch(t, /hotel cambiado/);
});
await paso('Editar línea: el selector trae solo hoteles de Aguas Calientes y cambia a Luz Garden', async () => {
  await p.click(`#ct-it-${antes.id} [data-ed-lin]`);
  await p.waitForSelector('dialog[open] select[name="hotel_paq_0"]', { visible: true });
  const ops = await p.$$eval('dialog[open] select[name="hotel_paq_0"] option', (os) => os.map((o) => o.textContent));
  assert.ok(ops.some((x) => /Luz Garden/.test(x)) && ops.some((x) => /Vista.*\(el del paquete\)/.test(x)));
  assert.ok(ops.every((x) => !/Cusco|Lima/.test(x)), ops.join(' | '));
  await p.screenshot({ path: path.join(salida, 'hp-1-dialogo.png') });
  await p.select('dialog[open] select[name="hotel_paq_0"]', '31');
  await p.click('dialog[open] button.prim');
  await pausa(1200);
  const l = await linea();
  assert.deepEqual(JSON.parse(l.hoteles_paquete), [{ orden: 0, hotel_id: 31 }]);
  assert.ok(l.venta_cent < antes.venta_cent, `${l.venta_cent} vs ${antes.venta_cent}`);   // Luz Garden es S/ 10 más barato la doble
  assert.match(l.ajuste_hab, /Luz Garden en vez de Hotel Vista/);
  const t = await p.$eval(`#ct-it-${antes.id} .it-que`, (e) => e.innerText);
  assert.match(t, /Luz Garden · 1 noche/); assert.match(t, /hotel cambiado/);
  await p.screenshot({ path: path.join(salida, 'hp-2-itinerario.png') });
});
await paso('con la venta a mano, el cambio de hotel suma la diferencia a esa venta', async () => {
  let x = await fetch(`${base}/api/ct/cotizaciones/1/lineas/${antes.id}`, { method: 'PUT', headers: H, body: JSON.stringify({ venta: '790' }) });
  assert.equal(x.status, 200);
  x = await fetch(`${base}/api/ct/cotizaciones/1/lineas/${antes.id}`, { method: 'PUT', headers: H, body: JSON.stringify({ hoteles_paquete: [{ orden: 0, hotel_id: 34 }] }) });
  const l = await linea();
  assert.equal(l.hoteles_paquete, null);
  // Vuelve al Vista: S/ 240 − 230 la doble (USD 64,00 − 61,33), la mitad por pasajero.
  assert.equal(l.venta_cent, 79000 + Math.round((6400 - 6133) / 2 * l.pasajeros));
});
await paso('la API rechaza un hotel que no existe', async () => {
  const x = await fetch(`${base}/api/ct/cotizaciones/1/lineas/${antes.id}`, { method: 'PUT', headers: H, body: JSON.stringify({ hoteles_paquete: [{ orden: 0, hotel_id: 99999 }] }) });
  assert.equal(x.status, 400);
});
assert.deepEqual(errores, []);
console.log('todo ok');
await navegador.close();
process.exit(0);
