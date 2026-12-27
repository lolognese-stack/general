// Finanzas (migración 106): gastos, equipo con comisiones, liquidaciones y resultado del mes. Solo admin.
// Uso: node crm/probar-finanzas.mjs
import assert from 'node:assert/strict';
import { baseCompleta, TOKENS } from './banco/base.mjs';
import { onRequest } from '../functions/api/op/[[ruta]].js';
import { onRequestGet as miPagoApi } from '../functions/api/mi-pago.js';

// Reloj fijo: 15 de enero de 2027 al mediodía de Perú. `ir` lo mueve.
const Real = Date; let ahora = Real.parse('2027-01-15T17:00:00Z');
globalThis.Date = class extends Real { constructor(...a) { super(...(a.length ? a : [ahora])); } static now() { return ahora; } };
const ir = (iso) => { ahora = Real.parse(iso); };

const { DB, env } = baseCompleta();
const sql = (q, ...v) => DB.sqlite.prepare(q).run(...v);
sql('DELETE FROM ct_pedido_estados'); sql('PRAGMA foreign_keys = OFF'); sql('DELETE FROM ct_pedidos'); sql('DELETE FROM anuncios_dia'); sql('DELETE FROM anuncios_mensajes_dia'); sql('DELETE FROM gastos_marketing');
const pedir = async (metodo, ruta, body, rol = 'admin') => {
  const [r, qs = ''] = ruta.split('?');
  const x = await onRequest({ env, params: { ruta: r.split('/') }, request: new Request(`http://x/api/op/${r}?${qs}`, { method: metodo, headers: { 'x-crm-token': TOKENS[rol], 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }) });
  return { s: x.status, d: await x.json() };
};
const ok = async (...a) => { const r = await pedir(...a); assert.ok(r.s < 300, `${a[0]} ${a[1]} → ${r.s} ${JSON.stringify(r.d)}`); return r.d; };
const venta = (id, { mes = '2026-12', asesor = null, total = 200000, general = null, mio = null, estado = 'confirmada' } = {}) => {
  sql(`INSERT INTO ventas (id, origen, producto_slug, producto_nombre, fecha_inicio, moneda, total_centavos, sena_centavos, nombre, email, estado, asesor, creado_en, actualizado_en)
    VALUES (?, 'manual', 'x', 'Viaje', '2099-05-19', 'USD', ?, 0, ?, 'x@x.test', ?, ?, ?, '')`, id, total, id, estado, asesor, `${mes}-10T15:00:00.000Z`);
  if (mio !== null) sql(`INSERT INTO venta_ganancias (venta_id, monto_cent, general_cent, actualizado_en) VALUES (?, ?, ?, '')`, id, mio, general);
};
const pago = (id, cent, fecha, medio = 'Transferencia', tipo = 'saldo') => Number(sql(`INSERT INTO venta_pagos (venta_id, tipo, monto_centavos, moneda, proveedor, registrado_por, creado_en, fecha_pago) VALUES (?, ?, ?, 'USD', ?, 'panel', ?, ?)`, id, tipo, cent, medio, fecha, fecha).lastInsertRowid);
const pedido = (nombre, { cuando = '2026-12-10 15:00:00', por = 'Caro', fecha = '2027-05-01' } = {}) => Number(sql(`INSERT INTO ct_pedidos (nombre, fecha_inicio, pasajeros, creado_por, creado_en) VALUES (?, ?, 2, ?, ?)`, nombre, fecha, por, cuando).lastInsertRowid);
const res = (mes) => ok('GET', 'finanzas/resultado?mes=' + mes);
const costo = (r, k) => r.costos.find((c) => c.clave === k);
const eq = async (mes, nombre = 'Caro') => (await ok('GET', 'finanzas/equipo?mes=' + mes)).personas.find((p) => p.nombre === nombre);

// ----- permisos -----
for (const rol of ['cliente', 'cotizador', 'operativo']) for (const [m, r] of [['GET', 'finanzas/resultado'], ['GET', 'finanzas/equipo'], ['GET', 'finanzas/gastos'], ['POST', 'finanzas/gastos'], ['GET', 'gastos'], ['PUT', 'fijos']]) assert.equal((await pedir(m, r, m === 'GET' ? null : {}, rol)).s, 403, `${rol} no entra a ${m} ${r}`);

// ----- gastos y fijos -----
const g = { concepto: 'Canva', monto_cent: 3001, tipo: 'Software', pagador: 'agencia', fecha: '2026-12-05' };
await ok('POST', 'finanzas/gastos', g); await ok('POST', 'finanzas/gastos', { ...g, concepto: 'Contador', monto_cent: 5000, tipo: 'Otros', pagador: 'yo', fecha: '2026-12-31' });
for (const mal of [{ monto_cent: 0 }, { monto_cent: 1.5 }, { fecha: '2026-11-30' }, { fecha: '2027-02-31' }, { tipo: 'Publicidad' }, { pagador: 'nadie' }, { concepto: ' ' }]) assert.equal((await pedir('POST', 'finanzas/gastos', { ...g, ...mal })).s, 400, JSON.stringify(mal));
let r = await res('2026-12');
assert.equal(costo(r, 'gastos').total_cent, 8001); assert.equal(costo(r, 'gastos').mio_cent, 1501 + 5000, 'de la agencia resta la mitad; lo mío, entero');
assert.equal(costo(await res('2027-01'), 'gastos').total_cent, 0, 'el gasto del 31 no cae en dos meses');
await ok('POST', 'finanzas/fijos', { concepto: 'Hosting', monto_cent: 2000, tipo: 'Software', pagador: 'yo', dia: 31, desde: '2026-12' });
r = await ok('GET', 'finanzas/gastos?mes=2026-12'); const fijo = r.fijos[0].id; assert.deepEqual(r.pendientes, [fijo]);
assert.equal((await res('2026-12')).falta.fijos, 1);
for (let i = 0; i < 2; i++) await ok('POST', `finanzas/fijos/${fijo}/confirmar`, { mes: '2027-02' });
r = await ok('GET', 'finanzas/gastos?mes=2027-02'); assert.deepEqual(r.gastos.map((x) => x.fecha), ['2027-02-28'], 'confirmar dos veces no duplica, y el día 31 cae en el último del mes');
await ok('DELETE', 'finanzas/gastos/' + r.gastos[0].id); await ok('DELETE', 'finanzas/fijos/' + fijo);

// ----- ganancia, pasarela y marketing -----
venta('sin asesor', { mio: 10000, general: 20000 }); venta('sin cargar');
const tarjeta = pago('sin asesor', 200000, '2026-12-11', 'Tarjeta (POS)');
sql(`INSERT INTO anuncios_dia (fecha, inversion, actualizado_en) VALUES ('2026-12-03', 10.5, '')`); sql(`INSERT INTO anuncios_mensajes_dia (fecha, inversion, actualizado_en) VALUES ('2026-12-03', 5, '')`); sql(`INSERT INTO gastos_marketing (mes, concepto, monto_usd, creado_en) VALUES ('2026-12', 'Editor', 4.5, '')`);
r = await res('2026-12');
assert.equal(r.ganancia_cent, 10000); assert.deepEqual([r.falta.ganancia[0].id, r.falta.pasarela[0].id], ['sin cargar', 'sin asesor']);
assert.deepEqual([costo(r, 'marketing').total_cent, costo(r, 'marketing').mio_cent], [2000, 1000], 'suma las dos planillas de anuncios y los otros gastos');
await ok('PUT', 'finanzas/marketing', { pagador: 'yo' }); assert.equal(costo(await res('2026-12'), 'marketing').mio_cent, 2000); await ok('PUT', 'finanzas/marketing', { pagador: 'agencia' });
assert.equal((await pedir('PATCH', 'pagos/' + tarjeta, { comision_pasarela_cent: 200001 })).s, 400);
await ok('PATCH', 'pagos/' + tarjeta, { comision_pasarela_cent: 600 }, 'cliente');
r = await res('2026-12'); assert.equal(r.falta.pasarela.length, 0); assert.equal(costo(r, 'pasarela').mio_cent, 300);
assert.equal(r.queda_cent, 10000 - 6501 - 1000 - 300);
venta('con link', { mes: '2027-01', mio: 0 });
await ok('POST', 'ventas/con link/pagos', { tipo: 'saldo', monto_centavos: 5000, medio: 'PayPal', comision_pasarela_cent: 250, fecha_pago: '2027-01-12' });
assert.equal(costo(await res('2027-01'), 'pasarela').total_cent, 250); assert.equal((await pedir('POST', 'ventas/con link/pagos', { monto_centavos: 100, medio: 'PayPal', comision_pasarela_cent: 101 })).s, 400);

// ----- persona y esquema -----
const base = { desde: '2026-12', pagador: 'yo', fijo_cent: 30000, fijo_dia: 5, escalones: [{ desde: 3, monto_cent: 10000 }, { desde: 2, monto_cent: 4000 }], comision_pct: 10 };
for (const mal of [{ desde: '2026-11' }, { fijo_cent: 0 }, { comision_pct: 101 }, { escalones: [{ desde: 2, monto_cent: 5 }, { desde: 2, monto_cent: 6 }] }, { escalones: [{ desde: 2, monto_cent: 5 }, { desde: 3, monto_cent: 5 }] }, { fijo_cent: null, escalones: [], comision_pct: null }]) assert.equal((await pedir('POST', 'finanzas/personas', { nombre: 'X', ...base, ...mal })).s, 400, JSON.stringify(mal));
const { id: caro } = await ok('POST', 'finanzas/personas', { nombre: 'Caro', ...base });
assert.equal((await pedir('POST', 'finanzas/personas', { nombre: ' cárO', ...base })).s, 409);

// ----- bono: pedidos -----
pedido('Ana'); pedido('Ana', { fecha: '2027-05-20' }); pedido('Ana', { fecha: '2027-09-01' }); pedido('Beto', { fecha: null }); pedido('Prueba web'); pedido('Zoe', { por: 'caro prueba' });
pedido('Fin de año', { cuando: '2027-01-01 03:00:00' });   // 31/12 a las 22 en Perú
const ajeno = pedido('Dora', { por: 'Lorenzo' });
let q = (await eq('2026-12')).liquidacion; assert.equal(q.pedidos_n, 3, 'Ana cuenta por mayo y septiembre, más el del 31 a la noche'); assert.equal(q.bono_cent, 10000, 'el escalón más alto, no la suma');
await ok('PUT', 'finanzas/pedidos/' + ajeno, { responsable: 'Caro' }); assert.equal((await eq('2026-12')).liquidacion.pedidos_n, 4);
await ok('PUT', 'finanzas/pedidos/' + ajeno, { responsable: 'Lorenzo' });

// ----- comisión -----
venta('enero', { asesor: 'Caro', mio: 150000 });            // vendida en diciembre, termina de pagar en enero
pago('enero', 100000, '2026-12-12', 'Yape', 'sena');
let p = await eq('2026-12'); assert.equal(p.liquidacion.comision_cent, 0); assert.deepEqual(p.por_cobrar.map((x) => x.cent), [15000]);
r = await res('2026-12'); assert.equal(costo(r, 'equipo').mio_cent, 30000 + 10000 + 15000, 'la comisión resta en el mes de la venta aunque no se haya cobrado');
pago('enero', 100000, '2027-01-08');
assert.equal((await eq('2026-12')).liquidacion.comision_cent, 0); assert.equal((await eq('2027-01')).liquidacion.comision_cent, 15000, 'se paga en el mes en que el cliente terminó');
assert.equal(costo(await res('2027-01'), 'equipo').mio_cent, 30000, 'y en enero no vuelve a restar');

// ----- lo que ve ella -----
const { clave } = await ok('POST', `finanzas/personas/${caro}/clave`, {});
const mio = async (k) => { const x = await miPagoApi({ env, request: new Request('http://x/api/mi-pago', { headers: { 'x-crm-token': k } }) }); return { s: x.status, d: await x.json() }; };
for (const k of ['', 'otra', TOKENS.admin]) assert.equal((await mio(k)).s, 401);
assert.equal((await onRequest({ env, params: { ruta: ['ventas'] }, request: new Request('http://x/api/op/ventas', { headers: { 'x-crm-token': clave } }) })).status, 401, 'su clave no abre el CRM');
assert.doesNotMatch(JSON.stringify(DB.sqlite.prepare('SELECT * FROM fin_personas').all()), new RegExp(clave), 'la clave no queda guardada');
venta('debe', { mes: '2027-01', asesor: 'Caro', mio: 40000 }); pedido('Eva', { cuando: '2027-01-05 15:00:00' });
let m = (await mio(clave)).d;
assert.deepEqual([m.fijo_cent, m.pedidos_n, m.bono_cent, m.comision_cent, m.por_cobrar_cent, m.total_cent], [30000, 1, 0, 15000, 4000, 45000]);
assert.equal(m.pedidos_al_ritmo, 2, '1 pedido en 15 días = 2 en 31'); assert.equal(m.proyeccion_cent, 45000 + 4000 + 4000); assert.deepEqual(m.proximo, { faltan: 1, suma_cent: 4000 });
assert.doesNotMatch(JSON.stringify(m), /150000|debe|enero|ganancia|venta/, 'ni ventas ni la ganancia del dueño');

// ----- cierre -----
const liq = (mes, accion, b = {}) => pedir('POST', `finanzas/personas/${caro}/${mes}/${accion}`, b);
assert.equal((await liq('2027-01', 'cerrar')).s, 409, 'no se cierra un mes en curso'); assert.equal((await liq('2026-12', 'pagar')).s, 409);
assert.equal((await liq('2026-12', 'ajuste', { ajuste_cent: -500 })).s, 400, 'el ajuste lleva motivo'); assert.equal((await liq('2026-12', 'ajuste', { ajuste_cent: -500, motivo: 'Adelanto' })).s, 200);
assert.equal((await liq('2026-12', 'cerrar')).s, 200); assert.equal((await eq('2026-12')).liquidacion.total_cent, 39500);
pedido('Tarde', { cuando: '2026-12-20 15:00:00', fecha: '2027-11-01' }); assert.equal((await eq('2026-12')).liquidacion.pedidos_n, 3, 'cerrado queda fijo');
assert.equal((await pedir('PUT', `finanzas/personas/${caro}/esquema`, { ...base, comision_pct: 50 })).s, 409, 'no se cambia un mes cerrado');
await ok('PUT', `finanzas/personas/${caro}/esquema`, { ...base, desde: '2027-02', comision_pct: 50 }); assert.equal((await eq('2027-01')).liquidacion.comision_cent, 15000, 'el esquema nuevo no toca lo anterior');
assert.equal((await liq('2026-12', 'reabrir')).s, 200); assert.equal((await liq('2026-12', 'cerrar')).s, 200); assert.equal((await liq('2026-12', 'pagar')).s, 200); assert.equal((await liq('2026-12', 'reabrir')).s, 409, 'pagado no se reabre');

ir('2027-02-10T17:00:00Z');
assert.equal((await liq('2027-01', 'cerrar')).s, 200);
await ok('PUT', 'ganancias/enero', { monto_cent: 10 }); assert.equal((await eq('2027-01')).liquidacion.comision_cent, 15000); assert.equal((await eq('2027-02')).liquidacion.comision_cent, 0, 'una venta liquidada no se vuelve a pagar');
await ok('PATCH', 'ventas/enero', { asesor: 'Otra' });
sql("UPDATE ventas SET estado = 'cancelada', cancelada_en = '2027-02-05T15:00:00Z' WHERE id = 'enero'");
q = (await eq('2027-02')).liquidacion; assert.equal(q.comision_cent, -15000, 'si se cancela después, se descuenta en la siguiente'); assert.equal(q.total_cent, 15000);
assert.equal(costo(await res('2026-12'), 'equipo').mio_cent, 39500, 'y diciembre deja de cargar esa comisión');
ir('2027-03-02T17:00:00Z'); assert.equal((await liq('2027-02', 'cerrar')).s, 200); assert.equal((await eq('2027-03')).liquidacion.comision_cent, 0, 'se descuenta una sola vez');
// Terminó de pagar en un mes ya cerrado (se cargó tarde): entra en el primero abierto.
pago('debe', 200000, '2027-01-20'); assert.equal((await eq('2027-03')).liquidacion.comision_cent, 4000);
// Baja: deja de cobrar fijo y bono, pero no pierde lo que ya vendió.
assert.equal((await pedir('PUT', `finanzas/personas/${caro}/baja`, { mes: '2027-01' })).s, 409); await ok('PUT', `finanzas/personas/${caro}/baja`, { mes: '2027-02' });
q = (await eq('2027-03')).liquidacion; assert.deepEqual([q.fijo_cent, q.comision_cent], [0, 4000]);
await ok('DELETE', `finanzas/personas/${caro}/clave`); assert.equal((await mio(clave)).s, 401);

// ----- año -----
const a = await ok('GET', 'finanzas/anio?anio=2027'); assert.deepEqual(a.meses.map((x) => x.mes), ['2027-01', '2027-02', '2027-03']); assert.deepEqual((await ok('GET', 'finanzas/anio?anio=2026')).meses.map((x) => x.mes), ['2026-12']);
assert.equal((await res('2026-11')).antes_de_empezar, true); assert.equal((await res('2027-01')).anterior.mes, '2026-12');
console.log('ok · finanzas');
