// "Falta cotizar" de la pestaña WhatsApp (migración 096). Uso: node crm/probar-wa-pendientes.mjs (sin red)
import assert from 'node:assert/strict';
import { baseCompleta, TOKENS } from './banco/base.mjs';
import { onRequestGet as listar, onRequestPost as accion } from '../functions/api/waweb/pendientes.js';
import { avisosPendientes } from '../functions/_lib/app-avisos.js';

let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e); process.exit(1); } };

const { DB, env } = baseCompleta();
const sql = (q, ...a) => DB.sqlite.prepare(q).run(...a);
const A = '51911222333@s.whatsapp.net', D = '51911444555@s.whatsapp.net';
const lead = Number(sql(`INSERT INTO leads (nombre, whatsapp, creado_en, actualizado_en) VALUES ('Diana Ruiz', '+51 911 222 333', '2026-12-01', '2026-12-01')`).lastInsertRowid);
sql(`INSERT INTO waweb_chats (jid, nombre, numero, es_grupo, ultimo_ts, lead_id, actualizado_en) VALUES (?, 'Diana', '51911222333', 0, 1, ?, 1)`, A, lead);
sql(`INSERT INTO waweb_chats (jid, nombre, numero, es_grupo, ultimo_ts, asignado_a, actualizado_en) VALUES (?, 'Pedro', '51911444555', 0, 1, 'alvaro', 1)`, D);

const req = (metodo, body, token = TOKENS.admin) => new Request('http://crm.test/api/waweb/pendientes', {
  method: metodo, headers: { 'x-crm-token': token, 'x-crm-usuario': 'Lorenzo', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
});
const post = async (body, token) => { const r = await accion({ request: req('POST', body, token), env }); return { status: r.status, ...(await r.json()) }; };
const get = async (token) => (await (await listar({ request: req('GET', null, token), env })).json()).pendientes;

let id1, id2;
await test('crear con hora y sin hora', async () => {
  const r = await post({ accion: 'crear', jid: A, texto: '  hotel   en Lima ', vence: Date.now() - 1000 });
  assert.equal(r.status, 200); assert.equal(r.pendiente.texto, 'hotel en Lima'); assert.equal(r.pendiente.creado_por, 'Lorenzo');
  id1 = r.pendiente.id;
  const s = await post({ accion: 'crear', jid: D, texto: 'vuelo Lima-Cusco', vence: null });
  assert.equal(s.pendiente.vence, null); id2 = s.pendiente.id;
});
await test('validaciones', async () => {
  assert.equal((await post({ accion: 'crear', jid: A, texto: '' })).status, 400);
  assert.equal((await post({ accion: 'crear', jid: A, texto: 'x', vence: 'mañana' })).status, 400);
  assert.equal((await post({ accion: 'crear', jid: 'nada@s.whatsapp.net', texto: 'x' })).status, 404);
  assert.equal((await post({ accion: 'hecho', id: 9999 })).status, 404);
});
await test('lista: equipo ve todo, Álvaro solo lo derivado', async () => {
  assert.equal((await get()).length, 2);
  const suyos = await get(TOKENS.cotizador);
  assert.deepEqual(suyos.map((p) => p.jid), [D]);
  assert.equal((await post({ accion: 'crear', jid: A, texto: 'x' }, TOKENS.cotizador)).status, 403);
  assert.equal((await post({ accion: 'hecho', id: id1 }, TOKENS.cotizador)).status, 403);
});
await test('aviso al vencer, una sola vez', async () => {
  const a = await avisosPendientes(env);
  assert.equal(a.length, 1);
  assert.equal(a[0].titulo, 'Falta cotizarle a Diana Ruiz');
  assert.equal(a[0].texto, 'hotel en Lima');
  assert.match(a[0].url, /#\/whatsapp\?c=51911222333%40s\.whatsapp\.net$/);
  assert.deepEqual(a[0].roles, ['admin', 'cliente']);
  assert.equal((await avisosPendientes(env)).length, 0);
});
await test('cambiar la hora vuelve a avisar; derivado le llega a Álvaro', async () => {
  const r = await post({ accion: 'editar', id: id2, vence: Date.now() - 10 });
  assert.equal(r.status, 200); assert.equal(r.pendiente.avisado_en, null);
  const a = await avisosPendientes(env);
  assert.equal(a.length, 1); assert.equal(a[0].roles, undefined);
  await post({ accion: 'editar', id: id1, vence: Date.now() + 3600e3 });
  assert.equal((await avisosPendientes(env)).length, 0);
});
await test('hecho lo saca de la lista', async () => {
  assert.equal((await post({ accion: 'hecho', id: id1 })).status, 200);
  assert.deepEqual((await get()).map((p) => p.id), [id2]);
  assert.equal((await post({ accion: 'editar', id: id1, texto: 'x' })).status, 409);
});
console.log(`ok: ${n} pruebas`);
