// Chats de WhatsApp que esperan a una persona (Plan B, wa-espera.js). Uso: node crm/probar-wa-espera.mjs (sin red: D1 de mentira)
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { abrirD1 } from './banco/d1.mjs';
import { ingerir } from '../functions/_lib/waweb.js';
import { clasificar, recalcularEspera, repasoEspera, avisosEspera, enHorario } from '../functions/_lib/wa-espera.js';
import { onRequestPost as atendido } from '../functions/api/waweb/atendido.js';

const aqui = path.dirname(fileURLToPath(import.meta.url));
let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e); process.exit(1); } };

function base() {
  const DB = abrirD1();
  DB.cargar(path.join(aqui, 'migracion-074-whatsapp-qr.sql'));
  DB.cargar(path.join(aqui, 'migracion-089-whatsapp-espera-persona.sql'));
  DB.cargar(path.join(aqui, 'migracion-092-wa-derivar-alvaro.sql'));
  DB.sqlite.exec(`
    CREATE TABLE leads (id INTEGER PRIMARY KEY, nombre TEXT, whatsapp TEXT, etapa TEXT, ia_estado TEXT, ia_calificacion TEXT, ia_calificacion_por TEXT);
    CREATE TABLE wa_conversaciones (id INTEGER PRIMARY KEY, wa_id TEXT, lead_id INTEGER, espera_persona INTEGER DEFAULT 0, ultimo_en TEXT);
    CREATE TABLE wa_mensajes (id INTEGER PRIMARY KEY, conversacion_id INTEGER, direccion TEXT, autor TEXT, tipo TEXT, texto TEXT, creado_en TEXT);
    CREATE TABLE ct_pedidos (id INTEGER PRIMARY KEY, lead_id INTEGER, estado TEXT, creado_en TEXT);
    CREATE TABLE ventas (id INTEGER PRIMARY KEY, lead_id INTEGER, estado TEXT);`);
  return { DB, PUENTE_SECRET: '' };
}
const T0 = Math.floor(Date.now() / 1000) - 3600;   // hace una hora
const iso = (s) => new Date(s * 1000).toISOString();
const JID = '51911222333@s.whatsapp.net';
const msj = (id, ts, de_mi, texto, extra = {}) => ({ jid: JID, id, ts, de_mi, texto, tipo: 'texto', nuevo: true, ...extra });
const chat = (env) => ({ ...env.DB.sqlite.prepare('SELECT espera_desde, necesita FROM waweb_chats WHERE jid = ?').get(JID) });
const botDijo = (env, texto, ts) => env.DB.sqlite.prepare(`INSERT INTO wa_mensajes (conversacion_id, direccion, autor, tipo, texto, creado_en) VALUES (1, 'out', 'ia', 'text', ?, ?)`).run(texto, iso(ts));

await test('clasificar: pide precio = rojo entero; pregunta de info = solo barra; ref web + bot = nada', () => {
  assert.equal(clasificar({ textos: ['Hola, cuánto cuesta Machu Picchu para 4?'] }), 'humano');
  assert.equal(clasificar({ textos: ['Quiero hablar con una persona'] }), 'humano');
  assert.equal(clasificar({ textos: ['Qué es Pallay Punchu?'] }), 'info');
  assert.equal(clasificar({ textos: ['Qué es Pallay Punchu?'], esperaKapso: true }), 'humano');
  assert.equal(clasificar({ textos: ['Hola! Quiero info (ref LL-123456)'], botContesto: true }), null);
  assert.equal(clasificar({ textos: ['Hola! Quiero info (ref LL-123456)'], botContesto: false }), 'info');
});

await test('sigue en rojo aunque conteste el bot; se apaga cuando contesta una persona', async () => {
  const env = base();
  await ingerir(env, { mensajes: [msj('a1', T0, 0, 'Hola, me pasan precio para 4 personas a Machu Picchu?')] });
  assert.deepEqual(chat(env), { espera_desde: T0, necesita: 'humano' });
  botDijo(env, '¡Hola! Ya le paso tus datos al equipo.', T0 + 30);
  await ingerir(env, { mensajes: [msj('a2', T0 + 31, 1, '¡Hola! Ya le paso tus datos al equipo.')] });
  assert.equal(env.DB.sqlite.prepare(`SELECT enviado_por FROM waweb_mensajes WHERE id = 'a2'`).get().enviado_por, 'IA');
  assert.deepEqual(chat(env), { espera_desde: T0, necesita: 'humano' });
  await ingerir(env, { mensajes: [msj('a3', T0 + 600, 1, 'Hola María, soy Joseph, te armo la propuesta')] });
  assert.deepEqual(chat(env), { espera_desde: null, necesita: null });
});

await test('el eco del bot que llega antes que su registro se corrige en el repaso', async () => {
  const env = base();
  await ingerir(env, { mensajes: [msj('b1', T0, 0, 'Info de Pallay Punchu?'), msj('b2', T0 + 20, 1, 'Pallay Punchu es una montaña')] });
  assert.deepEqual(chat(env), { espera_desde: null, necesita: null });   // parecía una persona
  botDijo(env, 'Pallay Punchu es una montaña', T0 + 20);
  await repasoEspera(env);
  assert.deepEqual(chat(env), { espera_desde: T0, necesita: 'info' });
});

await test('el botón apaga el rojo hasta que el cliente vuelve a escribir', async () => {
  const env = base();
  await ingerir(env, { mensajes: [msj('c1', T0, 0, 'Quiero reservar')] });
  const r = await atendido({ request: new Request('http://x/api/waweb/atendido', { method: 'POST', headers: { 'x-crm-token': 't' }, body: JSON.stringify({ jid: JID }) }), env: { ...env, CRM_TOKEN: 't', INBOX_TOKEN: 't' } });
  assert.equal(r.status, 200, await r.clone().text());
  assert.deepEqual(chat(env), { espera_desde: null, necesita: null });
  await recalcularEspera(env, [JID]);
  assert.deepEqual(chat(env), { espera_desde: null, necesita: null });
  const t = Math.floor(Date.now() / 1000) + 5;
  await ingerir(env, { mensajes: [msj('c2', t, 0, 'Hola?')] });
  assert.equal(chat(env).espera_desde, t);
});

await test('el chat de Kapso que espera a una persona pinta entero; los del equipo no se pintan', async () => {
  const env = base();
  env.DB.sqlite.exec(`INSERT INTO wa_conversaciones (id, wa_id, espera_persona, ultimo_en) VALUES (1, '51911222333', 1, '${iso(T0)}')`);
  await ingerir(env, { mensajes: [msj('d1', T0, 0, 'Hola')] });
  assert.equal(chat(env).necesita, 'humano');
  const eq = '51930299443@s.whatsapp.net';
  await ingerir(env, { mensajes: [{ ...msj('d2', T0, 0, 'precio?'), jid: eq }] });
  assert.equal(env.DB.sqlite.prepare('SELECT espera_desde FROM waweb_chats WHERE jid = ?').get(eq).espera_desde, null);
});

await test('aviso al celu a los 30 min, una sola vez, solo en horario', async () => {
  const env = base();
  await ingerir(env, { mensajes: [msj('e1', T0, 0, 'Precio para 2?')] });
  const lunes10 = Date.parse('2026-12-21T15:00:00Z');   // lunes 10:00 en Lima
  const domingo = Date.parse('2026-12-20T15:00:00Z');
  assert.equal(enHorario(new Date(lunes10)), true);
  assert.equal(enHorario(new Date(domingo)), false);
  assert.equal(enHorario(new Date(Date.parse('2026-12-19T01:30:00Z'))), true);    // viernes 20:30
  assert.equal(enHorario(new Date(Date.parse('2026-12-20T01:30:00Z'))), false);   // sábado 20:30
  env.DB.sqlite.prepare('UPDATE waweb_chats SET espera_desde = ?').run(Math.floor(lunes10 / 1000) - 40 * 60);
  assert.equal((await avisosEspera(env, { ahora: domingo })).length, 0);
  const a = await avisosEspera(env, { ahora: lunes10 });
  assert.equal(a.length, 1);
  assert.match(a[0].titulo, /espera hace 40 min/);
  assert.equal((await avisosEspera(env, { ahora: lunes10 + 60000 })).length, 0);
});

console.log(`${n} pruebas OK`);
