// Prueba en navegador: una nota de voz abierta en la pestaña WhatsApp no se corta ni vuelve a arrancar sola
// cuando el hilo se repinta porque llegó otro mensaje.
// Uso: node crm/banco/navegar-wa-audio.mjs [carpeta-del-panel]
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const panel = process.argv[2] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const puerto = 8700 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${puerto}`;
const banco = spawn(process.execPath, [fileURLToPath(new URL('./servidor.mjs', import.meta.url)), String(puerto), panel], { stdio: ['ignore', 'ignore', 'inherit'] });
process.on('exit', () => banco.kill());
for (let i = 0; i < 100; i++) { try { await fetch(base + '/api/yo'); break; } catch { await new Promise((r) => setTimeout(r, 150)); } }
const sql = (q) => fetch(base + '/__banco/sql', { method: 'POST', body: q });

// WAV de 20 s (tono suave) para que el audio dure lo bastante.
function wav(seg) {
  const sr = 8000, n = sr * seg, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i / 10) * 3000), 44 + i * 2);
  return b;
}
const WAV = wav(20);

const ahora = Math.floor(Date.now() / 1000);
const ANA = '51911222333@s.whatsapp.net';
await sql(`INSERT INTO waweb_chats (jid, nombre, numero, es_grupo, ultimo_ts, ultimo_texto, ultimo_de_mi, no_leidos, lead_id, actualizado_en)
    VALUES ('${ANA}', 'Ana Pérez', '51911222333', 0, ${ahora - 60}, 'audio', 0, 0, 0, ${Date.now()});
  INSERT INTO waweb_mensajes (jid, id, de_mi, ts, tipo, texto, media_seg, actualizado_en) VALUES
    ('${ANA}', 'a1', 0, ${ahora - 120}, 'texto', 'Hola!', NULL, ${Date.now()}),
    ('${ANA}', 'a2', 0, ${ahora - 60}, 'audio', NULL, 20, ${Date.now()});`);

const require = createRequire(path.join(process.env.PUPPETEER_DIR || 'C:/Users/lala/repo/Guia Peru', 'x.js'));
const puppeteer = require('puppeteer-core');
// Sin --autoplay-policy: el navegador real bloquea solo lo que no sale de un clic.
const navegador = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const errores = [];
let n = 0, nuevo = 0;
const p = await navegador.newPage();
await p.setViewport({ width: 1440, height: 900 });
p.on('pageerror', (e) => errores.push(e.message));
await p.setRequestInterception(true);
p.on('request', (r) => r.url().includes('/api/waweb/media') ? r.respond({ status: 200, contentType: 'audio/wav', body: WAV }) : r.continue());
await p.evaluateOnNewDocument(() => { try { localStorage.setItem('crm_token', 'tok-admin'); localStorage.setItem('ct_usuario', 'Lorenzo'); } catch (e) {} });
const paso = async (nombre, fn) => { try { await fn(); n++; console.log('ok  ', nombre); } catch (e) { console.error('FALLA', nombre, '\n', e); await navegador.close(); process.exit(1); } };
const llegaMensaje = async () => {
  nuevo++;
  await sql(`INSERT INTO waweb_mensajes (jid, id, de_mi, ts, tipo, texto, actualizado_en) VALUES ('${ANA}', 'n${nuevo}', 0, ${ahora}, 'texto', 'Mensaje nuevo ${nuevo}', ${Date.now()});
    UPDATE waweb_chats SET actualizado_en = ${Date.now()} WHERE jid = '${ANA}';`);
  await p.waitForSelector('#wam-n' + nuevo, { timeout: 15000 });
};

await paso('tocar "Escuchar audio" lo carga y lo reproduce', async () => {
  await p.goto(`${base}/panel-4c1f6a#/whatsapp?c=${encodeURIComponent(ANA)}`, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#wam-a2 .wa-cargar', { timeout: 15000 });
  await p.click('#wam-a2 .wa-cargar');
  await p.waitForFunction(() => { const a = document.querySelector('#wam-a2 audio'); return a && !a.paused && a.currentTime > 0.5; }, { timeout: 8000 });
  await p.evaluate(() => { document.querySelector('#wam-a2 audio').marca = 1; });
});

await paso('llega otro mensaje: el audio sigue sonando, mismo nodo, sin volver a cero', async () => {
  const antes = await p.evaluate(() => document.querySelector('#wam-a2 audio').currentTime);
  await llegaMensaje();
  await pausa(500);
  const d = await p.evaluate(() => { const a = document.querySelector('#wam-a2 audio'); return { marca: a.marca, paused: a.paused, t: a.currentTime }; });
  assert.equal(d.marca, 1, 'se rehízo el <audio>');
  assert.equal(d.paused, false, 'se cortó');
  assert.ok(d.t >= antes, `volvió a arrancar: ${d.t} < ${antes}`);
});

await paso('pausado a mano: con mensajes nuevos queda pausado (no se despausa solo)', async () => {
  await p.evaluate(() => document.querySelector('#wam-a2 audio').pause());
  const t = await p.evaluate(() => document.querySelector('#wam-a2 audio').currentTime);
  await llegaMensaje();
  await llegaMensaje();
  await pausa(800);
  const d = await p.evaluate(() => { const a = document.querySelector('#wam-a2 audio'); return { paused: a.paused, t: a.currentTime }; });
  assert.equal(d.paused, true, 'se despausó solo');
  assert.ok(Math.abs(d.t - t) < 0.05, 'cambió de posición');
});

await paso("sin errores de página", async () => { if (errores.length) console.log(errores); assert.deepEqual(errores, []); });
await navegador.close();
console.log(`\n${n} pasos ok`);
process.exit(0);
