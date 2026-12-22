// Número corto de las ventas (#1, #2…, migración 100) e "Ir al chat" desde la venta.
// Uso: node crm/probar-venta-nro.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { baseCompleta } from './banco/base.mjs';
import { listaVentas, crearComplementaria } from '../functions/_lib/op.js';
import { cargar, borrarVenta } from '../functions/_lib/ventas.js';
import { clientes } from '../functions/_lib/op-gestion.js';
import { onRequest } from '../functions/api/op/[[ruta]].js';

const { DB, env } = baseCompleta();
const run = (sql, ...a) => DB.sqlite.prepare(sql).run(...a);
const venta = (id, nombre, { origen = 'manual', estado = 'pendiente_pago', creado = '2026-12-19', lead = null, wa = null, padre = null } = {}) =>
  run(`INSERT INTO ventas (id, lead_id, origen, producto_slug, producto_nombre, fecha_inicio, total_centavos, sena_centavos, nombre, email, estado, whatsapp, venta_padre_id, creado_en, actualizado_en)
    VALUES (?, ?, ?, 'x', 'Viaje', '2099-05-19', 1000, 0, ?, 'x@x.test', ?, ?, ?, ?, ?)`, id, lead, origen, nombre, estado, wa, padre, creado, creado);
const nro = async (id) => (await cargar(env, id)).nro_ver;

// Las que ya existían: se saca lo de la 100, se cargan ventas viejas y se aplica de nuevo.
run('DROP TRIGGER ventas_nro_alta'); run('DROP TRIGGER ventas_nro_cobrada'); run('DROP INDEX idx_ventas_nro'); run('ALTER TABLE ventas DROP COLUMN nro');
venta('dan', 'Danilo', { creado: '2026-12-22', estado: 'sena_pagada' });
venta('carrito', 'Carrito', { creado: '2026-12-18', origen: 'web' });
venta('mir', 'Mireia', { creado: '2026-12-19', estado: 'sena_pagada' });
DB.sqlite.exec(readFileSync(new URL('./migracion-100-venta-nro.sql', import.meta.url), 'utf8'));
assert.deepEqual([await nro('mir'), await nro('dan'), await nro('carrito')], [1, 2, null], 'por orden de carga; el carrito sin pagar no gasta número');

venta('tres', 'Tercera');
assert.equal(await nro('tres'), 3);
run(`UPDATE ventas SET estado = 'sena_pagada' WHERE id = 'carrito'`);
assert.equal(await nro('carrito'), 4, 'la reserva web se numera al cobrarse');
run(`UPDATE ventas SET estado = 'confirmada' WHERE id = 'carrito'`);
assert.equal(await nro('carrito'), 4, 'y no cambia más');

const agr = await (await crearComplementaria(env, 'mir', { total_centavos: 500, producto_nombre: 'Rafting' }, 'Ana')).json();
assert.equal(agr.venta.nro, null); assert.equal(agr.venta.nro_ver, 1, 'el agregado lleva el número de su venta');
assert.deepEqual((await listaVentas(env, { q: '#1' })).map((v) => v.nombre), ['Mireia', 'Mireia'], 'buscar #1');
assert.deepEqual((await listaVentas(env, { q: '#2' })).map((v) => v.nombre), ['Danilo']);
assert.equal((await (await clientes(env, 'danilo')).json())[0].viaje.nro_ver, 2);
await borrarVenta(env, 'dan', 'Danilo');
venta('cinco', 'Quinta');
assert.deepEqual([await nro('mir'), await nro('tres'), await nro('cinco')], [1, 3, 5], 'borrar una no corre las demás');

// Ir al chat
const lead = Number(run(`INSERT INTO leads (nombre, whatsapp, creado_en, actualizado_en) VALUES ('Ana', '+51 999 111 222', 'x', 'x')`).lastInsertRowid);
run(`INSERT INTO waweb_chats (jid, nombre, numero, es_grupo, ultimo_ts, lead_id, actualizado_en) VALUES ('77@lid', 'Ana', NULL, 0, 9, ?, 1)`, lead);
venta('conchat', 'Ana', { lead }); venta('connum', 'Beto', { wa: '+54 9 11 5555-4444' }); venta('nada', 'Caro');
const chat = async (id, token = 'tok-equipo') => onRequest({ request: new Request(`http://x/api/op/ventas/${id}/chat`, { headers: { 'x-crm-token': token } }), env, params: { ruta: ['ventas', id, 'chat'] } });
assert.deepEqual(await (await chat('conchat')).json(), { jid: '77@lid', numero: '51999111222', conversacion_id: null });
assert.equal((await (await chat('connum')).json()).numero, '5491155554444');
assert.deepEqual(await (await chat('nada')).json(), { jid: null, numero: null, conversacion_id: null });
assert.equal((await chat('noexiste')).status, 404);
assert.equal((await chat('conchat', 'tok-operativo')).status, 403, 'los guías no entran al chat');
console.log('ok · número de venta e ir al chat');
