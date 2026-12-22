// Precio cambiado a mano y recargo por tarjeta al crear una venta (migración 099).
// Uso: node crm/probar-venta-recargo.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { baseCompleta, TOKENS } from './banco/base.mjs';
import { onRequest as op } from '../functions/api/op/[[ruta]].js';
import { onRequest as ct } from '../functions/api/ct/[[ruta]].js';
import { onRequestPost as crearVenta } from '../functions/api/ventas.js';
import { onRequestPatch as editarVenta, onRequestGet as verVenta, onRequestDelete as borrarVenta } from '../functions/api/ventas/[id].js';
import { onRequestPost as pagar } from '../functions/api/ventas/[id]/pagos.js';

const { DB, env } = baseCompleta();
const pedir = async (fn, metodo, url, body, params) => {
  const r = await fn({ request: new Request('http://x' + url, { method: metodo, headers: { 'x-crm-token': TOKENS.admin, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env, params });
  return { status: r.status, d: await r.json() };
};
const enOp = (metodo, ruta, body) => pedir(op, metodo, '/api/op/' + ruta, body, { ruta: ruta.split('/') });
async function cotizacion() {
  const p = (await pedir(ct, 'POST', '/api/ct/pedidos', { nombre: 'Ana', pasajeros: 2, destinos: [{ ciudad: 'Cusco', noches: 2 }], fecha_inicio: '2027-05-10', dias: 3, categoria_hotel: 'sin_hotel' }, { ruta: ['pedidos'] })).d;
  await pedir(ct, 'POST', `/api/ct/cotizaciones/${p.cotizacion_id}/lineas`, { dia: 1, tipo: 'manual', descripcion: 'City tour', neto: '800' }, { ruta: ['cotizaciones', String(p.cotizacion_id), 'lineas'] });
  return p.cotizacion_id;
}
const desde = async (extra) => enOp('POST', 'ventas/desde-cotizacion', { cotizacion_id: await cotizacion(), forzar: true, ...extra });

test('el recargo vigente queda en 6 %', async () => { assert.equal((await enOp('GET', 'config')).d.recargo_tarjeta_pct, 6); });

test('desde cotización: precio a mano + 6 %; la seña sale del precio nuevo y el total no incluye el recargo', async () => {
  const { status, d } = await desde({ total_centavos: 90000, con_tarjeta: true, sena_pct: 50 });
  assert.equal(status, 201);
  assert.equal(d.venta.total_centavos, 90000); assert.equal(d.venta.sena_centavos, 45000); assert.equal(d.venta.recargo_tarjeta_pct, 6);
  assert.ok(d.eventos.some((e) => /precio cambiado: la cotización daba/.test(e.detalle) && /6% de recargo/.test(e.detalle)));
  const cot = DB.sqlite.prepare('SELECT total_venta_cent FROM ct_cotizaciones WHERE id = ?').get(d.venta.ct_cotizacion_id);
  assert.notEqual(cot.total_venta_cent, 90000);
});
test('desde cotización: sin precio usa el de la cotización; sin marcar queda null; desmarcado queda 0', async () => {
  const a = (await desde({})).d.venta;
  assert.equal(a.total_centavos, DB.sqlite.prepare('SELECT total_venta_cent t FROM ct_cotizaciones WHERE id = ?').get(a.ct_cotizacion_id).t);
  assert.equal(a.recargo_tarjeta_pct, null);
  assert.equal((await desde({ con_tarjeta: false })).d.venta.recargo_tarjeta_pct, 0);
});
test('desde cotización: precio 0 o negativo no pasa', async () => {
  for (const total_centavos of [0, -100]) assert.equal((await desde({ total_centavos })).status, 400);
});
test('Cobros: se puede cambiar la marca; reenviar la misma no cambia el % vendido', async () => {
  const v = (await desde({ con_tarjeta: true })).d.venta;
  DB.sqlite.prepare('UPDATE ventas SET recargo_tarjeta_pct = 5 WHERE id = ?').run(v.id);
  assert.equal((await enOp('PATCH', `ventas/${v.id}`, { con_tarjeta: 'si' })).d.venta.recargo_tarjeta_pct, 5);
  assert.equal((await enOp('PATCH', `ventas/${v.id}`, { con_tarjeta: 'no' })).d.venta.recargo_tarjeta_pct, 0);
  assert.equal((await enOp('PATCH', `ventas/${v.id}`, { con_tarjeta: '' })).d.venta.recargo_tarjeta_pct, null);
});
test('Nueva venta a mano: guarda la marca, el pago con tarjeta anota el recargo aparte y la transferencia no', async () => {
  const { status, d } = await pedir(crearVenta, 'POST', '/api/ventas', { nombre: 'Luis', producto_nombre: 'Cusco', fecha_inicio: '2027-06-01', total_centavos: 100000, sena_pct: 30, con_tarjeta: 'si' });
  assert.equal(status, 201); assert.equal(d.recargo_tarjeta_pct, 6); assert.equal(d.total_centavos, 100000);
  const p = { id: d.id };
  const r = await pedir(pagar, 'POST', '/x', { tipo: 'sena', monto_centavos: 30000, proveedor: 'paypal' }, p);
  assert.equal(r.d.pagado_centavos, 30000);
  await pedir(pagar, 'POST', '/x', { tipo: 'saldo', monto_centavos: 10000, proveedor: 'transferencia' }, p);
  assert.deepEqual(DB.sqlite.prepare('SELECT recargo_centavos r FROM venta_pagos WHERE venta_id = ? ORDER BY id').all(d.id).map((x) => x.r), [1800, 0]);
  assert.equal((await pedir(editarVenta, 'PATCH', '/x', { con_tarjeta: 'no' }, p)).d.recargo_tarjeta_pct, 0);
});
test('archivos: la ficha de la venta los lista sin traer el contenido y se borran con la venta', async () => {
  const v = (await pedir(crearVenta, 'POST', '/api/ventas', { nombre: 'Eva', producto_nombre: 'Cusco', fecha_inicio: '2027-06-01', total_centavos: 5000 })).d;
  await enOp('POST', `ventas/${v.id}/archivos`, { nombre: 'mapi.pdf', mime: 'application/pdf', b64: 'JVBERi0=', tipo: 'Entrada Machu Picchu', categoria: 'viaje' });
  const { archivos } = (await pedir(verVenta, 'GET', '/x', null, { id: v.id })).d;
  assert.equal(archivos.length, 1); assert.equal(archivos[0].tipo, 'Entrada Machu Picchu'); assert.ok(!('datos_b64' in archivos[0]));
  assert.equal((await pedir(borrarVenta, 'DELETE', '/x', { confirmar: 'Eva' }, { id: v.id })).status, 200);
  assert.equal(DB.sqlite.prepare('SELECT COUNT(*) n FROM op_archivos WHERE venta_id = ?').get(v.id).n, 0);
});
