// Prueba en navegador de "quién usa este dispositivo" (usuario-4c1f6a.js), la campana, el punto verde de WhatsApp y los íconos.
// Uso: node crm/banco/navegar-usuario.mjs <carpeta-de-capturas> [carpeta-del-panel]   (PUPPETEER_DIR y CHROME, como en navegar-guia.mjs)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const salida = process.argv[2] || '.';
const panel = process.argv[3] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const puerto = 8700 + Math.floor(Math.random() * 90), base = `http://127.0.0.1:${puerto}`;
const banco = spawn(process.execPath, [fileURLToPath(new URL('./servidor.mjs', import.meta.url)), String(puerto), panel], { stdio: ['ignore', 'ignore', 'inherit'] });
process.on('exit', () => banco.kill());
for (let i = 0; i < 100; i++) { try { await fetch(base + '/api/yo'); break; } catch { await new Promise((r) => setTimeout(r, 150)); } }

const { launch } = createRequire(path.join(process.env.PUPPETEER_DIR || 'C:/Users/lala/repo/Guia Peru', 'x.js'))('puppeteer-core');
const nav = await launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, // En una máquina sin mouse Chrome dice que no hay puntero: se lo decimos, para que sea "la compu".
  args: ['--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4', ...(process.env.CHROME ? ['--no-sandbox'] : [])] });
const errores = []; let n = 0, p;
const espera = (t) => new Promise((r) => setTimeout(r, t));
const compu = { width: 1440, height: 900, deviceScaleFactor: 2 }, celu = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const foto = (x) => p.screenshot({ path: path.join(salida, `usuario-${x}.png`) });
const guardado = (k) => p.evaluate((x) => localStorage.getItem(x), k);
const listo = () => p.waitForFunction(() => window.crmRol && window.usuario, { timeout: 15000 });
async function abrir(token, nombre, vista, ruta) {
  p = await (await nav.createBrowserContext()).newPage();
  await p.setViewport(vista);
  p.on('pageerror', (e) => errores.push(e.message));
  await p.goto(`${base}/panel-4c1f6a`, { waitUntil: 'domcontentloaded' });
  await p.evaluate((t, u) => { localStorage.clear(); if (t) localStorage.setItem('crm_token', t); if (u) ['crm_usuario', 'ct_usuario', 'op_usuario', 'crm_nombre'].forEach((k) => localStorage.setItem(k, u)); }, token, nombre);
  await p.goto(`${base}/panel-4c1f6a${ruta}`, { waitUntil: 'domcontentloaded' });
  await p.reload({ waitUntil: 'domcontentloaded' });
  if (token) await listo();
}
const paso = async (nombre, fn) => { try { await fn(); n++; console.log('ok  ', nombre); } catch (e) { console.error('FALLA', nombre, '\n', e, errores); if (p) await foto('falla'); await nav.close(); process.exit(1); } };

await paso('WhatsApp: campana sola, punto verde sin número entre Guía y recargar, sin Desvincular', async () => {
  await abrir('tok-admin', 'Álvaro', compu, '#/whatsapp');
  await p.evaluate(() => window.wa.arrancarFondo());
  await p.waitForSelector('#wa-banda[data-tono="ok"]:not([hidden])', { timeout: 15000 });
  await p.waitForSelector('#guia-btn'); await espera(500);
  const t = await p.$eval('.topbar', (e) => e.innerText);
  assert.doesNotMatch(t, /51984000000|Desvincular|Conectado como|Avisos/);
  const x = await p.evaluate(() => ['#guia-btn', '#wa-banda .wa-punto', '#reload-btn', '#app-avisos'].map((s) => document.querySelector(s).getBoundingClientRect().x));
  assert.deepEqual(x, [...x].sort((a, b) => a - b));
  assert.equal(await p.$eval('.topbar .sync', (e) => getComputedStyle(e).display), 'none');
  await foto('1-whatsapp');
});
await paso('menú abierto con el nombre y los íconos', async () => {
  await p.hover('.rail'); await espera(500);
  assert.equal(await p.$eval('#us-btn', (e) => e.innerText.trim()), 'Álvaro');
  await foto('2-menu');
});
await paso('cambiar a Lorenzo queda en todo el CRM', async () => {
  await p.click('#us-btn'); await p.waitForSelector('.us-dlg [data-n="Lorenzo"]'); await espera(300); await foto('3-cambiar');
  await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }), p.click('.us-dlg [data-n="Lorenzo"]')]);
  await listo();
  for (const k of ['crm_usuario', 'ct_usuario', 'op_usuario', 'crm_nombre']) assert.equal(await guardado(k), 'Lorenzo');
  assert.equal(await p.$eval('#us-btn span', (e) => e.textContent), 'Lorenzo');
});
await paso('un nombre nuevo se suma a la lista', async () => {
  await p.evaluate(() => window.usuario.abrir()); await p.waitForSelector('.us-otro input');
  await p.type('.us-otro input', 'Joseph');
  await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }), p.click('.us-otro button')]);
  await listo(); assert.equal(await guardado('crm_usuario'), 'Joseph');
  const d = await (await fetch(base + '/api/chat/inicio', { headers: { 'x-crm-token': 'tok-admin' } })).json();
  assert.ok(d.personas.some((x) => x.nombre === 'Joseph'));
});
await paso('cerrar sesión pide confirmar, borra clave y nombre, y al entrar pregunta quién es', async () => {
  await p.evaluate(() => window.usuario.abrir()); await p.waitForSelector('.us-salir'); await p.click('.us-salir');
  assert.equal(await guardado('crm_token'), 'tok-admin'); await espera(200); await foto('4-salir');
  await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }), p.click('.us-dlg [data-si]')]);
  assert.equal(await guardado('crm_token'), null); assert.equal(await guardado('crm_usuario'), null);
  assert.notEqual(await p.$eval('#gate', (e) => getComputedStyle(e).display), 'none');
  await p.type('#token-input', 'tok-admin'); await p.click('#gate-btn');
  await p.waitForSelector('.us-dlg [data-n="Lorenzo"]', { timeout: 15000 });
});
await paso('Álvaro (cotizador) no puede pasar a Lorenzo con su clave', async () => {
  await abrir('tok-cotizador', 'Álvaro', compu, '#/cotizaciones/pedidos');
  await p.evaluate(() => window.usuario.abrir()); await p.waitForSelector('.us-dlg [data-n]');
  assert.deepEqual(await p.$$eval('.us-dlg [data-n]', (l) => l.map((x) => x.dataset.n)), ['Álvaro']);
  assert.equal(await p.$('.us-otro'), null);
});
await paso('celular: en Más está cambiar de usuario', async () => {
  await abrir('tok-admin', 'Álvaro', celu, '?app=1#/whatsapp');
  await p.waitForSelector('.app-mas-btn'); await espera(600); await p.click('.app-mas-btn');
  await p.waitForSelector('.app-hoja [data-a="usuario"]'); await espera(300); await foto('5-celular-mas');
  await p.click('.app-hoja [data-a="usuario"]'); await p.waitForSelector('.us-dlg [data-n="Lorenzo"]'); await espera(300); await foto('6-celular-cambiar');
});
assert.deepEqual(errores, []);
console.log(`${n} pasos bien`);
await nav.close(); process.exit(0);
