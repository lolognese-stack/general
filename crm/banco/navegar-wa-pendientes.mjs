// Prueba en navegador de "Falta cotizar" (migración 096) en la pestaña WhatsApp, contra el banco local.
// Uso: node crm/banco/navegar-wa-pendientes.mjs <carpeta-de-capturas> [carpeta-del-panel]
// El equipo anota "hotel en Lima" en un chat; aparece en la franja del chat, en la lista y en el filtro
// "Falta cotizar", con el chat en rojo desde que se anota; "Hecho" lo saca y le quita el rojo.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const salida = process.argv[2] || '.';
const panel = process.argv[3] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const puerto = 8700 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${puerto}`;
const banco = spawn(process.execPath, [fileURLToPath(new URL('./servidor.mjs', import.meta.url)), String(puerto), panel], { stdio: ['ignore', 'ignore', 'inherit'] });
process.on('exit', () => banco.kill());
for (let i = 0; i < 100; i++) { try { await fetch(base + '/api/yo'); break; } catch { await new Promise((r) => setTimeout(r, 150)); } }
const sql = (q) => fetch(base + '/__banco/sql', { method: 'POST', body: q });

const ahora = Math.floor(Date.now() / 1000);
const DIANA = '51911222333@s.whatsapp.net', CARLOS = '51977888999@s.whatsapp.net';
await sql(`INSERT INTO leads (nombre, whatsapp, creado_en, actualizado_en) VALUES ('Diana Ruiz', '+51 911 222 333', '2026-12-01', '2026-12-01');
  INSERT INTO waweb_chats (jid, nombre, numero, es_grupo, ultimo_ts, ultimo_texto, ultimo_de_mi, no_leidos, lead_id, actualizado_en)
    VALUES ('${DIANA}', 'Diana Ruiz', '51911222333', 0, ${ahora - 120}, 'Y el hotel en Lima?', 0, 0, (SELECT MAX(id) FROM leads), ${Date.now()}),
           ('${CARLOS}', 'Carlos', '51977888999', 0, ${ahora - 60}, 'Buenas', 0, 1, 0, ${Date.now()});
  INSERT INTO waweb_mensajes (jid, id, de_mi, ts, tipo, texto, actualizado_en) VALUES
    ('${DIANA}', 'a1', 0, ${ahora - 300}, 'texto', 'Hola! Ya vi la propuesta de Cusco', ${Date.now()}),
    ('${DIANA}', 'a2', 0, ${ahora - 120}, 'texto', 'Y el hotel en Lima?', ${Date.now()}),
    ('${CARLOS}', 'c1', 0, ${ahora - 60}, 'texto', 'Buenas', ${Date.now()});`);

const require = createRequire(path.join(process.env.PUPPETEER_DIR || 'C:/Users/lala/repo/Guia Peru', 'x.js'));
const puppeteer = require('puppeteer-core');
const navegador = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const errores = [];
let n = 0;
const p = await navegador.newPage();
await p.setViewport({ width: 1440, height: 900 });
p.on('pageerror', (e) => errores.push(e.message));
p.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource|fonts\.g/.test(m.text())) errores.push('consola: ' + m.text()); });
await p.evaluateOnNewDocument(() => { try { localStorage.setItem('crm_token', 'tok-admin'); localStorage.setItem('ct_usuario', 'Lorenzo'); } catch (e) {} });
const foto = (nombre) => p.screenshot({ path: path.join(salida, 'pend-' + nombre + '.png') });
// Cómo se ve el chat en la lista: marcado, color de la barra y si el fondo es distinto del de un chat común.
const rojo = (jid) => p.$eval(`#wa-lista [data-jid="${jid}"]`, (x) => {
  const b = getComputedStyle(x, '::after'), d = document.createElement('i');
  d.style.color = 'var(--danger)'; x.append(d); const danger = getComputedStyle(d).color; d.remove();
  return { falta: x.dataset.falta === '1', barra: b.content !== 'none' && b.borderLeftColor === danger, fondo: getComputedStyle(x).backgroundColor };
});
const paso = async (nombre, fn) => { try { await fn(); n++; console.log('ok  ', nombre); } catch (e) { console.error('FALLA', nombre, '\n', e); await foto('falla'); await navegador.close(); process.exit(1); } };

await paso('anotar "hotel en Lima" para mañana 9:00', async () => {
  await p.goto(`${base}/panel-4c1f6a#/whatsapp?c=${encodeURIComponent(DIANA)}`, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#wa-pend [data-pend-nuevo]', { timeout: 15000 });
  await p.click('#wa-pend [data-pend-nuevo]');
  await p.waitForSelector('#wa-pend-form:not([hidden])');
  await p.type('#wa-pend-txt', 'hotel en Lima');
  await p.click('#wa-pend-horas [data-h="manana"]');
  await foto('1-formulario');
  await p.click('#wa-pend-ok');
  await p.waitForSelector('#wa-pend:not([hidden]) .wa-pend-fila');
  const t = await p.$eval('#wa-pend', (x) => x.textContent.replace(/\s+/g, ' '));
  assert.match(t, /Falta cotizar: hotel en Lima · aviso mañana 9:00 \(hora de Perú\)/);
  const tag = await p.$eval(`#wa-lista [data-jid="${DIANA}"] .wa-pend-tag`, (x) => x.textContent);
  assert.equal(tag, 'Falta cotizar: hotel en Lima · mañana 9:00');
  assert.equal(await p.$eval('#wa-n-fc', (x) => x.textContent), '1');
  await p.mouse.move(900, 400);
  const d = await rojo(DIANA), c = await rojo(CARLOS);
  assert.ok(d.falta && d.barra, JSON.stringify(d));
  assert.equal(c.falta, false);
  assert.notEqual(d.fondo, c.fondo);
  await foto('2-anotado');
});

await paso('filtro "Falta cotizar" muestra solo ese chat', async () => {
  await p.click('#wa-filtros [data-f="falta"]');
  await pausa(200);
  assert.deepEqual(await p.$$eval('#wa-lista [data-jid]', (xs) => xs.map((x) => x.dataset.jid)), [DIANA]);
  await foto('3-filtro');
});

await paso('vencido: en rojo', async () => {
  await sql(`UPDATE waweb_pendientes SET vence = ${Date.now() - 60000}`);
  await p.reload({ waitUntil: 'domcontentloaded' });
  await p.waitForSelector(`#wa-lista [data-jid="${DIANA}"] .wa-pend-tag[data-vencido="1"]`, { timeout: 15000 });
  await p.waitForSelector('#wa-pend .wa-pend-fila[data-vencido="1"]', { timeout: 15000 });
  await foto('4-vencido');
});

await paso('Hecho lo saca', async () => {
  await p.click('[data-pend-hecho]');
  await p.waitForSelector('#wa-pend[data-vacio="1"]');
  assert.equal(await p.$(`#wa-lista [data-jid="${DIANA}"] .wa-pend-tag`), null);
  assert.equal(await p.$eval('#wa-n-fc', (x) => x.textContent), '');
  await p.click('#wa-filtros [data-f="todos"]');
  assert.equal((await rojo(DIANA)).falta, false);
});

await navegador.close();
assert.deepEqual(errores, []);
console.log(`ok: ${n} pasos`);
process.exit(0);
