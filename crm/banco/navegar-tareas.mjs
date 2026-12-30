// Prueba en navegador de la pestaña "Tareas" (tareas-4c1f6a.js, migración 111), contra el banco local y con clientes inventados.
// Uso: node crm/banco/navegar-tareas.mjs <carpeta-de-capturas> [carpeta-del-panel]   (PUPPETEER_DIR y CHROME, como en navegar-guia.mjs)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { LLAVE_RESUMEN } from './base.mjs';

const salida = process.argv[2] || '.';
const panel = process.argv[3] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const puerto = 8600 + Math.floor(Math.random() * 90), base = `http://127.0.0.1:${puerto}`;
const banco = spawn(process.execPath, [fileURLToPath(new URL('./servidor.mjs', import.meta.url)), String(puerto), panel], { stdio: ['ignore', 'ignore', 'inherit'] });
process.on('exit', () => banco.kill());
for (let i = 0; i < 100; i++) { try { await fetch(base + '/api/yo'); break; } catch { await new Promise((r) => setTimeout(r, 150)); } }
const sql = async (q) => { const r = await fetch(base + '/__banco/sql', { method: 'POST', body: q }); assert.equal(r.status, 200, await r.text()); };
const enviados = async () => (await (await fetch(base + '/__banco/puente-enviados')).json()).length;
const espera = (t) => new Promise((r) => setTimeout(r, t));

const ms = Date.now(), seg = Math.floor(ms / 1000), visto = ms - 40 * 60e3;
const G = [
  ['Rosa Vidal', 'contestar', '12 al 16 de enero, 2 personas', 'Quiere reservar y mover el viaje a esas fechas. Confirmale el cupo y pedile los pasaportes.', 'Hola Rosa! Sí, lo pasamos al 12 de enero. Para reservar me envías una foto de los dos pasaportes?'],
  ['Pablo Núñez', 'contestar', '4 al 10 de enero', 'Dijo que son 2 personas y el pedido dice 1. Confirmale cuántos viajan antes de seguir.', 'Hola Pablo! Antes de confirmar, viajan 2 personas, verdad?'],
  ['Diana Ruiz', 'contestar', '15 al 22 de marzo, 2 personas', 'Pidió 4 cambios a su propuesta: hotel en Cusco, hotel en Aguas Calientes y dos vuelos.', null],
  ['Carlos Soto', 'cotizar', '22 al 26 de marzo, 5 personas', 'Machu Picchu en el día. Pasó todos los datos y nadie le mandó precio.', null],
  ['Elena Paz', 'cotizar', '20 de julio', 'Trekking en Huayhuash. Hay que pedirle la tarifa a Álvaro.', null],
  ['Hugo León', 'dato', 'mayo', 'Falta saber cuántos días tiene y si quiere hotel.', 'Hola Hugo! Cuántos días tienes para el viaje? Y te gustaría con hotel incluido?'],
  ['Marta Sol', 'seguimiento', '27 de marzo al 4 de abril', 'Abrió la propuesta y no contestó. Preguntale qué le pareció.', 'Hola Marta! Pudiste ver la propuesta? Si quieres cambiar algo, lo ajustamos.'],
].map(([nombre, tipo, viaje, que_hacer, borrador], i) => {
  const clave = '9110008' + String(i).padStart(2, '0');
  return { clave, numero: '51' + clave, jid: `51${clave}@s.whatsapp.net`, nombre, tipo, viaje, que_hacer, borrador, orden: i };
});
const texto = 'Hay 3 clientes que esperan respuesta. El más urgente es Pablo, que viaja el 4 de enero y no tiene confirmado cuántos son. Rosa ya quiere reservar.\nQuedan 2 cotizaciones sin mandar y 1 cliente que vio su propuesta y no contestó.';
// Rosa está en rojo: la guía ya la tenía. El resto la guía no lo ve.
const filas = G.map((t, i) => `INSERT INTO waweb_chats (jid, nombre, numero, es_grupo, ultimo_ts, ultimo_texto, ultimo_de_mi, espera_desde, necesita, actualizado_en)
    VALUES ('${t.jid}', '${t.nombre}', '${t.numero}', 0, ${seg - 9000 - i}, 'Hola', 0, ${i ? 'NULL, NULL' : `${seg - 9000}, 'humano'`}, ${ms});
  INSERT INTO waweb_mensajes (jid, id, de_mi, ts, tipo, texto, actualizado_en) VALUES ('${t.jid}', 'm${i}', 0, ${seg - 9000 - i}, 'texto', 'Hola, sigo con interés en el viaje', ${ms});`);
await sql(`UPDATE ct_pedidos SET estado = 'perdida'; ${filas.join('\n')}`);
const sub = await fetch(base + '/api/resumen-diario', { method: 'POST', headers: { 'x-crm-token': LLAVE_RESUMEN }, body: JSON.stringify({ visto_hasta: visto, resumen: { fecha: '2026-12-29', texto }, tareas: G }) });
assert.equal(sub.status, 200, await sub.text());

const { launch } = createRequire(path.join(process.env.PUPPETEER_DIR || 'C:/Users/lala/repo/Guia Peru', 'x.js'))('puppeteer-core');
const nav = await launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: process.env.CHROME ? ['--no-sandbox'] : [] });
const errores = [];
let n = 0, p;
async function abrir(token, nombre, vista) {
  const q = await (await nav.createBrowserContext()).newPage();
  await q.setViewport(vista);
  q.on('pageerror', (e) => errores.push(e.message));
  await q.evaluateOnNewDocument((t, u) => {
    try { localStorage.setItem('crm_token', t); localStorage.setItem('ct_usuario', u); localStorage.setItem('crm_usuario', u); } catch (e) {}
    // Hora de Lima fija: el modo cierre de la guía no depende de cuándo se corre la prueba.
    Date.prototype.getUTCHours = () => 9; Date.prototype.getUTCDay = () => 2;
  }, token, nombre);
  return q;
}
const compu = { width: 1440, height: 900, deviceScaleFactor: 2 }, celu = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const foto = (x, q = p) => q.screenshot({ path: path.join(salida, `tareas-${x}.png`) });
const hasta = (sel, re, q = p) => q.waitForFunction((s, r) => new RegExp(r).test((document.querySelector(s) || {}).textContent || ''), { timeout: 15000 }, sel, re);
// El banco no tiene el Setter activo, que es lo que prende las pestañas del Inbox: se prenden a mano.
const pestanas = (q = p) => q.waitForFunction(() => window.crmRol && window.wa, { timeout: 15000 }).then(() => q.evaluate(() => window.wa.arrancarFondo()));
const paso = async (nombre, fn) => { try { await fn(); n++; console.log('ok  ', nombre); } catch (e) { console.error('FALLA', nombre, '\n', e, errores); if (p) await foto('falla'); await nav.close(); process.exit(1); } };

p = await abrir('tok-equipo', 'Luis', compu);
await paso('la pestaña aparece con el contador y muestra el resumen', async () => {
  await p.goto(`${base}/panel-4c1f6a#/tareas`, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#view-tareas li', { timeout: 15000 });
  await pestanas(); await p.waitForSelector('#ib-tabs [data-ib="tareas"]:not([hidden])', { timeout: 10000 });
  await hasta('#ib-tab-ta-tally', '^7$');
  assert.equal((await p.$$('#view-tareas li')).length, 7);
  await espera(600); await foto('1-lista');
});
await paso('tildar la pasa a Hechas y queda guardada al recargar', async () => {
  await p.click(`#view-tareas input[data-clave="${G[4].clave}"]`);
  await hasta('#ib-tab-ta-tally', '^6$'); await espera(400);
  await p.reload({ waitUntil: 'domcontentloaded' }); await pestanas();
  await p.waitForSelector('#view-tareas .ta-hechas', { timeout: 15000 });
  await p.click('#view-tareas .ta-hechas > summary');
  await hasta('#view-tareas .ta-hechas', 'Elena Paz[^]*Luis, hoy');
});
await paso('abrir el chat deja la respuesta escrita, sin mandar', async () => {
  await p.evaluate((c) => document.querySelector(`#view-tareas input[data-clave="${c}"]`).closest('li').querySelector('a.btn').click(), G[1].clave);
  await p.waitForFunction(() => /viajan 2 personas/.test((document.getElementById('wa-txt') || {}).value || ''), { timeout: 10000 });
  assert.equal(await enviados(), 0);
  await espera(400); await foto('2-chat');
  await p.click('#wa-send'); await espera(1200);
  await p.click('#ib-tabs [data-ib="tareas"]');
  await hasta('#view-tareas', 'Ya le escribieron hoy'); await foto('3-ya-le-escribieron');
});
await paso('la guía usa las mismas tareas, una vez por cliente', async () => {
  await p.click('#guia-btn'); await hasta('#guia h2', 'Hay 5 cosas');
  await p.click('#guia [data-a="empezar"]');
  await hasta('#guia h2', 'Contestale a Rosa Vidal'); await hasta('#guia p', 'Del resumen de la mañana: Quiere reservar');
  await espera(900); await foto('4-guia');
  await p.type('#wa-txt', 'Hola Rosa!'); await p.click('#wa-send');
  await hasta('#guia h2', 'Listo con Rosa'); await p.click('#guia [data-a="siguiente"]');
  await hasta('#guia h2', 'Contestale a Diana Ruiz'); await p.waitForSelector('#guia [data-a="tildar"]');
  await p.click('#guia [data-a="tildar"]'); await hasta('#guia h2', 'Listo con Diana');
});
await paso('celular', async () => {
  const q = await abrir('tok-equipo', 'Luis', celu);
  await q.goto(`${base}/panel-4c1f6a#/tareas`, { waitUntil: 'domcontentloaded' });
  await q.waitForSelector('#view-tareas li', { timeout: 15000 }); await pestanas(q); await espera(600);
  assert.ok(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no se sale de ancho');
  await foto('5-celular', q);
});
await paso('Álvaro no ve la pestaña', async () => {
  const q = await abrir('tok-cotizador', 'Álvaro', compu);
  await q.goto(`${base}/panel-4c1f6a#/tareas`, { waitUntil: 'domcontentloaded' }); await pestanas(q); await espera(1500);
  assert.equal(await q.$eval('#ib-tabs [data-ib="tareas"]', (x) => x.hidden), true);
  assert.equal(await q.$eval('#view-tareas', (x) => x.hidden), true);
});
await nav.close();
assert.deepEqual(errores, []);
console.log(`ok: ${n} pasos`);
process.exit(0);
