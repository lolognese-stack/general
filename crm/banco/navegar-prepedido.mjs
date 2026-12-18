// Prueba en navegador del Pre-pedido contra el banco local con los datos reales de producción.
// Uso: node crm/banco/navegar-prepedido.mjs <carpeta-de-capturas> <carpeta con los .json de ct_*> [carpeta-del-panel]
// Levanta su propio banco (servidor.mjs con REALES=...). Necesita puppeteer-core (PUPPETEER_DIR o repo/Guia Peru) y Chrome.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const salida = process.argv[2] || '.';
const reales = process.argv[3];
if (!reales) { console.error('falta la carpeta con los .json de ct_*'); process.exit(1); }
const panel = process.argv[4] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const puerto = 8700 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${puerto}`;
const banco = spawn(process.execPath, [fileURLToPath(new URL('./servidor.mjs', import.meta.url)), String(puerto), panel], { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, REALES: reales } });
process.on('exit', () => banco.kill());
for (let i = 0; i < 100; i++) { try { await fetch(base + '/api/yo'); break; } catch { await new Promise((r) => setTimeout(r, 150)); } }

const require = createRequire(path.join(process.env.PUPPETEER_DIR || 'C:/Users/lala/repo/Guia Peru', 'x.js'));
const puppeteer = require('puppeteer-core');
const navegador = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const errores = [];
let n = 0;
const paso = async (nombre, fn) => { try { await fn(); n++; console.log('ok  ', nombre); } catch (e) { console.error('FALLA', nombre, '\n', e); await foto(p, 'falla'); await navegador.close(); process.exit(1); } };
const foto = (pg, nombre) => pg.screenshot({ path: path.join(salida, 'pp-' + nombre + '.png') });
const apiCt = async (ruta) => (await fetch(`${base}/api/ct/${ruta}`, { headers: { 'x-crm-token': 'tok-admin' } })).json();

const ctx = await navegador.createBrowserContext();
const p = await ctx.newPage();
await p.setViewport({ width: 1440, height: 900 });
p.on('pageerror', (e) => errores.push(e.message));
p.on('dialog', (d) => { console.log('  diálogo:', d.message()); d.dismiss(); });
p.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource|fonts\.g/.test(m.text())) errores.push('consola: ' + m.text()); });
await p.evaluateOnNewDocument(() => { try { localStorage.setItem('crm_token', 'tok-admin'); localStorage.setItem('ct_usuario', 'Lorenzo'); } catch (e) {} });

// Espera a que la previa del servidor termine (sin la clase pp-viejo y con contenido).
const previaLista = async () => { await pausa(450); await p.waitForFunction(() => { const x = document.getElementById('pp-previa'); return x && !x.classList.contains('pp-viejo') && x.textContent.trim() && !/Calculando/.test(x.textContent); }, { timeout: 15000 }); };
const dia = (i) => `#pp-dias .pp-dia[data-i="${i}"]`;
const valor = (sel) => p.$eval(sel, (x) => x.value);
const ponerCiudad = async (i, ciudad) => {
  const s = `${dia(i)} .pp-hasta`;
  await p.click(s, { clickCount: 3 }); await p.keyboard.press('Backspace');
  await p.type(s, ciudad); await p.keyboard.press('Tab');
  await previaLista();
};
const agregarTour = async (i, q, contiene) => {
  const s = `${dia(i)} .pp-buscar`;
  await p.click(s); await p.type(s, q);
  await p.waitForSelector(`${dia(i)} .pp-ops:not([hidden]) li`);
  const ok = await p.evaluate((sel, txt) => {
    const li = [...document.querySelectorAll(sel + ' .pp-ops li')].find((x) => x.textContent.includes(txt));
    if (!li) return [...document.querySelectorAll(sel + ' .pp-ops li')].map((x) => x.textContent);
    li.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); return true;
  }, dia(i), contiene);
  assert.equal(ok, true, 'no está en la lista: ' + JSON.stringify(ok));
  await previaLista();
};

await paso('abre el Pre-pedido como el Inbox: chat a la izquierda, días precargados desde el chat', async () => {
  await p.goto(`${base}/panel-4c1f6a#/cotizaciones/pedidos`, { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => window.prePedido && document.querySelector('#ct-raiz'));
  await p.evaluate(() => {
    const hilo = document.createElement('div'); hilo.className = 'ib-hilo'; hilo.id = 'hilo-falso';
    hilo.innerHTML = ['Hola! Somos 2, llegamos a Cusco el 13 de enero', 'Queremos City Tour el primer día, el Valle Sagrado VIP y Machu Picchu', 'También un paseo en globo si se puede', 'Volvemos a Lima el 18']
      .map((t, i) => `<div class="ib-msg ${i % 2 ? 'mio' : ''}"><div class="ib-burbuja">${t}</div><button>Responder</button></div>`).join('');
    window.prePedido.abrir({ datos: { nombre: 'Saul (prueba Pre-pedido)', pasajeros: 2, fecha_inicio: '2027-01-13', dias: 6, categoria_hotel: 'confort',
      destinos: [{ ciudad: 'Cusco', noches: 5 }], excursiones: ['City Tour Cusco (día 1)', 'Paseo en globo (día 2)', 'Valle Sagrado VIP (día 3)', 'Cuatrimotos Montaña de Colores (día 5)'] },
      chat: { nodo: hilo, titulo: 'Saul' }, extra: { origen: 'manual' }, onListo: (r) => { location.hash = '#/cotizaciones/pedido/' + r.id; } });
  });
  await p.waitForSelector('#pp .pp-dia');
  await previaLista();
  assert.equal(await p.$$eval('#pp-dias .pp-dia', (x) => x.length), 6);
  assert.equal(await valor(`${dia(0)} .pp-desde-in`), 'Llegada');
  assert.equal(await valor(`${dia(0)} .pp-hasta`), 'Cusco');
  assert.equal(await valor(`${dia(5)} .pp-hasta`), 'Lima');
  assert.match(await p.$eval('.pp-chat', (x) => x.textContent), /paseo en globo/);
  assert.equal(await p.$$eval('.pp-chat button', (x) => x.length), 0, 'el chat copiado no tiene botones');
  assert.match(await p.$eval(dia(0), (x) => x.textContent), /City Tour/);
  assert.match(await p.$eval(dia(2), (x) => x.textContent), /Valle Sagrado VIP/);
  await foto(p, '1-precarga');
});

await paso('lo que no reconoce queda en ámbar y no deja crear', async () => {
  assert.match(await p.$eval(`${dia(1)} .pp-ambar`, (x) => x.textContent), /Paseo en globo/);
  assert.equal(await p.$eval('#pp-ok', (x) => x.disabled), true);
  assert.match(await p.$eval('#pp-estado', (x) => x.textContent), /Paseo en globo/);
  assert.match(await p.$eval(`${dia(4)}`, (x) => x.textContent), /Cuatrimoto/);
});

await paso('"Dejar A confirmar" resuelve el ámbar', async () => {
  await p.click(`${dia(1)} .pp-ambar [data-hacer="confirmar"]`);
  await previaLista();
  assert.equal(await p.$(`${dia(1)} .pp-ambar`), null);
  assert.match(await p.$eval(dia(1), (x) => x.textContent), /A confirmar/);
});

await paso('día 3 duerme en Aguas Calientes: el medio sale de la tabla de Rutas (tren) y el día 4 sale de ahí', async () => {
  await ponerCiudad(2, 'Aguas Calientes');
  assert.equal(await valor(`${dia(2)} .pp-medio`), 'tren');
  assert.match(await p.$eval(`${dia(3)} .pp-desde`, (x) => x.textContent), /Aguas Calientes/);
});

await paso('buscar un tour y elegirlo: Machu Picchu desde Aguas Calientes el día 4', async () => {
  await agregarTour(3, 'machu picchu aguas', 'regreso a Cusco');
  const previa = await p.$eval('#pp-previa', (x) => x.textContent);
  assert.match(previa, /Tren Ollantaytambo → Aguas Calientes/);
  assert.match(previa, /Machu Picchu/);
  assert.doesNotMatch(previa, /Traslado Cusco → Ollantaytambo/, 'el Valle VIP pasa por Ollantaytambo: no hay traslado a la estación');
  assert.equal(await p.$eval('#pp-ok', (x) => x.disabled), false, await p.$eval('#pp-estado', (x) => x.textContent));
  await foto(p, '2-listo');
});

let pedidoId = null;
await paso('Crear pedido: arma la versión 1 y abre el pedido', async () => {
  await p.click('#pp-ok');
  await p.waitForFunction(() => /pedido\/\d+/.test(location.hash) && !document.getElementById('pp'), { timeout: 20000 });
  pedidoId = Number(await p.evaluate(() => location.hash.match(/pedido\/(\d+)/)[1]));
  const ped = await apiCt(`pedidos/${pedidoId}`);
  assert.ok(ped.pedido.plan, 'el pedido guarda el plan');
  assert.equal(ped.pedido.plan.dias.length, 6);
  assert.equal(ped.cotizaciones.length, 1);
  const v = await apiCt(`cotizaciones/${ped.cotizaciones[0].id}`);
  const ds = v.lineas.map((l) => `${l.dia} ${l.descripcion}`).join('\n');
  assert.match(ds, /3 Tren Ollantaytambo → Aguas Calientes/);
  assert.match(ds, /2 Paseo en globo/);
  assert.ok(v.lineas.some((l) => l.tipo === 'hotel'), 'lleva hoteles (Sí, Intermedio)');
  await p.waitForSelector('#ct-rearmar-pp', { timeout: 15000 });
  await foto(p, '3-pedido');
});

await paso('Rearmar desde el Pre-pedido: abre los días guardados y arma la versión 2', async () => {
  await p.click('#ct-rearmar-pp');
  await p.waitForSelector('#pp .pp-dia');
  await previaLista();
  assert.equal(await p.$$eval('#pp-dias .pp-dia', (x) => x.length), 6);
  assert.equal(await valor(`${dia(2)} .pp-hasta`), 'Aguas Calientes');
  // Sin el tour de cuatrimotos: el día 5 queda libre.
  await p.click(`${dia(4)} .pp-tour [data-hacer="quitar"]`);
  await previaLista();
  assert.match(await p.$eval(dia(4), (x) => x.textContent), /Día libre/);
  // Hoteles: No.
  await p.click('[name=pp-hoteles][value=no]');
  await previaLista();
  await foto(p, '4-rearmar');
  await p.click('#pp-ok');
  await p.waitForFunction(() => !document.getElementById('pp'), { timeout: 20000 });
  await pausa(800);
  const ped = await apiCt(`pedidos/${pedidoId}`);
  assert.equal(ped.cotizaciones.length, 2, 'hay versión 2');
  const v2 = ped.cotizaciones.find((c) => c.version === 2);
  assert.ok(v2);
  assert.equal(ped.cotizaciones.find((c) => c.version === 1).estado, 'reemplazada');
  const v = await apiCt(`cotizaciones/${v2.id}`);
  assert.ok(!v.lineas.some((l) => l.tipo === 'hotel'), 'sin hoteles');
  assert.ok(!v.lineas.some((l) => /Cuatrimoto/i.test(l.descripcion)));
});

await paso('Sugerir tours para los días libres: llena el día 5 y no toca los demás', async () => {
  await p.waitForSelector('#ct-sugerir', { timeout: 15000 });
  await p.click('#ct-sugerir');
  await pausa(2500);
  const ped = await apiCt(`pedidos/${pedidoId}`);
  const v2 = ped.cotizaciones.find((c) => c.version === 2);
  const v = await apiCt(`cotizaciones/${v2.id}`);
  const sug = v.lineas.filter((l) => /día libre/i.test(l.nota || ''));
  assert.ok(sug.length >= 1, 'sugirió algo');
  assert.ok(sug.every((l) => l.dia === 5), 'solo el día libre: ' + sug.map((l) => l.dia + ' ' + l.descripcion).join(', '));
  await foto(p, '5-sugerido');
});

await paso('pantalla angosta: el chat se abre con "Ver el chat"', async () => {
  await p.setViewport({ width: 900, height: 860 });
  await p.evaluate(() => {
    const hilo = document.createElement('div'); hilo.className = 'ib-hilo'; hilo.innerHTML = '<div class="ib-msg">Hola, somos 4</div>';
    window.prePedido.abrir({ datos: { nombre: 'Angosto', pasajeros: 4, fecha_inicio: '2027-05-02', dias: 4, destinos: [{ ciudad: 'Cusco', noches: 2 }, { ciudad: 'Lima', noches: 1 }] }, chat: { nodo: hilo, titulo: 'X' } });
  });
  await p.waitForSelector('#pp .pp-dia');
  await previaLista();
  assert.equal(await p.$eval('.pp-chat', (x) => getComputedStyle(x).display), 'none');
  await p.click('#pp-ver-chat');
  assert.equal(await p.$eval('.pp-chat', (x) => getComputedStyle(x).display), 'flex');
  await p.click('#pp-ver-chat');
  // Cusco → Lima: avión por la tabla de Rutas.
  assert.equal(await valor(`${dia(2)} .pp-medio`), 'avion');
  await foto(p, '6-angosto');
  await p.keyboard.press('Escape');
});

await navegador.close();
if (errores.length) { console.error('Errores en la página:\n' + errores.join('\n')); process.exit(1); }
console.log(`\n${n} pasos ok`);
process.exit(0);
