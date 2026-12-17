// "Ir al chat del cliente" (pedido) abre la pestaña WhatsApp del CRM: GET /api/ct/pedidos/:id/chat devuelve el jid del chat del QR.
import assert from 'node:assert/strict';
import { baseCompleta } from './banco/base.mjs';
import { chatDePedido } from '../functions/_lib/ct-cotizaciones.js';

const { DB, env } = baseCompleta();
const run = (sql, ...a) => DB.sqlite.prepare(sql).run(...a);
const lead = Number(run(`INSERT INTO leads (nombre, whatsapp, creado_en, actualizado_en) VALUES ('Ana', '+51 999 111 222', '2026-12-01', '2026-12-01')`).lastInsertRowid);
const lead2 = Number(run(`INSERT INTO leads (nombre, creado_en, actualizado_en) VALUES ('Sin número', '2026-12-01', '2026-12-01')`).lastInsertRowid);
const ped = (l) => Number(run(`INSERT INTO ct_pedidos (lead_id, nombre, destinos, servicios) VALUES (?, 'x', '[]', '[]')`, l).lastInsertRowid);
const p1 = ped(lead), p2 = ped(lead2), p3 = ped(null);
run(`INSERT INTO waweb_chats (jid, nombre, numero, es_grupo, ultimo_ts, lead_id, actualizado_en) VALUES ('51999111222@s.whatsapp.net', 'Ana', '51999111222', 0, 100, ?, 1)`, lead);
run(`INSERT INTO waweb_chats (jid, nombre, numero, es_grupo, ultimo_ts, lead_id, actualizado_en) VALUES ('grupo@g.us', 'Grupo', NULL, 1, 999, ?, 1)`, lead);
run(`INSERT INTO waweb_chats (jid, nombre, numero, es_grupo, ultimo_ts, lead_id, actualizado_en) VALUES ('123456@lid', 'Lid', NULL, 0, 50, ?, 1)`, lead2);

const leer = async (id) => (await chatDePedido(env, id)).json();
let j = await leer(p1);
assert.equal(j.jid, '51999111222@s.whatsapp.net', 'el chat del QR, no el grupo');
assert.equal(j.numero, '51999111222');
j = await leer(p2);
assert.equal(j.jid, '123456@lid', 'chat @lid sin número: igual se abre por el lead');
j = await leer(p3);
assert.equal(j.jid, null);
console.log('ok: ir al chat abre la pestaña WhatsApp');
