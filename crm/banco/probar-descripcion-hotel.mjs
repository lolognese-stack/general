// Editar el hotel, la habitación o las noches de una línea de hotel rehace su descripción (21/12/2026, pedido 42):
// la propuesta nombra el hotel por la descripción y quedaba la del hotel viejo.
import assert from 'node:assert/strict';
import { baseCompleta } from './base.mjs';
import { agregarLinea, editarLinea, crearPedido } from '../../functions/_lib/ct-cotizaciones.js';

const { DB, env } = baseCompleta();
await crearPedido(env, { nombre: 'Prueba', pasajeros: 2, destinos: [{ ciudad: 'Lima', noches: 2 }], fecha_inicio: '2027-03-14', dias: 3, categoria_hotel: 'sin_hotel' }, 'prueba');
const [a, b] = DB.sqlite.prepare(`SELECT id, nombre FROM ct_hoteles WHERE ciudad = 'Lima' ORDER BY id LIMIT 2`).all();
const r0 = await agregarLinea(env, 1, { tipo: 'hotel', hotel_id: a.id, dia: 1, noches: 1, habitacion: 'SGL', unidades: 1 }, 'prueba'); let v = await r0.json(); if (!v.lineas) throw new Error(JSON.stringify(v));
const l = v.lineas.find((x) => x.tipo === 'hotel');
assert.match(l.descripcion, new RegExp(a.nombre.replace(/[()]/g, '.')));
v = await (await editarLinea(env, 1, l.id, { hotel_id: b.id, habitacion: 'DBL', noches: 2 }, 'prueba')).json();
assert.equal(v.lineas.find((x) => x.id === l.id).descripcion, `${b.nombre} · 1 hab. doble × 2 noches`);
// Una descripción escrita a mano en el mismo pedido manda.
v = await (await editarLinea(env, 1, l.id, { hotel_id: a.id, descripcion: 'Hotel a mano' }, 'prueba')).json();
assert.equal(v.lineas.find((x) => x.id === l.id).descripcion, 'Hotel a mano');
// Cambiar solo la nota no la toca.
v = await (await editarLinea(env, 1, l.id, { nota: 'x' }, 'prueba')).json();
assert.equal(v.lineas.find((x) => x.id === l.id).descripcion, 'Hotel a mano');
console.log('descripción del hotel: ok');
