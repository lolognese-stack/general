// Prueba en navegador de la app de escritorio (21/12/2026): instalada en la compu (ventana propia) el CRM
// muestra solo Cotizaciones, Operación y los chats, y no pide leads ni contenido. En una pestaña de Chrome
// sigue el CRM completo. La ventana propia se simula pisando matchMedia('(display-mode: …)').
// Uso: node crm/banco/navegar-app-escritorio.mjs <carpeta-de-capturas> [carpeta-del-panel]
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

const require = createRequire(path.join(process.env.PUPPETEER_DIR || 'C:/Users/lala/repo/Guia Peru', 'x.js'));
const puppeteer = require('puppeteer-core');
const navegador = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const errores = [];
let n = 0;
let p;
const foto = (pg, nombre) => pg.screenshot({ path: path.join(salida, 'ae-' + nombre + '.png') });
const paso = async (nombre, fn) => { try { await fn(); n++; console.log('ok  ', nombre); } catch (e) { console.error('FALLA', nombre, '\n', e); if (p) await foto(p, 'falla'); await navegador.close(); process.exit(1); } };

// instalada = ventana propia (display-mode standalone). Siempre en la compu: hover + puntero fino.
async function pagina({ instalada, token = 'tok-admin', hash = '' }) {
  const pg = await (await navegador.createBrowserContext()).newPage();
  await pg.setViewport({ width: 1440, height: 900 });
  const pedidos = [];
  pg.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/')) pedidos.push(u.pathname); });
  pg.on('pageerror', (e) => errores.push((instalada ? 'instalada ' : 'pestaña ') + token + ': ' + (e.stack || e.message).split('\n').slice(0, 3).join(' / ')));
  pg.on('dialog', (d) => d.dismiss());
  await pg.evaluateOnNewDocument((inst, tok) => {
    const orig = window.matchMedia.bind(window);
    window.matchMedia = (q) => {
      if (/display-mode/.test(q)) return { matches: inst, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
      if (/hover:\s*hover/.test(q)) return { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
      return orig(q);
    };
    try { localStorage.setItem('crm_token', tok); localStorage.setItem('ct_usuario', 'Lorenzo'); } catch (e) {}
  }, instalada, token);
  await pg.goto(`${base}/panel-4c1f6a.html${instalada ? '?app=1' : ''}${hash}`, { waitUntil: 'networkidle2' });
  await pausa(1500);
  return { pg, pedidos };
}
const menuVisible = (pg) => pg.$$eval('.nav button[data-seccion]', (bs) => bs.filter((b) => b.offsetParent && getComputedStyle(b).display !== 'none').map((b) => b.dataset.seccion));
const hashDe = (pg) => pg.evaluate(() => location.hash);

await paso('app instalada: abre en Cotizaciones, menú recortado, sin leads ni contenido', async () => {
  const { pg, pedidos } = await (async () => { const r = await pagina({ instalada: true }); p = r.pg; return r; })();
  assert.ok(await pg.evaluate(() => document.documentElement.classList.contains('modo-app-escritorio')), 'falta la clase modo-app-escritorio');
  assert.match(await hashDe(pg), /^#\/cotizaciones/);
  const menu = await menuVisible(pg);
  for (const s of menu) assert.ok(['cotizaciones', 'propuestas', 'op', 'equipo', 'inbox'].includes(s), 'se ve en el menú: ' + s);
  for (const s of ['cotizaciones', 'op']) assert.ok(menu.includes(s), 'no se ve en el menú: ' + s);
  for (const r of ['/api/leads', '/api/piezas', '/api/ideas', '/api/historias']) assert.ok(!pedidos.some((x) => x.startsWith(r)), 'pidió ' + r);
  await foto(pg, 'instalada');
  // Ni a mano por la dirección: Contenido, Leads y el Pipeline vuelven a Cotizaciones.
  for (const h of ['#/planificador', '#/leads', '#/ventas', '#/estadisticas', '#/setter']) {
    await pg.evaluate((x) => { location.hash = x; }, h);
    await pausa(400);
    assert.match(await hashDe(pg), /^#\/cotizaciones/, h + ' no volvió a Cotizaciones');
  }
  for (const [h, re] of [['#/op', /^#\/op/], ['#/propuestas', /^#\/propuestas/], ['#/equipo', /^#\/equipo/]]) {
    await pg.evaluate((x) => { location.hash = x; }, h);
    await pausa(600);
    assert.match(await hashDe(pg), re, h + ' no abrió');
  }
  await foto(pg, 'instalada-op');
  // Sin el sondeo de leads de 8 s.
  const antes = pedidos.length;
  await pausa(9000);
  assert.ok(!pedidos.slice(antes).some((x) => x.startsWith('/api/leads')), 'sigue el sondeo de leads');
  await pg.close();
});

await paso('app instalada con un link a #/op/…: entra ahí', async () => {
  const { pg } = await pagina({ instalada: true, hash: '#/op' });
  p = pg;
  assert.match(await hashDe(pg), /^#\/op/);
  await pg.close();
});

await paso('pestaña de Chrome: CRM completo, con leads y contenido', async () => {
  const { pg, pedidos } = await pagina({ instalada: false });
  p = pg;
  assert.ok(!(await pg.evaluate(() => document.documentElement.classList.contains('modo-app-escritorio'))));
  const menu = await menuVisible(pg);
  for (const s of ['leads', 'planificador', 'estadisticas', 'cotizaciones', 'op']) assert.ok(menu.includes(s), 'falta en el menú: ' + s);
  assert.ok(pedidos.some((x) => x.startsWith('/api/leads')), 'no pidió leads');
  assert.ok(pedidos.some((x) => x.startsWith('/api/piezas')), 'no pidió piezas');
  await pg.evaluate(() => { location.hash = '#/planificador'; });
  await pausa(500);
  assert.match(await hashDe(pg), /^#\/planificador/);
  await foto(pg, 'pestana');
  await pg.close();
});

await paso('app instalada con el token de Álvaro (cotizador): sigue su modo', async () => {
  const { pg } = await pagina({ instalada: true, token: 'tok-cotizador' });
  p = pg;
  assert.match(await hashDe(pg), /^#\/cotizaciones/);
  const menu = await menuVisible(pg);
  for (const s of menu) assert.ok(['cotizaciones', 'op', 'equipo', 'inbox'].includes(s), 'cotizador ve: ' + s);
  await pg.close();
});

await navegador.close();
// pintarAvisos: el banco contesta [] a /api/propuestas-resumen (no lo atiende), no es del panel.
const propios = errores.filter((e) => !/Failed to fetch|NetworkError|pintarAvisos/.test(e));
if (propios.length) { console.error('Errores de la página:\n' + propios.join('\n')); process.exit(1); }
console.log(`\n${n} pasos ok`);
process.exit(0);
