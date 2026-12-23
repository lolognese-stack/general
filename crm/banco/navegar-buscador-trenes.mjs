// Prueba en navegador del buscador de trenes: pegar la lista copiada de PeruRail, filtrar, elegir, otra fecha, error y celular.
// No entra a PeruRail: usa el texto copiado de crm/fixtures/perurail-trenes.mjs.
// Uso: node crm/banco/navegar-buscador-trenes.mjs <carpeta-de-capturas>
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { IDA_OLLANTA, FORMULARIO } from '../fixtures/perurail-trenes.mjs';

const salida = process.argv[2] || '.';
const panel = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(path.join(process.env.PUPPETEER_DIR || 'C:/Users/lala/repo/Guia Peru', 'x.js'));
const puppeteer = require('puppeteer-core');
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const H = { 'x-crm-token': 'tok-admin', 'content-type': 'application/json' };
const errores = [], puerto = 8600 + Math.floor(Math.random() * 300), base = `http://127.0.0.1:${puerto}`;
const banco = spawn(process.execPath, [fileURLToPath(new URL('./servidor.mjs', import.meta.url)), String(puerto), panel], { stdio: ['ignore', 'ignore', 'inherit'] });
process.on('exit', () => banco.kill());
for (let i = 0; i < 100; i++) { try { await fetch(base + '/api/yo'); break; } catch { await pausa(150); } }
const r = await fetch(`${base}/api/ct/cotizaciones/1/lineas`, { method: 'POST', headers: H, body: JSON.stringify({ tipo: 'manual', dia: 2, descripcion: 'Tren Ollantaytambo → Aguas Calientes' }) });
if (!r.ok) throw new Error(await r.text());
const id = (await r.json()).lineas.find((l) => /^Tren Ollanta/.test(l.descripcion)).id;
await fetch(`${base}/api/ct/cotizaciones/1/lineas/${id}`, { method: 'PUT', headers: H, body: JSON.stringify({ nota: 'Sin precio en el tarifario: A confirmar. Ponelo con Editar.' }) });
const tren = async () => (await (await fetch(`${base}/api/ct/cotizaciones/1`, { headers: H })).json()).lineas.find((l) => l.id === id);
// La misma lista, con la fecha de la línea.
const f = (await tren()).fecha, d = new Date(f + 'T12:00:00Z');
const dia = `${['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'][d.getUTCDay()]} ${f.slice(8)} ${['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'][d.getUTCMonth()]}`;
const lista = IDA_OLLANTA.replace('mié 10 feb - mié 10 feb', `${dia} - ${dia}`);

const navegador = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
let p;
async function abrir(ancho, alto) {
  p = await (await navegador.createBrowserContext()).newPage();
  await p.setViewport({ width: ancho, height: alto, isMobile: ancho < 600, hasTouch: ancho < 600 });
  p.on('pageerror', (e) => errores.push(e.message));
  p.on('dialog', (x) => { errores.push('dialog: ' + x.message()); x.dismiss(); });
  await p.evaluateOnNewDocument(() => { try { localStorage.setItem('crm_token', 'tok-admin'); localStorage.setItem('ct_usuario', 'Lorenzo'); } catch (e) {} });
  await p.goto(`${base}/panel-4c1f6a.html#/cotizaciones/pedido/1`, { waitUntil: 'networkidle2' });
  await p.waitForSelector(`[data-trenes="${id}"]`, { visible: true, timeout: 15000 });
  await p.$eval(`[data-trenes="${id}"]`, (x) => x.click()); await p.waitForSelector('dialog[open] [name=t_texto]', { visible: true });
}
const foto = (n) => p.screenshot({ path: path.join(salida, n) });
const pegar = (t) => p.$eval('dialog[open] [name=t_texto]', (x, v) => { const c = new DataTransfer(); c.setData('text/plain', v); x.dispatchEvent(new ClipboardEvent('paste', { clipboardData: c, bubbles: true, cancelable: true })); }, t);
const texto = () => p.$eval('#ct-dlg', (x) => x.innerText.replace(/\s+/g, ' '));
const paso = async (nombre, fn) => { try { await fn(); console.log('ok  ', nombre); } catch (e) { console.error('FALLA', nombre, '\n', e, errores); await foto('bt-falla.png'); await navegador.close(); process.exit(1); } };

await abrir(1440, 1000);
await paso('muestra qué buscar y el link a PeruRail', async () => {
  assert.match(await texto(), new RegExp(`Ollantaytambo → MachuPicchu.*${f.split('-').reverse().join('/')}.*adultos`));
  assert.equal(await p.$eval('dialog[open] .tr-pasos a', (a) => a.href), 'https://book.perurail.com/');
  await foto('bt-1-guia.png');
});
await paso('pegar otra cosa: dice qué pasó y deja volver a pegar', async () => {
  await pegar(FORMULARIO); await p.waitForSelector('dialog[open] .mp-err');
  assert.match(await texto(), /no es la lista de trenes/); assert.ok(await p.$eval('[name=t_texto]', (x) => x.offsetParent && !x.value));
});
await paso('otra fecha: se ve la lista pero no se elige', async () => {
  await pegar(IDA_OLLANTA); await p.waitForSelector('dialog[open] .vu-fila');
  assert.equal(await p.$('dialog[open] [data-tr]'), null); assert.match(await texto(), /la línea es del/);
  await foto('bt-2-otra-fecha.png'); await p.click('#ct-tr-otra');
});
await paso('lista de la fecha: orden por horario o precio, y filtro por tren', async () => {
  await pegar(lista); await p.waitForSelector('dialog[open] [data-tr]');
  const clases = () => p.$$eval('dialog[open] .vu-aer', (x) => x.map((y) => y.textContent.trim()));
  assert.deepEqual(await clases(), ['Expedition 71', 'Expedition 83', 'Vistadome Observatory 83', 'Hiram Bingham 11']);
  await foto('bt-3-lista.png');
  await p.select('dialog[open] [name=t_clase]', 'Expedition'); assert.equal((await clases()).length, 2);
  await p.select('dialog[open] [name=t_clase]', '');
});
await paso('elegir: precio sin margen, horario, descripción y nota', async () => {
  await p.click('dialog[open] [data-tr="1"]'); await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  const l = await tren(), total = 7000 * l.pasajeros;
  assert.deepEqual([l.neto_cent, l.venta_cent, l.horario, l.descripcion], [total, total, '07:45 a 09:15', 'Tren Ollantaytambo → Aguas Calientes (PeruRail Expedition 83)']);
  assert.match(l.nota, /^PeruRail, .*Expedition 83, US\$ 70 por adulto\. Falta comprar\.$/);
  await pausa(500); await p.$eval(`#ct-it-${id}`, (x) => x.scrollIntoView({ block: 'center' })); await foto('bt-4-elegido.png');
});
await paso('celular: entra en el ancho', async () => {
  await abrir(375, 812); await foto('bt-5-celular-guia.png'); await pegar(lista); await p.waitForSelector('dialog[open] [data-tr]'); await pausa(300);
  assert.ok(await p.$eval('#ct-dlg', (x) => x.scrollWidth <= x.clientWidth + 1));
  await foto('bt-6-celular-lista.png');
});
assert.deepEqual(errores, []);
console.log('todo ok');
await navegador.close();
process.exit(0);
