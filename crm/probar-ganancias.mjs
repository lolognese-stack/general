// Operación › Mi parte (migraciones 101 a 103): ganancia por venta, recojos y cuánto queda. Solo admin.
// Uso: node crm/probar-ganancias.mjs
import assert from 'node:assert/strict';
import { baseCompleta, TOKENS } from './banco/base.mjs';
import { borrarVenta } from '../functions/_lib/ventas.js';
import { onRequest } from '../functions/api/op/[[ruta]].js';

const { DB, env } = baseCompleta();
const venta = (id, { origen = 'manual', estado = 'pagada', total = 100000, moneda = 'USD' } = {}) => DB.sqlite.prepare(`INSERT INTO ventas (id, origen, producto_slug, producto_nombre, fecha_inicio, moneda, total_centavos, sena_centavos, nombre, email, estado, creado_en, actualizado_en)
  VALUES (?, ?, 'x', 'Viaje', '2099-05-19', ?, ?, 0, ?, 'x@x.test', ?, '2026-12-19', '2026-12-19')`).run(id, origen, moneda, total, id, estado);
const pedir = async (metodo, ruta, body, rol = 'admin') => {
  const r = await onRequest({ env, params: { ruta: ruta.split('/') }, request: new Request('http://x/api/op/' + ruta, { method: metodo, headers: { 'x-crm-token': TOKENS[rol], 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }) });
  return { s: r.status, d: await r.json() };
};
const gana = (id, monto_cent) => pedir('PUT', 'ganancias/' + id, { monto_cent });
venta('mireia'); venta('danilo', { total: 50000 }); venta('carrito', { origen: 'web', estado: 'pendiente_pago' }); venta('cancelada', { estado: 'cancelada' });
DB.sqlite.prepare(`INSERT INTO venta_pagos (venta_id, tipo, monto_centavos, moneda, proveedor, registrado_por, creado_en) VALUES ('mireia', 'saldo', 100000, 'USD', 'otro', 'panel', '2026-12-19')`).run();

for (const rol of ['cliente', 'cotizador', 'operativo']) for (const [m, r, b] of [['GET', 'ganancias'], ['PUT', 'ganancias/mireia', { monto_cent: 1 }], ['POST', 'recojos', { monto_cent: 1, fecha: '2026-12-20' }], ['DELETE', 'recojos/1']]) assert.equal((await pedir(m, r, b, rol)).s, 403, `${rol} no entra a ${m} ${r}`);

let { d } = await pedir('GET', 'ganancias');
assert.deepEqual(d.ventas.map((v) => v.id).sort(), ['danilo', 'mireia'], 'sin canceladas ni reservas web sin pagar');
assert.equal(d.resumen.sin_ganancia, 2); assert.equal(d.resumen.por_recoger, 0);

await gana('mireia', 20000); ({ d } = await gana('danilo', 8000));
assert.equal(d.resumen.ganado, 28000); assert.equal(d.resumen.sin_cobrar, 8000, 'solo la de Danilo está sin cobrar'); assert.equal(d.resumen.sin_ganancia, 0);
({ d } = await gana('mireia', 25000)); assert.equal(d.resumen.ganado, 33000, 'corregir reemplaza, no suma');
assert.equal((await gana('mireia', 100001)).s, 400); assert.equal((await gana('mireia', -1)).s, 400); assert.equal((await gana('mireia', 'x')).s, 400); assert.equal((await gana('nadie', 1)).s, 404);
({ d } = await gana('danilo', 0)); assert.equal(d.resumen.sin_ganancia, 0, 'cero es una ganancia cargada');
({ d } = await gana('danilo', null)); assert.equal(d.resumen.sin_ganancia, 1);

// Ganancia general: la del dueño es la mitad, salvo que escriba otra.
const par = async (general_cent, monto_cent) => { const q = await pedir('PUT', 'ganancias/danilo', { general_cent, monto_cent }); const v = q.d.ventas?.find((z) => z.id === 'danilo'); return v ? [v.general_cent, v.ganancia_cent] : q.s; };
assert.deepEqual(await par(9001, null), [9001, 4501]); assert.deepEqual(await par(9000, 3000), [9000, 3000]);
for (const [g, m] of [[9000, 9001], [50001, null], [-1, null], [1.5, null]]) assert.equal(await par(g, m), 400);
assert.deepEqual(await par(null, null), [null, null]);

({ d } = await pedir('POST', 'recojos', { monto_cent: 10000, fecha: '2026-12-20', medio: 'Efectivo', nota: 'Diciembre' }));
assert.equal(d.resumen.por_recoger, 15000); assert.equal(d.recojos[0].medio, 'Efectivo');
({ d } = await pedir('POST', 'recojos', { monto_cent: 20000, fecha: '2020-01-05' }));
assert.equal(d.resumen.por_recoger, -5000, 'se puede recoger de más'); assert.deepEqual(d.recojos.map((x) => x.fecha), ['2026-12-20', '2020-01-05']);
for (const b of [{ monto_cent: 0, fecha: '2026-12-20' }, { monto_cent: 1.5, fecha: '2026-12-20' }, { monto_cent: 100, fecha: '2026-02-31' }, { monto_cent: 100 }]) assert.equal((await pedir('POST', 'recojos', b)).s, 400);
({ d } = await pedir('DELETE', 'recojos/' + d.recojos[1].id)); assert.equal(d.resumen.por_recoger, 15000);

// Cómo voy usa la ganancia escrita; el equipo no la recibe.
const rep = 'reportes?por=mes&desde=2026-01-01&hasta=2026-12-31';
const conQ = async (rol, ruta) => { const [r, qs] = ruta.split('?'); return (await onRequest({ env, params: { ruta: r.split('/') }, request: new Request(`http://x/api/op/${r}?${qs}`, { headers: { 'x-crm-token': TOKENS[rol] } }) })).json(); };
const num = await conQ('admin', 'numeros?mes=2026-12'); assert.equal(num.ganancia, 25000); assert.equal(num.sin_ganancia, 2, 'faltan Danilo y la reserva web');
const [fila] = (await conQ('admin', rep)).filas; assert.equal(fila.ganancia, 25000); assert.equal(fila.con_ganancia, 1); assert.equal(fila.vendido_con_ganancia, 100000); assert.equal(fila.ventas, 3);
for (const r of ['numeros?mes=2026-12', rep]) assert.doesNotMatch(JSON.stringify(await conQ('cliente', r)), /ganancia|utilidad/, 'el equipo no recibe ganancias en ' + r);
for (const rol of ['cliente', 'cotizador', 'operativo']) assert.doesNotMatch(JSON.stringify([(await pedir('GET', 'ventas', null, rol)).d, (await pedir('GET', 'ventas/mireia', null, rol)).d]), /monto_cent"|ganancia_cent|25000/, `${rol} no recibe la ganancia escrita`);

// El Excel de la venta: ganancia por servicio.
venta('excel', { total: 104000 });
const serv = (desc, tipo, costo, precio, extra = {}) => Number(DB.sqlite.prepare(`INSERT INTO venta_servicios (venta_id, dia, tipo, descripcion, costo_cent, venta_cent, estado, del_pasajero, creado_en, actualizado_en)
  VALUES ('excel', 1, ?, ?, ?, ?, ?, ?, '', '')`).run(tipo, desc, costo, precio, extra.estado || 'pendiente', extra.pasajero || 0).lastInsertRowid);
const hotel = serv('Hotel', 'hotel', 6000, 6000), tour = serv('Tour', 'tour', 20000, 30000), auto = serv('Auto', 'otro', 0, 62000);
serv('Cancelado', 'tour', 1, 9, { estado: 'cancelado' }); serv('Vuelo suyo', 'vuelo', 0, 0, { pasajero: 1 });
for (const rol of ['cliente', 'cotizador', 'operativo']) for (const m of ['GET', 'PUT']) assert.equal((await pedir(m, 'ganancias/excel/detalle', m === 'PUT' ? { lineas: [] } : null, rol)).s, 403);
const det = async () => (await pedir('GET', 'ganancias/excel/detalle')).d;
let x = await det();
assert.deepEqual(x.lineas.map((l) => [l.id, l.general_cent, l.ganancia_cent]), [[tour, 10000, 5000], [auto, null, null], [hotel, null, null], [0, null, null]], 'sugiere precio menos costo y la mitad; sin costo o costo = precio queda en blanco; hoteles al final');
assert.equal(x.lineas[3].precio_cent, 6000, 'la diferencia con el total de la venta');
const guardar = (o) => pedir('PUT', 'ganancias/excel/detalle', { lineas: Object.entries(o).map(([id, monto_cent]) => ({ id: Number(id), monto_cent })) });
const antes = DB.sqlite.prepare('SELECT costo_cent, venta_cent FROM venta_servicios ORDER BY id').all();
({ d } = await guardar({ [tour]: 9000, [auto]: 12000, [hotel]: null, 0: null }));
const fx = () => d.ventas.find((v) => v.id === 'excel');
assert.equal(fx().ganancia_cent, 21000); assert.equal(fx().con_detalle, true);
assert.deepEqual(DB.sqlite.prepare('SELECT costo_cent, venta_cent FROM venta_servicios ORDER BY id').all(), antes, 'no toca los servicios');
x = await det(); assert.equal(x.guardado, true); assert.deepEqual(x.lineas.map((l) => l.ganancia_cent), [9000, 12000, null, null]);
assert.deepEqual(x.lineas.map((l) => l.general_cent), [10000, null, null, null], 'lo guardado sin general muestra la de la cotización'); assert.equal(fx().general_cent, null);
const guardar2 = (o) => pedir('PUT', 'ganancias/excel/detalle', { lineas: Object.entries(o).map(([id, [general_cent, monto_cent]]) => ({ id: Number(id), general_cent, monto_cent })) });
({ d } = await guardar2({ [tour]: [12000, null], [auto]: [20000, 7000], [hotel]: [null, null] }));
assert.deepEqual([fx().general_cent, fx().ganancia_cent], [32000, 13000]); x = await det();
assert.deepEqual(x.lineas.map((l) => [l.general_cent, l.ganancia_cent]), [[12000, 6000], [20000, 7000], [null, null], [null, null]]);
for (const v of [[30001, null], [1000, 1001], [1.5, null]]) assert.equal((await guardar2({ [tour]: v })).s, 400);
assert.equal((await guardar2({ [tour]: [-2000, null], [auto]: [20000, null] })).s, 200, 'un servicio puede ir a pérdida');
({ d } = await guardar({ [tour]: 9000, [auto]: 12000 }));
assert.equal((await gana('excel', 5)).s, 409, 'con Excel, el total no se escribe aparte');
for (const [o, s] of [[{ [tour]: 30001 }, 400], [{ [tour]: 1.5 }, 400], [{ [tour]: -1 }, 400], [{}, 400], [{ [tour]: null }, 400], [{ 99999: 1 }, 409]]) assert.equal((await guardar(o)).s, s);
({ d } = await pedir('GET', 'ganancias')); assert.equal(fx().ganancia_cent, 21000, 'lo rechazado no cambia nada');
await pedir('PATCH', 'servicios/' + auto, { estado: 'cancelado' }); ({ d } = await pedir('GET', 'ganancias')); assert.equal(fx().ganancia_cent, 9000, 'un servicio cancelado deja de sumar');
await pedir('DELETE', 'servicios/' + tour); ({ d } = await pedir('GET', 'ganancias')); assert.equal(fx().ganancia_cent, 0);
await borrarVenta(env, 'excel', 'excel'); assert.equal(DB.sqlite.prepare('SELECT COUNT(*) n FROM venta_servicio_ganancias').get().n, 0);
venta('descuento', { total: 25000 }); DB.sqlite.prepare("INSERT INTO venta_servicios (venta_id, tipo, descripcion, costo_cent, venta_cent, creado_en, actualizado_en) VALUES ('descuento', 'tour', 'T', 20000, 30000, '', '')").run();
assert.deepEqual((await pedir('GET', 'ganancias/descuento/detalle')).d.lineas.map((l) => l.ganancia_cent), [5000, -2500], 'el descuento sale de la ganancia');

await borrarVenta(env, 'mireia', 'mireia');
({ d } = await pedir('GET', 'ganancias')); assert.equal(d.resumen.ganado, 0); assert.equal(d.resumen.recogido, 10000, 'borrar la venta no borra el recojo');
console.log('ok · mis ganancias y recojos');
