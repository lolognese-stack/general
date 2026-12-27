// Prueba en navegador de la guía del setter (guia-4c1f6a.js, migración 109), contra el banco local.
// Uso: node crm/banco/navegar-guia.mjs <carpeta-de-capturas> [carpeta-del-panel]
// Una mañana entera con clientes inventados: Empezar, contestar cada paso, "No puedo ahora", pedir un OK, y el final.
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
const sql = async (q) => { const r = await fetch(base + '/__banco/sql', { method: 'POST', body: q }); assert.equal(r.status, 200, await r.text()); };

const seg = Math.floor(Date.now() / 1000), H = 3600, ms = Date.now();
const jid = (n) => n + '@s.whatsapp.net';
const chat = (id, nombre, num, texto, horas, extra = '') => `INSERT INTO leads (id, nombre, whatsapp, etapa, creado_en, actualizado_en) VALUES (${id}, '${nombre}', '+${num}', 'conversando', '2026-12-01', '2026-12-01');
  INSERT INTO waweb_chats (jid, nombre, numero, es_grupo, ultimo_ts, ultimo_texto, ultimo_de_mi, no_leidos, lead_id, espera_desde, necesita, actualizado_en)
    VALUES ('${jid(num)}', '${nombre}', '${num}', 0, ${seg - horas * H}, '${texto}', 0, 1, ${id}, ${extra === 'quieto' ? 'NULL, NULL' : `${seg - horas * H}, 'humano'`}, ${ms});
  INSERT INTO waweb_mensajes (jid, id, de_mi, ts, tipo, texto, actualizado_en) VALUES ('${jid(num)}', 'm${id}', 0, ${seg - horas * H}, 'texto', '${texto}', ${ms});`;
await sql(`DELETE FROM ct_pedidos WHERE 0; UPDATE ct_pedidos SET estado = 'perdida';
  ${chat(901, 'Rosa Vidal', '51911000901', 'A qué hora nos buscan mañana?', 3)}
  INSERT INTO ventas (id, lead_id, origen, producto_slug, producto_nombre, fecha_inicio, total_centavos, sena_centavos, nombre, email, creado_en, actualizado_en)
    VALUES ('v-rosa', 901, 'manual', 'cusco', 'Cusco 4 días', '2027-03-14', 500000, 250000, 'Rosa Vidal', 'r@x.test', '2026-12-01', '2026-12-01');
  ${chat(902, 'Pablo Núñez', '51911000902', 'Nos encantó, queremos reservar', 2)}
  ${chat(903, 'Diana Ruiz', '51911000903', 'Y el hotel en Lima?', 9)}
  ${chat(904, 'Carlos Soto', '51911000904', 'Precio para 2 personas?', 7)}
  ${chat(905, 'Elena Paz', '51911000905', 'Gracias!', 30, 'quieto')}
  INSERT INTO waweb_pendientes (jid, texto, creado_por, creado_en) VALUES ('${jid('51911000905')}', 'vuelo a Arequipa', 'Luis', ${ms});
  INSERT INTO leads (id, nombre, whatsapp, fuente, etapa, creado_en, actualizado_en) VALUES (906, 'Marta León', '+51911000906', 'Formulario viaje', 'lead_nuevo', '${new Date(ms - 2 * H * 1000).toISOString()}', '2026-12-01');`);

let lanzar;
try { lanzar = createRequire(path.join(process.env.PUPPETEER_DIR || 'C:/Users/lala/repo/Guia Peru', 'x.js'))('puppeteer-core'); }
catch { console.error('Falta puppeteer-core: PUPPETEER_DIR=<carpeta que lo tiene>'); process.exit(1); }
const navegador = await lanzar.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: process.env.CHROME ? ['--no-sandbox'] : [] });
const errores = [];
let n = 0;
async function abrir(token, nombre, vista) {
  const ctx = await navegador.createBrowserContext(), p = await ctx.newPage();
  await p.setViewport(vista);
  p.on('pageerror', (e) => errores.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource|fonts\.g/.test(m.text())) errores.push('consola: ' + m.text()); });
  await p.evaluateOnNewDocument((t, u) => { try { localStorage.setItem('crm_token', t); localStorage.setItem('crm_usuario', u); localStorage.setItem('ct_usuario', u); } catch (e) {} }, token, nombre);
  return p;
}
const compu = { width: 1440, height: 900, deviceScaleFactor: 2 }, celu = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const p = await abrir('tok-equipo', 'Luis', compu);
const foto = (nombre, q = p) => q.screenshot({ path: path.join(salida, 'guia-' + nombre + '.png') });
const titulo = (re, q = p) => q.waitForFunction((r) => new RegExp(r).test((document.querySelector('#guia h2') || {}).textContent || ''), { timeout: 15000 }, re);
const texto = (s, q = p) => q.$eval(s, (x) => x.textContent.replace(/\s+/g, ' ').trim());
const boton = (a, q = p) => q.click(`#guia [data-a="${a}"]`);
const marcado = (s, q = p) => q.waitForFunction((x) => { const e = document.querySelector(x); return e && getComputedStyle(e).boxShadow.includes('255, 122, 0'); }, { timeout: 10000 }, s);
const escribir = async (t, q = p) => { await q.waitForSelector('#wa-txt'); await q.focus('#wa-txt'); await q.keyboard.type(t); await q.click('#wa-send'); };
// El chat del cliente ya está abierto (cambia un instante después que la franja).
const enChat = (nombre, q = p) => q.waitForFunction((x) => ((document.querySelector('#wa-head .ib-head-quien b') || {}).textContent || '').startsWith(x), { timeout: 10000 }, nombre);
const paso = async (nombre, fn) => { try { await fn(); n++; console.log('ok  ', nombre); } catch (e) { console.error('FALLA', nombre, '\n', e, errores); await foto('falla'); await navegador.close(); process.exit(1); } };

await paso('al abrir: cuántas cosas hay y Empezar', async () => {
  await p.goto(`${base}/panel-4c1f6a#/leads`, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#guia-btn', { timeout: 15000 });
  assert.equal(await p.$eval('#guia', (x) => x.hidden), true, 'arranca apagada');
  await p.click('#guia-btn');
  await titulo('Luis\\. Hay 6 cosas para hacer');
  await foto('1-empezar');
});
await paso('1: quien ya reservó, en su chat y con la caja marcada', async () => {
  await boton('empezar'); await titulo('^Contestale a Rosa Vidal$'); await marcado('#wa-form');
  assert.match(await texto('#guia p'), /Ya es cliente.*A qué hora nos buscan/);
  await foto('2-reservado');
});
await paso('al contestar avanza solo, pero no mientras se escribe otro mensaje', async () => {
  await escribir('Hola Rosa! Te buscan a las 7');
  await titulo('^Listo con Rosa Vidal$');
  await p.keyboard.type('Y lleva abrigo');
  await new Promise((r) => setTimeout(r, 7500));
  assert.match(await texto('#guia h2'), /Listo con Rosa/);
  await p.click('#wa-send');
  await titulo('^Pablo Núñez quiere reservar$');
});
await paso('2: quiere reservar, abre el resumen para Álvaro', async () => {
  await marcado('#wa-form'); await foto('3-reservar');
  await boton('pasar'); await p.waitForSelector('#wa-resumen:not([hidden])');
  await p.click('#wa-rs-no');
});
await paso('No puedo ahora: pedir el OK; Goat lo contesta y vuelve con la respuesta', async () => {
  await boton('nopuedo'); await p.waitForSelector('#guia-np[open]'); await foto('4-no-puedo');
  await p.click('#guia-np [data-k="ok"]'); await p.type('#guia-np [data-n="ok"] input', '10 % de descuento'); await p.click('#guia-np [data-ok="ok"]');
  await titulo('Le avisé a Goat y a Álvaro');
  await boton('siguiente'); await titulo('^Contestale a Diana Ruiz$');
  const g = await abrir('tok-admin', 'Goat', compu);
  await g.goto(`${base}/panel-4c1f6a#/leads`, { waitUntil: 'domcontentloaded' });
  await g.waitForSelector('#guia-ok:not([hidden])', { timeout: 15000 });
  assert.match(await texto('#guia-ok', g), /Luis pide tu OK para Pablo Núñez: 10 % de descuento/);
  assert.equal(await g.$eval('#guia', (x) => x.hidden), true, 'a Goat no se le prende sola');
  await foto('5-goat', g);
  await g.click('#guia-ok [data-v="si"]'); await g.waitForFunction(() => document.getElementById('guia-ok').hidden);
  await g.click('#guia-btn'); await titulo('cosas para hacer', g);
  await g.browserContext().close();
});
await paso('un paso nuevo más urgente no interrumpe el que está en curso', async () => {
  await p.evaluate(() => window.guia.refrescar());
  assert.match(await texto('#guia h2'), /Contestale a Diana Ruiz/);
  assert.match(await texto('#guia .g-pasos'), /2\. Quieren reservar · 1/);
});
await paso('3: los rojos, del más viejo al más nuevo; salir y volver', async () => {
  await marcado('#wa-form'); await foto('6-rojo');
  await p.evaluate(() => { location.hash = '#/leads'; });
  await p.waitForSelector('#guia [data-a="ir"]'); await boton('ir'); await marcado('#wa-form');
  await escribir('Hola Diana! Ya te lo averiguo'); await titulo('^Listo con Diana Ruiz$');
  await foto('7-listo-con');
  await boton('siguiente'); await titulo('^Pablo Núñez quiere reservar$');
  assert.match(await texto('#guia p'), /Goat dio el OK: 10 % de descuento/);
  await enChat('Pablo Núñez');
  await escribir('Genial Pablo! Me pasas los pasaportes?'); await titulo('^Listo con Pablo'); await boton('siguiente');
  await titulo('^Contestale a Carlos Soto$');
});
await paso('recargar la página sigue en el mismo paso', async () => {
  await p.reload({ waitUntil: 'domcontentloaded' }); await titulo('^Contestale a Carlos Soto$'); await marcado('#wa-form');
});
await paso('3: falta una tarifa, vuelve en 3 horas y queda en "Falta cotizar"', async () => {
  await boton('nopuedo'); await p.click('#guia-np [data-k="tarifa"]'); await p.type('#guia-np [data-n="tarifa"] input', 'hotel en Paracas'); await p.keyboard.press('Enter');
  await titulo('^Carlos Soto vuelve (a las|el)');
  await p.waitForSelector(`#wa-lista [data-jid="${jid('51911000904')}"] .wa-pend-tag`);
});
await paso('4: falta cotizar, marca Nuevo pedido', async () => {
  await boton('siguiente'); await titulo('^Cotizale a Elena Paz: vuelo a Arequipa$'); await marcado('#wa-nuevo-pedido'); await foto('8-cotizar');
  await boton('mandado'); await titulo('^Listo con Elena Paz$');
});
await paso('5: por contactar, con el mensaje escrito y sin mandar', async () => {
  await boton('siguiente'); await titulo('^Escribile a Marta León por primera vez$'); await marcado('#wa-form');
  await p.waitForFunction(() => /Marta/.test(document.getElementById('wa-txt').value));
  const antes = (await (await fetch(base + '/__banco/puente-enviados')).json()).length;
  await foto('9-contactar');
  await p.click('#wa-send'); await titulo('^Listo con Marta León$');
  assert.equal((await (await fetch(base + '/__banco/puente-enviados')).json()).length, antes + 1);
});
await paso('el final, y algo nuevo que entra', async () => {
  await boton('siguiente'); await titulo('^Listo, no te queda nada$');
  assert.match(await texto('#guia p'), /Carlos Soto vuelve sola/);
  await foto('10-fin');
  await sql(chat(907, 'Iván Roca', '51911000907', 'Hola, info?', 0));
  await p.evaluate(() => window.guia.refrescar()); await titulo('^Entró algo nuevo: contestale a Iván Roca$');
});
await paso('el botón Guía la oculta y el chat recupera su alto', async () => {
  await p.click('#guia-btn'); assert.equal(await p.$eval('#guia', (x) => x.hidden), true);
  await new Promise((r) => setTimeout(r, 200));
  const m = await p.evaluate(() => ({ abajo: Math.round(document.getElementById('wa-root').getBoundingClientRect().bottom), var: document.documentElement.style.getPropertyValue('--guia-h') }));
  assert.ok(m.var === '0px' && m.abajo > 850 && m.abajo <= 900, JSON.stringify(m));
});
await paso('celular: la franja, el chat y la caja entran en la pantalla', async () => {
  const c = await abrir('tok-equipo', 'Luis', celu);
  await c.goto(`${base}/panel-4c1f6a#/leads`, { waitUntil: 'domcontentloaded' });
  await c.waitForSelector('#guia-btn', { timeout: 15000 }); await c.click('#guia-btn');
  await titulo('Hay 1 cosa para hacer', c); await foto('c1-empezar', c);
  await boton('empezar', c); await titulo('Iván Roca', c); await marcado('#wa-form', c); await new Promise((r) => setTimeout(r, 500));
  const m = await c.evaluate(() => { const f = document.getElementById('wa-form').getBoundingClientRect(); return { abajo: f.bottom, alto: innerHeight, ancho: document.documentElement.scrollWidth, hilo: document.getElementById('wa-hilo').getBoundingClientRect().height }; });
  await foto('c2-rojo', c);
  assert.ok(m.abajo <= m.alto + 1 && m.ancho <= 390 && m.hilo > 90, JSON.stringify(m));
  await boton('nopuedo', c); await c.waitForSelector('#guia-np[open]'); await foto('c3-no-puedo', c);
});
await paso('4: un pedido a medias lleva al pedido y marca el botón que toca', async () => {
  await sql(`UPDATE waweb_chats SET espera_desde = NULL, necesita = NULL; ${chat(908, 'Sofía Mena', '51911000908', 'Dale', 5, 'quieto')}`);
  const h = { 'x-crm-token': 'tok-admin', 'x-crm-usuario': 'Goat', 'content-type': 'application/json' };
  const post = async (r, b) => (await fetch(`${base}/api/ct/${r}`, { method: 'POST', headers: h, body: JSON.stringify(b) })).json();
  const ped = await post('pedidos', { nombre: 'Sofía Mena', pasajeros: 2, destinos: [{ ciudad: 'Cusco', noches: 3 }], fecha_inicio: '2027-03-14', dias: 4, categoria_hotel: 'sin_hotel', lead_id: 908 });
  await post(`cotizaciones/${ped.cotizacion_id}/lineas`, { dia: 1, tipo: 'manual', descripcion: 'City tour privado', neto: '800' });
  await p.click('#guia-btn'); await titulo('cotización de Sofía Mena'); await boton('siguiente');
  await titulo('^Terminá la cotización de Sofía Mena$');
  await p.waitForFunction(() => document.getElementById('guia-foco').textContent.includes('#ct-'), { timeout: 15000 });
  await foto('11-pedido');
});
await paso('Álvaro no ve la guía', async () => {
  const a = await abrir('tok-cotizador', 'Álvaro', compu);
  await a.goto(`${base}/panel-4c1f6a#/cotizaciones`, { waitUntil: 'domcontentloaded' });
  await a.waitForSelector('#guia', { timeout: 15000 }).catch(() => {});
  assert.equal(await a.$('#guia-btn'), null); assert.equal(await a.$eval('#guia', (x) => x.hidden), true);
});
await navegador.close();
assert.deepEqual(errores, []);
console.log(`ok: ${n} pasos`);
process.exit(0);
