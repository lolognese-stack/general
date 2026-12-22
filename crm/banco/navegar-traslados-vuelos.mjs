// Prueba en navegador (21/12/2026): un paquete con ficha muestra en el Itinerario el título y las actividades de cada día
// (también en la vista Excel), y un vuelo cargado a mano en "Agregar" suma solo sus traslados aeropuerto ↔ hotel.
// Uso: REALES=<carpeta con ct_*.json> node crm/banco/navegar-traslados-vuelos.mjs <carpeta-de-capturas> [carpeta-del-panel]
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

if (!process.env.REALES) { console.error('Falta REALES=<carpeta>: hace falta el tarifario real (paquete 79 y traslados de aeropuerto)'); process.exit(1); }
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
const paso = async (nombre, fn) => { try { await fn(); console.log('ok  ', nombre); } catch (e) { console.error('FALLA', nombre, '\n', e); await p.screenshot({ path: path.join(salida, 'tv-falla.png') }); await navegador.close(); process.exit(1); } };

// Valle Sagrado a Machu Picchu + Montaña de Colores 3D/2N (servicio 79, con ficha de 3 días) desde el día 2.
const r = await fetch(`${base}/api/ct/cotizaciones/1/lineas`, { method: 'POST', headers: H, body: JSON.stringify({ servicio_id: 79, dia: 2 }) });
if (!r.ok) throw new Error(await r.text());
const paq = (await cot()).lineas.find((l) => l.servicio_id === 79);
assert.equal(paq.dias_ficha.length, 3, JSON.stringify(paq.dias_ficha));

p = await (await navegador.createBrowserContext()).newPage();
await p.setViewport({ width: 1440, height: 2200 });
p.on('pageerror', (e) => errores.push(e.message));
p.on('dialog', (d) => { errores.push('dialog: ' + d.message()); d.dismiss(); });
await p.evaluateOnNewDocument(() => { try { localStorage.setItem('crm_token', 'tok-admin'); localStorage.setItem('ct_usuario', 'Lorenzo'); localStorage.removeItem('ct_vista_cot'); } catch (e) {} });
await p.goto(`${base}/panel-4c1f6a.html#/cotizaciones/pedido/1`, { waitUntil: 'networkidle2' });

await paso('el primer día del paquete trae el título del día 1 de la ficha y sus actividades', async () => {
  await p.waitForSelector(`#ct-it-${paq.id}`, { visible: true, timeout: 15000 });
  const t = await p.$eval(`#ct-it-${paq.id} .it-ficha`, (e) => e.innerText);
  assert.ok(t.includes(`Día 1: ${paq.dias_ficha[0].titulo}`), t);
  assert.ok(t.includes(paq.dias_ficha[0].actividades.join(' · ')), t);
  assert.doesNotMatch(t, /\d{1,2}:\d{2}/, 'sin horarios');
});
await paso('los días siguientes muestran el título de su día en la ficha, no "día 2 de 3" solo', async () => {
  const ts = await p.$$eval(`[data-sigue="${paq.id}"] .it-que`, (es) => es.map((e) => e.innerText));
  assert.equal(ts.length, 2);
  assert.ok(ts[0].startsWith(paq.dias_ficha[1].titulo), ts[0]);
  assert.ok(ts[1].startsWith(paq.dias_ficha[2].titulo), ts[1]);
  // Sin títulos en los pasos (pasos de puro texto) queda solo el título del día: no se inventan actividades.
  if (paq.dias_ficha[1].actividades.length) assert.ok(ts[0].includes(paq.dias_ficha[1].actividades[0]), ts[0]);
  await (await p.$(`#ct-dia-2`)).screenshot({ path: path.join(salida, 'tv-1-dia2.png') });
  await (await p.$(`#ct-dia-3`)).screenshot({ path: path.join(salida, 'tv-2-dia3.png') });
});
await paso('Agregar › Avión Lima → Cusco: suma los traslados y el toast lo dice', async () => {
  const antes = (await cot()).lineas.length;
  await p.click('#ct-dia-1 [data-mas="1"]');
  await p.waitForSelector('dialog[open] select[name="tipo"]', { visible: true });
  await p.select('dialog[open] select[name="tipo"]', 'traslado');
  await p.select('dialog[open] select[name="t-tipo"]', 'Avión');
  await p.type('dialog[open] input[name="t-desde"]', 'Lima');
  await p.type('dialog[open] input[name="t-hasta"]', 'Cusco');
  await p.click('dialog[open] button.prim');
  await p.waitForFunction(() => /También se sumó/.test(document.body.innerText), { timeout: 8000 });
  const toast = await p.evaluate(() => (document.body.innerText.match(/Agregado\. También se sumó[^\n]*/) || [''])[0]);
  assert.match(toast, /Traslado aeropuerto de Lima/); assert.match(toast, /Recojo aeropuerto de Cusco/);
  const c = await cot();
  assert.equal(c.lineas.length, antes + 3);
  const d1 = c.lineas.filter((l) => l.dia === 1 && l.tipo !== 'hotel').sort((a, b) => a.orden - b.orden).map((l) => l.descripcion);
  const i = d1.findIndex((x) => /^Avión Lima → Cusco/.test(x));
  assert.ok(d1.indexOf('Traslado aeropuerto de Lima') < i && d1.indexOf('Recojo aeropuerto de Cusco') > i, d1.join(' | '));
  await pausa(300);
  await (await p.$(`#ct-dia-1`)).screenshot({ path: path.join(salida, 'tv-3-vuelo.png') });
});
await paso('vista Excel: el día 2 del paquete dice el título del día', async () => {
  const b = await p.$$('button');
  let ok = false;
  for (const x of b) { const t = await x.evaluate((e) => e.innerText.trim()); if (/^Excel$/i.test(t)) { await x.click(); ok = true; break; } }
  assert.ok(ok, 'botón Excel');
  await pausa(600);
  const t = await p.$$eval('tr.xl-sigue td:not(.xl-dia)', (es) => es.map((e) => e.innerText));
  assert.ok(t.some((x) => x.startsWith(paq.dias_ficha[1].titulo)), t.join(' | '));
  await p.screenshot({ path: path.join(salida, 'tv-4-excel.png') });
});
assert.deepEqual(errores, []);
await navegador.close();
console.log('todo ok');
