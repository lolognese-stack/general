// Condiciones de pago del 31/12/2026 y respeto de las propuestas ya enviadas. Uso: node crm/probar-condiciones-pago.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { baseCompleta } from './banco/base.mjs';
import { renderPagina, hoyLima } from '../functions/_lib/propuesta-pagina.js';
import { generarPropuesta, publicarPropuesta, servirPropuesta, vistaPropuesta } from '../functions/_lib/ct-propuestas.js';

let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e); process.exit(1); } };
const ulises = JSON.parse(fs.readFileSync(new URL('./fixtures/ulises-datos.json', import.meta.url), 'utf8'));
// La nota del precio de Ulises tiene el saldo escrito a mano: no sale del config, se saca para esta prueba.
const conMP = { ...ulises, precio: { ...ulises.precio, nota: '', copy: '' }, tags: [...new Set([...(ulises.tags || []), 'machu-picchu'])] };
const pagina = (d, o = {}) => renderPagina(d, { slug: 'x', hoy: '2026-12-31', ...o });
const VIEJO = 'al llegar a Cusco', NUEVO = 'hasta 20 días antes de empezar el viaje';

await test('propuesta nueva: seña, saldo, 100 %, tarjeta, entradas y términos', () => {
  const h = pagina({ ...conMP, condiciones: 2 });
  assert.ok(!h.includes(VIEJO));
  assert.ok(h.includes('Abonas la seña del 50%') && h.includes(`El saldo se paga ${NUEVO}.`));
  assert.ok(h.includes('Si viajas en menos de 20 días, se paga el 100% al reservar.'));
  // 1.728,50 × 1,06: el 6 % va solo sobre la seña, no sobre los 3.457 del total
  assert.ok(h.includes('Con tarjeta se suma un 6%, solo sobre lo que pagas con tarjeta: serían USD 1,832.21.'));
  assert.ok(h.includes('te ofrecemos otro circuito, horario o día. Si ninguna opción te sirve, te devolvemos toda la seña.'));
  assert.ok(h.includes('href="/terminos/2026-12-31/"') && !h.includes('href="/terminos/"'));
  assert.ok(!/\{\S+\}%/.test(h.replace(/<(script|style)[\s\S]*?<\/\1>/g, '')), 'sin variables a la vista');
});

await test('menos de 20 días: 100 %; con 20 justos todavía es la seña', () => {
  const d = { ...conMP, condiciones: 2, viaje: { ...ulises.viaje, inicio: '2027-02-20' } };
  const v = pagina(d, { hoy: '2027-02-01' });   // 19 días
  assert.ok(v.includes('Pagas el 100%') && v.includes('USD 3,457 en total') && v.includes('serían USD 3,664.42'));
  assert.ok(!v.includes('Abonas la seña'));
  assert.ok(v.includes('"pago":{"señaPorcentaje":100,'));
  assert.ok(pagina(d, { hoy: '2027-01-31' }).includes('Abonas la seña del 50%'));   // 20 días
  const vieja = { ...d }; delete vieja.condiciones;
  assert.ok(pagina(vieja, { hoy: '2027-02-01' }).includes('Abonas la seña del 50%'), 'la anterior no cambia a 100 %');
});

await test('propuesta sin marca: lo que se le prometió', () => {
  const h = pagina(conMP);
  assert.ok(h.includes(`El saldo se paga ${VIEJO}.`) && !h.includes(NUEVO) && !h.includes('menos de 20 días'));
  assert.ok(h.includes('href="/terminos/"') && !h.includes('/terminos/2026-12-31/'));
  assert.ok(h.includes('"terminosVersion":"2026-11-11"'));
});

await test('el formulario de pasajeros (apagado) sigue la misma regla', () => {
  const f = (d) => pagina(d, { formularioMP: true }).match(/id="pm-ok"[\s\S]*?<\/div>/)[0];
  assert.ok(f({ ...conMP, condiciones: 2 }).includes(NUEVO));
  assert.ok(f(conMP).includes(VIEJO));
});

// ---------- en la base: publicar, rearmar y volver a publicar ----------
function base() {
  const { DB, env } = baseCompleta();
  const q = (s, ...a) => DB.sqlite.prepare(s).run(...a);
  const ped = Number(q(`INSERT INTO ct_pedidos (nombre, pasajeros, fecha_inicio, dias, destinos) VALUES ('Ana Prueba', 2, '2027-06-10', 2, '[{"ciudad":"Cusco","noches":1}]')`).lastInsertRowid);
  const cot = Number(q(`INSERT INTO ct_cotizaciones (pedido_id, version, estado, config_json) VALUES (?, 1, 'aprobada', '{"margen_pct":25,"tc_pen_por_usd":3.75,"recargo_tarjeta_pct":6,"igv_pct":18}')`, ped).lastInsertRowid);
  q(`INSERT INTO ct_lineas (cotizacion_id, dia, tipo, descripcion, cantidad, pasajeros, neto_cent, venta_cent, pisado_venta, pisado_neto) VALUES (?, 1, 'manual', 'City tour en Cusco', 1, 2, 10000, 20000, 1, 1)`, cot);
  const fila = () => DB.sqlite.prepare('SELECT * FROM ct_propuestas WHERE pedido_id = ? ORDER BY id DESC').get(ped);
  const publicar = async () => { const r = await publicarPropuesta(env, fila().id, {}, 'Prueba'); const j = await r.json(); assert.equal(r.status, 200, JSON.stringify(j)); };
  const ver = async () => (await (await servirPropuesta(env, fila().slug)).text()) + (await (await servirPropuesta(env, fila().slug, { reservar: true })).text());
  return { DB, env, ped, fila, publicar, ver, q };
}
const sinMarca = (b, col) => { const d = JSON.parse(b.fila()[col]); delete d.condiciones; b.q(`UPDATE ct_propuestas SET ${col} = ? WHERE id = ?`, JSON.stringify(d), b.fila().id); };

await test('una propuesta nueva se publica con las condiciones nuevas', async () => {
  const b = base(); await generarPropuesta(b.env, b.ped, 'Prueba', { conIA: false }); await b.publicar();
  const h = await b.ver(); assert.ok(h.includes(NUEVO) && !h.includes(VIEJO));
});

await test('un borrador viejo que nunca se mandó sale con las nuevas, también en la vista previa', async () => {
  const b = base(); await generarPropuesta(b.env, b.ped, 'Prueba', { conIA: false }); sinMarca(b, 'borrador_json');
  assert.ok((await (await vistaPropuesta(b.env, b.fila().id, '', 'reservar')).json()).html.includes(NUEVO));
  await b.publicar(); assert.ok(!(await b.ver()).includes(VIEJO));
});

await test('una ya enviada conserva las suyas: sin tocar, rearmada, vuelta a publicar y retirada', async () => {
  const b = base(); await generarPropuesta(b.env, b.ped, 'Prueba', { conIA: false }); await b.publicar();
  sinMarca(b, 'datos_json'); sinMarca(b, 'borrador_json');
  const vieja = async (m) => { const h = await b.ver(); assert.ok(h.includes(VIEJO) && !h.includes(NUEVO), m); };
  await vieja('sin tocar');
  await generarPropuesta(b.env, b.ped, 'Prueba', { conIA: false }); await b.publicar(); await vieja('rearmada');
  const d = JSON.parse(b.fila().borrador_json); d.condiciones = 2;   // aunque el borrador traiga la marca por error
  b.q('UPDATE ct_propuestas SET borrador_json = ? WHERE id = ?', JSON.stringify(d), b.fila().id);
  await b.publicar(); await vieja('marca de más');
  b.q(`UPDATE ct_propuestas SET estado = 'retirada' WHERE id = ?`, b.fila().id);
  await b.publicar(); await vieja('retirada y publicada otra vez');
});

console.log(`condiciones de pago: ${n} pruebas OK (${hoyLima()})`);
