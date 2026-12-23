// Prueba en navegador de los borradores por chat de la pestaña WhatsApp, contra el banco local con el puente falso.
// Uso: node crm/banco/navegar-wa-borradores.mjs <carpeta-de-capturas> [carpeta-del-panel]
// Lo escrito sin mandar queda en su chat (nunca pasa a otro), se ve "Borrador:" en la lista, sobrevive a recargar,
// se borra al mandar o al vaciar la caja, y vuelve si el envío falla.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const salida = process.argv[2] || '.';
const panel = process.argv[3] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const puerto = 8800 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${puerto}`;
const banco = spawn(process.execPath, [fileURLToPath(new URL('./servidor.mjs', import.meta.url)), String(puerto), panel], { stdio: ['ignore', 'ignore', 'inherit'] });
process.on('exit', () => banco.kill());
for (let i = 0; i < 100; i++) { try { await fetch(base + '/api/yo'); break; } catch { await new Promise((r) => setTimeout(r, 150)); } }
const enviados = async () => (await fetch(base + '/__banco/puente-enviados')).json();
const ANA = '51911222333@s.whatsapp.net', CARLOS = '51977888999@s.whatsapp.net';
const ahora = Math.floor(Date.now() / 1000);
await fetch(base + '/__banco/sql', { method: 'POST', body: `
  INSERT INTO waweb_chats (jid, nombre, numero, es_grupo, ultimo_ts, ultimo_texto, ultimo_de_mi, no_leidos, lead_id, asignado_a, actualizado_en)
    VALUES ('${ANA}', 'Ana Pérez', '51911222333', 0, ${ahora - 120}, 'Tienen algo para Machu Picchu en marzo?', 0, 0, 0, 'alvaro', ${Date.now()}),
           ('${CARLOS}', 'Carlos Ruiz', '51977888999', 0, ${ahora - 60}, 'Buenas, somos 4 personas', 0, 0, 0, 'alvaro', ${Date.now()});
  INSERT INTO waweb_mensajes (jid, id, de_mi, ts, tipo, texto, actualizado_en) VALUES
    ('${ANA}', 'a1', 0, ${ahora - 300}, 'texto', 'Hola! Vi su página', ${Date.now()}),
    ('${ANA}', 'a2', 0, ${ahora - 120}, 'texto', 'Tienen algo para Machu Picchu en marzo?', ${Date.now()}),
    ('${CARLOS}', 'c1', 0, ${ahora - 60}, 'texto', 'Buenas, somos 4 personas', ${Date.now()});` });

const require = createRequire(path.join(process.env.PUPPETEER_DIR || 'C:/Users/lala/repo/Guia Peru', 'x.js'));
const puppeteer = require('puppeteer-core');
const navegador = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: process.platform === 'linux' ? ['--no-sandbox'] : [] });
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const errores = [];
let n = 0, pg = null;
const foto = (nombre) => pg.screenshot({ path: path.join(salida, nombre + '.png') });
const paso = async (nombre, fn) => { try { await fn(); n++; console.log('ok  ', nombre); } catch (e) { console.error('FALLA', nombre, '\n', e); await foto('falla'); await navegador.close(); process.exit(1); } };
async function pagina(token, usuario, viewport) {
  const p = await (await navegador.createBrowserContext()).newPage();
  await p.setViewport({ deviceScaleFactor: 2, ...viewport });
  p.on('pageerror', (e) => errores.push(usuario + ': ' + e.message));
  await p.evaluateOnNewDocument((t, u) => { try { localStorage.setItem('crm_token', t); localStorage.setItem('ct_usuario', u); } catch {} }, token, usuario);
  return p;
}
const item = (jid) => `#wa-lista [data-jid="${jid}"]`;
const prev = (jid) => pg.$eval(item(jid) + ' .ib-prev > span', (x) => x.textContent.trim());
const caja = () => pg.$eval('#wa-txt', (x) => x.value);
const abrir = async (jid) => { await pg.evaluate((s) => document.querySelector(s).click(), item(jid)); await pg.waitForFunction((j) => { const t = document.querySelector('#wa-txt'); return t && t.dataset.jid === j && document.querySelector('#wa-hilo .wa-msj'); }, { timeout: 8000 }, jid); };
const vaciar = async () => { await pg.$eval('#wa-txt', (t) => { t.focus(); t.select(); }); await pg.keyboard.press('Backspace'); };
const irANumero = async (num, texto) => { await pg.evaluate((h) => { location.hash = h; }, `#/whatsapp?numero=${num}&texto=${encodeURIComponent(texto)}`); await pausa(900); };

pg = await pagina('tok-admin', 'Lorenzo', { width: 1440, height: 900 });
const url = (jid) => `${base}/panel-4c1f6a#/whatsapp${jid ? '?c=' + encodeURIComponent(jid) : ''}`;
const TXT = 'Hola Ana, sí, para marzo tenemos';
await paso('lo escrito no pasa al otro chat y queda "Borrador:" en la lista', async () => {
  await pg.goto(url(ANA), { waitUntil: 'domcontentloaded' });
  await pg.waitForSelector('#wa-txt', { timeout: 15000 });
  await pg.waitForSelector(item(CARLOS));
  await pg.type('#wa-txt', TXT);
  assert.ok(!/Borrador/.test(await prev(ANA)), 'en el chat abierto no se marca');
  await abrir(CARLOS);
  assert.equal(await caja(), '');
  assert.equal(await prev(ANA), 'Borrador: ' + TXT);
  await foto('1-compu');
  await abrir(ANA);
  assert.equal(await caja(), TXT);
});
await paso('sobrevive a recargar, con el mensaje que se estaba respondiendo', async () => {
  await pg.evaluate(() => document.querySelector('[data-citar="a2"]').click());
  await pg.waitForSelector('.wa-citando:not([hidden])');
  await abrir(CARLOS);
  assert.equal(await pg.$('.wa-citando:not([hidden])'), null);
  await pg.reload({ waitUntil: 'domcontentloaded' });
  await pg.waitForSelector(item(ANA) + ' .wa-borr', { timeout: 15000 });
  await abrir(ANA);
  assert.equal(await caja(), TXT);
  assert.match(await pg.$eval('.wa-citando:not([hidden])', (x) => x.textContent), /Machu Picchu en marzo/);
});
await paso('si el envío falla, vuelve como borrador aunque ya se esté en otro chat', async () => {
  await pg.evaluate(() => { const f = window.fetch; window.__f = f; window.fetch = (u, o) => /waweb\/enviar/.test(u) ? new Promise((ok) => setTimeout(() => ok(new Response('{"error":"PC apagada"}', { status: 502 })), 900)) : f(u, o); });
  await pg.click('#wa-send');
  assert.equal(await caja(), '');
  await abrir(CARLOS);
  await pg.waitForSelector(item(ANA) + ' .wa-borr', { timeout: 5000 });
  assert.equal(await caja(), '');
  await pg.evaluate(() => { window.fetch = window.__f; });
  await abrir(ANA);
  assert.equal(await caja(), TXT);
});
await paso('al mandar se borra el borrador y sale con la cita', async () => {
  await pg.click('#wa-send');
  await pausa(1000);
  const e = (await enviados()).at(-1);
  assert.deepEqual([e.texto, e.cita_id], [TXT, 'a2']);
  assert.equal(await caja(), '');
  await abrir(CARLOS);
  assert.ok(!/Borrador/.test(await prev(ANA)));
});
await paso('vaciar la caja borra el borrador', async () => {
  await pg.type('#wa-txt', 'algo');
  await vaciar();
  await abrir(ANA);
  assert.ok(!/Borrador/.test(await prev(CARLOS)));
});
await paso('"Mandar por WhatsApp" no pierde lo que ya estaba escrito: vuelve después de mandar', async () => {
  await pg.type('#wa-txt', 'mi borrador');
  await abrir(CARLOS);
  await irANumero('51911222333', 'Te paso la propuesta 1');
  assert.equal(await caja(), 'Te paso la propuesta 1');
  await abrir(CARLOS);
  assert.equal(await prev(ANA), 'Borrador: Te paso la propuesta 1');
  await irANumero('51911222333', 'Te paso la propuesta 2');
  assert.equal(await caja(), 'Te paso la propuesta 2');
  await pg.click('#wa-send');
  await pausa(1000);
  assert.equal((await enviados()).at(-1).texto, 'Te paso la propuesta 2');
  assert.equal(await caja(), 'mi borrador');
  await vaciar();
});
await paso('un borrador con HTML se muestra como texto', async () => {
  await pg.type('#wa-txt', '<img src=x onerror=alert(1)>');
  await abrir(CARLOS);
  assert.equal(await prev(ANA), 'Borrador: <img src=x onerror=alert(1)>');
  assert.equal(await pg.$(item(ANA) + ' .ib-prev img'), null);
});

pg = await pagina('tok-cotizador', 'Álvaro', { width: 390, height: 844, isMobile: true, hasTouch: true });
await paso('celular de Álvaro: escribe, vuelve a la lista y al abrir sigue ahí con el botón Enviar', async () => {
  await pg.goto(`${base}/panel-4c1f6a?app=1#/whatsapp`, { waitUntil: 'domcontentloaded' });
  await pg.waitForSelector(item(ANA), { timeout: 15000 });
  await abrir(ANA);
  await pg.type('#wa-txt', TXT);
  await pg.goBack();
  await pg.waitForSelector(item(ANA) + ' .wa-borr', { visible: true, timeout: 8000 });
  await pausa(400);
  await foto('2-celular');
  await abrir(ANA);
  assert.equal(await caja(), TXT);
  assert.equal(await pg.$eval('#wa-send', (b) => b.dataset.mic), 'false');
});
assert.deepEqual(errores.filter((e) => !/rpBloqueLead/.test(e)), []);
console.log(`${n} pasos ok`);
await navegador.close();
process.exit(0);
