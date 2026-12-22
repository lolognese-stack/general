// Operación › Clientes: solo los que reservaron, con su viaje y su propuesta. Y "Qué sigue" sin liquidación de proveedores.
// Uso: node crm/probar-op-clientes.mjs
import assert from 'node:assert/strict';
import { baseCompleta } from './banco/base.mjs';
import { clientes, cumpleanos, exportar } from '../functions/_lib/op-gestion.js';
import { queSigue } from '../functions/_lib/op.js';

const { DB, env } = baseCompleta();
const dia = (n) => new Date(Date.now() - 5 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
const lead = (nombre, wa, cumple = null) => Number(DB.sqlite.prepare(`INSERT INTO leads (nombre, whatsapp, cumple, creado_en, actualizado_en) VALUES (?, ?, ?, '2026-12-01', '2026-12-01')`).run(nombre, wa, cumple).lastInsertRowid);
const venta = (id, leadId, nombre, desde, estado = 'sena_pagada', slug = null, total = 100000) => DB.sqlite.prepare(`INSERT INTO ventas (id, lead_id, origen, producto_slug, producto_nombre, fecha_inicio, total_centavos, sena_centavos, nombre, email, estado, propuesta_slug, creado_en, actualizado_en)
  VALUES (?, ?, 'manual', 'x', ?, ?, ?, 0, ?, 'x@x.test', ?, ?, '2026-12-01', '2026-12-01')`).run(id, leadId, 'Viaje ' + id, desde, total, nombre, estado, slug);
const manana = dia(1).slice(5);
const ana = lead('Ana Reserva', '+54 11 5555', manana), beto = lead('Beto Consulta', '+54 22', manana), caro = lead('Caro Canceló', '+54 33'), dani = lead('Dani Viajó', '+54 44');
venta('a-vieja', ana, 'Ana Reserva', dia(-90)); venta('a-prox', ana, 'Ana Reserva', dia(20), 'sena_pagada', 'ana-123', 250000); venta('a-lejos', ana, 'Ana Reserva', dia(200));
venta('c', caro, 'Caro Canceló', dia(30), 'cancelada');
venta('d', dani, 'Dani Viajó', dia(-10));
venta('s', null, 'Suelta Sin Lead', dia(5));

const pedir = async (q) => (await clientes(env, q)).json();
const l = await pedir('');
assert.deepEqual(l.map((c) => c.nombre), ['Suelta Sin Lead', 'Ana Reserva', 'Dani Viajó'], 'sin consultas ni canceladas; primero el que viaja antes');
const a = l[1];
assert.equal(a.viaje.id, 'a-prox', 'el viaje que se muestra es el próximo'); assert.equal(a.viaje.propuesta, 'ana-123');
assert.equal(a.ventas, 3); assert.equal(a.comprado, 450000);
assert.equal(l[0].id, null); assert.equal(l[2].viaje.propuesta, null);
assert.deepEqual((await pedir('5555')).map((c) => c.nombre), ['Ana Reserva']); assert.deepEqual(await pedir('beto'), []);
assert.deepEqual((await cumpleanos(env, 7)).map((c) => c.nombre), ['Ana Reserva'], 'cumpleaños: solo clientes con reserva');
const csv = await (await exportar(env, 'clientes')).text();
assert.match(csv, /Ana Reserva/); assert.doesNotMatch(csv, /Beto|\[object/);

const v = { estado: 'pagada', adultos: 0, menores: 0, fecha_inicio: dia(-9), fecha_fin: dia(-5) };
assert.deepEqual(queSigue(v, {}, { saldo: 0 }).faltan.map((x) => x.tipo), ['resena'], 'no pide liquidar');
assert.match(queSigue({ ...v, fecha_inicio: dia(40), fecha_fin: null, cliente_corregir: 'mi apellido', link_etapa: 'confirmacion' }, {}, { saldo: 0 }).principal.texto, /pidió corregir/);
console.log('ok · clientes de Operación');
