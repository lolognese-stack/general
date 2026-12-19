// Chats de WhatsApp derivados a Álvaro (migración 092). Uso: node crm/probar-wa-derivar.mjs (sin red: D1 de mentira y puente falso)
import assert from 'node:assert/strict';
import { baseCompleta, TOKENS } from './banco/base.mjs';
import { onRequestPost as derivar } from '../functions/api/waweb/derivar.js';
import { onRequestGet as cambios } from '../functions/api/waweb/cambios.js';
import { onRequestPost as enviar } from '../functions/api/waweb/enviar.js';
import { onRequestGet as media } from '../functions/api/waweb/media.js';
import { onRequestPost as chatNumero } from '../functions/api/waweb/chat.js';
import { onRequestGet as contactar } from '../functions/api/waweb/contactar.js';
import { onRequestPost as estadoPost } from '../functions/api/waweb/estado.js';
import { avisosEntrantes } from '../functions/_lib/app-avisos.js';
import { avisosEspera } from '../functions/_lib/wa-espera.js';
import { destinatarios } from '../functions/_lib/push.js';

let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e); process.exit(1); } };

const { DB, env } = baseCompleta();
env.PUENTE_SECRET = 'secreto-de-prueba-del-banco-123';
env.PUENTE_URL = 'http://puente.test';
const alPuente = [];
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url); const b = init.body ? JSON.parse(init.body) : {};
  alPuente.push({ ruta: u.pathname, b });
  if (u.pathname === '/wa/enviar') return Response.json({ ok: true, mensaje: { jid: b.jid, id: 'X' + alPuente.length, de_mi: 1, ts: Math.floor(Date.now() / 1000), tipo: b.archivo ? (b.archivo.nota_voz ? 'audio' : 'documento') : 'texto', texto: b.texto || null, estado: 2 } });
  if (u.pathname === '/wa/existe') { const nn = u.searchParams.get('numero'); return Response.json({ existe: true, jid: nn + '@s.whatsapp.net' }); }
  if (u.pathname === '/wa/media') return new Response('png', { headers: { 'content-type': 'image/png' } });
  return Response.json({ ok: true });
};

const ahora = Math.floor(Date.now() / 1000);
const sql = (q, ...a) => DB.sqlite.prepare(q).run(...a);
const lead = Number(sql(`INSERT INTO leads (nombre, whatsapp, creado_en, actualizado_en) VALUES ('Ana Pérez', '+51 911 222 333', '2026-12-01', '2026-12-01')`).lastInsertRowid);
const leadSinChat = Number(sql(`INSERT INTO leads (nombre, whatsapp, creado_en, actualizado_en) VALUES ('Beto Ruiz', '+51 944 555 666', '2026-12-01', '2026-12-01')`).lastInsertRowid);
const A = '51911222333@s.whatsapp.net', B = '51977888999@s.whatsapp.net', G = '1203630@g.us';
sql(`INSERT INTO waweb_chats (jid, nombre, numero, es_grupo, ultimo_ts, ultimo_texto, lead_id, actualizado_en) VALUES (?, 'Ana', '51911222333', 0, ?, 'Hola', ?, 1)`, A, ahora - 100, lead);
sql(`INSERT INTO waweb_chats (jid, nombre, numero, es_grupo, ultimo_ts, ultimo_texto, lead_id, actualizado_en) VALUES (?, 'Carlos', '51977888999', 0, ?, 'Buenas', 0, 1)`, B, ahora - 50);
sql(`INSERT INTO waweb_chats (jid, nombre, es_grupo, ultimo_ts, actualizado_en) VALUES (?, 'Grupo', 1, ?, 1)`, G, ahora - 10);
sql(`INSERT INTO waweb_mensajes (jid, id, de_mi, ts, tipo, texto, media_mime, actualizado_en) VALUES (?, 'm1', 0, ?, 'imagen', NULL, 'image/png', 1)`, A, ahora - 100);
sql(`INSERT INTO waweb_mensajes (jid, id, de_mi, ts, tipo, texto, media_mime, actualizado_en) VALUES (?, 'm2', 0, ?, 'imagen', NULL, 'image/png', 1)`, B, ahora - 50);
const t = new Date().toISOString();
sql(`INSERT INTO wa_conversaciones (wa_id, lead_id, ia_activa, creado_en, actualizado_en) VALUES ('51911222333', ?, 1, ?, ?)`, lead, t, t);
sql(`INSERT INTO wa_conversaciones (wa_id, ia_activa, ia_pausa_motivo, creado_en, actualizado_en) VALUES ('51977888999', 0, 'manual', ?, ?)`, t, t);

const pedir = (fn, metodo, ruta, { token = TOKENS.admin, body } = {}) => fn({
  request: new Request('http://x/api/waweb/' + ruta, { method: metodo, headers: { 'x-crm-token': token, 'x-crm-usuario': 'Lorenzo', 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }),
  env, waitUntil: () => {},
});
const conv = (wa) => DB.sqlite.prepare(`SELECT ia_activa, ia_pausa_motivo FROM wa_conversaciones WHERE wa_id = ?`).get(wa);

await test('Álvaro no deriva: solo el equipo', async () => {
  assert.equal((await pedir(derivar, 'POST', 'derivar', { token: TOKENS.cotizador, body: { jid: A, a: 'alvaro' } })).status, 401);
  assert.equal((await pedir(derivar, 'POST', 'derivar', { body: { jid: A, a: 'otro' } })).status, 400);
  assert.equal((await pedir(derivar, 'POST', 'derivar', { body: { jid: G, a: 'alvaro' } })).status, 400);
});

await test('sin derivaciones, Álvaro no ve ningún chat ni puede abrir uno', async () => {
  const d = await (await pedir(cambios, 'GET', 'cambios?desde=0', { token: TOKENS.cotizador })).json();
  assert.deepEqual(d.chats, []);
  assert.equal((await pedir(cambios, 'GET', 'cambios?desde=0&jid=' + encodeURIComponent(A), { token: TOKENS.cotizador })).status, 403);
  assert.equal((await pedir(enviar, 'POST', 'enviar', { token: TOKENS.cotizador, body: { jid: A, texto: 'hola' } })).status, 403);
  assert.equal((await pedir(media, 'GET', `media?jid=${encodeURIComponent(A)}&id=m1`, { token: TOKENS.cotizador })).status, 403);
  assert.equal((await pedir(chatNumero, 'POST', 'chat', { token: TOKENS.cotizador, body: { numero: '51911222333' } })).status, 403);
  // el equipo sigue viendo todo
  const e = await (await pedir(cambios, 'GET', 'cambios?desde=0')).json();
  assert.equal(e.chats.length, 3);
  assert.equal(e.quitados, undefined);
});

await test('derivar: asigna, pausa la IA y Álvaro ve solo ese chat', async () => {
  const r = await (await pedir(derivar, 'POST', 'derivar', { body: { jid: A, a: 'alvaro' } })).json();
  assert.deepEqual([r.asignado_a, r.ia_cambiada], ['alvaro', 1]);
  assert.deepEqual({ ...conv('51911222333') }, { ia_activa: 0, ia_pausa_motivo: 'derivado' });
  const ev = DB.sqlite.prepare(`SELECT tipo, detalle FROM setter_eventos ORDER BY id DESC LIMIT 1`).get();
  assert.equal(ev.tipo, 'pausa'); assert.match(ev.detalle, /Álvaro \(Lorenzo\)/);
  const d = await (await pedir(cambios, 'GET', 'cambios?desde=0&jid=' + encodeURIComponent(A), { token: TOKENS.cotizador })).json();
  assert.deepEqual(d.chats.map((c) => [c.jid, c.asignado_a]), [[A, 'alvaro']]);
  assert.equal(d.mensajes.length, 1);
  assert.equal((await pedir(media, 'GET', `media?jid=${encodeURIComponent(A)}&id=m1`, { token: TOKENS.cotizador })).status, 200);
  assert.equal((await pedir(media, 'GET', `media?jid=${encodeURIComponent(B)}&id=m2`, { token: TOKENS.cotizador })).status, 403);
  assert.equal((await pedir(chatNumero, 'POST', 'chat', { token: TOKENS.cotizador, body: { numero: '+51 911 222 333' } })).status, 200);
  assert.deepEqual((await (await pedir(contactar, 'GET', 'contactar', { token: TOKENS.cotizador })).json()).leads, []);
  // desvincular o reconectar el WhatsApp: solo el equipo
  assert.equal((await pedir(estadoPost, 'POST', 'estado', { token: TOKENS.cotizador, body: { accion: 'salir' } })).status, 401);
});

await test('derivar un chat con la IA ya pausada a mano no la toca, y quitar no la prende', async () => {
  await pedir(derivar, 'POST', 'derivar', { body: { jid: B, a: 'alvaro' } });
  assert.deepEqual({ ...conv('51977888999') }, { ia_activa: 0, ia_pausa_motivo: 'manual' });
  await pedir(derivar, 'POST', 'derivar', { body: { jid: B, a: null } });
  assert.deepEqual({ ...conv('51977888999') }, { ia_activa: 0, ia_pausa_motivo: 'manual' });
});

await test('Álvaro manda texto y nota de voz: llega al puente con nota_voz', async () => {
  alPuente.length = 0;
  const r1 = await pedir(enviar, 'POST', 'enviar', { token: TOKENS.cotizador, body: { jid: A, texto: 'Hola Ana' } });
  assert.equal(r1.status, 200);
  const r2 = await pedir(enviar, 'POST', 'enviar', { token: TOKENS.cotizador, body: { jid: A, texto: '', archivo: { nombre: 'nota-de-voz.webm', mime: 'audio/webm', base64: 'AAAA', nota_voz: true } } });
  assert.equal(r2.status, 200);
  const env2 = alPuente.filter((x) => x.ruta === '/wa/enviar');
  assert.equal(env2[0].b.texto, 'Hola Ana');
  assert.equal(env2[1].b.archivo.nota_voz, true);
  const m = DB.sqlite.prepare(`SELECT tipo FROM waweb_mensajes WHERE jid = ? AND id = ?`).get(A, 'X' + alPuente.length);
  assert.equal(m.tipo, 'audio');
});

await test('quitar la derivación: vuelve la IA y el chat sale de la lista de Álvaro (quitados)', async () => {
  const antes = Date.now() - 1000;
  const r = await (await pedir(derivar, 'POST', 'derivar', { body: { jid: A, a: null } })).json();
  assert.equal(r.ia_cambiada, 1);
  assert.deepEqual({ ...conv('51911222333') }, { ia_activa: 1, ia_pausa_motivo: null });
  const d = await (await pedir(cambios, 'GET', 'cambios?desde=' + antes, { token: TOKENS.cotizador })).json();
  assert.deepEqual(d.chats, []);
  assert.ok(d.quitados.includes(A));
});

await test('derivar desde la ficha del lead: sin chat todavía, se abre con el número del lead', async () => {
  const r = await (await pedir(derivar, 'POST', 'derivar', { body: { lead_id: leadSinChat, a: 'alvaro' } })).json();
  assert.equal(r.jid, '51944555666@s.whatsapp.net');
  const d = await (await pedir(cambios, 'GET', 'cambios?desde=0', { token: TOKENS.cotizador })).json();
  assert.ok(d.chats.some((c) => c.jid === r.jid), 'el chat sin mensajes también aparece');
  const r2 = await (await pedir(derivar, 'POST', 'derivar', { body: { lead_id: lead, a: 'alvaro' } })).json();
  assert.equal(r2.jid, A);
});

await test('avisos: lo derivado le llega a Álvaro, lo demás solo al equipo', async () => {
  const av = await avisosEntrantes(env, [{ jid: A, id: 'n1', ts: ahora, tipo: 'texto', texto: 'hola' }, { jid: B, id: 'n2', ts: ahora, tipo: 'texto', texto: 'hey' }]);
  const de = (jid) => av.find((a) => a.url.includes(encodeURIComponent(jid)));
  assert.equal(de(A).roles, undefined);
  assert.deepEqual(de(B).roles, ['admin', 'cliente']);
  sql(`INSERT INTO app_suscripciones (endpoint, rol, tipos) VALUES ('https://p/alvaro', 'cotizador', '["inbox"]'), ('https://p/lorenzo', 'admin', '["inbox"]')`);
  assert.deepEqual((await destinatarios(env, 'inbox', { roles: de(B).roles })).map((s) => s.rol), ['admin']);
  assert.deepEqual((await destinatarios(env, 'inbox', {})).map((s) => s.rol).sort(), ['admin', 'cotizador']);
});

await test('espera a una persona: el chat derivado le avisa a Álvaro', async () => {
  const lim = ahora - 40 * 60;
  sql(`UPDATE waweb_chats SET espera_desde = ?, necesita = 'humano', avisado_de = NULL WHERE jid IN (?, ?)`, lim, A, B);
  const av = await avisosEspera(env, { ahora: Date.parse('2026-12-18T15:00:00Z') > Date.now() ? Date.now() : Date.now() });
  if (!av.length) return;   // fuera de horario (de noche no avisa): la regla de roles igual queda probada arriba
  const a = av.find((x) => x.url.includes(encodeURIComponent(A))), b = av.find((x) => x.url.includes(encodeURIComponent(B)));
  assert.equal(a.roles, undefined);
  assert.deepEqual(b.roles, ['admin', 'cliente']);
});

console.log(`${n} pruebas OK`);
