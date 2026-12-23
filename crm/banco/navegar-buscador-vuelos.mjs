// Prueba en navegador del buscador de vuelos (SerpApi simulado): buscar, filtrar, elegir, marcar reservado, sin clave y celular.
// Uso: node crm/banco/navegar-buscador-vuelos.mjs <carpeta-de-capturas>
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const salida = process.argv[2] || '.';
const panel = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(path.join(process.env.PUPPETEER_DIR || 'C:/Users/lala/repo/Guia Peru', 'x.js'));
const puppeteer = require('puppeteer-core');
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const H = { 'x-crm-token': 'tok-admin', 'content-type': 'application/json' };
const errores = [], bancos = [];
process.on('exit', () => bancos.forEach((b) => b.kill()));
async function abrirBanco(clave) {
  const puerto = 8600 + Math.floor(Math.random() * 300), base = `http://127.0.0.1:${puerto}`;
  const { SERPAPI_KEY, ...resto } = process.env;
  bancos.push(spawn(process.execPath, ['--import', new URL('./serpapi-falso.mjs', import.meta.url).href, fileURLToPath(new URL('./servidor.mjs', import.meta.url)), String(puerto), panel], { stdio: ['ignore', 'ignore', 'inherit'], env: { ...resto, ...(clave ? { SERPAPI_KEY: clave } : {}) } }));
  for (let i = 0; i < 100; i++) { try { await fetch(base + '/api/yo'); break; } catch { await pausa(150); } }
  const r = await fetch(`${base}/api/ct/cotizaciones/1/lineas`, { method: 'POST', headers: H, body: JSON.stringify({ tipo: 'manual', dia: 1, descripcion: 'Vuelo Lima → Cusco' }) });
  if (!r.ok) throw new Error(await r.text());
  // Nota automática del armado: al elegir un vuelo se reemplaza.
  const nueva = (await r.json()).lineas.find((l) => /^Vuelo Lima/.test(l.descripcion));
  await fetch(`${base}/api/ct/cotizaciones/1/lineas/${nueva.id}`, { method: 'PUT', headers: H, body: JSON.stringify({ nota: 'Sin precio en el tarifario: A confirmar. Ponelo con Editar.' }) });
  const lineas = async () => (await (await fetch(`${base}/api/ct/cotizaciones/1`, { headers: H })).json()).lineas;
  return { base, vuelo: async () => (await lineas()).find((l) => /^Vuelo Lima/.test(l.descripcion)) };
}
const navegador = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
let p;
async function abrir(base, ancho, alto) {
  p = await (await navegador.createBrowserContext()).newPage();
  await p.setViewport({ width: ancho, height: alto, isMobile: ancho < 600, hasTouch: ancho < 600 });
  p.on('pageerror', (e) => errores.push(e.message));
  p.on('dialog', (d) => { errores.push('dialog: ' + d.message()); d.dismiss(); });
  await p.evaluateOnNewDocument(() => { try { localStorage.setItem('crm_token', 'tok-admin'); localStorage.setItem('ct_usuario', 'Lorenzo'); } catch (e) {} });
  await p.goto(`${base}/panel-4c1f6a.html#/cotizaciones/pedido/1`, { waitUntil: 'networkidle2' });
  await p.waitForSelector('[data-vuelos]', { visible: true, timeout: 15000 });
}
const foto = (n) => p.screenshot({ path: path.join(salida, n) });
const tocar = (s) => p.$eval(s, (x) => x.click());
const paso = async (nombre, fn) => { try { await fn(); console.log('ok  ', nombre); } catch (e) { console.error('FALLA', nombre, '\n', e, errores); await foto('bv-falla.png'); await navegador.close(); process.exit(1); } };

const b = await abrirBanco('clave-de-prueba');
await abrir(b.base, 1440, 1100);
await paso('el diálogo busca solo y muestra los vuelos con su precio', async () => {
  await tocar('[data-vuelos]');
  await p.waitForSelector('dialog[open] [data-vu]', { visible: true });
  assert.equal((await p.$$('dialog[open] [data-vu]')).length, 4);
  assert.match(await p.$eval('#ct-vu-res', (x) => x.innerText), /JetSMART[\s\S]*US\$ 49[\s\S]*US\$ 196 los 4/);
  await foto('bv-1-lista.png');
});
await paso('orden: por horario al abrir, o por precio', async () => {
  const horas = () => p.$$eval('dialog[open] .vu-hora b', (x) => x.map((b) => b.textContent.slice(0, 5)));
  assert.deepEqual(await horas(), ['05:10', '14:45', '19:25', '23:40']);
  await p.select('dialog[open] [name=v_orden]', 'precio');
  assert.deepEqual(await horas(), ['19:25', '05:10', '14:45', '23:40']);
  await p.select('dialog[open] [name=v_orden]', 'hora');
});
await paso('filtros por horario y aerolínea', async () => {
  await p.select('dialog[open] [name=v_franja]', 'm');
  assert.equal((await p.$$('dialog[open] [data-vu]')).length, 1);
  await p.select('dialog[open] [name=v_franja]', ''); await p.select('dialog[open] [name=v_aer]', 'LATAM');
  assert.equal((await p.$$('dialog[open] [data-vu]')).length, 2);
});
await paso('otra fecha: se mira pero no se elige', async () => {
  await p.$eval('dialog[open] [name=v_fecha]', (x) => { x.value = '2027-03-20'; x.dispatchEvent(new Event('change')); });
  await p.click('dialog[open] button.prim'); await p.waitForSelector('dialog[open] .vu-fila');
  assert.equal(await p.$('dialog[open] [data-vu]'), null);
  await p.$eval('dialog[open] [name=v_fecha]', (x) => { x.value = '2027-03-14'; x.dispatchEvent(new Event('change')); });
  await p.click('dialog[open] button.prim'); await p.waitForSelector('dialog[open] [data-vu]');
});
await paso('elegir: carga aerolínea, número, horas y neto; queda "Sin reservar"', async () => {
  await tocar('dialog[open] [data-vu]'); await pausa(900);
  const l = await b.vuelo();
  assert.deepEqual([l.aerolinea, l.numero_vuelo, l.hora_salida, l.neto_cent, l.vuelo_estimado], ['LATAM', 'LA2047', '05:10', 26800, 1]);
  assert.match(l.nota, /^Google Flights, .*US\$ 67 por persona/);
  assert.match(await p.$eval(`#ct-it-${l.id}`, (x) => x.innerText), /Sin reservar/i);
  await foto('bv-2-elegido.png');
});
await paso('Editar línea sin tocar nada no lo marca reservado', async () => {
  const l = await b.vuelo();
  await tocar(`#ct-it-${l.id} [data-ed-lin]`); await p.waitForSelector('dialog[open] [name=vuelo_res]');
  assert.equal(await p.$eval('dialog[open] [name=vuelo_res]', (x) => x.checked), false);
  await foto('bv-3-editar.png');
  await tocar('dialog[open] button.prim'); await pausa(1200);
  assert.equal((await b.vuelo()).vuelo_estimado, 1);
});
await paso('Marcar reservado saca la marca', async () => {
  await tocar('[data-vuelo-res]'); await pausa(900);
  assert.equal((await b.vuelo()).vuelo_estimado, 0); assert.equal(await p.$('[data-vuelo-res]'), null);
});
await paso('celular: la lista entra en el ancho', async () => {
  await abrir(b.base, 375, 812); await tocar('[data-vuelos]');
  await p.waitForSelector('dialog[open] [data-vu]', { visible: true }); await pausa(500);
  assert.ok(await p.$eval('#ct-dlg', (x) => x.scrollWidth <= x.clientWidth + 1));
  await foto('bv-4-celular.png');
});
const s = await abrirBanco('');
await paso('sin clave: lo dice y deja el link', async () => {
  await abrir(s.base, 1440, 1000); await tocar('[data-vuelos]');
  await p.waitForSelector('dialog[open] .mp-err', { visible: true });
  assert.match(await p.$eval('#ct-vu-res', (x) => x.innerText), /SERPAPI_KEY[\s\S]*Abrir en Google Flights/);
  await foto('bv-5-sin-clave.png');
});
assert.deepEqual(errores, []);
console.log('todo ok');
await navegador.close();
process.exit(0);
