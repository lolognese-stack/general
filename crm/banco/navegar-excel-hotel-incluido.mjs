// Prueba en navegador: el Presupuesto (vista Excel y hoja) muestra el hotel que ya viene en un paquete en su propia fila,
// con "Incluido en paquete" en vez de precio y sin mover los totales (pedido #50, 28/12/2026).
// Uso: node crm/banco/navegar-excel-hotel-incluido.mjs <carpeta-de-capturas> [carpeta-del-panel]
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
const navegador = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: process.env.CHROME ? ['--no-sandbox'] : [] });
const H = { 'x-crm-token': 'tok-admin', 'content-type': 'application/json' };
const errores = [];
let p;
const paso = async (nombre, fn) => { try { await fn(); console.log('ok  ', nombre); } catch (e) { console.error('FALLA', nombre, '\n', e); await p.screenshot({ path: path.join(salida, 'hi-falla.png') }); await navegador.close(); process.exit(1); } };
const poner = async (body) => { const r = await fetch(`${base}/api/ct/cotizaciones/1/lineas`, { method: 'POST', headers: H, body: JSON.stringify(body) }); if (!r.ok) throw new Error(await r.text()); };

await poner({ tipo: 'manual', dia: 2, descripcion: 'Valle Sagrado VIP + Machu Picchu 2D/1N', neto: 405 });
const total = (await (await fetch(`${base}/api/ct/cotizaciones/1`, { headers: H })).json()).cotizacion.total_venta_cent;

p = await (await navegador.createBrowserContext()).newPage();
await p.setViewport({ width: 1440, height: 1200 });
p.on('pageerror', (e) => errores.push(e.message));
await p.evaluateOnNewDocument(() => {
  try { localStorage.setItem('crm_token', 'tok-admin'); localStorage.setItem('ct_usuario', 'Lorenzo'); } catch (e) {}
  window.__copiado = {}; const o = DataTransfer.prototype.setData; DataTransfer.prototype.setData = function (t, v) { window.__copiado[t] = v; return o.call(this, t, v); }; window.open = () => null;
  // El tarifario de prueba no trae paquetes con hotel: se agregan a lo que contesta el servidor. __noche = noche cargada aparte.
  const j = Response.prototype.json;
  Response.prototype.json = async function () {
    const d = await j.call(this);
    if (d && Array.isArray(d.servicios) && Array.isArray(d.hoteles)) {
      d.hoteles.push({ id: 9034, nombre: 'Hotel Vista Machupicchu', ciudad: 'Aguas Calientes', categoria: 3, activo: 1, tarifas: [] });
      d.servicios.push({ id: 9002, nombre: 'Valle Sagrado VIP + Machu Picchu 2D/1N', ciudad: 'Cusco', tipo: 'paquete', duracion: '2D/1N', activo: 1, tarifas: [], hoteles: [{ hotel_id: 9034, noches: 1, orden: 0 }] });
    }
    if (d && Array.isArray(d.lineas)) {
      const l = d.lineas.find((x) => /Machu Picchu 2D/.test(x.descripcion)); if (l) l.servicio_id = 9002;
      const n = localStorage.getItem('__noche');
      if (n && l) d.lineas.push({ ...l, id: 99001, tipo: 'hotel', servicio_id: null, dia: Number(n), cantidad: 1, descripcion: 'Hotel Luz Garden', venta_cent: 0, neto_cent: 0 });
    }
    return d;
  };
});
const abrir = async () => {
  await p.goto(`${base}/panel-4c1f6a.html#/cotizaciones/pedido/1`, { waitUntil: 'networkidle2' }); await p.reload({ waitUntil: 'networkidle2' });
  await p.waitForSelector('[data-ed-lin]', { timeout: 15000 });
  await p.evaluate(() => { const b = [...document.querySelectorAll('button,a')].find((x) => /^\s*Excel\s*$/.test(x.textContent)); b && b.click(); });
  await p.waitForSelector('tr.xl-sigue', { visible: true, timeout: 8000 });
};
const hoja = async () => {
  await p.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /Google Sheets/i.test(x.textContent)); b.click(); });
  await new Promise((r) => setTimeout(r, 800));
  return String(await p.evaluate(() => window.__copiado['text/plain'] || '')).split('\n');
};

await abrir();
await paso('vista Excel: el Vista va en su fila, incluido y sin precio para editar', async () => {
  const filas = await p.$$eval('tr.xl-incluido', (trs) => trs.map((t) => t.innerText.replace(/\s+/g, ' ').trim()));
  assert.equal(filas.length, 1);
  assert.match(filas[0], /Hotel Vista Machupicchu.*1 noche.*Incluido en paquete/);
  assert.equal(await p.$$eval('tr.xl-incluido input', (x) => x.length), 0);
  await (await p.$('.xl-wrap')).screenshot({ path: path.join(salida, 'hi-1-excel.png') });
});
await paso('hoja: fila DÍA 02 AL 03 incluida y el total no se mueve', async () => {
  const filas = await hoja();
  const f = filas.find((t) => /^DÍA 02 AL 03/.test(t));
  assert.ok(f, 'no está la fila del hotel');
  assert.match(f, /Hotel Vista Machupicchu\t1 noche\t.*\tIncluido en paquete/);
  assert.ok(filas.some((t) => t.startsWith('PRECIO TOTAL') && t.includes((total / 100).toFixed(2))), 'cambió el total');
});
await paso('con otro hotel cargado esa noche no se repite', async () => {
  await p.evaluate(() => localStorage.setItem('__noche', '2'));
  await abrir();
  assert.equal(await p.$$eval('tr.xl-incluido', (x) => x.length), 0);
  assert.ok(!(await hoja()).some((t) => /Hotel Vista/.test(t)));
});
assert.deepEqual(errores, []);
console.log('todo ok');
await navegador.close();
process.exit(0);
