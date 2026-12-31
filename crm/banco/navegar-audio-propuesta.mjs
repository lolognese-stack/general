// Prueba en navegador del audio que acompaña la propuesta (migración 113), contra el banco local con Claude, ElevenLabs y el puente de mentira.
// Uso: node crm/banco/navegar-audio-propuesta.mjs [carpeta-de-capturas] [carpeta-del-panel]
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { writeFileSync, mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const tmp = mkdtempSync(path.join(os.tmpdir(), 'audio-propuesta-')), salida = process.argv[2] || tmp;
const panel = process.argv[3] || path.resolve(aqui, '..', '..');
const puerto = 8800 + Math.floor(Math.random() * 90), base = `http://127.0.0.1:${puerto}`;
const banco = spawn(process.execPath, ['--import', pathToFileURL(path.join(aqui, 'audio-falso.mjs')).href, path.join(aqui, 'servidor.mjs'), String(puerto), panel],
  { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, ANTHROPIC_API_KEY: 'x', ELEVENLABS_API_KEY: 'x' } });
process.on('exit', () => banco.kill());
for (let i = 0; i < 100; i++) { try { await fetch(base + '/api/yo'); break; } catch { await new Promise((r) => setTimeout(r, 150)); } }
const sql = async (q) => { const r = await fetch(base + '/__banco/sql', { method: 'POST', body: q }); if (!r.ok) throw new Error(await r.text()); };
const enviados = async () => (await fetch(base + '/__banco/puente-enviados')).json();
const api = async (ruta, body) => (await fetch(base + '/api/' + ruta, { method: body ? 'POST' : 'GET', headers: { 'x-crm-token': 'tok-admin', 'x-crm-usuario': 'Lorenzo', 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json();

const ahora = Math.floor(Date.now() / 1000), ANA = '51911222333@s.whatsapp.net';
const ped = await api('ct/pedidos', { nombre: 'Ana Prueba', pasajeros: 2, destinos: [{ ciudad: 'Cusco', noches: 5 }], fecha_inicio: '2027-06-14', dias: 6, categoria_hotel: 'confort' });
await api(`ct/cotizaciones/${ped.cotizacion_id}/lineas`, { dia: 5, tipo: 'manual', descripcion: 'Montaña de Colores', neto: '890' });
await sql(`INSERT INTO leads (nombre, whatsapp, creado_en, actualizado_en) VALUES ('Ana Prueba', '+51 911 222 333', '2026-12-01', '2026-12-01');
  UPDATE ct_pedidos SET lead_id = (SELECT MAX(id) FROM leads) WHERE id = ${ped.id};
  INSERT INTO waweb_chats (jid, nombre, numero, es_grupo, ultimo_ts, ultimo_texto, lead_id, asignado_a, actualizado_en) VALUES ('${ANA}', 'Ana Prueba', '51911222333', 0, ${ahora - 60}, 'hola', (SELECT MAX(id) FROM leads), 'alvaro', ${Date.now()});
  INSERT INTO waweb_mensajes (jid, id, de_mi, ts, tipo, texto, actualizado_en) VALUES ('${ANA}', 'a1', 0, ${ahora - 60}, 'texto', 'la montaña de colores la tengo pendiente hace años', ${Date.now()});`);
const prop = await api(`ct/pedidos/${ped.id}/propuesta`, { con_ia: false });
assert.ok((await api(`ct/propuestas/${prop.id}/publicar`, {})).ok, 'la propuesta se publica');

const require = createRequire(path.join(process.env.PUPPETEER_DIR || 'C:/Users/lala/repo/Guia Peru', 'x.js'));
const puppeteer = require('puppeteer-core');
const navegador = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const errores = [];
let n = 0, p;
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const paso = async (nombre, fn) => { try { await fn(); n++; console.log('ok  ', nombre); } catch (e) { console.error('FALLA', nombre, '\n', e); if (p) await p.screenshot({ path: path.join(salida, 'falla.png') }).catch(() => {}); await navegador.close(); process.exit(1); } };
const abrir = async (token, usuario, ancho, alto) => {
  const ctx = await navegador.createBrowserContext(); const x = await ctx.newPage();
  await x.setViewport({ width: ancho, height: alto }); x.on('pageerror', (e) => errores.push(e.message)); x.on('dialog', (d) => d.accept());
  await x.evaluateOnNewDocument((t, u) => { try { localStorage.setItem('crm_token', t); localStorage.setItem('ct_usuario', u); localStorage.setItem('crm_usuario', u); localStorage.setItem('op_usuario', u); } catch {} }, token, usuario);
  return x;
};
const tocar = (s) => p.waitForSelector(s, { visible: true, timeout: 8000 }).then(() => p.$eval(s, (b) => b.click()));
const foto = (nombre) => p.screenshot({ path: path.join(salida, nombre + '.png') });
const texto = (s) => p.$eval(s, (x) => x.textContent);
const visto = (s) => p.$eval(s, (x) => x.offsetParent !== null);

p = await abrir('tok-admin', 'Lorenzo', 1440, 900);
await paso('desde la propuesta, "Preparar audio" abre el chat con la ventana', async () => {
  await p.goto(`${base}/panel-4c1f6a#/whatsapp?numero=51911222333&audio=1`, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('.wau[open]', { timeout: 15000 });
  assert.equal(await visto('[data-sinlink]'), true, 'avisa que falta el link');
  assert.match(await texto('#wa-audio'), /todavía sin audio/);
});
await paso('sin voz cargada muestra los puntos para grabar a mano', async () => {
  await tocar('[data-redactar]');
  await p.waitForSelector('[data-puntos] li', { visible: true, timeout: 8000 });
  assert.match(await texto('[data-puntos]'), /No tenés una voz cargada/); assert.match(await texto('[data-frases]'), /la tengo pendiente hace años/);
  assert.equal(await visto('[data-generar]'), false);
  await foto('1-sin-voz');
});
await paso('cargar la voz con su permiso', async () => {
  await tocar('[data-voces]');
  await p.waitForSelector('.wau form', { visible: true });
  await p.select('.wau form [name=persona]', 'Lorenzo');
  await p.$eval('.wau form [name=permiso_fecha]', (x) => { x.value = '2026-12-31'; });
  await p.type('.wau form [name=permiso_texto]', 'Autorizo a Luna Llena Travel a clonar mi voz para mandar audios.');
  const f = path.join(tmp, 'voz.mp3'); writeFileSync(f, 'voz'); await (await p.$('.wau form [name=archivo]')).uploadFile(f);
  await p.type('.wau form [name=pin]', '4821'); await p.$eval('.wau form [type=checkbox]', (x) => x.click());
  await foto('2-cargar-voz');
  await p.$eval('.wau form .btn-primary', (b) => b.click());
  await p.waitForFunction(() => /registrado por Lorenzo/.test(document.body.textContent), { timeout: 8000 });
  await foto('3-voces');
});
await paso('propone, genera con la voz y no deja mandar hasta escucharlo', async () => {
  await p.reload({ waitUntil: 'domcontentloaded' });
  await tocar('#wa-audio-ab'); await tocar('[data-redactar]');
  await p.waitForFunction(() => document.querySelector('[data-txt]') && document.querySelector('[data-txt]').value.length > 100, { timeout: 8000 });
  assert.match(await p.$eval('[data-txt]', (x) => x.value), /dólares/); assert.match(await texto('[data-largo]'), /Unos \d+ segundos/); assert.doesNotMatch(await texto('[data-largo]'), /Ojo/);
  await p.type('[data-pin]', '0000'); await tocar('[data-generar]');
  await p.waitForFunction(() => /no es tu PIN/.test(document.querySelector('[data-err]').textContent), { timeout: 8000 });
  await p.type('[data-pin]', '4821'); await tocar('[data-generar]');
  await p.waitForSelector('[data-listo]:not([hidden])', { timeout: 8000 });
  assert.equal(await p.$eval('[data-mandar]', (b) => b.disabled), true, 'se podía mandar sin escuchar');
  assert.equal((await enviados()).length, 0);
  await p.waitForFunction(() => !document.querySelector('[data-mandar]').disabled, { timeout: 10000 });
  await foto('4-listo');
});
await paso('si se toca el texto, el audio de antes ya no se puede mandar', async () => {
  await p.type('[data-txt]', ' Un abrazo.');
  assert.equal(await visto('[data-mandar]'), false);
  await tocar('[data-generar]');   // el PIN no se vuelve a pedir
  await p.waitForFunction(() => { const b = document.querySelector('[data-mandar]'); return b.offsetParent && !b.disabled; }, { timeout: 10000 });
});
await paso('mandar: primero el aviso, después la nota de voz, y la pregunta queda escrita sin mandar', async () => {
  await tocar('[data-mandar]');
  await p.waitForFunction(() => !document.querySelector('.wau'), { timeout: 8000 });
  const e = await enviados();
  assert.equal(e.length, 2); assert.match(e[0].texto, /inteligencia artificial/);
  assert.deepEqual([e[1].jid, e[1].archivo.mime, e[1].archivo.nota_voz, e[1].archivo.nombre], [ANA, 'audio/mpeg', true, 'nota-de-voz.mp3']); assert.ok(e[1].archivo.bytes > 10000);
  await p.waitForFunction(() => /audio mandado/.test(document.querySelector('#wa-audio').textContent), { timeout: 8000 });
  assert.equal(await p.$eval('#wa-txt', (x) => x.value), 'así como está te gusta o le cambiarías algo?');
  await foto('5-mandado');
});
await paso('el botón está en la propuesta del pedido', async () => {
  await p.goto(`${base}/panel-4c1f6a#/cotizaciones/pedido/${ped.id}`, { waitUntil: 'domcontentloaded' }); await p.reload({ waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#ct-prop-audio', { timeout: 12000 }); await p.$eval('#ct-prop-audio', (b) => b.scrollIntoView({ block: 'center' })); await foto('6-pedido');
  await p.$eval('#ct-prop-audio', (b) => b.click());
  await p.waitForSelector('.wau[open]', { timeout: 12000 });
});
await paso('Álvaro en el celular, sin voz: graba, escucha y manda', async () => {
  p = await abrir('tok-cotizador', 'Álvaro', 390, 844);
  await p.goto(`${base}/panel-4c1f6a#/whatsapp?c=${encodeURIComponent(ANA)}`, { waitUntil: 'domcontentloaded' });
  await tocar('#wa-audio-ab'); await tocar('[data-tipo="primera"]'); await tocar('[data-redactar]'); await tocar('[data-grabar]');
  await p.waitForFunction(() => document.querySelector('[data-grabar]').textContent === 'Terminar', { timeout: 5000 });
  await pausa(1800); await foto('7-celular-grabando'); await tocar('[data-grabar]');
  await p.waitForSelector('[data-listo]:not([hidden])', { timeout: 5000 });
  assert.equal(await visto('[data-aviso-caja]'), false, 'no se avisa voz generada si la grabó él');
  assert.equal(await p.evaluate(() => { const c = document.querySelector('.wau'); return c.scrollWidth <= c.clientWidth; }), true, 'se sale del ancho');
  await foto('8-celular-listo'); await tocar('[data-mandar]');
  await p.waitForFunction(() => !document.querySelector('.wau'), { timeout: 8000 });
  const e = await enviados(); assert.equal(e.length, 3); assert.match(e[2].archivo.mime, /webm/); assert.equal(e[2].archivo.nota_voz, true);
});
await paso('sin errores de página', async () => { assert.deepEqual(errores, []); });
await navegador.close();
console.log(`\n${n} pasos ok`);
process.exit(0);
