// Operación de Álvaro (#/operacion, migración 107): cómo se arma cada viaje, el semáforo, las reservas, quién entra y los avisos.
// Uso: node crm/probar-operacion.mjs
import assert from 'node:assert/strict';
import { baseCompleta, TOKENS } from './banco/base.mjs';
import { onRequest } from '../functions/api/op/[[ruta]].js';
import { avisosVentaNueva, avisoManana, machuDe } from '../functions/_lib/operacion.js';
import { borrarVenta } from '../functions/_lib/ventas.js';
import { hoyLima, sumarDias } from '../functions/_lib/op.js';

const { DB, env } = baseCompleta();
env.PASAPORTES_KEY = Buffer.alloc(32, 7).toString('base64');
const run = (sql, ...a) => DB.sqlite.prepare(sql).run(...a), uno = (sql, ...a) => DB.sqlite.prepare(sql).get(...a);
const hoy = hoyLima(), dia = (n) => sumarDias(hoy, n);
const pedir = async (metodo, ruta, body, rol = 'cotizador') => {
  const url = new URL('http://x/api/op/' + ruta);
  const r = await onRequest({ request: new Request(url, { method: metodo, headers: { 'x-crm-token': TOKENS[rol], 'x-crm-usuario': encodeURIComponent('Álvaro') }, body: body ? JSON.stringify(body) : undefined }), env, params: { ruta: url.pathname.replace('/api/op/', '').split('/') } });
  return { st: r.status, d: /json/.test(r.headers.get('content-type')) ? await r.json() : await r.text() };
};
const ok = async (...a) => { const r = await pedir(...a); assert.ok(r.st < 300, `${a[0]} ${a[1]}: ${r.st} ${JSON.stringify(r.d)}`); return r.d; };
const item = (v, clave) => v.reservas.find((x) => x.clave === clave);
const claves = (v) => v.reservas.map((x) => x.clave).sort();
const venta = (id, nombre, desde, hasta, { estado = 'sena_pagada', origen = 'manual', producto = 'Cusco', padre = null } = {}) =>
  run(`INSERT INTO ventas (id, origen, producto_slug, producto_nombre, fecha_inicio, fecha_fin, adultos, total_centavos, sena_centavos, nombre, email, estado, venta_padre_id, creado_en, actualizado_en)
    VALUES (?, ?, 'x', ?, ?, ?, 2, 100000, 50000, ?, 'x@x.test', ?, ?, ?, ?)`, id, origen, producto, desde, hasta, nombre, estado, padre, new Date().toISOString(), '');
const serv = (vid, tipo, desc, fecha, x = {}) => Number(run(`INSERT INTO venta_servicios (venta_id, tipo, descripcion, fecha, fecha_fin, hora, costo_cent, numero_vuelo, hora_llegada, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, 7777, ?, ?, '', '')`, vid, tipo, desc, fecha, x.fin || null, x.hora || null, x.vuelo || null, x.llega || null).lastInsertRowid);

// ---------- una cotización pasa a venta con su vuelo, su llegada y su circuito ----------
const ped = Number(run(`INSERT INTO ct_pedidos (nombre, fecha_inicio, dias, pasajeros, estado, categoria_hotel) VALUES ('Dana Ruiz', ?, 4, 2, 'aprobada', 'confort')`, dia(40)).lastInsertRowid);
const cot = Number(run(`INSERT INTO ct_cotizaciones (pedido_id, estado, total_venta_cent) VALUES (?, 'aprobada', 200000)`, ped).lastInsertRowid);
const linea = (d, tipo, desc, x = {}) => run(`INSERT INTO ct_lineas (cotizacion_id, dia, orden, tipo, descripcion, pasajeros, cantidad, neto_cent, venta_cent, aerolinea, numero_vuelo, hora_salida, hora_llegada, circuito_mp, horario) VALUES (?, ?, 0, ?, ?, 2, ?, 5000, 9000, ?, ?, ?, ?, ?, ?)`, cot, d, tipo, desc, x.noches || 1, x.aer || null, x.vuelo || null, x.sale || null, x.llega || null, x.circuito || null, x.horario || null);
linea(1, 'manual', 'Vuelo Lima a Cusco', { aer: 'LATAM', vuelo: 'LA2047', sale: '08:10', llega: '09:35' });
linea(1, 'hotel', 'Hotel Tierra Viva', { noches: 2 });
linea(3, 'tour', 'Machu Picchu Full Day', { circuito: '2-A', horario: '9:00 a 15:00' });
const dana = (await ok('POST', 'ventas/desde-cotizacion', { cotizacion_id: cot }, 'admin')).venta.id;
let v = await ok('GET', 'operacion/viajes/' + dana);
assert.deepEqual([v.llegada.hora, v.llegada.vuelo, v.llegada.falta], ['09:35', 'LATAM LA2047', false], 'la llegada sale de la cotización');
assert.deepEqual([v.mp.fecha, v.mp.circuito, v.mp.hora], [dia(42), '2-A', '09:00']);
assert.equal(v.sena, false); assert.equal(v.rojos, 0, 'sin seña no hay nada en rojo');
assert.equal(item(v, 'entrada_mp').estado, 'falta'); assert.equal(item(v, 'tren_ida').fecha, dia(42), 'full day: el tren de ida es el mismo día');
assert.deepEqual([item(v, 'noches:3').fecha, item(v, 'noches:3').hasta], [dia(42), dia(43)], 'avisa la noche sin hotel');

// ---------- la seña prende el rojo: entradas y tren ya, hotel a 30 días ----------
await ok('POST', `ventas/${dana}/pagos`, { monto_centavos: 100000, medio: 'Yape', tipo: 'sena' });
v = await ok('GET', 'operacion/viajes/' + dana);
const rojas = (x) => x.reservas.filter((r) => r.rojo).map((r) => r.tipo);
assert.equal(v.sena, true); assert.equal(v.saldo.falta, 100000);
assert.deepEqual([...new Set(rojas(v))].sort(), ['entrada', 'tren', 'vuelo'], 'a 40 días el hotel todavía no');
await ok('PUT', 'config', { operacion: { dias_entradas: '', dias_hotel: 45, dias_llegada: 15 } }, 'admin');
v = await ok('GET', 'operacion/viajes/' + dana); assert.ok(rojas(v).includes('hotel'), 'los días se cambian en Ajustes');
assert.equal((await pedir('PUT', 'config', { operacion: { dias_hotel: -1 } }, 'admin')).st, 400);
await ok('PUT', 'config', { operacion: { dias_entradas: null, dias_hotel: 30, dias_llegada: 15 } }, 'admin');
assert.ok(JSON.parse(uno(`SELECT valor FROM op_config WHERE clave = 'operacion'`).valor).desde, 'guardar Ajustes no pierde desde cuándo muestra');

// ---------- reservas ----------
v = await ok('PUT', `operacion/viajes/${dana}/reservas`, { clave: 'entrada_mp', estado: 'listo', codigo: 'MP-1', archivo: { nombre: 'e.pdf', mime: 'application/pdf', b64: 'aGE=' } });
assert.deepEqual([item(v, 'entrada_mp').estado, item(v, 'entrada_mp').codigo, item(v, 'entrada_mp').rojo], ['listo', 'MP-1', false]); assert.ok(item(v, 'entrada_mp').archivo_id);
const hotel = v.reservas.find((r) => r.tipo === 'hotel' && r.servicio_id);
v = await ok('PUT', `operacion/viajes/${dana}/reservas`, { clave: hotel.clave, estado: 'pedido', responsable: 'goat' });
assert.equal(uno('SELECT estado FROM venta_servicios WHERE id = ?', hotel.servicio_id).estado, 'reservado', 'la ficha de la venta dice lo mismo'); assert.equal(item(v, hotel.clave).responsable, 'goat');
assert.equal((await pedir('PUT', `operacion/viajes/${dana}/reservas`, { clave: hotel.clave, estado: 'no_va' })).st, 400, 'un servicio vendido no se saca desde acá');
v = await ok('PUT', `operacion/viajes/${dana}/reservas`, { clave: 'noches:3', estado: 'no_va' }); assert.equal(item(v, 'noches:3').rojo, false);
assert.equal((await pedir('PUT', `operacion/viajes/${dana}/reservas`, { clave: 'inventada', estado: 'listo' })).st, 404);
v = await ok('POST', `operacion/viajes/${dana}/reservas`, { titulo: 'Torta de cumpleaños', fecha: dia(41) }); assert.ok(v.reservas.some((r) => r.titulo === 'Torta de cumpleaños'));

// ---------- lo escrito a mano manda, y si cambia la fecha todo se corre ----------
v = await ok('PATCH', 'operacion/viajes/' + dana, { llegada_hora: '7:15', llegada_vuelo: 'H2 5001', notas: 'Celíaca' });
assert.deepEqual([v.llegada.hora, v.llegada.vuelo, v.notas], ['07:15', 'H2 5001', 'Celíaca']);
for (const malo of [{ llegada_hora: '25:00' }, { mp_circuito: '9-Z' }, { mp_fecha: 'mañana' }]) assert.equal((await pedir('PATCH', 'operacion/viajes/' + dana, malo)).st, 400);
await ok('PATCH', 'ventas/' + dana, { fecha_inicio: dia(50), fecha_fin: dia(53), correr_servicios: true }, 'admin');
v = await ok('GET', 'operacion/viajes/' + dana);
assert.equal(v.mp.fecha, dia(52)); assert.deepEqual([item(v, 'entrada_mp').estado, item(v, 'entrada_mp').era_para, item(v, 'entrada_mp').rojo], ['falta', dia(42), true], 'las entradas eran para otro día');
assert.equal(v.llegada.revisar, true); assert.ok(item(v, 'llegada'), 'pide confirmar los vuelos'); assert.equal(v.reservas.find((r) => r.titulo === 'Torta de cumpleaños').fecha, dia(51));
v = await ok('PATCH', 'operacion/viajes/' + dana, { llegada_hora: '10:00' }); assert.equal(v.llegada.revisar, false);

// ---------- otras formas de vender ----------
venta('suelta', 'Venta Suelta', dia(5), dia(8), { producto: 'Cusco y Machu Picchu 4 días' });
v = await ok('GET', 'operacion/viajes/suelta');
assert.deepEqual(claves(v), ['bus_mp', 'dia_mp', 'entrada_mp', 'llegada', 'noches:1', 'pasaportes', 'traslado_llegada', 'traslado_salida', 'tren_ida', 'tren_vuelta'], 'sin servicios cargados propone lo de siempre');
v = await ok('PATCH', 'operacion/viajes/suelta', { mp_fecha: dia(7), mp_circuito: '3-A' }); assert.equal(item(v, 'dia_mp'), undefined); assert.equal(item(v, 'entrada_mp').fecha, dia(7));
venta('fullday', 'Solo Un Día', dia(1), null, { producto: 'Machu Picchu Full Day' });
v = await ok('GET', 'operacion/viajes/fullday'); assert.equal(v.llegada.falta, false, 'un tour de un día no pide llegada'); assert.ok(!v.reservas.some((r) => ['hotel', 'traslado', 'llegada'].includes(r.tipo)));
venta('hija', 'Venta Suelta', dia(5), dia(8), { producto: 'Rafting (agregado 1)', padre: 'suelta', estado: 'pendiente_pago' }); serv('hija', 'tour', 'Rafting', dia(6));
v = await ok('GET', 'operacion/viajes/suelta'); assert.equal(v.saldo.falta, 200000, 'el saldo suma el agregado'); assert.ok(v.servicios.some((s) => s.descripcion === 'Rafting')); assert.equal((await ok('GET', 'operacion/viajes/hija')).id, 'suelta');
const f = (x) => machuDe([{ id: 1, tipo: 'tour', fecha: '2027-05-10', descripcion: 'x', ...x }]).map((m) => m.fecha);
assert.deepEqual(f({ tipo: 'paquete', descripcion: 'Valle Sagrado VIP + Machu Picchu 2D/1N' }), ['2027-05-11'], 'programa de dos días: entra el último');
assert.deepEqual(f({ tipo: 'paquete', descripcion: 'Perú clásico', ficha: [{ titulo: 'Lima' }, { titulo: 'Cusco' }, { titulo: 'Machu Picchu' }] }), ['2027-05-12'], 'lo dice la ficha');
assert.deepEqual([...f({ tipo: 'hotel', descripcion: 'Vista Machu Picchu' }), ...f({ tipo: 'traslado', descripcion: 'Traslado a Machu Picchu Pueblo' }), ...f({ tipo: 'tren', descripcion: 'Tren a Machu Picchu' })], []);
venta('trek', 'Camino Corto', dia(20), dia(23)); serv('trek', 'tour', 'Valle Sagrado + Machu Picchu 2D/1N', dia(21)); serv('trek', 'tren', 'Tren Expedition', dia(21), { hora: '06:40' });
v = await ok('GET', 'operacion/viajes/trek'); assert.deepEqual([item(v, 'tren_ida').fecha, item(v, 'tren_vuelta').fecha], [dia(21), dia(22)]);

// ---------- qué ventas entran ----------
venta('vieja', 'Ya Viajó', dia(-20), dia(-10)); venta('encurso', 'En Viaje', dia(-2), dia(2)); venta('carrito', 'Carrito', dia(9), dia(10), { origen: 'web', estado: 'pendiente_pago' }); venta('cancel', 'Canceló', dia(9), dia(12));
await ok('PUT', 'operacion/viajes/cancel/reservas', { clave: 'traslado_llegada', estado: 'listo' }); await ok('POST', 'ventas/cancel/cancelar', { motivo: 'x' }, 'admin');
const nombres = (await ok('GET', 'operacion/viajes')).map((x) => x.nombre);
assert.ok(nombres.includes('En Viaje')); for (const n of ['Ya Viajó', 'Carrito', 'Canceló']) assert.ok(!nombres.includes(n), n);
let h = await ok('GET', 'operacion/hoy');
assert.deepEqual(h.machu.map((x) => x.id), ['fullday']); assert.deepEqual(h.anular.map((x) => x.id), ['cancel'], 'avisa lo comprado de una venta cancelada');
await ok('POST', 'operacion/viajes/cancel/anulado'); h = await ok('GET', 'operacion/hoy'); assert.equal(h.anular.length, 0);
assert.ok(h.falta.every((x) => x.cosas.length));
const cal = await ok('GET', 'operacion/calendario?mes=' + dia(1).slice(0, 7)); assert.ok(cal.eventos.some((e) => e.tipo === 'machu' && e.venta_id === 'fullday')); assert.ok(!cal.eventos.some((e) => e.nombre === 'Ya Viajó'));

// ---------- guía, chofer y problemas ----------
const s1 = serv('encurso', 'tour', 'City Tour', hoy);
v = await ok('PATCH', 'operacion/servicios/' + s1, { guia: 'Rosa', guia_tel: '+51 900', hora: '8:00' }); assert.equal(v.servicios.find((s) => s.id === s1).guia, 'Rosa'); assert.equal(v.contactos[0].telefono, '+51 900');
v = await ok('POST', 'operacion/viajes/encurso/problemas', { texto: 'Perdió el tren' }); assert.equal(v.celulares, 0, 'dice si no le llegó a nadie'); assert.equal((await ok('GET', 'operacion/hoy')).problemas.length, 1);
await ok('POST', `operacion/problemas/${v.problemas[0].id}/resolver`); assert.equal((await ok('GET', 'operacion/hoy')).problemas.length, 0);

// ---------- ideas ----------
let ideas = await ok('POST', 'operacion/ideas', { texto: 'Que se vea el hotel', pantalla: 'Hoy', captura: { mime: 'image/png', b64: 'aGE=' } }); assert.deepEqual([ideas[0].estado, ideas[0].captura, ideas[0].pantalla], ['nueva', 1, 'Hoy']);
assert.equal((await pedir('PATCH', 'operacion/ideas/' + ideas[0].id, { estado: 'hecha' })).st, 403, 'el estado lo cambia Goat');
ideas = await ok('PATCH', 'operacion/ideas/' + ideas[0].id, { estado: 'en_marcha' }, 'admin'); assert.equal(ideas[0].estado, 'en_marcha'); assert.equal((await pedir('GET', `operacion/ideas/${ideas[0].id}/captura`)).st, 200);

// ---------- quién entra y qué ve ----------
for (const rol of ['cliente', 'operativo']) assert.equal((await pedir('GET', 'operacion/hoy', null, rol)).st, 403, rol);
const costos = /costo_|ganancia|7777/;
for (const r of ['ventas/' + dana, 'ventas/encurso', 'ventas?filtro=todas', 'hoy', 'operacion/viajes/encurso', 'operacion/hoy']) assert.doesNotMatch(JSON.stringify(await ok('GET', r)), costos, 'Álvaro no ve costos: ' + r);
assert.doesNotMatch(JSON.stringify(await ok('PATCH', 'servicios/' + s1, { nota: 'x', costo_cent: 1 })), costos); assert.equal(uno('SELECT costo_cent FROM venta_servicios WHERE id = ?', s1).costo_cent, 7777, 'ni los pisa');
assert.match(JSON.stringify(await ok('GET', 'ventas/' + dana, null, 'admin')), /costo_cent/, 'el dueño sí');

// ---------- copia en Google Calendar ----------
const { token } = await ok('GET', 'operacion/ics'); const ics = (await pedir('GET', 'ics?k=' + token)).d;
assert.match(ics, /SUMMARY:⛰️ Machu Picchu Solo Un Día/); assert.match(ics, /Llega Dana Ruiz.*H2 5001/); assert.doesNotMatch(ics, /USD|US\$/); assert.equal((await pedir('GET', 'ics?k=mala')).st, 403);
assert.ok(ics.includes(`DTSTART:${dia(50).replace(/-/g, '')}T150000Z`), 'las 10:00 de Lima son las 15:00 UTC');
assert.equal(new Set(ics.match(/UID:.*/g)).size, ics.match(/UID:/g).length);

// ---------- avisos ----------
assert.deepEqual(await avisosVentaNueva(env), [], 'la primera vuelta no avisa lo que ya estaba');
venta('nueva', 'Recién Vendida', dia(30), dia(33), { estado: 'pendiente_pago' });
let av = await avisosVentaNueva(env); assert.equal(av.length, 1); assert.match(av[0].titulo, /Recién Vendida/); assert.match(av[0].texto, /sin seña/); assert.deepEqual(av[0].roles, ['admin', 'cotizador']);
assert.deepEqual(await avisosVentaNueva(env), [], 'una sola vez');
run(`UPDATE ventas SET estado = 'sena_pagada' WHERE id = 'carrito'`); assert.match((await avisosVentaNueva(env))[0].titulo, /Carrito/, 'la reserva web avisa al pagarse');
assert.match((await avisoManana(env))[0].texto, /Machu Picchu mañana: Solo Un Día/);

await borrarVenta(env, 'encurso', 'En Viaje'); assert.equal(uno(`SELECT COUNT(*) AS n FROM op_problemas WHERE venta_id = 'encurso'`).n, 0);
console.log('ok · Operación de Álvaro');
