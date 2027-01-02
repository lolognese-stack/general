// El CRM en el celular (390x844, táctil), como app y como página de Safari, contra el banco local:
// "+ Tour" del Pre-pedido, avisos a la vista, Guardar/Crear venta sin nada encima y el chat de WhatsApp a pantalla completa.
// Uso: node crm/banco/navegar-celular.mjs [carpeta-de-capturas]   (PUPPETEER_DIR y CHROME como en las demás pruebas)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const salida = process.argv[2] || '';
const panel = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const puerto = 8500 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${puerto}`;
const banco = spawn(process.execPath, [path.join(panel, 'crm/banco/servidor.mjs'), String(puerto), panel], { stdio: ['ignore', 'ignore', 'ignore'] });
process.on('exit', () => banco.kill());
for (let i = 0; i < 100; i++) { try { await fetch(base + '/api/yo'); break; } catch { await new Promise((r) => setTimeout(r, 150)); } }
const ahora = Math.floor(Date.now() / 1000);
await fetch(base + '/__banco/sql', { method: 'POST', body: `INSERT INTO waweb_chats (jid, nombre, numero, es_grupo, ultimo_ts, ultimo_texto, ultimo_de_mi, no_leidos, actualizado_en) VALUES ('51911222333@s.whatsapp.net', 'Diana Ruiz', '51911222333', 0, ${ahora}, 'Hola', 0, 1, ${Date.now()});
  INSERT INTO waweb_mensajes (jid, id, de_mi, ts, tipo, texto, actualizado_en) VALUES ('51911222333@s.whatsapp.net', 'a1', 0, ${ahora}, 'texto', 'Hola', ${Date.now()});` });

const require = createRequire(path.join(process.env.PUPPETEER_DIR || 'C:/Users/lala/repo/Guia Peru', 'x.js'));
const nav = await require('puppeteer-core').launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
let fallas = 0;

// Lo que toca el dedo en el centro del botón: si no es el botón, algo lo tapa.
const aLaVista = (p, sel) => p.$eval(sel, (e) => { const r = e.getBoundingClientRect(); const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!t && e.contains(t) && r.bottom <= innerHeight; });

async function recorrer(modo) {
  const celu = modo !== 'compu', app = modo === 'app';
  const ctx = await nav.createBrowserContext();
  const p = await ctx.newPage();
  await p.setViewport(celu ? { width: 390, height: 844, isMobile: true, hasTouch: true } : { width: 1440, height: 900 });
  const errores = [];
  p.on('pageerror', (e) => { if (!/sandboxed/.test(e.message)) errores.push(e.message); });
  p.on('dialog', (d) => d.accept());
  await p.evaluateOnNewDocument(() => { try { localStorage.setItem('crm_token', 'tok-admin'); for (const k of ['crm_usuario', 'ct_usuario', 'op_usuario', 'ib_nombre']) localStorage.setItem(k, 'Lorenzo'); } catch (e) {} });
  const tocar = (sel) => (celu ? p.tap(sel) : p.click(sel));
  const ir = async (h) => { await p.goto('about:blank'); await p.goto(`${base}/panel-4c1f6a${app ? '?app=1' : ''}#/${h}`, { waitUntil: 'load' }); await pausa(1200); };
  const foto = (n) => (salida ? p.screenshot({ path: path.join(salida, `cel-${modo}-${n}.png`) }) : null);
  const paso = async (nombre, fn) => { try { await fn(); console.log('ok  ', modo, nombre); } catch (e) { fallas++; console.error('FALLA', modo, nombre, '\n', e.message); await foto('falla'); } };
  const dia0 = '#pp-dias .pp-card[data-i="0"]';

  await paso('"+ Tour": la lista se ve entera y un tour de 2 días alarga el viaje, con aviso a la vista', async () => {
    await ir('cotizaciones/nuevo');
    await p.waitForSelector(`${dia0} .pp-mas-tour`);
    await tocar(`${dia0} .pp-mas-tour`); await pausa(500);
    assert.ok((await p.$$('.pp-pop [data-op]')).length > 3, 'sin ciudad elegida muestra todos los tours');
    if (celu) {
      assert.ok(await aLaVista(p, '.pp-pop-hoja [data-cerrar-pop]'));
      await tocar('[data-cerrar-pop]');
      assert.equal(await p.$('.pp-pop, .pp-pop-velo'), null);
    } else await p.keyboard.press('Escape');
    await p.select(`${dia0} .pp-hasta`, 'Cusco'); await pausa(700);
    await tocar(`${dia0} .pp-mas-tour`); await pausa(500);
    const caja = await p.$eval('.pp-pop', (e) => { const r = e.getBoundingClientRect(); return [r.left, r.right, r.bottom, innerWidth, innerHeight]; });
    assert.ok(caja[0] >= 0 && caja[1] <= caja[3], 'no se sale de costado');
    if (celu) assert.ok(caja[2] <= caja[4], 'no se sale por abajo');
    await foto('tours');
    const k = await p.$$eval('.pp-pop [data-op]', (xs) => xs.find((x) => /2 días/.test(x.textContent)).dataset.op);
    await p.$eval(`.pp-pop [data-op="${k}"]`, (e) => e.scrollIntoView({ block: 'center' }));
    await tocar(`.pp-pop [data-op="${k}"]`); await pausa(500);
    assert.equal((await p.$$('#pp-dias .pp-card')).length, 2);
    assert.match(await p.$eval('#toasts', (x) => x.textContent), /pasó de 1 a 2 días/);
    assert.ok(await aLaVista(p, '#toasts .toast'), 'el aviso no queda detrás del Pre-pedido');
  });
  await paso('crear el pedido', async () => {
    await p.type('#pp-nombre', 'Prueba ' + modo);
    await p.$eval('#pp-fecha', (e) => { e.value = '2030-04-10'; e.dispatchEvent(new Event('change', { bubbles: true })); });
    await p.waitForSelector('#pp-ok:not([disabled])', { timeout: 5000 });
    assert.ok(await aLaVista(p, '#pp-ok'));
    await tocar('#pp-ok');
    await p.waitForFunction(() => /pedido\/\d+/.test(location.hash), { timeout: 6000 });
  });
  await paso('crear un servicio del catálogo', async () => {
    await ir('cotizaciones/servicios');
    await tocar('#ct-nuevo-serv'); await pausa(500);
    await p.type('#ct-dlg [name=nombre]', 'Tour de prueba ' + modo);
    await p.type('#ct-dlg [name=ciudad]', 'Cusco');
    await tocar('#ct-dlg .pie .prim'); await pausa(900);
    assert.match(await p.$eval('#ct-raiz', (x) => x.textContent), new RegExp('Tour de prueba ' + modo));
  });
  for (const [h, boton, sel] of [['leads/pipeline', 'Guardar lead', '#save-btn'], ['ventas/tabla', 'Crear venta', '#vt-drawer-foot .btn-primary']]) {
    await paso(`${boton}: nada lo tapa`, async () => {
      await ir(h); await tocar('#new-btn'); await pausa(700);
      assert.ok(await aLaVista(p, sel));
      await foto(boton.replace(' ', '-'));
    });
  }
  await paso('chat de WhatsApp: nombre y campo para escribir a la vista; al volver, todo como estaba', async () => {
    await ir('whatsapp?c=51911222333%40s.whatsapp.net');
    await p.waitForSelector('#wa-head .ib-head-quien b');
    assert.ok(await p.$eval('#wa-head .ib-head-quien b', (e) => { const r = e.getBoundingClientRect(); const t = document.elementFromPoint(r.left + Math.min(60, r.width - 4), r.top + r.height / 2); return e.contains(t); }), 'el nombre no queda tapado por los botones');
    assert.ok(await aLaVista(p, '#wa-pie textarea'));
    await foto('whatsapp');
    if (celu) { assert.equal(await p.$eval('.rail', (e) => e.checkVisibility()), false); await tocar('#wa-volver'); await pausa(500); }
    assert.equal(await p.$eval('.rail', (e) => e.checkVisibility()), true);
  });
  await paso('sin errores de la página', async () => assert.deepEqual(errores, []));
  await ctx.close();
}
await Promise.all(['app', 'safari', 'compu'].map(recorrer));
await nav.close();
console.log(fallas ? `${fallas} fallaron` : 'todo bien');
process.exit(fallas ? 1 : 0);
