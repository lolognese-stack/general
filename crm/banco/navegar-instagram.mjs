// Prueba en navegador de Setting › Instagram (instagram-4c1f6a.js), contra el banco local y con personas inventadas.
// También el top de consultas en Performance.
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
const PIEZAS = [['Itinerario de 7 días por Perú', 'Reel', 'REEL | Itinerario | 01-12', -40], ['Subir a Huayna Picchu', 'Carrusel', 'CARRUSEL | Huayna Picchu | 27-11', -35], ['Consejos para Machu Picchu', 'Reel', 'REEL | Consejos | 23-11', -38],
  ['Trekking a Humantay', 'Reel', 'REEL | Trekking | 09-11', -50], ['Un reel sin consultas', 'Reel', 'REEL | Nada | 02-11', -55]]
  .map(([tema, formato, etiqueta_manychat, en], i) => ({ id: 70 + i, tema, formato, etiqueta_manychat, estado: 'Subido', fecha: dia(en), views: 9000 - i * 1500, alcance: 8000 - i * 900, comentarios: 120 - i * 20, guardados: 60, compartidos: 20, leads_n: 1, foto_v: i === 1 ? null : 1 }));
const ETQ = [0, 0, 1, 2, null, 0, 3, null];   // qué pieza trajo a cada persona
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const sql = P.map(([nombre, ig, ayuda, precision, en, d, personas, cotizo, freno, hace], i) => {
  const s = calcularScore({ pidioAyuda: !!ayuda, aceptoPitch: true, destinos: ['Cusco'], diasMin: d[0], diasMax: d[1], precision, personas: !!personas, cotizo: !!cotizo, respondioTrasFup: i % 2, yaCompro: false, freno });
  const f = precision === 'sin fecha' ? '' : precision === 'mes' ? dia(en).slice(0, 7) : dia(en);
  const fila = { score: s.score, score_desglose: s.desglose, primera_interaccion: dia(-hace) + ' 10:00', dias_min: d[0] || '', dias_max: d[1] || '', fecha_precision: precision, fecha_desde: f, fecha_hasta: f, nombre, ig };
  return `INSERT INTO leads (id, nombre, ig_username, manychat_id, fuente, etiqueta_manychat, fecha_viaje, dias, creado_en, actualizado_en) VALUES (${900 + i}, ${q(nombre)}, ${q(ig)}, '7${i}', 'Instagram', ${ETQ[i] === null ? 'NULL' : q(i ? PIEZAS[ETQ[i]].etiqueta_manychat : PIEZAS[ETQ[i]].etiqueta_manychat.replaceAll(' | ', '|'))}, ${q(f)}, ${d[1] || 'NULL'}, '${dia(-hace)}T15:00:00Z', '${dia(0)}');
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

  await p.route('**/api/piezas', (x) => x.fulfill({ json: PIEZAS }));
  await p.route('**/api/foto-pieza/**', (x) => { const n = Number(x.request().url().match(/pieza\/(\d+)/)[1]) - 70; return x.request().method() === 'POST' ? x.fulfill({ json: {} })
    : x.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 5"><rect width="4" height="5" fill="hsl(${n * 80 + 20} 45% 55%)"/><path d="M0 5L1.6 2 2.6 3.6 3.2 2.8 4 5z" fill="hsl(${n * 80 + 20} 40% 32%)"/></svg>` }); });
  await p.addInitScript(() => { try { localStorage.setItem('crm_token', 'tok-admin'); localStorage.setItem('ct_usuario', 'Lorenzo'); localStorage.setItem('crm_usuario', 'Lorenzo'); } catch { /* iframe aislado */ } });
  await p.route('**/api/lead-resumen/**', (x) => x.fulfill({ status: 404, json: { error: 'el banco no lo tiene' } }));
  await p.goto(`${base}/panel-4c1f6a#/${hash}`, { waitUntil: 'domcontentloaded' });
  return p;
}
const compu = { width: 1440, height: 1500 };
const R = '#ig-raiz', quieto = async (q) => { await q.mouse.move(900, 90); await q.mouse.move(905, 95); await q.waitForTimeout(700); };
let p = await abrir(compu, 'instagram');   // el link viejo sigue andando
await p.waitForSelector(`${R} tr[data-id]`);
assert.equal(await p.locator(`${R} tbody tr`).count(), 9);
assert.deepEqual(await p.locator('#cv-grupo button:visible').allTextContents(), ['Instagram', 'General']);
assert.equal(await p.locator('#cv-grupo [aria-current="true"]').textContent(), 'Instagram');
await p.waitForFunction(() => document.querySelectorAll('#ig-raiz .top-c-p').length === 1 && /1 consulta/.test(document.querySelector('#ig-raiz .top-c').textContent));
assert.ok(await p.locator('#cv-embudo').isVisible(), 'las estadísticas de antes siguen abajo');
await quieto(p); await p.screenshot({ path: path.join(salida, '1-instagram.png') });
await p.locator('.ig-est-t').scrollIntoViewIfNeeded(); await p.evaluate(() => document.querySelector('.ig-est-t').scrollIntoView()); await quieto(p); await p.screenshot({ path: path.join(salida, '2-estadisticas.png') });
await p.click('[data-desg]'); assert.equal(await p.locator(`${R} .ig-cols`).count(), 0);
await p.evaluate(() => scrollTo(0, 0)); await quieto(p); await p.screenshot({ path: path.join(salida, '3-sin-desgloses.png') });
await p.reload(); await p.waitForSelector(`${R} tr[data-id]`); assert.equal(await p.locator(`${R} .ig-cols`).count(), 0, 'se acuerda de que están ocultos');
await p.click('[data-desg]'); assert.ok(await p.locator(`${R} .ig-cols`).count() >= 4);
await p.click(`${R} [data-orden="dias_max"]`);
assert.match(await p.locator(`${R} tbody tr`).first().textContent(), /Hugo León|Marta Sol/);
await p.click(`${R} [data-per="30"]`);
await p.waitForFunction(() => document.querySelectorAll('#ig-raiz tbody tr').length === 6);
let patch = null;
await p.route('**/api/leads/904', (x) => { patch = x.request().postDataJSON(); return x.fulfill({ json: { ok: true } }); });
await p.selectOption(`${R} select[data-etq="904"]`, PIEZAS[3].etiqueta_manychat); await p.waitForTimeout(300);
assert.equal(patch.etiqueta_manychat, PIEZAS[3].etiqueta_manychat); assert.equal(await p.locator('#drawer.open').count(), 0);
await p.click(`${R} tr[data-id="900"] td`);
await p.waitForSelector('#drawer.open'); assert.match(await p.locator('#drawer-title').textContent(), /Rosa Vidal/);
await p.keyboard.press('Escape');

p = await abrir(compu, 'conversacion'); await p.waitForSelector('[data-ig-perf]');
await p.click('[data-ig-perf]'); await p.waitForSelector('#view-performance .top-c-p');
const top = await p.locator('#view-performance .top-c-p').allTextContents();
assert.equal(top.length, 4); assert.match(top[0], /3 consultas.*Itinerario/s);
const y = (t) => p.evaluate((x) => [...document.querySelectorAll('#view-performance h2, #view-performance .pf2-dhead')].find((n) => n.textContent.includes(x)).getBoundingClientRect().top, t);
assert.ok(await y('Los 5 que más') < await y('Ángulos') && await y('Qué combinación') < await y('Conclusiones') && await y('Conclusiones') < await y('Las que mejor'));
await quieto(p); await p.screenshot({ path: path.join(salida, '4-performance.png'), fullPage: true });
await p.click('#view-performance .top-c-p'); await p.waitForFunction(() => /Itinerario/.test((document.getElementById('pz-drawer-title') || {}).textContent));

p = await abrir(compu, 'leads/agendas'); await p.waitForSelector('#view-agendas tr[data-id]');
assert.equal(await p.locator('#cv-grupo [aria-current="true"]').textContent(), 'General');

p = await abrir({ width: 390, height: 844 }, 'conversacion', { isMobile: true, hasTouch: true });
await p.waitForSelector(`${R} tr[data-id]`); await p.waitForTimeout(700);
assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no se sale de ancho');
await p.setViewportSize({ width: 390, height: 2300 }); await p.waitForTimeout(300); await p.screenshot({ path: path.join(salida, '5-celular.png') });
await nav.close();
assert.deepEqual(errores, []);
console.log('ok');
process.exit(0);
