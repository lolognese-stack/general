// Prueba en navegador de Finanzas: cargar gastos, confirmar un fijo, sumar una persona, su link, cerrar y pagar el mes,
// resultado del mes y del año, y la pasarela en un cobro. El banco y el navegador creen que es el 15 de abril de 2027.
// Uso: node crm/banco/navegar-finanzas.mjs <carpeta-de-capturas>      (necesita playwright)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const salida = process.argv[2] || '.', puerto = 8600 + Math.floor(Math.random() * 90), base = `http://127.0.0.1:${puerto}`, AHORA = Date.parse('2027-04-15T17:00:00Z');
const reloj = `data:text/javascript,const R=Date,d=${AHORA}-R.now();globalThis.Date=class extends R{constructor(...a){super(...(a.length?a:[R.now()+d]))}static now(){return R.now()+d}}`;
const banco = spawn(process.execPath, ['--no-warnings', '--import', reloj, fileURLToPath(new URL('./servidor.mjs', import.meta.url)), String(puerto)], { stdio: ['ignore', 'ignore', 'inherit'] });
process.on('exit', () => banco.kill());
for (let i = 0; i < 100; i++) { try { await fetch(base + '/api/yo'); break; } catch { await new Promise((r) => setTimeout(r, 150)); } }

const meses = [['2026-12', 90000], ['2027-01', 140000], ['2027-02', 6000], ['2027-03', 180000], ['2027-04', 120000]];
const venta = (id, mes, nombre, gan, medio) => `INSERT INTO ventas (id, origen, producto_slug, producto_nombre, fecha_inicio, total_centavos, sena_centavos, nombre, email, estado, asesor, nro, creado_en, actualizado_en) VALUES ('${id}', 'manual', 'x', 'Cusco 6 días', '2027-08-10', 300000, 0, '${nombre}', 'x@x.test', 'pagada', 'Camila', NULL, '${mes}-08T15:00:00Z', '');
  INSERT INTO venta_pagos (venta_id, tipo, monto_centavos, moneda, proveedor, registrado_por, creado_en, fecha_pago) VALUES ('${id}', 'saldo', 300000, 'USD', '${medio}', 'panel', '', '${mes}-09');${gan === null ? '' : `INSERT INTO venta_ganancias (venta_id, monto_cent, general_cent, actualizado_en) VALUES ('${id}', ${gan}, ${gan * 2}, '');`}`;
await fetch(base + '/__banco/sql', { method: 'POST', body: `DELETE FROM ventas; ${meses.map(([m, g], i) => venta('v' + i, m, ['Mireia Puig', 'Danilo Rossi', 'Ana Souza', 'Tom Baker', 'Lucía Paz'][i], g, i === 4 ? 'PayPal' : 'Transferencia')).join('')}
  ${venta('sin', '2027-04', 'Hugo Lang', null, 'Yape')} INSERT INTO gastos_marketing (mes, concepto, monto_usd, creado_en) VALUES ${meses.map(([m]) => `('${m}', 'Anuncios', 240, '')`).join(',')};
  ${[1, 2, 3, 4, 5, 6].map((i) => `INSERT INTO ct_pedidos (nombre, fecha_inicio, pasajeros, creado_por, creado_en) VALUES ('Cliente ${i}', '2027-0${3 + i}-01', 2, 'Camila', '2027-0${i > 3 ? 4 : 3}-0${i} 15:00:00');`).join('')}` });

const { chromium } = createRequire(import.meta.url)('playwright');
const nav = await chromium.launch(), errores = [];
const pagina = async (opt, token = 'tok-admin') => { const c = await nav.newContext(opt); await c.clock.setFixedTime(AHORA); await c.addInitScript((t) => { try { localStorage.setItem('crm_token', t); localStorage.setItem('crm_usuario', 'Lorenzo'); localStorage.setItem('ct_usuario', 'Lorenzo'); } catch (e) {} }, token); const p = await c.newPage(); p.on('pageerror', (e) => errores.push(e.message)); return p; };
const p = await pagina({ viewport: { width: 1280, height: 1000 } }); p.setDefaultTimeout(12000);
const foto = (n, q = p) => q.screenshot({ path: path.join(salida, n + '.png'), fullPage: true });
const dlg = p.locator('dialog[open]').last(), listo = (t) => p.locator('.op-toast', { hasText: t }).last().waitFor();
const si = async () => { await dlg.waitFor(); await dlg.locator('button').last().click(); };
const guardar = () => dlg.locator('button.btn-primary').click();

try {
  await p.goto(`${base}/panel-4c1f6a.html#/op/gastos`, { waitUntil: 'networkidle' });
  await p.locator('#op-fin-mas').waitFor(); assert.equal(await p.locator('.nav [data-seccion="op"] [data-op-nombre]').textContent(), 'Finanzas');
  await p.click('#op-fin-mas'); await dlg.locator('[name=concepto]').fill('Canva'); await dlg.locator('[name=monto]').fill('30'); await guardar(); await listo('Gasto guardado');
  await p.click('#op-fijo-mas'); await dlg.locator('[name=concepto]').fill('Hosting'); await dlg.locator('[name=monto]').fill('20,50'); await dlg.locator('[name=pagador]').selectOption('yo'); await guardar(); await listo('Gasto fijo guardado');
  await p.locator('[data-conf]').waitFor(); await foto('gastos'); await p.click('[data-conf]'); await listo('Confirmado');
  await p.locator('.op-tabla', { hasText: 'Hosting' }).waitFor();

  await p.click('[data-gt=equipo]'); await p.locator('h2', { hasText: 'Equipo de abril' }).waitFor();
  await p.click('#op-fin-mas'); await dlg.locator('[name=nombre]').fill('Camila'); await dlg.locator('[name=desde]').fill('2027-03'); await dlg.locator('[name=fijo]').fill('300'); await dlg.locator('[name=pct]').fill('10');
  await dlg.locator('[name=e_n0]').fill('3'); await dlg.locator('[name=e_m0]').fill('50'); await dlg.locator('[name=e_n1]').fill('6'); await dlg.locator('[name=e_m1]').fill('120'); await foto('persona'); await guardar(); await listo('Persona agregada');
  await p.locator('.op-kv', { hasText: '3 pedidos' }).waitFor(); await foto('equipo');
  assert.match(await p.locator('.op-kv').first().innerText(), /Total a hoy\s+US\$ 470/, '300 + 50 + 10 % de 1.200');
  await p.click('[data-mas]'); await p.locator('.op-menu button', { hasText: 'Crear su link' }).click(); const link = await dlg.locator('input').inputValue(); await dlg.locator('[data-cerrar]').click();
  await p.fill('#op-finmes', '2027-03'); await p.locator('[data-ac=cerrar]').click(); await si(); await listo('Mes cerrado'); await p.locator('[data-ac=pagar]').click(); await si(); await listo('Marcado como pagado'); await p.locator('.op-chip.pagada').waitFor();

  await p.goto(`${base}/panel-4c1f6a.html#/op/numeros`); await p.locator('#op-res .fuerte').waitFor(); await foto('resultado');
  assert.match(await p.locator('#op-res').innerText(), /Incompleto[\s\S]*Hugo Lang[\s\S]*Lucía Paz/);
  // 1.200 − (300 + 50 + 120)/2 − 240/2 − (30/2 + 20,50)
  assert.match(await p.locator('#op-res .fuerte').innerText(), /809,50/);
  await p.click('[data-rv=anio]'); await p.locator('.op-anio').waitFor(); await foto('anio');
  const [baja] = await Promise.all([p.waitForEvent('download', { timeout: 15000 }), p.click('#op-res-xl')]); await baja.saveAs(path.join(salida, 'anio.xlsx'));

  await p.goto(`${base}/panel-4c1f6a.html#/op/venta/v4/cobros`); await p.locator('.op-pas.falta').click(); await dlg.locator('[name=pas]').fill('54'); await guardar(); await p.locator('.op-pas', { hasText: '54' }).waitFor(); await foto('cobro');

  const m = await pagina({ viewport: { width: 390, height: 844 } }, 'nada');
  await m.goto(link); await m.locator('.total').first().waitFor(); assert.equal(new URL(m.url()).hash, '', 'la clave no queda en la barra'); await foto('mi-pago', m);
  const cel = await pagina({ viewport: { width: 390, height: 844 } }); await cel.goto(`${base}/panel-4c1f6a.html#/op/gastos`); await cel.locator('#op-fin-mas').waitFor(); await cel.waitForTimeout(500); await foto('cel-gastos', cel); await cel.click('[data-gt=equipo]'); await cel.locator('.op-kv').first().waitFor(); await foto('cel-equipo', cel);
  await cel.goto(`${base}/panel-4c1f6a.html#/op/numeros`); await cel.locator('#op-res .fuerte').waitFor(); await foto('cel-resultado', cel);
  for (const t of ['tok-equipo', 'tok-cotizador']) { const o = await pagina({ viewport: { width: 1280, height: 900 } }, t); o.setDefaultTimeout(8000); await o.goto(`${base}/panel-4c1f6a.html`, { waitUntil: 'networkidle' }); await o.evaluate(() => { location.hash = '#/op/gastos'; }); await o.locator('#op-tabs a').first().waitFor(); assert.equal(await o.locator('#op-fin-mas, #op-res').count(), 0); assert.doesNotMatch(await o.locator('#op-tabs').innerText(), /Gastos/); assert.equal(await o.locator('.nav [data-seccion="op"] [data-op-nombre]').textContent(), t === 'tok-cotizador' ? 'Ventas' : 'Operación'); }
  assert.deepEqual(errores, []); console.log('ok · finanzas en el navegador');
} catch (e) { for (const c of nav.contexts()) await foto('falla-' + nav.contexts().indexOf(c), c.pages()[0]).catch(() => {}); console.error(e, errores); process.exitCode = 1; }
await nav.close(); banco.kill();
