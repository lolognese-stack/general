// Prueba en navegador de la guía del setter (guia-4c1f6a.js, migración 109), contra el banco local.
// Uso: node crm/banco/navegar-guia.mjs <carpeta-de-capturas> [carpeta-del-panel]
// Un día entero con clientes inventados: contestar, cotizar, aprobar o pedir la aprobación, seguimientos y cierre.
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
async function abrir(token, nombre, vista, hora = 9) {
  const ctx = await navegador.createBrowserContext(), p = await ctx.newPage();
  await p.setViewport(vista);
  p.on('pageerror', (e) => errores.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource|fonts\.g/.test(m.text())) errores.push('consola: ' + m.text()); });
  // Hora de Lima fija, para que el modo cierre (desde las 16:30) no dependa de cuándo se corre la prueba.
  await p.evaluateOnNewDocument((h) => { Date.prototype.getUTCHours = () => h; Date.prototype.getUTCDay = () => 2; }, hora);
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
await paso('4: cotizar de a un botón, y una excepción se manda a aprobar', async () => {
  await sql(`UPDATE waweb_chats SET espera_desde = NULL, necesita = NULL; ${chat(908, 'Sofía Mena', '51911000908', 'Dale', 5, 'quieto')} ${chat(909, 'Bruno Lara', '51911000909', 'Dale', 5, 'quieto')}`);
  const h = { 'x-crm-token': 'tok-admin', 'x-crm-usuario': 'Goat', 'content-type': 'application/json' };
  const post = async (r, b) => { const x = await fetch(`${base}/api/ct/${r}`, { method: 'POST', headers: h, body: JSON.stringify(b) }); return { status: x.status, ...(await x.json()) }; };
  const nuevo = (nombre, lead_id, pasajeros) => post('pedidos', { nombre, pasajeros, destinos: [{ ciudad: 'Cusco', noches: 3 }], fecha_inicio: '2027-03-14', dias: 4, categoria_hotel: 'sin_hotel', lead_id });
  const a = await nuevo('Sofía Mena', 908, 2);
  await post(`cotizaciones/${a.cotizacion_id}/lineas`, { dia: 1, tipo: 'traslado', que: 'Traslado a Ollantaytambo' });   // sin precio
  await p.click('#guia-btn'); await titulo('otiza[lr].* Sofía Mena'); await boton('siguiente');
  await titulo('^Resolvé lo que falta: día 1$');
  await p.waitForFunction(() => /data-ed-falta/.test(document.getElementById('guia-foco').textContent), { timeout: 15000 });
  await foto('11-falta');
  // El setter le pone un precio a mano: pasa a ser una excepción y el servidor tampoco lo deja aprobar.
  await p.click('[data-ed-falta]'); await p.waitForSelector('#ct-dlg[open]'); await titulo('^Cotizale a Sofía Mena$');
  await p.waitForFunction(() => /#ct-dlg/.test(document.getElementById('guia-foco').textContent)); await foto('12-ventana');
  await p.focus('#ct-dlg [name="neto"]'); await p.keyboard.type('80'); await p.click('#ct-dlg .pie .prim');
  await titulo('^Pedí la aprobación para Sofía Mena$'); await marcado('#ct-pasar');
  assert.match(await texto('#guia p'), /precio puesto a mano/); assert.equal(await p.$('#ct-aprobar'), null); await foto('13-excepcion');
  const r = await fetch(`${base}/api/ct/cotizaciones/${a.cotizacion_id}/aprobar`, { method: 'POST', headers: { ...h, 'x-crm-token': 'tok-equipo' }, body: '{}' });
  assert.equal(r.status, 409); assert.match((await r.json()).error, /Pedir aprobación/);
  assert.equal((await post(`cotizaciones/${a.cotizacion_id}/revision`, { revisor: 'Álvaro' })).ok, true);
  await p.evaluate(() => window.guia.refrescar()); await titulo('^Listo con Sofía Mena$');
  // Aprobada por Goat: vuelve sola a la fila, para generar y mandar.
  const ok = await post(`cotizaciones/${a.cotizacion_id}/aprobar`, {}); assert.equal(ok.status, 200, ok.error);
  await p.evaluate(() => window.guia.refrescar()); await boton('siguiente'); await titulo('^Generá la propuesta de Sofía Mena$'); await marcado('#ct-prop-gen'); await foto('14-generar');
  await sql(`UPDATE ct_pedidos SET estado = 'perdida'`);
  // Sin excepciones, el setter aprueba solo, sin pasar por revisión.
  const b = await nuevo('Bruno Lara', 909, 2);
  await p.evaluate(() => window.guia.refrescar()); await titulo('^Listo con'); await boton('siguiente');
  await titulo('^(Aprobá la cotización de Bruno Lara|Resolvé)');
  const v = await (await fetch(`${base}/api/ct/cotizaciones/${b.cotizacion_id}`, { headers: h })).json();
  assert.deepEqual(v.excepciones, []);
  if (!v.pendientes.total && v.lineas.length) { await marcado('#ct-aprobar'); await foto('15-aprobar'); }
  await sql(`UPDATE ct_pedidos SET estado = 'perdida'`);
});
await paso('6: seguimientos en WhatsApp: el texto escrito, el audio, y los que dejaron de contestar', async () => {
  const D = 86400, dia = (d) => new Date(Date.now() - 5 * 3600e3 - d * D * 1000).toISOString().slice(0, 10);
  const seguido = (id, nombre, num, slug, dias, toques) => `${chat(id, nombre, num, 'Hola', 24 * 40, 'quieto')} UPDATE waweb_chats SET ultimo_ts = ${seg - 30 * D} WHERE lead_id = ${id};
    INSERT INTO propuestas (slug, numero, cliente) VALUES ('${slug}', 'LL-${id}', '${nombre}');
    INSERT INTO propuesta_seguimientos (slug, lead_id, dia0, estado, creado_en) VALUES ('${slug}', ${id}, '${dia(dias)}', 'activa', '${dia(dias)} 15:00:00');
    ${toques.map(([d, f]) => `INSERT INTO propuesta_toques (slug, dia, accion, por, fecha, creado_en) VALUES ('${slug}', ${d}, 'manual', 'Luis', '${dia(f)}', '${dia(f)} 15:00:00');`).join(' ')}`;
  await sql(`UPDATE waweb_chats SET archivado = 1; ${seguido(920, 'Lucía Ramos', '51911000920', 'lucia-abc123', 6, [[2, 4]])} ${seguido(921, 'Tomás Vera', '51911000921', 'tomas-abc123', 9, [[2, 7], [5, 4]])}
    ${chat(922, 'Nora Gil', '51911000922', 'Hola, info?', 50, 'quieto')} UPDATE waweb_chats SET ultimo_de_mi = 1, ultimo_ts = ${seg - 26 * H} WHERE lead_id = 922;
    INSERT INTO waweb_mensajes (jid, id, de_mi, ts, tipo, texto, enviado_por, actualizado_en) VALUES ('${jid('51911000922')}', 'n1', 1, ${seg - 26 * H}, 'texto', 'Qué fechas tienes?', 'Luis', ${ms});`);
  const q = await abrir('tok-equipo', 'Luis', compu);
  await q.goto(`${base}/panel-4c1f6a#/leads`, { waitUntil: 'domcontentloaded' }); await q.waitForSelector('#guia-btn', { timeout: 15000 }); await q.click('#guia-btn');
  await titulo('Hay 3 cosas', q); await boton('empezar', q);
  const hechos = new Set();
  for (let k = 0; k < 3; k++) {
    await q.waitForFunction(() => document.getElementById('guia').dataset.modo === 'paso' && /Lucía|Tomás|Nora/.test(document.querySelector('#guia h2').textContent));
    const t = await texto('#guia h2', q), n = /Lucía|Tomás|Nora/.exec(t)[0]; hechos.add(n);
    await enChat(n, q); await marcado('#wa-form', q);
    if (n === 'Lucía') {
      assert.match(t, /seguimiento del día 5/); await q.waitForFunction(() => /pasaporte/.test(document.getElementById('wa-txt').value)); await foto('16-seguimiento', q); await q.click('#wa-send');
    } else if (n === 'Tomás') {
      assert.match(t, /Grabale un audio/); assert.equal(await q.$eval('#wa-txt', (x) => x.value), ''); await foto('17-audio', q); await boton('tocado', q);
    } else {
      assert.match(t, /Escribile de nuevo/); await q.waitForFunction(() => /Hola Nora! .*fechas/.test(document.getElementById('wa-txt').value)); await foto('18-callado', q); await q.click('#wa-send');
    }
    await titulo('^Listo con ' + n, q); await boton('siguiente', q);
  }
  assert.equal(hechos.size, 3); await titulo('^Listo, no te queda nada$', q);
  // No salió ningún hueco sin completar.
  await q.focus('#wa-txt'); await q.keyboard.type('Hola [novedad real]'); const antes = (await (await fetch(base + '/__banco/puente-enviados')).json()).length;
  await q.click('#wa-send'); await new Promise((r) => setTimeout(r, 400));
  assert.equal((await (await fetch(base + '/__banco/puente-enviados')).json()).length, antes);
  await q.browserContext().close();
});
await paso('cierre: desde las 16:30 solo lo de hoy, los borradores, y "podés irte"', async () => {
  await sql(`UPDATE waweb_chats SET archivado = 1; ${chat(930, 'Rita Sol', '51911000930', 'Precio?', 1)} ${chat(931, 'Hugo Paz', '51911000931', 'Dale', 5, 'quieto')} ${chat(932, 'Vera Luz', '51911000932', 'Ok', 5, 'quieto')}
    INSERT INTO waweb_pendientes (jid, texto, creado_por, creado_en) VALUES ('${jid('51911000931')}', 'tren', 'Luis', ${ms});
    INSERT INTO leads (id, nombre, whatsapp, fuente, etapa, creado_en, actualizado_en) VALUES (933, 'Lead Tarde', '+51911000933', 'Formulario viaje', 'lead_nuevo', '${new Date(ms).toISOString()}', '2026-12-01');`);
  const q = await abrir('tok-equipo', 'Luis', compu, 17);
  await q.evaluateOnNewDocument((j) => { try { if (!localStorage.getItem('bor_ya')) { localStorage.setItem('bor_ya', '1'); localStorage.setItem('wa_borradores', JSON.stringify({ [j]: { t: 'Te cuento que', ts: Date.now() } })); } } catch (e) {} }, jid('51911000932'));
  await q.goto(`${base}/panel-4c1f6a#/leads`, { waitUntil: 'domcontentloaded' }); await q.waitForSelector('#guia-btn', { timeout: 15000 }); await q.click('#guia-btn');
  await titulo('^Hora de cerrar\\. Quedan 3 cosas para hoy$', q); await foto('19-cierre', q); await boton('empezar', q);
  await titulo('^Contestale a Rita Sol$', q); await enChat('Rita Sol', q); await escribir('Hola Rita! Te cuento mañana', q); await titulo('^Listo con Rita', q); await boton('siguiente', q);
  await titulo('^Mandá o borrá el mensaje de Vera Luz$', q); await enChat('Vera Luz', q); await marcado('#wa-form', q); await q.click('#wa-send'); await titulo('^Listo con Vera', q); await boton('siguiente', q);
  await titulo('^Cotizale a Hugo Paz: tren$', q); await boton('manana', q); await titulo('^Hugo Paz queda para mañana', q); await boton('siguiente', q);
  await titulo('^Listo, podés irte$', q); assert.match(await texto('#guia p', q), /Queda 1 cosa de «Por contactar»/); await foto('20-podes-irte', q);
  await q.browserContext().close();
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
