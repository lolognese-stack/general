// Prueba en navegador de los chats derivados a Álvaro (migración 092) contra el banco local con el puente falso.
// Uso: node crm/banco/navegar-wa-alvaro.mjs <carpeta-de-capturas> [carpeta-del-panel]
// El equipo deriva un chat desde la pestaña WhatsApp; Álvaro (celular, 390 px) lo ve solo a él, manda texto,
// una foto, un PDF y una nota de voz (micrófono de mentira de Chrome); el equipo quita la derivación y el chat se va.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { writeFileSync, mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const salida = process.argv[2] || '.';
const panel = process.argv[3] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const puerto = 8700 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${puerto}`;
const banco = spawn(process.execPath, [fileURLToPath(new URL('./servidor.mjs', import.meta.url)), String(puerto), panel], { stdio: ['ignore', 'ignore', 'inherit'] });
process.on('exit', () => banco.kill());
for (let i = 0; i < 100; i++) { try { await fetch(base + '/api/yo'); break; } catch { await new Promise((r) => setTimeout(r, 150)); } }
const sql = (q) => fetch(base + '/__banco/sql', { method: 'POST', body: q });
const enviados = async () => (await fetch(base + '/__banco/puente-enviados')).json();

// Datos: dos chats con mensajes, uno con lead y con conversación del Inbox (IA prendida).
const ahora = Math.floor(Date.now() / 1000);
await sql(`INSERT INTO leads (nombre, whatsapp, creado_en, actualizado_en) VALUES ('Ana Pérez', '+51 911 222 333', '2026-12-01', '2026-12-01');
  INSERT INTO waweb_chats (jid, nombre, numero, es_grupo, ultimo_ts, ultimo_texto, ultimo_de_mi, no_leidos, lead_id, actualizado_en)
    VALUES ('51911222333@s.whatsapp.net', 'Ana Pérez', '51911222333', 0, ${ahora - 120}, 'Tienen algo para Machu Picchu en marzo?', 0, 2, (SELECT MAX(id) FROM leads), ${Date.now()}),
           ('51977888999@s.whatsapp.net', 'Carlos', '51977888999', 0, ${ahora - 60}, 'Buenas', 0, 1, 0, ${Date.now()});
  INSERT INTO waweb_mensajes (jid, id, de_mi, ts, tipo, texto, actualizado_en) VALUES
    ('51911222333@s.whatsapp.net', 'a1', 0, ${ahora - 300}, 'texto', 'Hola! Vi su página', ${Date.now()}),
    ('51911222333@s.whatsapp.net', 'a2', 1, ${ahora - 240}, 'texto', 'Hola Ana, cuéntame qué fechas tienes', ${Date.now()}),
    ('51911222333@s.whatsapp.net', 'a3', 0, ${ahora - 120}, 'texto', 'Tienen algo para Machu Picchu en marzo?', ${Date.now()}),
    ('51977888999@s.whatsapp.net', 'c1', 0, ${ahora - 60}, 'texto', 'Buenas', ${Date.now()});
  INSERT INTO wa_conversaciones (wa_id, lead_id, ia_activa, creado_en, actualizado_en) VALUES ('51911222333', (SELECT MAX(id) FROM leads), 1, '2026-12-01', '2026-12-01');`);
const ANA = '51911222333@s.whatsapp.net';

const tmp = mkdtempSync(path.join(os.tmpdir(), 'wa-alvaro-'));
const PNG = path.join(tmp, 'foto.png'), PDF = path.join(tmp, 'itinerario.pdf');
writeFileSync(PNG, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
writeFileSync(PDF, '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

const require = createRequire(path.join(process.env.PUPPETEER_DIR || 'C:/Users/lala/repo/Guia Peru', 'x.js'));
const puppeteer = require('puppeteer-core');
const navegador = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const errores = [];
let n = 0, pg = null;
const foto = (x, nombre) => x.screenshot({ path: path.join(salida, 'wa-' + nombre + '.png') });
const paso = async (nombre, fn) => { try { await fn(); n++; console.log('ok  ', nombre); } catch (e) { console.error('FALLA', nombre, '\n', e); if (pg) await foto(pg, 'falla'); await navegador.close(); process.exit(1); } };
async function pagina(token, usuario, viewport) {
  const ctx = await navegador.createBrowserContext();
  const p = await ctx.newPage();
  await p.setViewport(viewport);
  p.on('pageerror', (e) => errores.push(usuario + ': ' + e.message + ' @ ' + String(e.stack || '').split('\n').slice(1, 3).join(' | ')));
  p.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource|fonts\.g/.test(m.text())) errores.push(usuario + ' consola: ' + m.text()); });
  p.on('dialog', (d) => d.accept());
  await p.evaluateOnNewDocument((t, u) => { try { localStorage.setItem('crm_token', t); localStorage.setItem('ct_usuario', u); } catch (e) {} }, token, usuario);
  return p;
}
const aceptar = async (p) => { const si = await p.waitForSelector('.mv-dlg-fondo .mv-si', { timeout: 2500 }).catch(() => null); if (si) { await pausa(150); await si.click(); await pausa(300); } };

const eq = await pagina('tok-admin', 'Lorenzo', { width: 1440, height: 900 });
pg = eq;
await paso('equipo: el chat muestra "Derivar a Álvaro" y al derivarlo queda la etiqueta en la lista', async () => {
  await eq.goto(`${base}/panel-4c1f6a#/whatsapp?c=${encodeURIComponent(ANA)}`, { waitUntil: 'domcontentloaded' });
  await eq.waitForSelector('#wa-derivar[data-a="alvaro"]', { timeout: 15000 });
  await eq.click('#wa-derivar');
  await aceptar(eq);
  await eq.waitForSelector('#wa-derivar[data-a=""]', { timeout: 8000 });
  await eq.waitForFunction((j) => { const b = document.querySelector(`#wa-lista [data-jid="${j}"] .wa-deriv`); return b && b.textContent === 'Álvaro'; }, { timeout: 8000 }, ANA);
  await foto(eq, '1-equipo-derivado');
});

const al = await pagina('tok-cotizador', 'Álvaro', { width: 390, height: 844, isMobile: true, hasTouch: true });
pg = al;
await paso('Álvaro (celular): ve solo el chat derivado, a pantalla completa, con no leídos', async () => {
  await eq.goto('about:blank');   // el equipo ya lo leyó: se le vuelven a poner dos sin leer para ver el globito
  await sql(`UPDATE waweb_chats SET no_leidos = 2, actualizado_en = ${Date.now()} WHERE jid = '${ANA}'`);
  await al.goto(`${base}/panel-4c1f6a?app=1#/whatsapp`, { waitUntil: 'domcontentloaded' });
  await al.waitForSelector('#wa-root[data-cel="1"] #wa-lista [data-jid]', { timeout: 15000 });
  await pausa(600);
  const lista = await al.$$eval('#wa-lista [data-jid]', (xs) => xs.map((x) => x.dataset.jid));
  assert.deepEqual(lista, [ANA]);
  assert.equal(await al.$eval('#wa-lista .ib-nl', (x) => x.textContent), '2');
  assert.ok(await al.evaluate(() => document.documentElement.classList.contains('wa-cel')));
  assert.equal(await al.evaluate(() => getComputedStyle(document.querySelector('.topbar')).display), 'none');
  await foto(al, '2-alvaro-lista');
});

await paso('Álvaro abre el chat: burbujas, sin ficha ni pedidos, y manda un texto', async () => {
  await al.click(`#wa-lista [data-jid="${ANA}"]`);
  await al.waitForFunction(() => document.querySelectorAll('#wa-hilo .wa-msj').length >= 3, { timeout: 8000 });
  assert.ok(await al.evaluate(() => document.documentElement.classList.contains('wa-cel-chat')));
  assert.equal(await al.$('#wa-nuevo-pedido'), null);
  assert.equal(await al.evaluate(() => getComputedStyle(document.querySelector('.ib-col-ficha')).display), 'none');
  assert.equal(await al.$eval('#wa-send', (b) => b.dataset.mic), 'true', 'sin texto, el botón es el micrófono');
  await al.type('#wa-txt', 'Hola Ana, soy Álvaro. Te armo la propuesta para marzo');
  assert.equal(await al.$eval('#wa-send', (b) => b.dataset.mic), 'false');
  await al.click('#wa-send');
  await al.waitForFunction(() => [...document.querySelectorAll('#wa-hilo .wa-msj[data-dir="out"]')].some((x) => /soy Álvaro/.test(x.textContent) && x.querySelector('.wa-tl')), { timeout: 8000 });
  const e = await enviados();
  assert.equal(e.at(-1).texto, 'Hola Ana, soy Álvaro. Te armo la propuesta para marzo');
});

await paso('responder citando (mantener apretado un mensaje)', async () => {
  await pausa(1200);   // que el sondeo traiga el eco del mensaje recién mandado y el hilo deje de repintarse
  const caja = await al.waitForSelector('#wam-a3', { visible: true });
  await caja.scrollIntoView();
  const bb = await caja.boundingBox();
  await al.mouse.move(bb.x + 20, bb.y + 10); await al.mouse.down(); await pausa(650); await al.mouse.up();
  await al.waitForSelector('.wa-citando:not([hidden]) .wa-cita', { timeout: 3000 });
  await al.type('#wa-txt', 'Sí, en marzo hay salidas');
  await al.click('#wa-send');
  await pausa(800);
  const e = await enviados();
  assert.equal(e.at(-1).cita_id, 'a3');
});

await paso('clip → Fotos y videos: manda una foto', async () => {
  await al.click('#wa-adj');
  await al.waitForSelector('.wa-menu-adj [data-t="foto"]');
  await foto(al, '3-alvaro-clip');
  const [fc] = await Promise.all([al.waitForFileChooser(), al.click('.wa-menu-adj [data-t="foto"]')]);
  await fc.accept([PNG]);
  await al.waitForSelector('.wa-archivo:not([hidden])');
  await al.click('#wa-send');
  await pausa(900);
  const e = await enviados();
  assert.deepEqual([e.at(-1).archivo.mime, e.at(-1).archivo.nota_voz], ['image/png', false]);
});

await paso('clip → Documento: manda un PDF', async () => {
  await al.click('#wa-adj');
  await al.waitForSelector('.wa-menu-adj [data-t="doc"]');
  const [fc] = await Promise.all([al.waitForFileChooser(), al.click('.wa-menu-adj [data-t="doc"]')]);
  await fc.accept([PDF]);
  await al.waitForSelector('.wa-archivo:not([hidden])');
  await al.click('#wa-send');
  await pausa(900);
  const e = await enviados();
  assert.deepEqual([e.at(-1).archivo.nombre, e.at(-1).archivo.mime], ['itinerario.pdf', 'application/pdf']);
});

await paso('nota de voz: mantener apretado el micrófono, soltar = se manda con nota_voz', async () => {
  await al.waitForSelector('#wa-send[data-mic="true"]');
  const bb = await (await al.$('#wa-send')).boundingBox();
  await al.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
  await al.mouse.down();
  await al.waitForSelector('.wa-grabando', { timeout: 4000 });
  await pausa(1800);
  await foto(al, '4-alvaro-grabando');
  await al.mouse.up();
  await al.waitForFunction(async () => true);
  for (let i = 0; i < 30; i++) { const e = await enviados(); if (e.at(-1).archivo && e.at(-1).archivo.nota_voz) break; await pausa(200); }
  const e = await enviados();
  assert.equal(e.at(-1).archivo.nota_voz, true);
  assert.match(e.at(-1).archivo.mime, /^audio\//);
  assert.ok(e.at(-1).archivo.bytes > 1500, 'la grabación tiene audio');
  await al.waitForFunction(() => document.querySelector('#wa-hilo .wa-msj[data-dir="out"][data-tipo="audio"]'), { timeout: 8000 });
});

await paso('nota de voz cancelada: deslizar a la izquierda no manda nada', async () => {
  const antes = (await enviados()).length;
  const bb = await (await al.$('#wa-send')).boundingBox();
  const x = bb.x + bb.width / 2, y = bb.y + bb.height / 2;
  await al.mouse.move(x, y); await al.mouse.down();
  await al.waitForSelector('.wa-grabando', { timeout: 4000 });
  await pausa(1200);
  await al.mouse.move(x - 150, y, { steps: 6 });
  await al.mouse.up();
  await pausa(1200);
  assert.equal((await enviados()).length, antes);
  await foto(al, '5-alvaro-chat');
});

pg = eq;
await paso('equipo quita la derivación: a Álvaro se le cierra el chat y se va de la lista', async () => {
  await eq.goto(`${base}/panel-4c1f6a#/whatsapp?c=${encodeURIComponent(ANA)}`, { waitUntil: 'domcontentloaded' });
  await eq.waitForSelector('#wa-derivar[data-a=""]', { timeout: 15000 });
  await eq.click('#wa-derivar[data-a=""]');
  await aceptar(eq);
  await eq.waitForSelector('#wa-derivar[data-a="alvaro"]', { timeout: 8000 });
  pg = al;
  await al.waitForFunction(() => !document.querySelector('#wa-lista [data-jid]'), { timeout: 15000 });
  assert.ok(!(await al.evaluate(() => document.documentElement.classList.contains('wa-cel-chat'))));
  await foto(al, '6-alvaro-sin-chats');
});

pg = eq;
await paso('equipo: "Derivar a Álvaro" desde la ficha del lead', async () => {
  await eq.goto(`${base}/panel-4c1f6a#/leads/tabla`, { waitUntil: 'domcontentloaded' });
  // En el banco el Inbox de Kapso está apagado y por eso el panel no arranca el WhatsApp de fondo: se arranca a mano.
  await eq.waitForFunction(() => window.wa && typeof leads !== 'undefined');
  await eq.evaluate(() => window.wa.arrancarFondo());
  await eq.waitForFunction(() => window.wa && window.wa.activa && typeof window.abrirDrawer === 'function' && typeof leads !== 'undefined' && leads.some((l) => l.nombre === 'Ana Pérez'), { timeout: 15000 });
  await pausa(1500);   // que la lista de chats ya esté cargada de fondo
  await eq.evaluate(() => window.abrirDrawer(leads.find((l) => l.nombre === 'Ana Pérez').id));
  await eq.waitForFunction(() => { const b = document.getElementById('wa-derivar-lead'); return b && !b.hidden && b.offsetParent && b.textContent === 'Derivar a Álvaro'; }, { timeout: 8000 });
  await eq.click('#wa-derivar-lead');
  await aceptar(eq);
  await eq.waitForFunction(() => document.getElementById('wa-derivar-lead').textContent === 'Quitar derivación a Álvaro', { timeout: 8000 });
  await foto(eq, '7-equipo-ficha');
  pg = al;
  await al.waitForSelector('#wa-lista [data-jid]', { timeout: 15000 });
});

// rpBloqueLead: el banco no tiene /api/lead-resumen (responde [] y la ficha del lead lo lee como objeto).
assert.deepEqual(errores.filter((e) => !/rpBloqueLead/.test(e)), []);
console.log(`${n} pasos ok`);
await navegador.close();
process.exit(0);
