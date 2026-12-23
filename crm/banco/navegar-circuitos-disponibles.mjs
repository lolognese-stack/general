// Prueba en navegador de "Ver circuitos disponibles" en el cotizador (23/12/2026).
// Uso: node crm/banco/navegar-circuitos-disponibles.mjs <carpeta-de-capturas> [real]
// Sin "real" la extensión se simula. Con "real" carga crm/extension-machupicchu y consulta Tu Boleto de verdad
// (unos 40 s): correrla cuando cambie la extensión o si la web oficial cambió.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const salida = process.argv[2] || '.';
const real = process.argv[3] === 'real';
const panel = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const puerto = 8600 + Math.floor(Math.random() * 300);
const base = `http://127.0.0.1:${puerto}`;
const banco = spawn(process.execPath, [fileURLToPath(new URL('./servidor.mjs', import.meta.url)), String(puerto), panel], { stdio: ['ignore', 'ignore', 'inherit'] });
process.on('exit', () => banco.kill());
for (let i = 0; i < 100; i++) { try { await fetch(base + '/api/yo'); break; } catch { await new Promise((r) => setTimeout(r, 150)); } }

const opciones = { executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true };
if (real) {
  const ext = fs.mkdtempSync(path.join(os.tmpdir(), 'ext-mp-'));
  fs.cpSync(path.join(panel, 'crm', 'extension-machupicchu'), ext, { recursive: true });
  const m = JSON.parse(fs.readFileSync(path.join(ext, 'manifest.json'), 'utf8'));
  m.content_scripts[0].matches.push('http://127.0.0.1/*');
  fs.writeFileSync(path.join(ext, 'manifest.json'), JSON.stringify(m));
  Object.assign(opciones, { pipe: true, enableExtensions: [ext] });
}
const require = createRequire(path.join(process.env.PUPPETEER_DIR || 'C:/Users/lala/repo/Guia Peru', 'x.js'));
const navegador = await require('puppeteer-core').launch(opciones);
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const H = { 'x-crm-token': 'tok-admin', 'content-type': 'application/json' };
const cot = async () => (await fetch(`${base}/api/ct/cotizaciones/1`, { headers: H })).json();
const errores = [];
let p;
const foto = (n) => p.screenshot({ path: path.join(salida, `cd-${n}.png`) });
const paso = async (nombre, fn) => { try { await fn(); console.log('ok  ', nombre); } catch (e) { console.error('FALLA', nombre, '\n', e, errores); await foto('falla'); await navegador.close(); process.exit(1); } };

const r = await fetch(`${base}/api/ct/cotizaciones/1/lineas`, { method: 'POST', headers: H, body: JSON.stringify({ tipo: 'manual', dia: 2, descripcion: 'Valle Sagrado + Machu Picchu 2D/1N', neto: 60 }) });
if (!r.ok) throw new Error(await r.text());

p = real ? await navegador.newPage() : await (await navegador.createBrowserContext()).newPage();
await p.setViewport({ width: 1440, height: 1100 });
p.on('pageerror', (e) => errores.push(e.message));
p.on('dialog', (d) => { errores.push('dialog: ' + d.message()); d.dismiss(); });
await p.evaluateOnNewDocument(() => { try { localStorage.setItem('crm_token', 'tok-admin'); localStorage.setItem('ct_usuario', 'Lorenzo'); } catch (e) {} });
// Extensión simulada: guarda lo que le piden y contesta cuando la prueba quiere.
const simular = () => p.evaluate(() => {
  document.documentElement.dataset.llMachupicchu = 'simulada';
  window.pedidosMp = [];
  window.addEventListener('message', (e) => { if (e.data?.canal === 'll-machupicchu' && e.data.para === 'extension') window.pedidosMp.push(e.data); });
  window.contestarMp = (id, m) => window.postMessage({ canal: 'll-machupicchu', para: 'panel', id, ...m }, location.origin);
});
const ruta = (clave, horarios, dias) => ({ tipo: 'ruta', clave, circuito: 'Circuito', ruta: 'Ruta ' + clave, horarios: horarios.map(([hora, cupos]) => ({ hora, cupos })), dias });
const contestar = async (id, ...ms) => { for (const m of ms) await p.evaluate((i, x) => window.contestarMp(i, x), id, m); await pausa(100); };
const texto = () => p.$eval('#ct-mp-res', (e) => e.innerText.replace(/\s+/g, ' '));
const abrir = async () => { await p.waitForSelector('[data-circ-disp]', { visible: true, timeout: 15000 }); await p.click('[data-circ-disp]'); await p.waitForSelector('#ct-mp-res', { visible: true }); };
const poner = (campo, v) => p.$eval(`#ct-dlg-f [name=${campo}]`, (e, x) => { e.value = x; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, v);
const cerrar = async () => { await p.click('#ct-dlg-f button[value=cancel]'); await pausa(200); };

await p.goto(`${base}/panel-4c1f6a.html#/cotizaciones/pedido/1`, { waitUntil: 'networkidle2' });
const fechaIni = (await cot()).pedido.fecha_inicio;

if (real) {
  await paso('de verdad: el cotizador muestra lo que hay en Tu Boleto', async () => {
    await abrir();
    const f = new Date(Date.now() + 75 * 86400e3).toISOString().slice(0, 10);
    await poner('mp_fecha', f); await poner('mp_pax', '2');
    await p.click('#ct-dlg-f button[value=ok]');
    await p.waitForFunction(() => /consultado a las/.test(document.querySelector('#ct-mp-res').innerText) || document.querySelector('.mp-err'), { timeout: 55000 });
    console.log(f, await texto());
    assert.equal(await p.$('.mp-err'), null);
    assert.equal((await p.$$('.mp-ruta')).length, 10);
    await foto('real');
  });
} else {
  await paso('sin la extensión: lo dice y ofrece la web oficial', async () => {
    await abrir();
    assert.match(await texto(), /hace falta la extensión/);
    assert.equal(await p.$eval('#ct-mp-res a', (a) => a.href), 'https://tuboleto.cultura.pe/llaqta_machupicchu');
    await foto('1-sin-extension');
    await cerrar();
  });
  await simular();
  let id;
  await paso('busca sola la fecha del pedido: el día de Machu Picchu, no el primero del tour', async () => {
    await abrir();
    assert.ok(fechaIni, 'el pedido de prueba no tiene fecha');
    const ped = await p.evaluate(() => window.pedidosMp.at(-1));
    assert.equal(ped.tipo, 'buscar');
    assert.equal(ped.fecha, new Date(Date.parse(fechaIni + 'T12:00:00Z') + 2 * 86400e3).toISOString().slice(0, 10));
    id = ped.id;
  });
  await paso('separa lo que alcanza para el grupo y avisa los días cercanos', async () => {
    await poner('mp_pax', '3');
    const d = Number((await p.evaluate(() => window.pedidosMp.at(-1))).fecha.slice(8));
    await contestar(id, ruta('2-A', [['06:00', 0], ['14:00', 2], ['15:00', 50]], [d]), ruta('2-B', [['13:00', 2]], [d, d + 1]), ruta('1-C', [], []));
    assert.match(await texto(), /3 de 10 rutas/);
    await contestar(id, { tipo: 'fin' });
    const t = await texto();
    assert.match(t, /Con lugar para 3.*2-A.*15:00 50 lugares.*Sin lugar.*2-B.*quedan 2 a las 13:00.*1-C.*Sin lugar ese día/);
    assert.ok(!/14:00/.test(t.split('Sin lugar')[0]), 'ofrece un horario donde no entra el grupo');
    await foto('2-resultados');
    await poner('mp_pax', '2');
    assert.match(await texto(), /Con lugar para 2.*14:00 2 lugares.*2-B.*13:00 2 lugares/);
  });
  await paso('elegir guarda el circuito en la línea', async () => {
    await p.click('[data-mp-elegir="2-A"]'); await pausa(800);
    assert.equal((await cot()).lineas.find((l) => /Machu/.test(l.descripcion)).circuito_mp, '2-A');
    assert.equal(await p.$eval('[data-circ]', (s) => s.value), '2-A');
  });
  await paso('las rutas con montaña avisan el recargo antes de elegir, y al elegir se suma', async () => {
    const linea = async () => (await cot()).lineas.find((l) => /Machu/.test(l.descripcion));
    const antes = await linea();
    await abrir(); await p.click('#ct-dlg-f button[value=ok]'); await pausa(150);
    await contestar(await p.evaluate(() => window.pedidosMp.at(-1).id), ruta('2-A', [['15:00', 50]], []), ruta('3-A', [['06:00', 90]], []), { tipo: 'fin' });
    assert.match(await texto(), /2-A Clásico Elegir.*3-A Huayna Picchu \+10 USD p\/p Elegir/);
    await p.click('[data-mp-elegir="3-A"]'); await pausa(900);
    const d = await linea();
    assert.equal(d.circuito_mp, '3-A');
    assert.equal(d.venta_cent - antes.venta_cent, 1000 * d.pasajeros);
  });
  await paso('la misma fecha no se vuelve a pedir; Buscar sí pide de nuevo', async () => {
    const n = await p.evaluate(() => window.pedidosMp.length);
    await abrir();
    assert.match(await texto(), /consultado a las/);
    assert.equal(await p.evaluate(() => window.pedidosMp.length), n);
    await p.click('#ct-dlg-f button[value=ok]'); await pausa(150);
    assert.equal(await p.evaluate(() => window.pedidosMp.length), n + 1);
  });
  await paso('un corte a mitad de camino se avisa como incompleto, no como agotado', async () => {
    const x = await p.evaluate(() => window.pedidosMp.at(-1).id);
    await contestar(x, ruta('1-A', [['06:00', 9]], [1]), { tipo: 'error', mensaje: 'Tu Boleto rechazó la consulta (código 403).' });
    assert.match(await texto(), /código 403.*incompleto/);
    assert.ok(!/No hay lugar/.test(await texto()));
  });
  await paso('cambiar la fecha borra lo anterior e ignora respuestas viejas; cerrar cancela', async () => {
    await p.click('#ct-dlg-f button[value=ok]'); await pausa(100);
    const viejo = await p.evaluate(() => window.pedidosMp.at(-1).id);
    await poner('mp_fecha', '2027-05-20');
    await pausa(100);
    assert.equal(await p.evaluate(() => window.pedidosMp.at(-1).tipo), 'cancelar');
    await contestar(viejo, ruta('3-A', [['06:00', 99]], [1]));
    assert.ok(!/3-A/.test(await texto()));
    await p.click('#ct-dlg-f button[value=ok]'); await pausa(100);
    await cerrar();
    assert.equal(await p.evaluate(() => window.pedidosMp.at(-1).tipo), 'cancelar');
  });
}
assert.deepEqual(errores, []);
console.log('todo ok');
await navegador.close();
process.exit(0);
