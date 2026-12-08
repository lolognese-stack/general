// Prueba en navegador de la fase 2 del chat: pedir aprobación desde el pedido, resolverla desde la tarjeta,
// "Me toca" y la conversación dentro de las fichas. Levanta su propio banco (base limpia).
// Uso: node crm/banco/navegar-chat2.mjs <carpeta-de-capturas> <carpeta-del-panel>
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const salida = process.argv[2] || '.';
const puerto = 8600 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${puerto}`;
const banco = spawn(process.execPath, [fileURLToPath(new URL('./servidor.mjs', import.meta.url)), String(puerto), process.argv[3] || '.'], { stdio: 'ignore' });
process.on('exit', () => banco.kill());
for (let i = 0; i < 80; i++) { try { await fetch(base + '/api/yo'); break; } catch { await new Promise((r) => setTimeout(r, 150)); } }

const require = createRequire(path.join(process.env.PUPPETEER_DIR || 'C:/Users/lala/repo/Guia Peru', 'x.js'));
const puppeteer = require('puppeteer-core');
const navegador = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const errores = [];
async function sesion(token, nombre, { ancho = 1280, alto = 860, movil = false, oscuro = false } = {}) {
  const ctx = await navegador.createBrowserContext();
  const p = await ctx.newPage();
  await p.setViewport({ width: ancho, height: alto, isMobile: movil, hasTouch: movil, deviceScaleFactor: movil ? 2 : 1 });
  if (oscuro) await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
  p.on('pageerror', (e) => errores.push(`${nombre}: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource|fonts\.g/.test(m.text())) errores.push(`${nombre} consola: ${m.text()}`); });
  p.on('dialog', (d) => { errores.push(`${nombre} abrió un cartel del navegador: ${d.message()}`); d.dismiss(); });
  await p.evaluateOnNewDocument((t, n) => { try { localStorage.setItem('crm_token', t); if (n) localStorage.setItem('crm_usuario', n); } catch (e) {} }, token, nombre);
  return p;
}
const ir = async (p, hash, espera) => { await p.goto(`${base}/panel-4c1f6a#/${hash}`, { waitUntil: 'domcontentloaded' }); await p.waitForSelector(espera, { timeout: 20000 }); };
const foto = (p, nombre) => p.screenshot({ path: path.join(salida, nombre + '.png') });
const tocar = (p, sel) => p.evaluate((s) => document.querySelector(s).click(), sel);
const texto = (p, sel) => p.$eval(sel, (n) => n.textContent.replace(/\s+/g, ' ').trim());
let n = 0;
const paso = async (nombre, fn) => { try { await fn(); n++; console.log('ok  ', nombre); } catch (e) { console.error('FALLA', nombre, '\n', e); await navegador.close(); banco.kill(); process.exit(1); } };

const lorenzo = await sesion('tok-admin', 'Lorenzo');
const alvaro = await sesion('tok-cotizador', 'Álvaro');

await paso('en el pedido, el botón ahora es "Pedir aprobación" y abre el diálogo con a quién', async () => {
  await ir(lorenzo, 'cotizaciones/pedido/1', '#ct-pasar');
  assert.equal(await texto(lorenzo, '#ct-pasar'), 'Pedir aprobación');
  await lorenzo.click('#ct-pasar');
  await lorenzo.waitForSelector('dialog.eq-dlg[open] [data-c="a"]');
  assert.deepEqual(await lorenzo.$$eval('dialog.eq-dlg [data-c="a"] option', (o) => o.map((x) => x.textContent)), ['Álvaro · cotizador', 'Ana']);
  await lorenzo.type('dialog.eq-dlg [data-c="nota"]', 'Mirá el margen, el cliente pide respuesta hoy');
  await foto(lorenzo, '20-pedir-aprobacion');
  await lorenzo.click('dialog.eq-dlg [data-ok]');
  await lorenzo.waitForFunction(() => !document.querySelector('dialog.eq-dlg') && /Volver a pedir aprobación/.test(document.querySelector('#ct-cot')?.textContent || ''), { timeout: 8000 });
});

await paso('a Álvaro le aparece en "Me toca" con la tarjeta y "Aprobar" como único botón principal', async () => {
  await ir(alvaro, 'equipo/metoca', '.eq-mt .eq-apr');
  assert.equal(await alvaro.$eval('#nav-equipo-tally', (t) => t.textContent), '1');
  const t = await texto(alvaro, '.eq-mt .eq-apr');
  assert.match(t, /para Álvaro.*Pendiente.*Familia Roldán · Cusco.*14 mar – 17 mar.*Pasajeros\s*4.*Versión\s*v1.*Por persona\s*US\$ .*Nota de Lorenzo:Mirá el margen/);
  assert.equal(await alvaro.$$eval('.eq-mt .eq-apr .eq-btn.p', (b) => b.map((x) => x.textContent)).then((x) => x.join()), 'Aprobar');
  assert.equal(await alvaro.$$eval('.eq-mt [data-ap="wa"]', (b) => b.length), 0);
  await foto(alvaro, '21-me-toca');
});

await paso('aprueba desde la tarjeta: pide confirmar, queda cerrada con quién y cuándo, y "Me toca" se vacía', async () => {
  await tocar(alvaro, '.eq-mt [data-ap="aprobar"]');
  await alvaro.waitForSelector('.eq-mt [data-ap="si"]');
  assert.match(await texto(alvaro, '.eq-mt .eq-apr-preg'), /¿Aprobar la versión 1 por US\$ /);
  await tocar(alvaro, '.eq-mt [data-ap="si"]');
  await alvaro.waitForFunction(() => /No hay nada esperándote/.test(document.querySelector('#eq-conv')?.textContent || ''), { timeout: 8000 });
  assert.equal(await alvaro.$eval('#nav-equipo-tally', (t) => t.textContent), '');
  await ir(alvaro, 'equipo', '#eq-lista [data-canal]');
  await alvaro.evaluate(() => [...document.querySelectorAll('#eq-lista [data-canal]')].find((b) => b.textContent.includes('cotizaciones')).click());
  await alvaro.waitForSelector('#eq-msjs .eq-apr');
  assert.match(await texto(alvaro, '#eq-msjs .eq-apr'), /Aprobada.*Álvaro · hoy \d\d:\d\d.*Abrir pedido/);
  assert.equal(await alvaro.$$eval('#eq-msjs .eq-apr [data-ap]', (b) => b.length), 0, 'la tarjeta cerrada no tiene botones');
  assert.match(await texto(alvaro, '#eq-msjs .eq-obj'), /Pedido.*Familia Roldán.*Aprobada/);
  await foto(alvaro, '22-canal-con-tarjetas');
});

await paso('el pedido de Lorenzo se entera solo y muestra la misma conversación en su pestaña', async () => {
  // Sin recargar: el pedido que Lorenzo dejó abierto pasa solo a "Aprobada".
  await lorenzo.waitForFunction(() => /Aprobada/.test(document.querySelector('.pd-precio .pd-tag')?.textContent || ''), { timeout: 35000 });   // se entera con el sondeo de fondo (cada 20 s fuera de la sección Equipo)
  assert.equal(await lorenzo.$$eval('#ct-aprobar', (b) => b.length), 0);
  await tocar(lorenzo, '[data-vista-cot="conversacion"]');
  await lorenzo.waitForSelector('#ct-conv .eq-apr');
  assert.match(await texto(lorenzo, '#ct-conv .eq-apr'), /Aprobada/);
  assert.match(await texto(lorenzo, '#ct-conv .eq-w-links'), /Viaje: Marta Roldán.*Abrir en Equipo/);
  await lorenzo.click('#ct-conv [data-w-esc] textarea');
  await lorenzo.keyboard.type('Gracias. Armo la propuesta ahora.');
  await lorenzo.keyboard.press('Enter');
  await lorenzo.waitForFunction(() => /Armo la propuesta ahora/.test(document.querySelector('#ct-conv .eq-msjs')?.textContent || ''));
  assert.equal(await lorenzo.$eval('#ct-conv [data-w-esc] textarea', (t) => t.value), '');
  assert.equal(await lorenzo.$eval('#ct-conv [data-w="enviar"]', (b) => getComputedStyle(b).backgroundColor), await lorenzo.$eval('#ct-conv', (x) => { const d = document.createElement('i'); d.style.color = 'var(--brand)'; x.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; }), 'Enviar es el botón principal también dentro de Cotizaciones');
  await pausa(200);
  await foto(lorenzo, '23-pedido-conversacion');
  // A Álvaro le llega como respuesta del hilo del pedido.
  await alvaro.waitForFunction(() => /2 respuestas/.test(document.querySelector('#eq-msjs')?.textContent || ''), { timeout: 12000 });
});

await paso('con algo en "Te falta" la tarjeta lo lista y no deja aprobar; pedir cambios exige el motivo', async () => {
  await ir(lorenzo, 'cotizaciones/pedido/2', '#ct-pasar');
  await lorenzo.click('#ct-pasar');
  await lorenzo.waitForSelector('dialog.eq-dlg[open] [data-ok]');
  assert.match(await texto(lorenzo, 'dialog.eq-dlg'), /Le van a aparecer 1 cosa en "Te falta"/);
  await lorenzo.click('dialog.eq-dlg [data-c="urgente"]');
  await lorenzo.click('dialog.eq-dlg [data-ok]');
  await lorenzo.waitForFunction(() => !document.querySelector('dialog.eq-dlg'));
  const cel = await sesion('tok-cotizador', 'Álvaro', { ancho: 390, alto: 820, movil: true });
  await ir(cel, 'equipo/metoca', '.eq-mt .eq-apr');
  assert.match(await texto(cel, '.eq-mt .eq-apr'), /Urgente.*Te falta:.*Traslado a Ollantaytambo/);
  assert.equal(await cel.$eval('.eq-mt [data-ap="aprobar"]', (b) => b.disabled), true);
  await pausa(200);
  await foto(cel, '24-celular-tarjeta-te-falta');
  await cel.tap('.eq-mt [data-ap="cambios"]');
  await cel.waitForSelector('.eq-mt .eq-apr textarea');
  await cel.tap('.eq-mt [data-ap="enviar"]');
  await pausa(300);
  assert.equal(await cel.$$eval('.eq-mt .eq-apr', (x) => x.length), 1, 'sin motivo no se envía');
  await cel.type('.eq-mt .eq-apr textarea', 'Falta el precio del traslado');
  await cel.tap('.eq-mt [data-ap="enviar"]');
  await cel.waitForFunction(() => /No hay nada esperándote/.test(document.querySelector('#eq-conv')?.textContent || ''), { timeout: 8000 });
  const chicos = await cel.$$eval('#eq-conv button, #eq-conv a.eq-btn', (bs) => bs.filter((b) => b.offsetParent && b.offsetHeight < 44).map((b) => `${b.textContent.trim()}:${b.offsetHeight}`));
  assert.deepEqual(chicos, []);
});

await paso('Lorenzo ve la tarjeta cerrada con el motivo y tiene "Copiar para WhatsApp" solo mientras está pendiente', async () => {
  await ir(lorenzo, 'equipo', '#eq-lista [data-canal]');
  await lorenzo.evaluate(() => [...document.querySelectorAll('#eq-lista [data-canal]')].find((b) => b.textContent.includes('cotizaciones')).click());
  await lorenzo.waitForFunction(() => document.querySelectorAll('#eq-msjs .eq-apr').length === 2);
  const ultima = await lorenzo.$$eval('#eq-msjs .eq-apr', (x) => x.at(-1).textContent.replace(/\s+/g, ' '));
  assert.match(ultima, /Pidió cambios.*Álvaro pidió:Falta el precio del traslado/);
  assert.equal(await lorenzo.$$eval('#eq-msjs [data-ap="wa"]', (b) => b.length), 0);
});

await paso('un guía: en el viaje tiene la pestaña Conversación, sin montos, y no ve la del pedido', async () => {
  const guia = await sesion('tok-operativo', 'Wilber', { ancho: 390, alto: 820, movil: true });
  await ir(guia, 'op/venta/v-roldan/equipo', '#op-sub .eq-w');
  await guia.waitForFunction(() => /Todavía nadie escribió sobre este viaje/.test(document.querySelector('#op-sub')?.textContent || ''));
  assert.equal(await guia.$$eval('#op-sub .eq-w-links a', (a) => a.length), 0, 'no se le ofrecen el pedido ni el lead');
  await guia.type('#op-sub [data-w-esc] textarea', 'Recojo a la familia 6:30 en el aeropuerto');
  await guia.tap('#op-sub [data-w="enviar"]');
  await guia.waitForFunction(() => /Recojo a la familia/.test(document.querySelector('#op-sub .eq-msjs')?.textContent || ''));
  assert.ok(!/US\$|5\.480|2\.740/.test(await guia.$eval('#op-body', (x) => x.textContent)));
  await pausa(200);
  await foto(guia, '25-celular-viaje-conversacion');
  const r = await guia.evaluate(async () => (await fetch('/api/chat/objeto?tipo=pedido&id=1', { headers: { 'x-crm-token': localStorage.getItem('crm_token'), 'x-crm-usuario': encodeURIComponent('Wilber') } })).status);
  assert.equal(r, 403);
});

await paso('la ficha del lead muestra su conversación (montada como en el panel)', async () => {
  await lorenzo.evaluate(() => { const d = document.createElement('div'); d.id = 'prueba-lead'; d.style.cssText = 'position:fixed;right:16px;top:70px;width:400px;z-index:99;background:var(--surface)'; document.body.appendChild(d); window.equipo.montar(d, 'lead', 1); });
  await lorenzo.waitForFunction(() => /Todavía nadie escribió sobre este lead/.test(document.querySelector('#prueba-lead')?.textContent || ''));
  assert.match(await texto(lorenzo, '#prueba-lead .eq-w-links'), /Pedido: Familia Roldán.*Viaje: Marta Roldán/);
  await foto(lorenzo, '26-lead-conversacion');
});

await paso('sin errores de JavaScript ni carteles del navegador', async () => { assert.deepEqual(errores, []); });

await navegador.close(); banco.kill();
console.log(`navegador fase 2: ${n} pasos OK`);
process.exit(0);
