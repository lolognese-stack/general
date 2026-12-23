// Finanzas › Mis ganancias (migración 101): ganancia por venta, recojos y cuánto queda. Solo admin.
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
await borrarVenta(env, 'mireia', 'mireia');
({ d } = await pedir('GET', 'ganancias')); assert.equal(d.resumen.ganado, 0); assert.equal(d.resumen.recogido, 10000, 'borrar la venta no borra el recojo');
console.log('ok · mis ganancias y recojos');
