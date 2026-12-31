// Prueba en navegador de Operación (Álvaro, en el celular): Hoy, Calendario, Viajes, un viaje entero, problemas, mensajes e ideas,
// y qué ve cada rol. El banco y el navegador creen que es el 15 de abril de 2027.
// Uso: node crm/banco/navegar-operacion.mjs <carpeta-de-capturas>      (necesita playwright)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const salida = process.argv[2] || '.', puerto = 8700 + Math.floor(Math.random() * 90), base = `http://127.0.0.1:${puerto}`, AHORA = Date.parse('2027-04-15T17:00:00Z');
const reloj = `data:text/javascript,const R=Date,d=${AHORA}-R.now();globalThis.Date=class extends R{constructor(...a){super(...(a.length?a:[R.now()+d]))}static now(){return R.now()+d}}`;
const banco = spawn(process.execPath, ['--no-warnings', '--import', reloj, fileURLToPath(new URL('./servidor.mjs', import.meta.url)), String(puerto)], { stdio: ['ignore', 'ignore', 'inherit'] });
process.on('exit', () => banco.kill());
for (let i = 0; i < 100; i++) { try { await fetch(base + '/api/yo'); break; } catch { await new Promise((r) => setTimeout(r, 150)); } }

const venta = (id, nro, nombre, desde, hasta, estado = 'sena_pagada', pago = 60000) => `INSERT INTO ventas (id, nro, origen, producto_slug, producto_nombre, fecha_inicio, fecha_fin, adultos, total_centavos, sena_centavos, nombre, email, whatsapp, estado, creado_en, actualizado_en)
  VALUES ('${id}', ${nro}, 'manual', 'x', 'Cusco y Machu Picchu', '2027-${desde}', '2027-${hasta}', 2, 180000, 60000, '${nombre}', 'x@x.test', '+51900000${nro}', '${estado}', '2027-04-01T12:00:00.000Z', '2027-04-01T12:00:00.000Z');
  ${pago ? `INSERT INTO venta_pagos (venta_id, tipo, monto_centavos, moneda, proveedor, registrado_por, creado_en, fecha_pago) VALUES ('${id}', 'sena', ${pago}, 'USD', 'Yape', 'panel', '', '2027-04-01');` : ''}`;
const serv = (v, tipo, desc, fecha, x = {}) => `INSERT INTO venta_servicios (venta_id, tipo, descripcion, fecha, fecha_fin, hora, aerolinea, numero_vuelo, hora_llegada, circuito_mp, estado, creado_en, actualizado_en)
  VALUES ('${v}', '${tipo}', '${desc}', '2027-${fecha}', ${x.fin ? `'2027-${x.fin}'` : 'NULL'}, ${x.hora ? `'${x.hora}'` : 'NULL'}, ${x.aer ? `'${x.aer}'` : 'NULL'}, ${x.vuelo ? `'${x.vuelo}'` : 'NULL'}, ${x.llega ? `'${x.llega}'` : 'NULL'}, ${x.mp ? `'${x.mp}'` : 'NULL'}, '${x.estado || 'pendiente'}', '', '');`;
const sql = await fetch(base + '/__banco/sql', { method: 'POST', body: `DELETE FROM ventas; UPDATE op_config SET valor = '{"dias_entradas":null,"dias_hotel":30,"dias_llegada":15,"desde":"2027-04-01"}' WHERE clave = 'operacion';
  ${venta('a', 41, 'Mireia Puig', '04-15', '04-19')} ${serv('a', 'vuelo', 'Vuelo Lima a Cusco', '04-15', { hora: '12:40', aer: 'LATAM', vuelo: 'LA2047', llega: '14:05' })} ${serv('a', 'traslado', 'Traslado aeropuerto a hotel', '04-15', { hora: '14:20', estado: 'confirmado' })} ${serv('a', 'hotel', 'Hotel Tierra Viva', '04-15', { fin: '04-19', estado: 'confirmado' })} ${serv('a', 'tour', 'Machu Picchu Full Day', '04-17', { mp: '2-A', hora: '09:00' })}
  ${venta('b', 42, 'Danilo Rossi', '04-13', '04-18', 'sena_pagada', 180000)} ${serv('b', 'hotel', 'Hotel Casa Andina', '04-13', { fin: '04-18', estado: 'confirmado' })} ${serv('b', 'tour', 'Machu Picchu Full Day', '04-16', { mp: '1-B', hora: '08:00', estado: 'confirmado' })}
  ${venta('c', 43, 'Ana Souza', '05-08', '05-12')} ${serv('c', 'hotel', 'Hotel Tierra Viva', '05-08', { fin: '05-12' })} ${serv('c', 'tour', 'Machu Picchu Full Day', '05-10', { mp: '3-A' })} ${serv('c', 'tour', 'City tour Cusco', '05-09', { hora: '13:00' })}
  ${venta('d', 44, 'Tom Baker', '06-02', '06-06', 'pendiente_pago', 0)} ${serv('d', 'tour', 'Machu Picchu Full Day', '06-04')}
  ${venta('z', 30, 'Viaje Pasado', '03-02', '03-06')}` });
assert.ok(sql.ok, await sql.text());

const { chromium } = createRequire(import.meta.url)('playwright');
const nav = await chromium.launch(), errores = [];
const pagina = async (token, w = 390, h = 844, nombre = token === 'tok-admin' ? 'Goat' : 'Álvaro') => {
  const c = await nav.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: w < 500 }); await c.clock.setFixedTime(AHORA);
  await c.addInitScript(([t, u]) => { try { localStorage.setItem('crm_token', t); if (!localStorage.getItem('crm_usuario')) localStorage.setItem('crm_usuario', u); localStorage.setItem('app_avisos_visto', '1'); } catch (e) {} }, [token, nombre]);
  const p = await c.newPage(); p.setDefaultTimeout(12000); p.on('pageerror', (e) => errores.push(String(e))); return p;
};
const p = await pagina('tok-cotizador');
const foto = (n, q = p) => q.screenshot({ path: path.join(salida, n + '.png'), fullPage: true });
const ir = async (r, q = p) => { await q.evaluate((h) => { location.hash = h; }, '#/operacion/' + r); };
const dlg = p.locator('dialog[open]').last(), listo = (t, q = p) => q.locator('.op-toast', { hasText: t }).last().waitFor();
const guardar = () => dlg.locator('button.btn-primary').click();
const ancho = async (q = p) => assert.ok(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'nada se va de costado');
const cuerpo = p.locator('#on-body');

try {
  // Entra y cae directo en Hoy
  await p.goto(`${base}/panel-4c1f6a.html#/operacion/hoy`, { waitUntil: 'networkidle' });
  await cuerpo.locator('h3', { hasText: 'Llegan' }).waitFor(); await ancho(); await foto('hoy');
  let t = await cuerpo.innerText();
  assert.match(t, /14:05[\s\S]*Mireia Puig[\s\S]*LA2047/); assert.match(t, /Danilo Rossi[\s\S]*circuito 1-B/); assert.doesNotMatch(t, /Viaje Pasado/); assert.doesNotMatch(t, /Tom Baker/, 'sin seña no hay nada en rojo');

  await ir('calendario'); await p.locator('.on-grilla').waitFor(); await ancho(); await foto('calendario');
  assert.match(await cuerpo.innerText(), /Llega: Mireia Puig/); await p.click('[data-d="2027-04-17"]'); await cuerpo.getByText('Machu Picchu: Mireia Puig').waitFor();
  await p.click('[data-m="1"]'); await p.locator('.on-mes h3', { hasText: 'mayo' }).waitFor();
  await p.click('#on-google'); assert.match(await dlg.locator('input').inputValue(), /\/api\/op\/ics\?k=/); await foto('google'); await dlg.locator('[data-cerrar]').first().click();

  await ir('viajes'); await p.locator('#on-vl .on-fila').first().waitFor(); await ancho(); await foto('viajes');
  assert.equal(await p.locator('#on-vl .on-fila').count(), 4); assert.match(await cuerpo.innerText(), /Tom Baker\s*sin seña/);
  await p.fill('#on-q', 'souza'); assert.equal(await p.locator('#on-vl .on-fila').count(), 1); await p.click('#on-vl .on-fila');

  // Un viaje entero
  await p.locator('#on-chat').waitFor(); await ancho(); await foto('viaje');
  await p.locator('[data-ed=llegada]').click(); await dlg.locator('[name=llegada_hora]').fill('10:30'); await dlg.locator('[name=llegada_vuelo]').fill('H25001'); await foto('llegada'); await guardar(); await listo('Guardado');
  assert.match(await cuerpo.innerText(), /10:30 · H25001/);
  await p.locator('[data-c=entrada_mp][data-e=listo]').click(); await p.locator('[data-c=entrada_mp][data-e=listo][aria-pressed=true]').waitFor();
  await p.locator('[data-r=entrada_mp]').click(); await dlg.locator('[name=codigo]').fill('MP-77'); await dlg.locator('[name=responsable]').selectOption('goat'); await dlg.locator('[name=archivo]').setInputFiles({ name: 'entrada.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') }); await foto('reserva'); await guardar();
  await cuerpo.getByText('código MP-77 · con archivo · lo hace Goat').waitFor();
  await p.click('#on-pago'); await dlg.locator('[name=monto]').waitFor(); await dlg.locator('[name=monto]').fill('200'); await foto('pago'); await guardar(); await listo('Pago registrado'); await cuerpo.getByText(/pagó US\$\s?800/).waitFor();
  await p.locator('[data-s]', { hasText: 'City tour' }).click(); await dlg.locator('[name=guia]').fill('Rosa Quispe'); await dlg.locator('[name=guia_tel]').fill('+51 900 111 222'); await guardar(); await cuerpo.locator('a[href="tel:+51900111222"]').waitFor();
  await p.locator('[data-ed=notas]').click(); await dlg.locator('[name=notas]').fill('Celíaca'); await guardar(); await cuerpo.getByText('Celíaca').waitFor();
  await p.locator('[data-msj]', { hasText: 'día de Machu Picchu' }).click(); assert.match(await dlg.locator('textarea').inputValue(), /Hola Ana![\s\S]*lunes 10 de mayo[\s\S]*circuito 3-A/); await foto('mensaje'); await dlg.locator('[data-cerrar]').first().click();
  await p.click('#on-prob'); await dlg.locator('textarea').fill('El hotel no encuentra la reserva'); await guardar(); await listo('Quedó anotado'); await cuerpo.getByText('Problema abierto').waitFor(); await foto('viaje-final');
  assert.doesNotMatch(await cuerpo.innerText(), /costo|ganancia/i);
  const ficha = await p.evaluate(async () => (await fetch('/api/op/ventas/c', { headers: { 'x-crm-token': 'tok-cotizador' } })).text()); assert.doesNotMatch(ficha, /costo_cent|ganancia_/, 'los costos no viajan al celular de Álvaro');

  // Ideas: Álvaro escribe, Goat contesta
  await p.click('#on-idea'); await dlg.locator('textarea').fill('Ver el clima de cada día'); await guardar(); await listo('Idea guardada');
  await ir('ideas'); await p.locator('.on-idea', { hasText: 'desde un viaje' }).waitFor(); assert.equal(await p.locator('[data-i]').count(), 0);
  await p.fill('#on-if textarea', 'Buscar por hotel'); await p.click('#on-if .btn-primary'); await p.locator('.on-idea', { hasText: 'Buscar por hotel' }).waitFor(); await ancho(); await foto('ideas');

  const g = await pagina('tok-admin', 1280, 900); await g.goto(`${base}/panel-4c1f6a.html#/operacion/hoy`, { waitUntil: 'networkidle' });
  await g.locator('.on-alerta', { hasText: 'El hotel no encuentra' }).waitFor(); await foto('goat-hoy', g);
  assert.equal(await g.locator('#nav-operacion').isVisible(), true); assert.equal(await g.locator('.nav [data-op-nombre]').first().textContent(), 'Finanzas');
  await g.locator('[data-res]').click(); await listo('Resuelto', g);
  await ir('viaje/c', g); await g.locator('#on-chat').waitFor(); await foto('goat-viaje', g);
  await ir('ideas', g); await g.locator('[data-i]').first().selectOption('en_marcha'); await listo('Guardado', g);
  await g.evaluate(() => { location.hash = '#/op/ajustes'; }); await g.locator('[name=oper_hotel]').fill('20'); await g.locator('[name=oper_hotel]').scrollIntoViewIfNeeded(); await foto('ajustes', g);

  // Con el nombre Lorenzo, Operación no está en el menú (compu y celular); Finanzas sí, y el link de un aviso le abre igual
  for (const [w, h] of [[1280, 900], [390, 844]]) {
    const l = await pagina('tok-admin', w, h, 'Lorenzo'); await l.goto(`${base}/panel-4c1f6a.html${w < 500 ? '?app=1' : ''}#/op/ventas`, { waitUntil: 'networkidle' });
    await l.locator('#view-op:not([hidden]) #op-body').waitFor(); if (w > 500) await l.hover('.rail'); await l.waitForTimeout(500); await foto('lorenzo-menu-' + w, l);
    assert.equal(await l.locator('#nav-operacion').isVisible(), false, 'Lorenzo ' + w); assert.equal(await l.locator('.nav [data-seccion="op"]').evaluate((b) => b.hidden), false);
    if (w < 500) { await l.click('.app-mas-btn'); assert.doesNotMatch(await l.locator('.app-hoja').innerText(), /Operación/); await foto('lorenzo-mas', l); continue; }
    await ir('viaje/c', l); await l.locator('#on-chat').waitFor();
    await l.evaluate(() => window.crmSoy.poner('Álvaro')); assert.equal(await l.locator('#nav-operacion').isVisible(), true, 'al cambiar de nombre vuelve');
    await l.evaluate(() => window.crmSoy.poner('Lorenzo')); assert.equal(await l.locator('#nav-operacion').isVisible(), false);
  }

  // Finanzas y ventas siguen en su lugar; el equipo y los guías no entran a Operación
  await p.evaluate(() => { location.hash = '#/op/venta/c'; }); await p.locator('#view-op:not([hidden]) #op-body').getByText('Ana Souza').first().waitFor(); assert.equal(await p.locator('#view-operacion').isVisible(), false);
  for (const rol of ['tok-equipo', 'tok-operativo']) {
    const o = await pagina(rol, 1280, 900); await o.goto(`${base}/panel-4c1f6a.html#/operacion/hoy`, { waitUntil: 'networkidle' });
    assert.equal(await o.locator('#nav-operacion').isVisible(), false, rol); assert.equal(await o.locator('#view-operacion').isVisible(), false, rol);
    assert.equal(await o.evaluate(async (k) => (await fetch('/api/op/operacion/hoy', { headers: { 'x-crm-token': k } })).status, rol), 403, rol);
  }
  assert.deepEqual(errores, []); console.log('ok · Operación en el navegador');
} catch (e) { let i = 0; for (const c of nav.contexts()) await foto('falla-' + i++, c.pages()[0]).catch(() => {}); console.error(e, errores); process.exitCode = 1; }
await nav.close(); banco.kill();
