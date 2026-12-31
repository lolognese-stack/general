// Prueba en navegador de Setting › Instagram (instagram-4c1f6a.js), contra el banco local y con personas inventadas.
// Uso: node crm/banco/navegar-instagram.mjs <carpeta-de-capturas>   (usa Playwright; NODE_PATH si no está instalado acá)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { calcularScore } from '../../functions/_lib/radar.js';

const salida = process.argv[2] || '.', puerto = 8700 + Math.floor(Math.random() * 90), base = `http://127.0.0.1:${puerto}`;
const banco = spawn(process.execPath, [fileURLToPath(new URL('./servidor.mjs', import.meta.url)), String(puerto)], { stdio: ['ignore', 'ignore', 'inherit'] });
process.on('exit', () => banco.kill());
for (let i = 0; i < 100; i++) { try { await fetch(base + '/api/yo'); break; } catch { await new Promise((r) => setTimeout(r, 150)); } }

const dia = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const P = [ // nombre, ig, pidió ayuda, precisión, fecha (días desde hoy), días, personas, cotizó, freno, escribió hace
  ['Rosa Vidal', 'rosavidal.viajes', 1, 'exacta', 75, [7, 7], 1, 1, 'Ninguno', 4], ['Pablo Núñez', 'pablonunez', 1, 'mes', 110, [5, 7], 1, 0, 'Presupuesto', 9],
  ['Diana Ruiz', 'dianaruiz_', 0, 'mes', 100, [4, 4], 1, 0, 'Ninguno', 15], ['Carlos Soto', 'csoto', 1, 'exacta', 82, [5, 5], 1, 1, 'Ninguno', 22],
  ['Elena Paz', 'elenapaz.ok', 0, 'sin fecha', 0, [], 0, 0, 'Fechas sin definir', 28], ['Hugo León', 'hugoleon', 0, 'mes', 135, [10, 10], 0, 0, 'Pasajes caros', 41],
  ['Marta Sol', 'martasol', 1, 'exacta', 190, [8, 10], 1, 0, 'Ninguno', 55], ['Iván Rojas', 'ivanrojas', 0, 'mes', -60, [3, 3], 0, 0, 'Ninguno', 100]];
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const sql = P.map(([nombre, ig, ayuda, precision, en, d, personas, cotizo, freno, hace], i) => {
  const s = calcularScore({ pidioAyuda: !!ayuda, aceptoPitch: true, destinos: ['Cusco'], diasMin: d[0], diasMax: d[1], precision, personas: !!personas, cotizo: !!cotizo, respondioTrasFup: i % 2, yaCompro: false, freno });
  const f = precision === 'sin fecha' ? '' : precision === 'mes' ? dia(en).slice(0, 7) : dia(en);
  const fila = { score: s.score, score_desglose: s.desglose, primera_interaccion: dia(-hace) + ' 10:00', dias_min: d[0] || '', dias_max: d[1] || '', fecha_precision: precision, fecha_desde: f, fecha_hasta: f, nombre, ig };
  return `INSERT INTO leads (id, nombre, ig_username, manychat_id, fuente, fecha_viaje, dias, creado_en, actualizado_en) VALUES (${900 + i}, ${q(nombre)}, ${q(ig)}, '7${i}', 'Instagram', ${q(f)}, ${d[1] || 'NULL'}, '${dia(-hace)}T15:00:00Z', '${dia(0)}');
    INSERT INTO radar_reportes (manychat_id, lead_id, texto, datos_json, creado_en, actualizado_en) VALUES ('7${i}', ${900 + i}, '', ${q(JSON.stringify({ fila }))}, '', '');`;
}).join('\n') + `INSERT INTO leads (id, nombre, ig_username, fuente, creado_en, actualizado_en) VALUES (950, '', 'lucia.enruta', 'Instagram', '${dia(-2)}T15:00:00Z', '')`;
const r = await fetch(base + '/__banco/sql', { method: 'POST', body: sql }); assert.equal(r.status, 200, await r.text());

const { chromium } = createRequire(import.meta.url)('playwright');
const nav = await chromium.launch(), errores = [];
async function abrir(viewport, hash, extra = {}) {
  const p = await (await nav.newContext({ viewport, deviceScaleFactor: 2, ...extra })).newPage();
  p.on('pageerror', (e) => errores.push(e.message));
  // El banco no tiene métricas: un día cargado alcanza para que General se pinte.
  await p.route('**/api/metricas*', (x) => x.fulfill({ json: [{ fecha: dia(-3), conversaciones: 20, formularios_enviados: 8, formularios_completados: 3 }] }));

  await p.addInitScript(() => { try { localStorage.setItem('crm_token', 'tok-admin'); localStorage.setItem('ct_usuario', 'Lorenzo'); localStorage.setItem('crm_usuario', 'Lorenzo'); } catch { /* iframe aislado */ } });
  await p.route('**/api/lead-resumen/**', (x) => x.fulfill({ status: 404, json: { error: 'el banco no lo tiene' } }));
  await p.goto(`${base}/panel-4c1f6a#/${hash}`, { waitUntil: 'domcontentloaded' });
  return p;
}
const compu = { width: 1440, height: 1060 };
let p = await abrir(compu, 'instagram');
await p.waitForSelector('#view-instagram tr[data-id]');
assert.equal(await p.locator('#view-instagram tbody tr').count(), 9);
assert.deepEqual(await p.locator('#cv-grupo button:visible').allTextContents(), ['General', 'Instagram', 'Agendas & Setteo']);
assert.equal(await p.locator('#cv-grupo [aria-current="true"]').textContent(), 'Instagram');
assert.equal(await p.locator('.nav [data-seccion="conversacion"]').getAttribute('aria-current'), 'true');
await p.mouse.move(900, 90); await p.mouse.move(905, 95); await p.waitForTimeout(700); await p.screenshot({ path: path.join(salida, '1-instagram.png'), fullPage: true });
await p.click('#view-instagram [data-orden="dias_max"]');
assert.match(await p.locator('#view-instagram tbody tr').first().textContent(), /Hugo León|Marta Sol/);
await p.click('#view-instagram [data-per="30"]');
await p.waitForFunction(() => document.querySelectorAll('#view-instagram tbody tr').length === 6);
await p.click('#view-instagram tr[data-id="900"]');
await p.waitForSelector('#drawer.open'); assert.match(await p.locator('#drawer-title').textContent(), /Rosa Vidal/);
await p.reload(); await p.waitForSelector('#view-instagram tr[data-id]');   // la ruta se conserva al recargar

p = await abrir(compu, 'conversacion');
await p.waitForSelector('#cv-instagram .pf2-val'); await p.mouse.move(900, 90); await p.mouse.move(905, 95); await p.waitForTimeout(700);
await p.screenshot({ path: path.join(salida, '2-general.png') });
await p.fill('#cv-flt-dia', dia(-4)); await p.waitForFunction(() => /1 de 1 con/.test(document.getElementById('cv-instagram').textContent));
await p.click('[data-ig-ver]'); await p.waitForSelector('#view-instagram tr[data-id]');

p = await abrir({ width: 390, height: 844 }, 'instagram', { isMobile: true, hasTouch: true });
await p.waitForSelector('#view-instagram tr[data-id]'); await p.waitForTimeout(700);
assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no se sale de ancho');
await p.screenshot({ path: path.join(salida, '3-celular.png'), fullPage: true });
await nav.close();
assert.deepEqual(errores, []);
console.log('ok');
process.exit(0);
