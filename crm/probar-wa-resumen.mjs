// "Resumen para Álvaro" de la pestaña WhatsApp. Uso: node crm/probar-wa-resumen.mjs (sin red: D1 de mentira, Claude y puente falsos)
import assert from 'node:assert/strict';
import { baseCompleta, TOKENS } from './banco/base.mjs';
import { onRequestPost as resumen } from '../functions/api/waweb/resumen.js';

let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e); process.exit(1); } };

const { DB, env } = baseCompleta();
env.PUENTE_SECRET = 'secreto-de-prueba-del-banco-123';
env.PUENTE_URL = 'http://puente.test';
env.ANTHROPIC_API_KEY = 'falsa';
const llamadas = [];
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url); const b = init.body ? JSON.parse(init.body) : {};
  llamadas.push({ ruta: u.host + u.pathname, b });
  if (u.host === 'api.anthropic.com') return Response.json({ model: b.model, stop_reason: 'end_turn', usage: {}, content: [{ type: 'text', text: JSON.stringify({
    resumen: 'Ana viaja con su pareja en mayo y quiere Cusco y Machu Picchu.',
    datos: ['Destinos: Cusco, Machu Picchu', 'Personas: 2'], conversado: ['Se le mandó el link del paquete 4D/3N'], pendiente: ['Confirmar fechas exactas'] }) }] });
  if (u.pathname === '/wa/enviar') return Response.json({ ok: true, mensaje: { jid: b.jid, id: 'X' + llamadas.length, de_mi: 1, ts: Math.floor(Date.now() / 1000), tipo: 'texto', texto: b.texto, estado: 2 } });
  if (u.pathname === '/wa/existe') { const nn = u.searchParams.get('numero'); return Response.json({ existe: true, jid: nn + '@s.whatsapp.net' }); }
  return Response.json({ ok: true });
};

const ahora = Math.floor(Date.now() / 1000);
const sql = (q, ...a) => DB.sqlite.prepare(q).run(...a);
const lead = Number(sql(`INSERT INTO leads (nombre, whatsapp, destinos, creado_en, actualizado_en) VALUES ('Ana Pérez', '+51 911 222 333', 'Cusco', '2026-12-01', '2026-12-01')`).lastInsertRowid);
const A = '51911222333@s.whatsapp.net', V = '51900000001@s.whatsapp.net', G = '1203630@g.us';
sql(`INSERT INTO waweb_chats (jid, nombre, numero, es_grupo, ultimo_ts, lead_id, actualizado_en) VALUES (?, 'Ana', '51911222333', 0, ?, ?, 1)`, A, ahora, lead);
sql(`INSERT INTO waweb_chats (jid, nombre, numero, es_grupo, ultimo_ts, lead_id, actualizado_en) VALUES (?, 'Vacío', '51900000001', 0, ?, 0, 1)`, V, ahora);
sql(`INSERT INTO waweb_chats (jid, nombre, es_grupo, ultimo_ts, actualizado_en) VALUES (?, 'Grupo', 1, ?, 1)`, G, ahora);
sql(`INSERT INTO waweb_mensajes (jid, id, de_mi, ts, tipo, texto, actualizado_en) VALUES (?, 'a1', 0, ?, 'texto', 'Hola, somos 2 y queremos ir a Machu Picchu en mayo', 1)`, A, ahora - 300);
sql(`INSERT INTO waweb_mensajes (jid, id, de_mi, ts, tipo, texto, actualizado_en) VALUES (?, 'a2', 1, ?, 'texto', 'Te paso el paquete 4D/3N', 1)`, A, ahora - 200);
sql(`INSERT INTO waweb_mensajes (jid, id, de_mi, ts, tipo, texto, actualizado_en) VALUES (?, 'v1', 1, ?, 'texto', 'Hola!', 1)`, V, ahora - 200);

const pedir = (body, token = TOKENS.admin) => resumen({
  request: new Request('http://crm.test/api/waweb/resumen', { method: 'POST', headers: { 'x-crm-token': token, 'x-crm-usuario': 'Lorenzo', 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  env, waitUntil: () => {},
});

await test('solo el equipo: Álvaro no lo usa', async () => {
  assert.equal((await pedir({ jid: A }, TOKENS.cotizador)).status, 401);
});
await test('grupos, chats sin mensajes de la persona y chats que no existen no se resumen', async () => {
  assert.equal((await pedir({ jid: G })).status, 400);
  assert.equal((await pedir({ jid: V })).status, 400);
  assert.equal((await pedir({ jid: 'nada@s.whatsapp.net' })).status, 404);
});
await test('sin cotizador marcado: arma el resumen pero no lo puede mandar', async () => {
  const r = await pedir({ jid: A }); const d = await r.json();
  assert.equal(r.status, 200, JSON.stringify(d));
  assert.equal(d.cotizador, null);
  assert.match(d.texto, /\*Resumen para cotizar: Ana Pérez\*/);
  assert.match(d.texto, /wa\.me\/51911222333/);
  assert.match(d.texto, /crm\.test\/panel-4c1f6a#\/whatsapp\?numero=51911222333/);
  assert.match(d.texto, /\*Viaje\*\n• Destinos: Cusco, Machu Picchu/);
  assert.match(d.texto, /\*Pendiente\*\n• Confirmar fechas exactas/);
  const c = llamadas.find((x) => x.ruta === 'api.anthropic.com/v1/messages');
  assert.match(c.b.messages[0].content, /Persona: Hola, somos 2/);
  assert.match(c.b.messages[0].content, /Asesora: Te paso el paquete/);
  assert.match(c.b.messages[0].content, /"destinos":"Cusco"/);
  assert.equal((await pedir({ jid: A, accion: 'enviar', texto: 'hola' })).status, 400);
});
const t = new Date().toISOString();
sql(`INSERT INTO wa_conversaciones (wa_id, rol, alias, ia_activa, creado_en, actualizado_en) VALUES ('51930299443', 'cotizador', 'Álvaro', 0, ?, ?)`, t, t);
await test('con cotizador: el resumen sale por el puente a su WhatsApp y queda en su chat', async () => {
  const d = await (await pedir({ jid: A })).json();
  assert.deepEqual(d.cotizador, { numero: '51930299443', nombre: 'Álvaro' });
  llamadas.length = 0;
  const r = await pedir({ jid: A, accion: 'enviar', texto: d.texto });
  assert.equal(r.status, 200, JSON.stringify(await r.clone().json()));
  assert.equal((await r.json()).a, 'Álvaro');
  const env_ = llamadas.find((x) => x.ruta === 'puente.test/wa/enviar');
  assert.equal(env_.b.jid, '51930299443@s.whatsapp.net');
  assert.equal(env_.b.texto, d.texto);
  const m = DB.sqlite.prepare(`SELECT texto FROM waweb_mensajes WHERE jid = ?`).get('51930299443@s.whatsapp.net');
  assert.equal(m.texto, d.texto);
  const ch = DB.sqlite.prepare(`SELECT nombre FROM waweb_chats WHERE jid = ?`).get('51930299443@s.whatsapp.net');
  assert.equal(ch.nombre, 'Álvaro');
});
await test('mensaje vacío o larguísimo no sale', async () => {
  assert.equal((await pedir({ jid: A, accion: 'enviar', texto: '  ' })).status, 400);
  assert.equal((await pedir({ jid: A, accion: 'enviar', texto: 'x'.repeat(4001) })).status, 400);
});
console.log(`probar-wa-resumen: ${n} pruebas OK`);
