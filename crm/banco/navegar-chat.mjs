// Prueba en navegador de la sección Equipo contra el banco local (crm/banco/servidor.mjs ya corriendo).
// Uso: node crm/banco/navegar-chat.mjs <carpeta-de-capturas> [puerto] [carpeta-del-panel]
// Necesita puppeteer-core (se toma de PUPPETEER_DIR o de repo/Guia Peru) y el Chrome instalado.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';

const salida = process.argv[2] || '.';
// Con una carpeta de panel como tercer dato levanta su propio banco (base limpia en cada corrida).
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const propio = process.argv[4] ? 8700 + Math.floor(Math.random() * 90) : 0;
const puerto = propio || process.argv[3] || 8799;
const base = `http://127.0.0.1:${puerto}`;
let banco = null;
if (propio) {
  banco = spawn(process.execPath, [fileURLToPath(new URL('./servidor.mjs', import.meta.url)), String(propio), process.argv[4]], { stdio: 'ignore' });
  process.on('exit', () => banco.kill());
  for (let i = 0; i < 50; i++) { try { await fetch(base + '/api/yo'); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
}
const require = createRequire(path.join(process.env.PUPPETEER_DIR || 'C:/Users/lala/repo/Guia Peru', 'x.js'));
const puppeteer = require('puppeteer-core');
const navegador = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const errores = [];

async function sesion(token, nombre, { ancho = 1280, alto = 800, movil = false, oscuro = false } = {}) {
  const ctx = await navegador.createBrowserContext();
  const p = await ctx.newPage();
  await p.setViewport({ width: ancho, height: alto, isMobile: movil, hasTouch: movil, deviceScaleFactor: movil ? 2 : 1 });
  if (oscuro) await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
  p.on('pageerror', (e) => errores.push(`${nombre}: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource|fonts\.g/.test(m.text())) errores.push(`${nombre} consola: ${m.text()}`); });
  await p.evaluateOnNewDocument((t, n) => { try { localStorage.setItem('crm_token', t); if (n) localStorage.setItem('ct_usuario', n); } catch (e) {} }, token, nombre);   // el try es por los iframes aislados del panel
  return p;
}
const abrir = async (p, hash = 'equipo') => { await p.goto(`${base}/panel-4c1f6a#/${hash}`, { waitUntil: 'domcontentloaded' }); await p.waitForSelector('#eq-lista .eq-item, .eq-elegir', { timeout: 15000 }); };
const escribir = async (p, donde, texto) => { const s = `form[data-donde="${donde}"] textarea`; await p.waitForSelector(s); await p.click(s); await p.type(s, texto); };
const textos = (p, sel = '#eq-msjs .eq-t') => p.$$eval(sel, (ns) => ns.map((n) => n.textContent.trim()));
const foto = (p, nombre) => p.screenshot({ path: path.join(salida, nombre + '.png') });
const tocar = (p, sel) => p.evaluate((s) => document.querySelector(s).click(), sel);
let n = 0;
const paso = async (nombre, fn) => { try { await fn(); n++; console.log('ok  ', nombre); } catch (e) { console.error('FALLA', nombre, '\n', e); await navegador.close(); process.exit(1); } };

const lorenzo = await sesion('tok-admin', 'Lorenzo');
const alvaro = await sesion('tok-cotizador', 'Álvaro');

await paso('Lorenzo entra: ve los cuatro canales y la sección en el menú', async () => {
  await abrir(lorenzo);
  assert.deepEqual(await lorenzo.$$eval('#eq-lista [data-canal] .eq-nom', (ns) => ns.map((x) => x.textContent)), ['general', 'cotizaciones', 'operación', 'administración']);
  assert.equal(await lorenzo.$eval('#nav-equipo', (b) => b.hidden), false);
  assert.equal(await lorenzo.$eval('#view-title', (b) => b.textContent), 'Equipo');
  assert.match(await lorenzo.evaluate(() => location.hash), /^#\/equipo\/\d+$/, 'en la compu abre un canal solo');
});

await paso('Álvaro entra con su acceso: no ve #administración', async () => {
  await abrir(alvaro);
  assert.deepEqual(await alvaro.$$eval('#eq-lista [data-canal] .eq-nom', (ns) => ns.map((x) => x.textContent)), ['general', 'cotizaciones', 'operación']);
  assert.equal(await alvaro.evaluate(() => localStorage.getItem('crm_usuario')), 'Álvaro', 'el nombre viejo se migró al único');
});

await paso('Lorenzo escribe en #cotizaciones nombrando a Álvaro con el autocompletar', async () => {
  await lorenzo.evaluate(() => [...document.querySelectorAll('#eq-lista [data-canal]')].find((b) => b.textContent.includes('cotizaciones')).click());
  await lorenzo.waitForFunction(() => document.querySelector('#eq-conv .eq-cab b')?.textContent === 'cotizaciones');
  await escribir(lorenzo, 'canal', 'Mirá el pedido Roldán @al');
  await lorenzo.waitForSelector('#eq-auto-canal:not([hidden]) [data-sug]');
  await foto(lorenzo, '1-autocompletar');
  await lorenzo.keyboard.press('Enter');   // elige a Álvaro
  assert.equal(await lorenzo.$eval('form[data-donde="canal"] textarea', (t) => t.value), 'Mirá el pedido Roldán @Álvaro ');
  await lorenzo.keyboard.press('Enter');   // envía
  await lorenzo.waitForFunction(() => document.querySelectorAll('#eq-msjs .eq-m:not(.eq-pend) .eq-t').length === 1);
  assert.deepEqual(await textos(lorenzo), ['Mirá el pedido Roldán @Álvaro']);
  assert.equal(await lorenzo.$eval('form[data-donde="canal"] textarea', (t) => t.value), '');
});

await paso('a Álvaro le llega solo (sin recargar) con la mención contada en el canal y en el menú', async () => {
  await alvaro.waitForFunction(() => [...document.querySelectorAll('#eq-lista [data-canal]')].some((b) => b.textContent.includes('cotizaciones') && b.querySelector('.eq-n.mencion')), { timeout: 8000 });
  assert.equal(await alvaro.$eval('#nav-equipo-tally', (t) => t.textContent), '1');
  await foto(alvaro, '2-alvaro-con-mencion');
  await alvaro.evaluate(() => [...document.querySelectorAll('#eq-lista [data-canal]')].find((b) => b.textContent.includes('cotizaciones')).click());
  await alvaro.waitForSelector('#eq-msjs .eq-arroba.yo');
  // Leer el canal apaga el número del canal, pero la mención sigue en "Me toca" hasta que la conteste.
  await alvaro.waitForFunction(() => ![...document.querySelectorAll('#eq-lista [data-canal]')].some((b) => b.querySelector('.eq-n')), { timeout: 4000 });
  assert.equal(await alvaro.$eval('#nav-equipo-tally', (t) => t.textContent), '1');
  assert.equal(await alvaro.$eval('.eq-metoca .eq-n', (t) => t.textContent), '1');
});

await paso('Álvaro responde en el hilo; a Lorenzo le aparece "1 respuesta" y lo abre', async () => {
  await tocar(alvaro, '#eq-msjs .eq-m [data-hilo]');
  await alvaro.waitForSelector('#eq-hilo:not([hidden]) form[data-donde="hilo"] textarea');
  assert.match(await alvaro.evaluate(() => location.hash), /\/h\/\d+$/);
  await escribir(alvaro, 'hilo', 'Falta el hotel de la noche 5. Lo cargo y aviso.');
  await alvaro.keyboard.press('Enter');
  await alvaro.waitForFunction(() => document.querySelectorAll('#eq-hilo .eq-m:not(.eq-pend) .eq-t').length === 2);
  await alvaro.waitForFunction(() => document.querySelector('#nav-equipo-tally').textContent === '', { timeout: 8000 });   // contestó en el hilo: sale de "Me toca"
  await lorenzo.waitForSelector('#eq-msjs .eq-resp', { timeout: 8000 });
  assert.match(await lorenzo.$eval('#eq-msjs .eq-resp', (b) => b.textContent), /^1 respuesta/);
  assert.equal((await textos(lorenzo)).length, 1, 'la respuesta no ensucia el canal');
  await tocar(lorenzo, '#eq-msjs .eq-resp');
  await lorenzo.waitForFunction(() => document.querySelectorAll('#eq-hilo .eq-t').length === 2);
  await escribir(lorenzo, 'hilo', 'Dale. El cliente quiere respuesta hoy.');
  await lorenzo.keyboard.press('Enter');
  await alvaro.waitForFunction(() => document.querySelectorAll('#eq-hilo .eq-t').length === 3, { timeout: 8000 });
  await pausa(300);
  await foto(lorenzo, '3-compu-canal-e-hilo');
});

await paso('editar y borrar lo propio; el otro lo ve cambiar', async () => {
  await lorenzo.keyboard.press('Escape');   // cierra el hilo
  await lorenzo.waitForFunction(() => document.querySelector('#eq-hilo').hidden);
  await escribir(lorenzo, 'canal', 'El margen es 18');
  await lorenzo.keyboard.press('Enter');
  await lorenzo.waitForFunction(() => document.querySelectorAll('#eq-msjs .eq-m:not(.eq-pend) .eq-t').length === 2);
  await tocar(lorenzo, '#eq-msjs .eq-m:last-of-type [data-a="editar"]');
  await lorenzo.waitForSelector('[data-f="editar"] textarea');
  await lorenzo.type('[data-f="editar"] textarea', ' %');
  await lorenzo.keyboard.press('Enter');
  await lorenzo.waitForFunction(() => /18 %\s*\(editado\)/.test(document.querySelector('#eq-msjs').textContent));
  await alvaro.keyboard.press('Escape');
  await alvaro.waitForFunction(() => /18 %/.test(document.querySelector('#eq-msjs').textContent), { timeout: 8000 });
  assert.equal(await alvaro.$$eval('#eq-msjs [data-a="editar"]', (b) => b.length), 0, 'Álvaro no tiene Editar en mensajes de Lorenzo');
  await tocar(lorenzo, '#eq-msjs .eq-m:last-of-type [data-a="borrar"]');
  await lorenzo.waitForSelector('[data-a="borrar-si"]');
  await tocar(lorenzo, '[data-a="borrar-si"]');
  await lorenzo.waitForSelector('#eq-msjs .eq-borrado');
  await alvaro.waitForSelector('#eq-msjs .eq-borrado', { timeout: 8000 });
  assert.ok(!/18 %/.test(await alvaro.$eval('#eq-msjs', (x) => x.textContent)));
});

await paso('directo de Lorenzo a Álvaro: le queda sin leer y suma al menú', async () => {
  await lorenzo.evaluate(() => [...document.querySelectorAll('#eq-lista [data-directo]')].find((b) => b.textContent.includes('Álvaro')).click());
  await lorenzo.waitForFunction(() => /Mensaje directo/.test(document.querySelector('#eq-conv .eq-cab')?.textContent || ''));
  await escribir(lorenzo, 'canal', '¿Tenés 5 minutos?');
  await lorenzo.keyboard.down('Shift'); await lorenzo.keyboard.press('Enter'); await lorenzo.keyboard.up('Shift');   // Shift+Enter baja de línea, no envía
  await lorenzo.keyboard.type('Es por lo de Roldán.');
  await lorenzo.keyboard.press('Enter');
  await lorenzo.waitForFunction(() => document.querySelectorAll('#eq-msjs .eq-m:not(.eq-pend) .eq-t').length === 1);
  assert.deepEqual(await textos(lorenzo), ['¿Tenés 5 minutos?\nEs por lo de Roldán.']);
  await alvaro.waitForFunction(() => document.querySelector('#nav-equipo-tally').textContent === '1', { timeout: 8000 });
  await foto(alvaro, '4-alvaro-directo-sin-leer');
});

await paso('un guía: solo #operación, se le pide el nombre de su lista y no puede ser Lorenzo', async () => {
  const guia = await sesion('tok-operativo', 'Lorenzo', { ancho: 390, alto: 800, movil: true });
  await abrir(guia);
  await guia.waitForSelector('.eq-elegir [data-soy]');
  assert.deepEqual(await guia.$$eval('.eq-elegir [data-soy]', (b) => b.map((x) => x.textContent)), ['Edgar', 'Rosa', 'Wilber']);
  await foto(guia, '5-celular-quien-sos');
  await guia.evaluate(() => [...document.querySelectorAll('[data-soy]')].find((b) => b.textContent === 'Wilber').click());
  await guia.waitForSelector('#eq-lista [data-canal]');
  assert.deepEqual(await guia.$$eval('#eq-lista [data-canal] .eq-nom', (ns) => ns.map((x) => x.textContent)), ['operación']);
  assert.equal(await guia.evaluate(() => localStorage.getItem('op_usuario')), 'Wilber');
  assert.equal(await guia.$eval('#eq', (e) => e.dataset.nivel), 'lista', 'en el celular arranca en la lista');
  await foto(guia, '6-celular-lista');
  await guia.tap('#eq-lista [data-canal]');
  await guia.waitForSelector('form[data-donde="canal"] textarea');
  assert.equal(await guia.$eval('#eq', (e) => e.dataset.nivel), 'canal');
  await guia.type('form[data-donde="canal"] textarea', 'Listo el traslado de las 6:30');
  await guia.tap('form[data-donde="canal"] .eq-btn.p');
  await guia.waitForFunction(() => document.querySelectorAll('#eq-msjs .eq-m:not(.eq-pend) .eq-t').length === 1);
  await pausa(200);
  await foto(guia, '7-celular-canal');
  // tamaños para el dedo
  const chicos = await guia.$$eval('#eq-conv button', (bs) => bs.filter((b) => b.offsetParent && (b.offsetHeight < 44) && !b.closest('.eq-acc')).map((b) => `${b.className}:${b.offsetHeight}`));
  assert.deepEqual(chicos, [], 'botones de menos de 44 px en el celular');
  assert.equal(await guia.$eval('form[data-donde="canal"] textarea', (t) => getComputedStyle(t).fontSize), '16px');
  assert.equal(await guia.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'sin scroll de costado');
  await guia.goBack();
  await guia.waitForFunction(() => document.querySelector('#eq')?.dataset.nivel === 'lista');
});

await paso('modo oscuro y cotizador en celular con el hilo abierto', async () => {
  const cel = await sesion('tok-cotizador', 'Álvaro', { ancho: 390, alto: 800, movil: true, oscuro: true });
  await abrir(cel);
  await cel.evaluate(() => [...document.querySelectorAll('#eq-lista [data-canal]')].find((b) => b.textContent.includes('cotizaciones')).click());
  await cel.waitForSelector('#eq-msjs .eq-resp');
  await pausa(200);
  await foto(cel, '8-celular-oscuro-canal');
  await tocar(cel, '#eq-msjs .eq-resp');
  await cel.waitForFunction(() => document.querySelectorAll('#eq-hilo .eq-t').length === 3);
  assert.equal(await cel.$eval('#eq', (e) => e.dataset.nivel), 'hilo');
  await pausa(300);
  await foto(cel, '9-celular-oscuro-hilo');
});

await paso('como app del celular (?app=1): el menú va abajo y no tapa el campo de escribir', async () => {
  const app = await sesion('tok-operativo', 'Wilber', { ancho: 390, alto: 800, movil: true });
  await app.goto(`${base}/panel-4c1f6a?app=1#/equipo`, { waitUntil: 'domcontentloaded' });
  await app.waitForSelector('#eq-lista [data-canal]');
  assert.deepEqual(await app.$$eval('.nav button[data-seccion]', (bs) => bs.filter((b) => !b.hidden && b.offsetParent).map((b) => b.dataset.seccion)), ['op', 'equipo']);
  await app.tap('#eq-lista [data-canal]');
  await app.waitForSelector('form[data-donde="canal"] textarea');
  await pausa(300);
  const m = await app.evaluate(() => ({ campo: document.querySelector('form[data-donde="canal"]').getBoundingClientRect().bottom, menu: document.querySelector('.rail').getBoundingClientRect().top, alto: innerHeight }));
  assert.ok(m.campo <= m.menu + 1, `el campo de escribir (${m.campo}) queda arriba del menú (${m.menu})`);
  await app.tap('#eq-msjs .eq-m .eq-mas');
  await app.waitForSelector('#eq-msjs .eq-acc[data-abierto="1"] [data-a="editar"]');
  await foto(app, '11-app-celular-acciones');
});

await paso('Personas: el equipo suma a alguien; Álvaro no tiene el botón', async () => {
  assert.equal(await alvaro.$$eval('[data-a="personas"]', (b) => b.length), 0);
  await tocar(lorenzo, '[data-a="personas"]');
  await lorenzo.waitForSelector('dialog.eq-dlg[open] form');
  await lorenzo.type('dialog.eq-dlg form [name="nombre"]', 'José');
  await lorenzo.select('dialog.eq-dlg form [name="grupo"]', 'cotizador');
  await lorenzo.click('dialog.eq-dlg form .eq-btn.p');
  await lorenzo.waitForFunction(() => [...document.querySelectorAll('dialog.eq-dlg [data-p] input')].some((i) => i.value === 'José'));
  await foto(lorenzo, '10-personas');
  await tocar(lorenzo, 'dialog.eq-dlg [data-x]');
  await lorenzo.waitForFunction(() => [...document.querySelectorAll('#eq-lista [data-directo]')].some((b) => b.textContent.includes('José')));
});

await paso('sin errores de JavaScript en ninguna sesión', async () => { assert.deepEqual(errores, []); });

await navegador.close();
console.log(`navegador: ${n} pasos OK`);
process.exit(0);
