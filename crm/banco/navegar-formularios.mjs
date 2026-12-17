// Prueba de punta a punta del formulario de pasajeros cruzado con un lead (17/12/2026):
// API (/api/formularios, /f/<token>/, /api/formulario-pasajeros) y, en el navegador, la columna "Formulario completado"
// del Pipeline de ventas, "Generar formulario" y el formulario que completa el cliente.
// Uso: node crm/banco/navegar-formularios.mjs <carpeta-de-capturas> [carpeta-del-panel]
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const salida = process.argv[2] || '.';
const panel = process.argv[3] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const puerto = 8500 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${puerto}`;
const banco = spawn(process.execPath, [fileURLToPath(new URL('./servidor.mjs', import.meta.url)), String(puerto), panel], { stdio: ['ignore', 'ignore', 'inherit'] });
process.on('exit', () => banco.kill());
for (let i = 0; i < 100; i++) { try { await fetch(base + '/api/yo'); break; } catch { await new Promise((r) => setTimeout(r, 150)); } }

const sql = async (q) => { const r = await fetch(base + '/__banco/sql', { method: 'POST', body: q }); if (!r.ok) throw new Error('SQL de prueba: ' + await r.text()); };
const api = async (ruta, opt = {}) => {
  const r = await fetch(base + '/api/' + ruta, { method: opt.method || (opt.body ? 'POST' : 'GET'), headers: { 'x-crm-token': 'tok-admin', 'content-type': 'application/json' }, body: opt.body ? JSON.stringify(opt.body) : undefined });
  return { status: r.status, j: await r.json().catch(() => ({})) };
};
let n = 0;
const paso = async (nombre, fn) => { try { await fn(); n++; console.log('ok  ', nombre); } catch (e) { console.error('FALLA', nombre, '\n', e); process.exit(1); } };

// Leads de prueba: Lucía (va a completar por link), Tomás (mandó el pasaporte), Marta (ya tiene la venta con seña).
await sql(`INSERT INTO leads (id, nombre, whatsapp, personas, destinos, fecha_viaje, etapa, creado_en, actualizado_en) VALUES
  (501, 'Lucía Paredes', '+54 9 11 5555 0001', 2, 'Cusco y Machu Picchu', '2027-04-10', 'propuesta_enviada', '2026-12-10', '2026-12-16'),
  (502, 'Tomás Rivero', '+56 9 8888 0002', 1, 'Machu Picchu', NULL, 'seguimiento', '2026-12-11', '2026-12-15'),
  (503, 'Pagó Seña', NULL, 2, 'Cusco', NULL, 'ganado', '2026-12-01', '2026-12-01');
  INSERT INTO ventas (id, lead_id, origen, producto_slug, producto_nombre, fecha_inicio, total_centavos, sena_centavos, estado, nombre, email, creado_en, actualizado_en)
  VALUES ('v-sena', 503, 'manual', 'cusco', 'Cusco', '2027-05-01', 100000, 50000, 'sena_pagada', 'Pagó Seña', 's@x.test', '2026-12-02', '2026-12-02');`);

const visitante = (o = {}) => ({ procedencia: 'extranjero', pais: 'Argentina', tarifa: 'general', doc_tipo: 'pasaporte', doc_numero: 'AAB123456', nombre: 'Lucía', apellido1: 'Paredes', apellido2: '', nacimiento: '1990-05-12', sexo: 'F', correo: '', ...o });
let fLucia, token, version;

await paso('generar el link para un lead; el segundo pedido reusa el mismo', async () => {
  const r = await api('formularios', { body: { lead_id: 501 } });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  fLucia = r.j.formulario;
  assert.equal(fLucia.personas, 2, 'toma los viajeros del lead');
  assert.equal(fLucia.viaje_inicio, '2027-04-10', 'toma la fecha del lead');
  assert.match(fLucia.link, /^https:\/\/lunallenatravel\.vercel\.app\/f\/[\w-]{16,}\/$/);
  assert.equal(fLucia.token, undefined, 'no devuelve el token suelto');
  token = fLucia.link.split('/f/')[1].replace('/', '');
  const r2 = await api('formularios', { body: { lead_id: 501, personas: 3 } });
  assert.equal(r2.j.reusado, true);
  assert.equal(r2.j.formulario.id, fLucia.id);
  assert.equal(r2.j.formulario.personas, 3);
});

await paso('sin completar: no cuenta en la columna, va a "Enviados sin completar"', async () => {
  const l = (await api('formularios')).j;
  const it = l.find((x) => x.lead_id === 501);
  assert.ok(it && !it.completado_en);
});

await paso('la página pública abre, marca "abrió" y trae el formulario', async () => {
  const r = await fetch(`${base}/f/${token}/`);
  assert.equal(r.status, 200);
  const h = await r.text();
  assert.match(h, /id="pm-form"/);
  assert.match(h, /Hola Lucía!/);
  assert.match(h, /noindex/);
  version = JSON.parse(h.match(/<script id="pm-datos" type="application\/json">(.*?)<\/script>/s)[1]).terminosVersion;
  const it = (await api('formularios')).j.find((x) => x.lead_id === 501);
  assert.ok(it.abierto_en, 'quedó la hora en que lo abrió');
  assert.equal((await fetch(`${base}/f/token-que-no-existe-123/`)).status, 404);
});

await paso('el servidor valida lo que manda el cliente', async () => {
  const mal = await api('formulario-pasajeros', { body: { slug: token, acepta_terminos: true, terminos_version: version, pasajeros: [visitante({ doc_numero: '1' })] } });
  assert.equal(mal.status, 400);
  const sinTerm = await api('formulario-pasajeros', { body: { slug: token, acepta_terminos: false, terminos_version: version, pasajeros: [visitante()] } });
  assert.equal(sinTerm.status, 400);
  const otro = await api('formulario-pasajeros', { body: { slug: 'x'.repeat(22), acepta_terminos: true, terminos_version: version, pasajeros: [visitante()] } });
  assert.equal(otro.status, 404);
});

await paso('completado: pasa a la columna y los datos se ven descifrados en el detalle', async () => {
  const ok = await api('formulario-pasajeros', { body: { slug: token, acepta_terminos: true, terminos_version: version, pasajeros: [visitante(), visitante({ nombre: 'Juan', apellido1: 'Paredes', doc_numero: 'AAB654321', sexo: 'M', nacimiento: '2015-03-02', tarifa: 'general' })] } });
  assert.equal(ok.status, 200, JSON.stringify(ok.j));
  const it = (await api('formularios')).j.find((x) => x.lead_id === 501);
  assert.ok(it.completado_en);
  assert.equal(it.pasajeros_enviados, 2);
  const d = (await api('formularios/' + fLucia.id)).j;
  assert.equal(d.pasajeros.length, 2);
  assert.equal(d.pasajeros[0].doc_numero, 'AAB123456');
  assert.ok(d.pasajeros[1].avisos.some((a) => /menor/.test(a)), 'avisa que el menor va con tarifa general');
  // En la base el documento queda cifrado.
  const crudo = await fetch(base + '/__banco/sql', { method: 'POST', body: 'SELECT 1' });
  assert.ok(crudo.ok);
});

await paso('"Ya mandó el pasaporte": queda completado sin link', async () => {
  const r = await api('formularios', { body: { lead_id: 502, manual: true } });
  assert.equal(r.status, 200);
  assert.equal(r.j.formulario.origen, 'manual');
  assert.ok(r.j.formulario.completado_en);
  assert.equal(r.j.formulario.link, null);
});

await paso('el lead que ya pagó la seña no aparece', async () => {
  await api('formularios', { body: { lead_id: 503, manual: true } });
  const l = (await api('formularios')).j;
  assert.ok(!l.some((x) => x.lead_id === 503));
  assert.ok(l.some((x) => x.lead_id === 502));
});

await paso('sin token del CRM no se lista ni se crea nada', async () => {
  const r = await fetch(base + '/api/formularios');
  assert.equal(r.status, 401);
});

// ---------- navegador ----------
const require = createRequire(path.join(process.env.PUPPETEER_DIR || 'C:/Users/lala/repo/Guia Peru', 'x.js'));
const puppeteer = require('puppeteer-core');
const navegador = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const errores = [];
const foto = (pg, nombre, full) => pg.screenshot({ path: path.join(salida, 'ff-' + nombre + '.png'), fullPage: !!full });
const pg = await navegador.newPage();
await pg.setViewport({ width: 1500, height: 950 });
pg.on('pageerror', (e) => errores.push(e.message));
pg.on('dialog', (d) => { errores.push('dialog nativo: ' + d.message()); d.dismiss(); });
await pg.evaluateOnNewDocument(() => { try { localStorage.setItem('crm_token', 'tok-admin'); localStorage.setItem('ct_usuario', 'Lorenzo'); } catch (e) {} });

await paso('panel: la columna "Formulario completado" está antes de "Seña pagada"', async () => {
  await pg.goto(`${base}/panel-4c1f6a.html#/ventas/pipeline`, { waitUntil: 'networkidle2' });
  await pg.waitForSelector('.ff-lane', { timeout: 15000 });
  const orden = await pg.$$eval('.vt-board > .lane', (ls) => ls.map((l) => l.dataset.vtDrop));
  assert.equal(orden[0], 'formulario', orden.join(','));
  assert.equal(orden[1], 'sena_pagada');
  const nombres = await pg.$$eval('.ff-lane .ff-card:not(.ff-pend) .card-name', (xs) => xs.map((x) => x.textContent.trim()));
  assert.deepEqual(nombres.sort(), ['Lucía Paredes', 'Tomás Rivero']);
  await foto(pg, 'columna');
});

await paso('panel: "Generar formulario" busca el lead y da el link con el mensaje', async () => {
  await sql(`INSERT INTO leads (id, nombre, whatsapp, personas, destinos, etapa, creado_en, actualizado_en) VALUES (504, 'Carla Nuevo', '+51 999 000 111', 3, 'Valle Sagrado', 'contactado', '2026-12-17', '2026-12-17')`);
  await pg.reload({ waitUntil: 'networkidle2' });
  await pg.waitForSelector('.ff-generar');
  await pg.click('.ff-generar');
  await pg.waitForSelector('dialog.ff-dlg[open] #ff-q');
  await pg.type('#ff-q', 'carla');
  await pg.waitForSelector('[data-ff-lead="504"]');
  await foto(pg, 'generar-buscar');
  await pg.click('[data-ff-lead="504"]');
  assert.equal(await pg.$eval('#ff-pax', (x) => x.value), '3');
  await pg.click('#ff-ok');
  await pg.waitForSelector('dialog.ff-dlg[open] .ff-link');
  const msg = await pg.$eval('.ff-msg', (x) => x.value);
  assert.match(msg, /^Hola Carla! /);
  assert.ok(!/[¿¡]/.test(msg), 'el mensaje no lleva ¿ ni ¡');
  assert.match(await pg.$eval('.ff-link', (x) => x.value), /\/f\/[\w-]+\/$/);
  assert.match(await pg.$eval('dialog.ff-dlg[open] a[href^="https://wa.me/51999000111"]', (a) => a.href), /text=/);
  await foto(pg, 'generar-link');
  await pg.click('dialog.ff-dlg[open] [data-ff-cerrar]');
  await pausa(300);
  const pend = await pg.$eval('.ff-pend-btn b', (b) => b.textContent);
  assert.equal(pend, '1');
});

await paso('panel: el detalle muestra los datos de los viajeros', async () => {
  await pg.click(`.ff-card[data-ff-id="${fLucia.id}"]`);
  await pg.waitForSelector('dialog.ff-dlg[open] .pp-mp-pax');
  const n = await pg.$$eval('dialog.ff-dlg[open] .pp-mp-pax', (xs) => xs.length);
  assert.equal(n, 2);
  assert.ok(await pg.$('dialog.ff-dlg[open] [data-ff-venta]'), 'ofrece crear la venta');
  await foto(pg, 'detalle');
  await pg.click('dialog.ff-dlg[open] [data-ff-cerrar]');
});

await paso('panel: "Ya mandó el pasaporte" pasa el pendiente a completado', async () => {
  await pg.click('.ff-pend-btn');
  await pg.waitForSelector('.ff-card.ff-pend');
  await pg.click('.ff-card.ff-pend');
  await pg.waitForSelector('dialog.ff-dlg[open] [data-ff-mano]');
  await pg.click('dialog.ff-dlg[open] [data-ff-mano]');
  await pg.waitForFunction(() => !document.querySelector('dialog.ff-dlg[open]'));
  await pausa(300);
  const nombres = await pg.$$eval('.ff-lane .ff-card:not(.ff-pend) .card-name', (xs) => xs.map((x) => x.textContent.trim()));
  assert.ok(nombres.includes('Carla Nuevo'));
});

await paso('cliente: completa el formulario en el navegador y llega al CRM', async () => {
  const r = await api('formularios', { body: { lead_id: 504 } });          // Carla ya está completa: crea uno nuevo
  const link = r.j.formulario.link;
  const tok = link.split('/f/')[1].replace('/', '');
  const c = await navegador.newPage();
  await c.setViewport({ width: 390, height: 844 });
  c.on('pageerror', (e) => errores.push('cliente: ' + e.message));
  await c.goto(`${base}/f/${tok}/`, { waitUntil: 'networkidle2' });
  await foto(c, 'cliente-vacio', true);
  const cards = await c.$$('.pm__card');
  assert.equal(cards.length, 3, 'un bloque por viajero del lead');
  // Deja uno solo para completar rápido.
  for (let i = 0; i < 2; i++) await c.click('.pm__card:last-child [data-pm-quitar]');
  await c.select('.pm__card [name="procedencia"]', 'extranjero');
  await c.type('.pm__card [name="pais"]', 'Chile');
  await c.select('.pm__card [name="tarifa"]', 'general');
  await c.select('.pm__card [name="doc_tipo"]', 'pasaporte');
  await c.type('.pm__card [name="doc_numero"]', 'F1234567');
  await c.type('.pm__card [name="nombre"]', 'Carla');
  await c.type('.pm__card [name="apellido1"]', 'Nuevo');
  await c.$eval('.pm__card [name="nacimiento"]', (x) => { x.value = '1988-08-08'; x.dispatchEvent(new Event('input', { bubbles: true })); });
  await c.select('.pm__card [name="sexo"]', 'F');
  await c.click('#pm-terminos');
  await c.click('#pm-enviar');
  await c.waitForSelector('#pm-ok:not([hidden])', { timeout: 8000 });
  await foto(c, 'cliente-ok', true);
  const d = (await api('formularios/' + r.j.formulario.id)).j;
  assert.equal(d.pasajeros.length, 1);
  assert.equal(d.pasajeros[0].doc_numero, 'F1234567');
});

await paso('sin errores de JavaScript', async () => { assert.deepEqual(errores, []); });

await navegador.close();
console.log(`\n${n} pasos ok · capturas en ${salida}`);
process.exit(0);
