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
const dia = (i) => `#pp-dias .pp-card[data-i="${i}"]`;
const valor = (sel) => p.$eval(sel, (x) => x.value);
const ponerCiudad = async (i, ciudad) => { await p.select(`${dia(i)} .pp-hasta`, ciudad); await previaLista(); };
// Abre una lista (+ Tour / + Paquete desde este día), escribe si hace falta y elige la opción que contiene `contiene`.
const elegirDeLista = async (i, cual, q, contiene) => {
  // "Paquete desde este día" vive en el menú ⋯ del día.
  if (cual === 'paquete') await p.click(`${dia(i)} [data-dia-menu]`);
  await p.click(`${dia(i)} [data-pop="${cual}"]`);
  await p.waitForSelector(`${dia(i)} .pp-pop input`);
  if (q) await p.type(`${dia(i)} .pp-pop input`, q);
  await p.waitForSelector(`${dia(i)} .pp-pop li[data-op]`);
  const ok = await p.evaluate((sel, txt) => {
    const li = [...document.querySelectorAll(sel + ' .pp-pop li[data-op]')].find((x) => x.textContent.includes(txt));
    if (!li) return [...document.querySelectorAll(sel + ' .pp-pop li')].map((x) => x.textContent);
    li.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); return true;
  }, dia(i), contiene);
  assert.equal(ok, true, 'no está en la lista: ' + JSON.stringify(ok));
};
const aceptarPregunta = async () => { await p.waitForSelector('.mv-dlg-fondo .mv-si', { timeout: 8000 }); await pausa(150); await p.click('.mv-dlg-fondo .mv-si'); await pausa(300); };

await paso('abre el Pre-pedido como el Inbox: chat angosto a la izquierda, datos arriba, una tarjeta por día', async () => {
  await p.goto(`${base}/panel-4c1f6a#/cotizaciones/pedidos`, { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => window.prePedido && document.querySelector('#ct-raiz'));
  await p.evaluate(() => {
    try { localStorage.removeItem('pp_chat_plegado'); } catch (e) {}
    const hilo = document.createElement('div'); hilo.className = 'ib-hilo'; hilo.id = 'hilo-falso';
    hilo.innerHTML = ['Hola! Somos 2 de Argentina, llegamos a Cusco el 13 de enero', 'Queremos City Tour el primer día, el Valle Sagrado VIP y Machu Picchu', 'También un paseo en globo si se puede', 'Y una noche en Pueblo Inventado', 'Volvemos a Lima el 18']
      .map((t, i) => `<div class="ib-msg ${i % 2 ? 'mio' : ''}"><div class="ib-burbuja">${t}</div><button>Responder</button></div>`).join('');
    window.prePedido.abrir({ datos: { nombre: 'Saul (prueba Pre-pedido)', pais: 'argentina', pasajeros: 2, fecha_inicio: '2027-01-13', dias: 6, categoria_hotel: 'confort',
      destinos: [{ ciudad: 'Cusco', noches: 4 }, { ciudad: 'Pueblo Inventado', noches: 1 }], excursiones: ['City Tour Cusco (día 1)', 'Paseo en globo (día 2)', 'Valle Sagrado VIP (día 3)', 'Cuatrimotos Montaña de Colores (día 5)'] },
      chat: { nodo: hilo, titulo: 'Saul' }, extra: { origen: 'manual' }, onListo: (r) => { location.hash = '#/cotizaciones/pedido/' + r.id; } });
  });
  await p.waitForSelector('#pp .pp-card');
  await previaLista();
  assert.equal(await p.$$eval('#pp-dias .pp-card', (x) => x.length), 6);
  assert.equal(await valor(`${dia(0)} .pp-desde-in`), 'Llegada');
  assert.equal(await valor(`${dia(0)} .pp-hasta`), 'Cusco');
  assert.equal(await valor(`${dia(5)} .pp-hasta`), 'Lima');
  assert.equal(await p.$eval(`${dia(1)} .pp-hasta`, (x) => x.tagName), 'SELECT', 'las ciudades son <select>, no input + datalist');
  assert.equal(await valor('#pp-pais'), 'Argentina', 'País es un <select> y reconoce el país del chat');
  assert.equal(await p.$eval('#pp-adultos', (x) => x.textContent), '2');
  assert.match(await p.$eval('.pp-chat', (x) => x.textContent), /paseo en globo/);
  assert.equal(await p.$$eval('.pp-chat-hilo button', (x) => x.length), 0, 'el chat copiado no tiene botones');
  assert.ok((await p.$eval('.pp-chat', (x) => x.getBoundingClientRect().width)) <= 310, 'chat angosto');
  assert.match(await p.$eval(dia(0), (x) => x.textContent), /City Tour/);
  assert.match(await p.$eval(dia(2), (x) => x.textContent), /Valle Sagrado VIP/);
  assert.equal(await p.$$eval('#pp .pp-vuelo, #pp [data-vk]', (x) => x.length), 0, 'sin aerolínea, número ni hora de vuelo');
  await foto(p, '1-precarga');
});

await paso('una ciudad del chat que no está en la lista queda en ámbar con "Elegí de la lista" y no deja crear', async () => {
  assert.equal(await valor(`${dia(4)} .pp-hasta`), 'Pueblo Inventado');
  assert.equal(await p.$eval(`${dia(4)} .pp-hasta`, (x) => x.classList.contains('pp-falta')), true);
  assert.match(await p.$eval(`${dia(4)} .pp-dia-err`, (x) => x.textContent), /Elegí de la lista/);
  await ponerCiudad(4, 'Cusco');
  assert.doesNotMatch(await p.$eval('#pp-estado', (x) => x.textContent), /Elegí de la lista/);
});

await paso('lo que no reconoce queda en ámbar; "Dejar A confirmar" lo resuelve', async () => {
  assert.match(await p.$eval(`${dia(1)} .pp-ambar`, (x) => x.textContent), /Paseo en globo/);
  assert.equal(await p.$eval('#pp-ok', (x) => x.disabled), true);
  await p.click(`${dia(1)} .pp-ambar [data-hacer="confirmar"]`);
  await previaLista();
  assert.equal(await p.$(`${dia(1)} .pp-ambar`), null);
  assert.match(await p.$eval(dia(1), (x) => x.textContent), /A confirmar/);
});

await paso('adultos con − / +, menores como chips', async () => {
  await p.click('#pp-adultos-g [data-ad="1"]');
  assert.equal(await p.$eval('#pp-adultos', (x) => x.textContent), '3');
  await p.click('#pp-adultos-g [data-ad="-1"]');
  assert.equal(await p.$eval('#pp-adultos', (x) => x.textContent), '2');
  await p.type('#pp-men-in', '7'); await p.keyboard.press('Enter');
  assert.match(await p.$eval('#pp-chips', (x) => x.textContent), /7 años/);
  await p.click('#pp-chips [data-men="0"]');
  assert.doesNotMatch(await p.$eval('#pp-chips', (x) => x.textContent), /7 años/);
  await previaLista();
});

await paso('el chat se pliega y se vuelve a abrir', async () => {
  await p.click('#pp-chat-plegar');
  assert.ok((await p.$eval('.pp-chat', (x) => x.getBoundingClientRect().width)) < 60);
  await foto(p, '2-chat-plegado');
  await p.click('#pp-chat-abrir');
  assert.ok((await p.$eval('.pp-chat', (x) => x.getBoundingClientRect().width)) > 200);
});

await paso('día 3 duerme en Aguas Calientes: el medio sale de la tabla de Rutas (tren) y el día 4 sale de ahí', async () => {
  await ponerCiudad(2, 'Aguas Calientes');
  assert.equal(await valor(`${dia(2)} .pp-medio`), 'tren');
  assert.match(await p.$eval(`${dia(3)} .pp-ruta`, (x) => x.textContent), /Aguas Calientes/);
});

await paso('"+ Tour" muestra los tours de la ciudad sin escribir, y se elige uno buscando', async () => {
  await p.click(`${dia(3)} [data-pop="tour"]`);
  await p.waitForSelector(`${dia(3)} .pp-pop li[data-op]`);
  const sinEscribir = await p.$$eval(`${dia(3)} .pp-pop li[data-op]`, (x) => x.map((y) => y.textContent));
  assert.ok(sinEscribir.length >= 2, 'lista sin escribir: ' + sinEscribir.length);
  assert.ok(sinEscribir.slice(0, 3).some((t) => /Aguas Calientes|Cusco/.test(t)), sinEscribir.slice(0, 3).join(' | '));
  await pausa(600);
  await foto(p, '3-lista-tours');
  await p.keyboard.press('Escape');
  await elegirDeLista(3, 'tour', 'machu picchu aguas', 'regreso a Cusco');
  await previaLista();
  const previa = await p.$eval('#pp-dias', (x) => x.textContent);
  assert.match(previa, /Tren Ollantaytambo → Aguas Calientes/);
  assert.doesNotMatch(previa, /Traslado Cusco → Ollantaytambo/, 'el Valle VIP pasa por Ollantaytambo: no hay traslado a la estación');
});

await paso('"+ Paquete desde este día" en el día 5: pregunta antes de pisar tours y alarga el viaje de 6 a 7 días', async () => {
  await elegirDeLista(4, 'paquete', 'maras machu', 'Valle Sagrado VIP + Maras y Moray + Machu Picchu');
  await aceptarPregunta();   // el día 5 tenía Cuatrimotos
  await previaLista();
  assert.equal(await p.$$eval('#pp-dias .pp-card', (x) => x.length), 7);
  assert.equal(await valor(`${dia(4)} .pp-hasta`), 'Aguas Calientes');
  assert.equal(await valor(`${dia(5)} .pp-hasta`), 'Cusco');
  assert.equal(await valor(`${dia(6)} .pp-hasta`), 'Lima', 'el último día sigue siendo el regreso');
  assert.match(await p.$eval(dia(5), (x) => x.textContent), /Día 2 de 2/);
  assert.doesNotMatch(await p.$eval(dia(4), (x) => x.textContent), /Cuatrimoto/);
  assert.match(await p.$eval('#pp-cuenta', (x) => x.textContent), /7 días/);
  const arma = await p.$eval(dia(4), (x) => x.querySelector('.pp-arma').textContent);
  assert.doesNotMatch(arma, /Noche en/, 'la noche en Aguas Calientes la trae el paquete');
  assert.equal(await p.$eval('#pp-ok', (x) => x.disabled), false, await p.$eval('#pp-estado', (x) => x.textContent));
  await foto(p, '4-paquete');
  await p.screenshot({ path: path.join(salida, 'pp-4b-paquete-alto.png'), fullPage: false });
});

let pedidoId = null, cotId = null;
await paso('Crear pedido: arma la versión 1, abre el pedido y ya no hay "Rearmar desde el Pre-pedido"', async () => {
  await p.click('#pp-ok');
  await p.waitForFunction(() => /pedido\/\d+/.test(location.hash) && !document.getElementById('pp'), { timeout: 20000 });
  pedidoId = Number(await p.evaluate(() => location.hash.match(/pedido\/(\d+)/)[1]));
  const ped = await apiCt(`pedidos/${pedidoId}`);
  assert.ok(ped.pedido.plan, 'el pedido guarda el plan');
  assert.equal(ped.pedido.plan.dias.length, 7);
  assert.equal(ped.pedido.pais, 'Argentina');
  cotId = ped.cotizaciones[0].id;
  const v = await apiCt(`cotizaciones/${cotId}`);
  const ds = v.lineas.map((l) => `${l.dia} ${l.descripcion}`).join('\n');
  assert.match(ds, /3 Tren Ollantaytambo → Aguas Calientes/);
  assert.match(ds, /2 Paseo en globo/);
  assert.equal(v.lineas.filter((l) => l.servicio_id === 2).length, 1, 'el paquete es una sola línea');
  await p.waitForSelector('[data-paq-dia]', { timeout: 15000 });
  assert.equal(await p.$('#ct-rearmar-pp'), null);
  assert.ok(await p.$('#ct-sugerir'), 'queda "Sugerir tours para los días libres"');
  await foto(p, '5-pedido');
});

await paso('Itinerario: "Paquete desde este día" en el día 2 pregunta, borra lo de esos días y queda en la misma versión', async () => {
  await p.click('#ct-dia-2 [data-dia-mas]');   // vive en el ⋯ del día
  await p.click('[data-paq-dia="2"]');
  await p.waitForSelector('#ct-dlg[open] select[name=servicio_id]');
  const id = await p.$eval('#ct-dlg select[name=servicio_id]', (s) => [...s.options].find((o) => /Cusco Tradicional/.test(o.textContent)).value);
  await p.select('#ct-dlg select[name=servicio_id]', id);
  await foto(p, '6-itinerario-dlg');
  await p.click('#ct-dlg button[value=ok]');
  await aceptarPregunta();
  await p.waitForFunction(() => !document.querySelector('#ct-dlg[open]'), { timeout: 15000 });
  await pausa(800);
  const ped = await apiCt(`pedidos/${pedidoId}`);
  assert.equal(ped.cotizaciones.length, 1, 'sin versión nueva');
  const v = await apiCt(`cotizaciones/${cotId}`);
  assert.equal(v.lineas.filter((l) => /Cusco Tradicional/.test(l.descripcion)).length, 1);
  assert.equal(v.lineas.find((l) => /Cusco Tradicional/.test(l.descripcion)).dia, 2);
  assert.ok(!v.lineas.some((l) => /Paseo en globo/.test(l.descripcion)), 'lo del día 2 se borró');
  assert.ok(ped.pedido.plan.dias.length >= 7);
  await foto(p, '7-itinerario-paquete');
});

await paso('celular: el chat se abre con "Ver el chat" y las tarjetas entran en el ancho', async () => {
  await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await p.evaluate(() => {
    const hilo = document.createElement('div'); hilo.className = 'ib-hilo'; hilo.innerHTML = '<div class="ib-msg">Hola, somos 4</div>';
    window.prePedido.abrir({ datos: { nombre: 'Celular', pasajeros: 4, fecha_inicio: '2027-05-02', dias: 4, destinos: [{ ciudad: 'Cusco', noches: 2 }, { ciudad: 'Lima', noches: 1 }] }, chat: { nodo: hilo, titulo: 'X' } });
  });
  await p.waitForSelector('#pp .pp-card');
  await previaLista();
  // En el celular el chat es una hoja de abajo: escondida, se abre con "Ver el chat".
  assert.equal(await p.$eval('.pp-chat', (x) => getComputedStyle(x).visibility), 'hidden');
  await foto(p, '8-celular');
  await p.click('#pp-ver-chat');
  await pausa(300);
  assert.equal(await p.$eval('.pp-chat', (x) => getComputedStyle(x).visibility), 'visible');
  await foto(p, '9-celular-chat');
  await p.click('#pp-ver-chat');
  assert.equal(await valor(`${dia(2)} .pp-medio`), 'avion', 'Cusco → Lima: avión por la tabla de Rutas');
  const ancho = await p.evaluate(() => Math.max(...[...document.querySelectorAll('#pp .pp-card')].map((x) => x.getBoundingClientRect().right)));
  assert.ok(ancho <= 390, 'las tarjetas no se salen: ' + ancho);
  await p.evaluate(() => document.getElementById('pp-cuerpo').scrollTo(0, 400));
  await foto(p, '10-celular-dias');
  await p.keyboard.press('Escape');
});

await navegador.close();
if (errores.length) { console.error('Errores en la página:\n' + errores.join('\n')); process.exit(1); }
console.log(`\n${n} pasos ok`);
process.exit(0);
