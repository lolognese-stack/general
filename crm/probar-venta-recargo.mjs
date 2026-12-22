// Total a mano, marca de recargo por tarjeta, plata ya recibida, archivos y borrado de ventas (migración 099).
// Uso: node crm/probar-venta-recargo.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { baseCompleta, TOKENS } from './banco/base.mjs';
import { onRequest as op } from '../functions/api/op/[[ruta]].js';
import { onRequest as ct } from '../functions/api/ct/[[ruta]].js';
import { onRequestPost as crearVenta } from '../functions/api/ventas.js';
import { onRequestGet as verVenta, onRequestDelete as borrarVenta } from '../functions/api/ventas/[id].js';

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

test('desde cotización: total a mano con la marca del 6 %; el total queda tal cual', async () => {
  const { status, d } = await desde({ total_centavos: 90000, con_tarjeta: true, sena_pct: 50 });
  assert.equal(status, 201);
  assert.equal(d.venta.total_centavos, 90000); assert.equal(d.venta.sena_centavos, 45000); assert.equal(d.venta.recargo_tarjeta_pct, 6);
  assert.ok(d.eventos.some((e) => /precio cambiado: la cotización daba/.test(e.detalle) && /ya incluye el 6%/.test(e.detalle)));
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
test('Nueva venta a mano: total tal cual y lo recibido entra como pago, sin recargo aparte', async () => {
  const base = { nombre: 'Luis', producto_nombre: 'Cusco', fecha_inicio: '2027-06-01', total_centavos: 106000, sena_pct: 30, con_tarjeta: 'si' };
  const { status, d } = await pedir(crearVenta, 'POST', '/api/ventas', { ...base, recibido_centavos: 106000, medio: 'transferencia' });
  assert.equal(status, 201); assert.equal(d.recargo_tarjeta_pct, 6); assert.equal(d.total_centavos, 106000);
  assert.equal(d.pagado_centavos, 106000); assert.equal(d.saldo_centavos, 0); assert.equal(d.estado, 'sena_pagada');
  assert.equal(DB.sqlite.prepare('SELECT recargo_centavos r FROM venta_pagos WHERE venta_id = ?').get(d.id).r, 0);
  assert.equal((await pedir(crearVenta, 'POST', '/api/ventas', { ...base, recibido_centavos: 0 })).d.estado, 'pendiente_pago');
  assert.equal((await pedir(crearVenta, 'POST', '/api/ventas', { ...base, recibido_centavos: 106001, medio: 'yape' })).status, 400);
  assert.equal((await pedir(crearVenta, 'POST', '/api/ventas', { ...base, recibido_centavos: 100 })).status, 400);
});
test('desde cotización: lo recibido en parte deja el saldo que falta', async () => {
  const d = (await desde({ total_centavos: 90000, recibido_centavos: 40000, medio: 'Yape' })).d;
  assert.equal(d.plata.pagado, 40000); assert.equal(d.plata.saldo, 50000); assert.equal(d.pagos[0].recargo_centavos, 0); assert.ok(d.pagos[0].recibo_num > 0);
});
test('borrar una venta con pagos: admin y equipo, con el nombre; se va todo lo suyo, el gasto queda y el pedido se puede vender otra vez', async () => {
  const v = (await desde({ total_centavos: 90000, recibido_centavos: 90000, medio: 'Yape' })).d.venta;
  DB.sqlite.prepare(`INSERT INTO op_gastos (fecha, total_cent, total_usd_cent, venta_id, creado_en, actualizado_en) VALUES ('2027-01-01', 5000, 5000, ?, '', '')`).run(v.id);
  assert.equal((await enOp('DELETE', `ventas/${v.id}`, { confirmar: 'Otro' })).status, 400);
  const r = await op({ request: new Request('http://x', { method: 'DELETE', headers: { 'x-crm-token': TOKENS.cotizador }, body: JSON.stringify({ confirmar: 'Ana' }) }), env, params: { ruta: ['ventas', v.id] } });
  assert.equal(r.status, 403);
  const eq = await op({ request: new Request('http://x', { method: 'DELETE', headers: { 'x-crm-token': TOKENS.cliente }, body: JSON.stringify({ confirmar: ' ana ' }) }), env, params: { ruta: ['ventas', v.id] } });
  assert.equal(eq.status, 200);
  for (const t of ['venta_pagos', 'venta_servicios', 'venta_eventos', 'op_gastos']) assert.equal(DB.sqlite.prepare(`SELECT COUNT(*) n FROM ${t} WHERE venta_id = ?`).get(v.id).n, 0, t);
  assert.equal(DB.sqlite.prepare('SELECT COUNT(*) n FROM op_gastos').get().n, 1);
  assert.equal(DB.sqlite.prepare('SELECT estado e FROM ct_pedidos WHERE id = ?').get(v.ct_pedido_id).e, 'aprobada');
  assert.equal((await enOp('POST', 'ventas/desde-cotizacion', { cotizacion_id: v.ct_cotizacion_id, forzar: true })).status, 201);
});
test('archivos: la ficha de la venta los lista sin traer el contenido y se borran con la venta', async () => {
  const v = (await pedir(crearVenta, 'POST', '/api/ventas', { nombre: 'Eva', producto_nombre: 'Cusco', fecha_inicio: '2027-06-01', total_centavos: 5000 })).d;
  await enOp('POST', `ventas/${v.id}/archivos`, { nombre: 'mapi.pdf', mime: 'application/pdf', b64: 'JVBERi0=', tipo: 'Entrada Machu Picchu', categoria: 'viaje' });
  const { archivos } = (await pedir(verVenta, 'GET', '/x', null, { id: v.id })).d;
  assert.equal(archivos.length, 1); assert.equal(archivos[0].tipo, 'Entrada Machu Picchu'); assert.ok(!('datos_b64' in archivos[0]));
  assert.equal((await pedir(borrarVenta, 'DELETE', '/x', { confirmar: 'Eva' }, { id: v.id })).status, 200);
  assert.equal(DB.sqlite.prepare('SELECT COUNT(*) n FROM op_archivos WHERE venta_id = ?').get(v.id).n, 0);
});
