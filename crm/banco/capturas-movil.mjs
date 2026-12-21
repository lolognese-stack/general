// Capturas del cotizador en el celular (390x844, táctil) contra el banco local: lista de Pedidos, el pedido
// scrolleado y las pestañas Precios/Excel/Datos. Base para comparar antes/después del plan PLAN-cotizador-movil.md.
// Uso: node crm/banco/capturas-movil.mjs <carpeta-del-panel> <carpeta-de-capturas> <carpeta con los .json de ct_*> [prefijo]
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import path from 'node:path';

const [panel, salida, reales, pre = 'm'] = process.argv.slice(2);
const puerto = 8600 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${puerto}`;
const banco = spawn(process.execPath, [path.join(panel, 'crm/banco/servidor.mjs'), String(puerto), panel], { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, REALES: reales } });
process.on('exit', () => banco.kill());
for (let i = 0; i < 100; i++) { try { await fetch(base + '/api/yo'); break; } catch { await new Promise((r) => setTimeout(r, 150)); } }
const require = createRequire('C:/Users/lala/repo/Guia Peru/x.js');
const puppeteer = require('puppeteer-core');
const nav = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const p = await nav.newPage();
await p.emulate({ viewport: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' });
const errores = [];
p.on('pageerror', (e) => errores.push(e.message));
p.on('dialog', (d) => d.dismiss());
await p.evaluateOnNewDocument(() => { try { localStorage.setItem('crm_token', 'tok-admin'); localStorage.setItem('ct_usuario', 'Lorenzo'); } catch (e) {} });
const foto = (n) => p.screenshot({ path: path.join(salida, `${pre}-${n}.png`) });
await p.goto(`${base}/panel-4c1f6a.html?app=1#/cotizaciones/pedidos`, { waitUntil: 'networkidle2' });
await pausa(1500); await foto('01-pedidos');
const pedidos = await (await fetch(`${base}/api/ct/pedidos`, { headers: { 'x-crm-token': 'tok-admin' } })).json();
const lista = Array.isArray(pedidos) ? pedidos : (pedidos.pedidos || []);
console.log('pedidos', lista.map((x) => x.id + ' ' + x.nombre).join(' | '));
const id = lista[0]?.id;
if (id) {
  await p.goto(`${base}/panel-4c1f6a.html?app=1#/cotizaciones/pedido/${id}`, { waitUntil: 'networkidle2' });
  await pausa(1500); await foto('02-pedido');
  const alto = await p.evaluate(() => { const s = document.querySelector('section#view-cotizaciones'); return s ? s.scrollHeight : 0; });
  console.log('alto', alto);
  for (let y = 1; y * 800 < alto && y < 6; y++) { await p.evaluate((y) => { document.querySelector('section#view-cotizaciones').scrollTop = y * 800; }, y); await pausa(300); await foto('02-pedido-s' + y); }
  for (const v of ['precios', 'excel', 'datos']) {
    const b = await p.$(`[data-vista-cot="${v}"], [data-vista="${v}"]`);
    if (b) { await b.click(); await pausa(800); await p.evaluate(() => { document.querySelector('section#view-cotizaciones').scrollTop = 0; }); await foto('03-' + v); } else console.log('sin botón', v);
  }
}
console.log('errores', errores);
await nav.close(); process.exit(0);
