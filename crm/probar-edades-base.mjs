// Prueba con base (D1 de mentira) de las tarifas por edad: pedido con adultos y menores, cotización, edición y tarifa de menor.
// Correr: node crm/probar-edades-base.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { abrirD1 } from './banco/d1.mjs';
import { crearPedido, editarPedido, rearmar, vistaCotizacion } from '../functions/_lib/ct-cotizaciones.js';
import { guardarTarifa } from '../functions/_lib/ct-tarifas.js';

const aqui = path.dirname(fileURLToPath(import.meta.url));
let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e); process.exit(1); } };

const db = abrirD1();
db.sqlite.exec('CREATE TABLE IF NOT EXISTS leads (id INTEGER PRIMARY KEY, nombre TEXT)');
for (const f of fs.readdirSync(aqui).filter((x) => /^migracion-0(5[89]|6[0-8])-/.test(x)).sort()) db.cargar(path.join(aqui, f));
db.sqlite.exec(`ALTER TABLE ct_tarifas ADD COLUMN tipo_pax TEXT NOT NULL DEFAULT 'general'; ALTER TABLE ct_pedidos ADD COLUMN tipo_pax TEXT;`);   // lo que agrega la 070
const env = { DB: db };
const res = async (r) => ({ status: r.status, ...(await r.json()) });

// Catálogo: PeruRail (75% a los niños por regla pública), entrada MP (sin tarifa de menor cargada) y un hotel.
const q = db.sqlite;
q.exec(`INSERT INTO ct_config (clave, valor) VALUES ('margen_pct','25'),('tc_pen_por_usd','3.75'),('recargo_tarjeta_pct','5'),('igv_pct','18')`);
q.exec(`INSERT INTO ct_servicios (id, clave, nombre, ciudad, tipo, duracion) VALUES
  (1, 'tren|cusco|perurail expedition', 'PeruRail Expedition Ollantaytambo - Aguas Calientes', 'Cusco', 'tren', '1D'),
  (2, 'entrada|cusco|entrada machu picchu', 'Entrada Machu Picchu', 'Cusco', 'entrada', '1D')`);
q.exec(`INSERT INTO ct_tarifas (servicio_id, neto_cent, moneda, pax_desde, pax_hasta, temporada, vigente_desde, vigente_hasta) VALUES
  (1, 10000, 'USD', 1, NULL, 'todas', '2026-01-01', '2027-12-31'), (2, 15200, 'USD', 1, NULL, 'todas', '2026-01-01', '2027-12-31')`);
q.exec(`INSERT INTO ct_hoteles (id, clave, nombre, ciudad, categoria) VALUES (1, 'cusco|confort|wayra', 'Hotel Wayra', 'Cusco', 'confort')`);
q.exec(`INSERT INTO ct_hotel_tarifas (hotel_id, habitacion, neto_cent, moneda, temporada, vigente_desde, vigente_hasta) VALUES
  (1, 'DBL', 10000, 'USD', 'todas', '2026-01-01', '2027-12-31'), (1, 'SGL', 8500, 'USD', 'todas', '2026-01-01', '2027-12-31'), (1, 'TPL', 13000, 'USD', 'todas', '2026-01-01', '2027-12-31')`);

const pedido = (extra = {}) => ({ nombre: 'Familia Pérez', pais: 'Argentina', fecha_inicio: '2027-03-10', dias: 4, destinos: [{ ciudad: 'Cusco', noches: 3 }],
  categoria_hotel: 'confort', servicios: [1, 2], ...extra });
const lineasDe = (v, tipo) => v.lineas.filter((l) => l.tipo === tipo);

let pedidoId, cotId;
await test('se crea un pedido con 2 adultos y 2 menores: queda el total y la edad de cada uno', async () => {
  const r = await res(await crearPedido(env, pedido({ adultos: 2, menores: '7, 1' }), 'test'));
  assert.equal(r.ok, true, JSON.stringify(r));
  pedidoId = r.id; cotId = r.cotizacion_id;
  const p = q.prepare('SELECT * FROM ct_pedidos WHERE id = ?').get(pedidoId);
  assert.deepEqual([p.pasajeros, p.adultos, p.menores], [4, 2, '[7,1]']);
});

await test('un pedido viejo (solo pasajeros) sigue funcionando: todos adultos', async () => {
  const r = await res(await crearPedido(env, pedido({ pasajeros: 2 }), 'test'));
  assert.equal(r.ok, true, JSON.stringify(r));
  const p = q.prepare('SELECT * FROM ct_pedidos WHERE id = ?').get(r.id);
  assert.deepEqual([p.pasajeros, p.adultos, p.menores], [2, 2, '[]']);
  const v = await vistaCotizacion(env, r.cotizacion_id);
  assert.equal(lineasDe(v, 'tren')[0].neto_cent, 20000);
  assert.equal(v.totales.venta_adultos_cent, null);
});

await test('datos mal puestos: menor sin adulto, edad fuera de rango', async () => {
  const sinAdulto = await res(await crearPedido(env, pedido({ adultos: 0, menores: '7' }), 'test'));
  assert.equal(sinAdulto.status, 400); assert.match(sinAdulto.error, /al menos un adulto/);
  const mala = await res(await crearPedido(env, pedido({ adultos: 2, menores: '7, 19' }), 'test'));
  assert.equal(mala.status, 400); assert.match(mala.error, /edad de los menores no válida: 19/);
});

await test('la cotización cobra el tren por edad: 2 adultos + niño de 7 al 75% + bebé gratis', async () => {
  const v = await vistaCotizacion(env, cotId);
  const tren = lineasDe(v, 'tren')[0];
  assert.equal(tren.neto_cent, 2 * 10000 + 7500);
  assert.equal(tren.venta_cent, Math.round(27500 * 1.25));
  assert.equal(tren.aviso_edad, null);
  assert.deepEqual(JSON.parse(tren.desglose).map((g) => [g.c, g.n]), [['adulto', 2], ['menor', 1], ['gratis', 1]]);
  assert.equal(v.pedido.adultos, 2); assert.deepEqual(v.pedido.menores, [7, 1]);
});

await test('la entrada a MP: el bebé no paga y el niño de 7 avisa que falta su tarifa (como adulto, sin bloquear)', async () => {
  const v = await vistaCotizacion(env, cotId);
  const mp = lineasDe(v, 'entrada')[0];
  assert.equal(mp.neto_cent, 3 * 15200);
  assert.match(mp.aviso_edad, /1 menor \(7 años\) sin tarifa de menor cargada/);
  assert.equal(mp.problema, null);
  assert.ok(v.pendientes.items.some((i) => i.tipo === 'aviso' && !i.bloquea && /sin tarifa de menor/.test(i.texto)));
  assert.equal(v.pendientes.items.filter((i) => i.bloquea).length, 0);
});

await test('el hotel avisa que hay menores; el total reparte venta de adultos y de menores', async () => {
  const v = await vistaCotizacion(env, cotId);
  assert.ok(lineasDe(v, 'hotel').every((l) => /menores/.test(l.aviso_edad)));
  assert.equal(v.totales.venta_adultos_cent + v.totales.venta_menores_cent, v.totales.venta_cent);
  assert.ok(v.totales.venta_menores_cent > 0);
});

await test('se carga la tarifa de menor de la entrada (3 a 17, USD 70): la usa y el aviso desaparece', async () => {
  const r = await res(await guardarTarifa(env, 'servicio', null, { servicio_id: 2, precio_neto: '70', moneda: 'USD', temporada: 'todas', vigente_desde: '2026-01-01', vigente_hasta: '2027-12-31', pax_desde: 1, edad_desde: 3, edad_hasta: 17 }, 'test'));
  assert.equal(r.ok, true, JSON.stringify(r));
  const v = await vistaCotizacion(env, cotId);
  const mp = lineasDe(v, 'entrada')[0];
  assert.equal(mp.neto_cent, 2 * 15200 + 7000);   // bebé gratis, niño USD 70
  assert.equal(mp.aviso_edad, null);
});

await test('tarifa de menor: no se pisa con la de adulto, sí con otra de menor que cubre las mismas edades', async () => {
  const base = { servicio_id: 2, precio_neto: '60', moneda: 'USD', temporada: 'todas', vigente_desde: '2026-01-01', vigente_hasta: '2027-12-31', pax_desde: 1 };
  const choca = await res(await guardarTarifa(env, 'servicio', null, { ...base, edad_desde: 10, edad_hasta: 12 }, 'test'));
  assert.equal(choca.status, 409);
  const mal = await res(await guardarTarifa(env, 'servicio', null, { ...base, edad_desde: 12, edad_hasta: 3 }, 'test'));
  assert.equal(mal.status, 400); assert.match(mal.error, /edad desde/);
});

await test('al editar el pedido (sin mandar menores) se conservan; al mandarlos vacíos se van', async () => {
  const body = pedido({ adultos: 2 });
  assert.equal((await res(await editarPedido(env, pedidoId, body, 'test'))).ok, true);
  assert.equal(q.prepare('SELECT menores FROM ct_pedidos WHERE id = ?').get(pedidoId).menores, '[7,1]');
  assert.equal((await res(await editarPedido(env, pedidoId, { ...body, menores: '' }, 'test'))).ok, true);
  const p = q.prepare('SELECT pasajeros, adultos, menores FROM ct_pedidos WHERE id = ?').get(pedidoId);
  assert.deepEqual([p.pasajeros, p.adultos, p.menores], [2, 2, '[]']);
  // Las líneas armadas guardan su cantidad de pasajeros: al cambiar quiénes viajan se rearma (igual que antes con "pasajeros").
  const nuevo = await res(await rearmar(env, pedidoId, 'test'));
  assert.equal(nuevo.ok, true, JSON.stringify(nuevo));
  const v = await vistaCotizacion(env, nuevo.cotizacion_id);
  assert.equal(lineasDe(v, 'tren')[0].neto_cent, 20000);
  assert.equal(lineasDe(v, 'tren')[0].desglose, null);
});

await test('cambiar solo la edad de un menor (misma cantidad) recalcula sin rearmar', async () => {
  const r = await res(await crearPedido(env, pedido({ adultos: 1, menores: '5' }), 'test'));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(lineasDe(await vistaCotizacion(env, r.cotizacion_id), 'tren')[0].neto_cent, 10000 + 7500);
  await editarPedido(env, r.id, pedido({ adultos: 1, menores: '13' }), 'test');   // de niño de tren a adulto
  assert.equal(lineasDe(await vistaCotizacion(env, r.cotizacion_id), 'tren')[0].neto_cent, 20000);
});

console.log(`${n} tests ok`);
