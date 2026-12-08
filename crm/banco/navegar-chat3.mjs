// Prueba en navegador de las fases 4 y 5 del chat: adjuntos, tareas desde un mensaje y avisos del sistema.
// Uso: node crm/banco/navegar-chat3.mjs <carpeta-de-capturas> <carpeta-del-panel>
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { writeFileSync, mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const salida = process.argv[2] || '.';
const raizPanel = process.argv[3] || '.';
const puerto = 8500 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${puerto}`;
const banco = spawn(process.execPath, [fileURLToPath(new URL('./servidor.mjs', import.meta.url)), String(puerto), raizPanel], { stdio: 'ignore' });
process.on('exit', () => banco.kill());
for (let i = 0; i < 80; i++) { try { await fetch(base + '/api/yo'); break; } catch { await new Promise((r) => setTimeout(r, 150)); } }
const sql = (texto) => fetch(base + '/__banco/sql', { method: 'POST', body: texto });
const reloj = () => fetch(base + '/api/app/probar', { method: 'POST', headers: { 'x-crm-token': 'tok-admin', 'content-type': 'application/json' }, body: JSON.stringify({ revisar: true, diario: true }) }).then((r) => r.json());

const tmp = mkdtempSync(path.join(os.tmpdir(), 'eq-adj-'));
const pdfChico = path.join(tmp, 'tarifas tren.pdf'), pdfGrande = path.join(tmp, 'catalogo.pdf');
writeFileSync(pdfChico, '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF');
writeFileSync(pdfGrande, Buffer.alloc(1200 * 1024, 37));
const foto1 = path.join(path.resolve(raizPanel), 'app-icono-512.png');

const require = createRequire(path.join(process.env.PUPPETEER_DIR || 'C:/Users/lala/repo/Guia Peru', 'x.js'));
const puppeteer = require('puppeteer-core');
const navegador = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const errores = [];
async function sesion(token, nombre, { ancho = 1280, alto = 860, movil = false } = {}) {
  const ctx = await navegador.createBrowserContext();
  const p = await ctx.newPage();
  await p.setViewport({ width: ancho, height: alto, isMobile: movil, hasTouch: movil, deviceScaleFactor: movil ? 2 : 1 });
  p.on('pageerror', (e) => errores.push(`${nombre}: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource|fonts\.g/.test(m.text())) errores.push(`${nombre} consola: ${m.text()}`); });
  p.on('dialog', (d) => { errores.push(`${nombre} abrió un cartel del navegador: ${d.message()}`); d.dismiss(); });
  await p.evaluateOnNewDocument((t, n) => { try { localStorage.setItem('crm_token', t); if (n) localStorage.setItem('crm_usuario', n); } catch (e) {} }, token, nombre);
  return p;
}
const ir = async (p, hash, espera) => { await p.goto(`${base}/panel-4c1f6a#/${hash}`, { waitUntil: 'domcontentloaded' }); await p.waitForSelector(espera, { timeout: 20000 }); };
const canal = async (p, nombre) => { await p.evaluate((n) => [...document.querySelectorAll('#eq-lista [data-canal]')].find((b) => b.querySelector('.eq-nom').textContent === n).click(), nombre); await p.waitForFunction((n) => document.querySelector('#eq-conv .eq-cab b')?.textContent === n, {}, nombre); };
const foto = (p, nombre) => p.screenshot({ path: path.join(salida, nombre + '.png') });
const tocar = (p, sel) => p.evaluate((s) => document.querySelector(s).click(), sel);
const texto = (p, sel) => p.$eval(sel, (n) => n.textContent.replace(/\s+/g, ' ').trim());
let n = 0;
const paso = async (nombre, fn) => { try { await fn(); n++; console.log('ok  ', nombre); } catch (e) { console.error('FALLA', nombre, '\n', e); await navegador.close(); banco.kill(); process.exit(1); } };

const lorenzo = await sesion('tok-admin', 'Lorenzo');
const alvaro = await sesion('tok-cotizador', 'Álvaro');
await ir(lorenzo, 'equipo', '#eq-lista [data-canal]'); await canal(lorenzo, 'general');
await ir(alvaro, 'equipo', '#eq-lista [data-canal]'); await canal(alvaro, 'general');

await paso('adjuntar una imagen y un PDF: se achican en el navegador, se ven antes de mandar y llegan al otro', async () => {
  const entrada = await lorenzo.$('form[data-donde="canal"] input[data-adj]');
  await entrada.uploadFile(foto1, pdfChico);
  await lorenzo.waitForFunction(() => document.querySelectorAll('.eq-por-mandar .eq-chip-adj').length === 2, { timeout: 15000 });
  assert.match(await texto(lorenzo, '.eq-por-mandar'), /app-icono-512\.(webp|jpg).*KB.*tarifas tren\.pdf/);
  await lorenzo.click('form[data-donde="canal"] textarea');
  await lorenzo.keyboard.type('Voucher y tarifas del tren');
  await pausa(150);
  await foto(lorenzo, '30-adjuntos-por-mandar');
  await lorenzo.keyboard.press('Enter');
  await lorenzo.waitForFunction(() => document.querySelectorAll('#eq-msjs .eq-m:not(.eq-pend) .eq-img img').length === 1);
  assert.equal(await lorenzo.$$eval('.eq-por-mandar', (x) => x.length), 0);
  for (const p of [lorenzo, alvaro]) {
    await p.waitForFunction(() => { const i = document.querySelector('#eq-msjs .eq-img img'); return i && i.complete && i.naturalWidth > 0; }, { timeout: 12000 });
    assert.match(await texto(p, '#eq-msjs .eq-adj'), /tarifas tren\.pdf.*KB/);
  }
  const kb = await alvaro.evaluate(async () => { const r = await fetch(document.querySelector('#eq-msjs .eq-img img').src); return (await r.blob()).size / 1024; });
  assert.ok(kb > 0 && kb <= 400, `la imagen guardada pesa ${kb.toFixed(0)} KB`);
  await pausa(200);
  await foto(alvaro, '31-mensaje-con-adjuntos');
});

await paso('un PDF de más de 1 MB no se adjunta y dice por qué', async () => {
  const entrada = await lorenzo.$('form[data-donde="canal"] input[data-adj]');
  await entrada.uploadFile(pdfGrande);
  await lorenzo.waitForFunction(() => /los PDF van hasta 1 MB/.test(document.querySelector('#toasts')?.textContent || ''), { timeout: 8000 });
  assert.equal(await lorenzo.$$eval('.eq-por-mandar .eq-chip-adj', (x) => x.length), 0);
});

await paso('Álvaro arma una tarea para Lorenzo desde el mensaje; a Lorenzo le aparece en "Me toca"', async () => {
  await tocar(alvaro, '#eq-msjs .eq-m [data-a="tarea"]');
  await alvaro.waitForSelector('dialog.eq-dlg[open] [data-c="titulo"]');
  assert.equal(await alvaro.$eval('dialog.eq-dlg [data-c="titulo"]', (i) => i.value), 'Voucher y tarifas del tren');
  await alvaro.$eval('dialog.eq-dlg [data-c="titulo"]', (i) => { i.value = 'Reservar el tren de los Roldán'; });
  await alvaro.evaluate(() => { const s = document.querySelector('dialog.eq-dlg [data-c="para"]'); s.value = [...s.options].find((o) => o.textContent === 'Lorenzo').value; document.querySelector('dialog.eq-dlg [data-c="vence"]').value = '2026-12-10'; });
  await foto(alvaro, '32-crear-tarea');
  await alvaro.click('dialog.eq-dlg [data-ok]');
  await alvaro.waitForSelector('#eq-msjs .eq-tarea');
  assert.match(await texto(alvaro, '#eq-msjs .eq-tarea'), /Tarea · Lorenzo · vence el 10 dic · Reservar el tren de los Roldán/);
  assert.equal(await alvaro.$$eval('#eq-msjs [data-a="tarea"]', (b) => b.length), 0, 'una tarea por mensaje');
  await lorenzo.waitForFunction(() => document.querySelector('.eq-metoca .eq-n')?.textContent === '1', { timeout: 10000 });
  await tocar(lorenzo, '.eq-metoca');
  await lorenzo.waitForSelector('.eq-mt [data-a="tarea-hecha"]');
  assert.match(await texto(lorenzo, '.eq-mt'), /Tus tareas · 1.*Reservar el tren de los Roldán.*vence el 10 dic.*la pidió Álvaro/);
  await foto(lorenzo, '33-me-toca-tarea');
  await tocar(lorenzo, '.eq-mt [data-a="tarea-hecha"]');
  await lorenzo.waitForFunction(() => /No hay nada esperándote/.test(document.querySelector('#eq-conv')?.textContent || ''));
  await alvaro.waitForFunction(() => /Tarea hecha/.test(document.querySelector('#eq-msjs .eq-tarea')?.textContent || ''), { timeout: 10000 });
});

await paso('avisos del sistema: lead caliente en #general, cobros en #administración, servicios en #operación', async () => {
  const hoy = new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
  await sql(`INSERT INTO leads (nombre, destinos, personas, ia_calificacion, creado_en, actualizado_en) VALUES ('Marta Quiroga', 'Cusco y Puno', 6, 'caliente', '', '');
    INSERT INTO ventas (id, origen, producto_slug, producto_nombre, fecha_inicio, total_centavos, sena_centavos, nombre, email, estado, adultos, menores, creado_en, actualizado_en)
      VALUES ('v-mendez', 'manual', 'cusco', 'Cusco clásico', '${hoy}', 240000, 120000, 'Grupo Méndez', 'g@x.test', 'pendiente_pago', 4, 0, '2026-11-01', '2026-11-01');
    INSERT INTO venta_servicios (venta_id, fecha, hora, descripcion, punto_recojo, guia, chofer, estado, del_pasajero, creado_en, actualizado_en) VALUES
      ('v-mendez', '${hoy}', '06:30', 'Traslado aeropuerto', 'Hotel Sol', 'Wilber', 'Edgar', 'pendiente', 0, '', ''), ('v-mendez', '${hoy}', '09:00', 'City tour Cusco', NULL, 'Rosa', NULL, 'pendiente', 0, '', '');`);
  const r = await reloj();
  assert.equal(r.chat.fallas, undefined, JSON.stringify(r.chat));
  await canal(lorenzo, 'general');
  await lorenzo.waitForSelector('#eq-msjs .eq-sis[data-tono="lead"]', { timeout: 10000 });
  assert.match(await texto(lorenzo, '#eq-msjs .eq-sis[data-tono="lead"]'), /Lead caliente.*Marta Quiroga.*6 pasajeros · Cusco y Puno.*Ver la conversación/);
  await pausa(200);
  await foto(lorenzo, '34-aviso-lead-caliente');
  await canal(lorenzo, 'administración');
  await lorenzo.waitForSelector('#eq-msjs .eq-sis[data-tono="cobro"]');
  const cobros = await lorenzo.$$eval('#eq-msjs .eq-sis[data-tono="cobro"]', (x) => x.at(-1).textContent.replace(/\s+/g, ' ').trim());   // el último: el banco ya publicó uno al arrancar
  assert.match(cobros, /Cobros? vencidos?.*\d cobros? vencidos? · .*Grupo Méndez · .*Abrir Operación/);
  await pausa(200);
  await foto(lorenzo, '35-aviso-cobro-vencido');
  // Álvaro no tiene ese canal ni se entera del cobro.
  assert.ok(!/administración/.test(await texto(alvaro, '#eq-lista')));
  const guia = await sesion('tok-operativo', 'Wilber', { ancho: 390, alto: 820, movil: true });
  await ir(guia, 'equipo', '#eq-lista [data-canal]');
  await guia.tap('#eq-lista [data-canal]');
  await guia.waitForSelector('#eq-msjs .eq-sis[data-tono="dia"]');
  const serv = await texto(guia, '#eq-msjs .eq-sis');
  assert.match(serv, /Servicios de hoy.*2 servicios.*06:30 Traslado aeropuerto · Grupo Méndez, 4 pax · Wilber y Edgar · Hotel Sol.*09:00 City tour Cusco/);
  assert.ok(!/US\$|S\/ |2\.400|1\.200|cobro/i.test(await guia.$eval('#view-equipo', (x) => x.textContent)), 'el guía no ve plata');
  assert.equal(await guia.$$eval('#eq-msjs [data-a="tarea"], #eq-msjs [data-a="clip"]', (b) => b.length), 0);
  await pausa(200);
  await foto(guia, '36-celular-servicios-del-dia');
});

await paso('en el celular: el clip mide 44 px y adjuntar desde el guía anda', async () => {
  const guia = await sesion('tok-operativo', 'Wilber', { ancho: 390, alto: 820, movil: true });
  await ir(guia, 'equipo', '#eq-lista [data-canal]');
  await guia.tap('#eq-lista [data-canal]');
  await guia.waitForSelector('form[data-donde="canal"] [data-a="clip"]');
  assert.ok(await guia.$eval('form[data-donde="canal"] [data-a="clip"]', (b) => b.offsetHeight >= 44 && b.offsetWidth >= 44));
  await (await guia.$('form[data-donde="canal"] input[data-adj]')).uploadFile(foto1);
  await guia.waitForSelector('.eq-por-mandar .eq-chip-adj', { timeout: 15000 });
  await guia.tap('form[data-donde="canal"] .eq-btn.p');
  await guia.waitForFunction(() => { const i = document.querySelector('#eq-msjs .eq-m:not(.eq-pend) .eq-img img'); return i && i.complete && i.naturalWidth > 0; }, { timeout: 12000 });
  assert.equal(await guia.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
});

await paso('sin errores de JavaScript ni carteles del navegador', async () => { assert.deepEqual(errores, []); });

await navegador.close(); banco.kill();
console.log(`navegador fases 4 y 5: ${n} pasos OK`);
process.exit(0);
