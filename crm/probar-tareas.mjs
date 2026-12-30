// Resumen y tareas de los chats (migración 111): subir, listar, tildar y cómo entran en la guía. Uso: node crm/probar-tareas.mjs (sin red)
import assert from 'node:assert/strict';
import { baseCompleta, TOKENS } from './banco/base.mjs';
import { onRequestGet, onRequestPost } from '../functions/api/waweb/tareas.js';
import { onRequest as resumenDiario } from '../functions/api/resumen-diario.js';
import { rolDe, rolDeOperacion, rolDePropuestasIA } from '../functions/_lib/auth.js';
import { filaGuia, seguimientosGuia, saltar } from '../functions/_lib/guia.js';
import { listaTareas, guardarAnalisis } from '../functions/_lib/tareas.js';

let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e); process.exit(1); } };
const { DB, env } = baseCompleta();
const ya = Date.now(), seg = Math.floor(ya / 1000), H = 3600e3, visto = ya - 2 * H;
const sql = (q, ...a) => DB.sqlite.prepare(q).run(...a);
const subir = (d, cuando = ya) => guardarAnalisis(env, d, cuando);
const jid = (num) => num + '@s.whatsapp.net';
let m = 0;
const msj = (num, deMi, haceH, por = null) => sql(`INSERT INTO waweb_mensajes (jid, id, de_mi, ts, tipo, texto, enviado_por, actualizado_en) VALUES (?, ?, ?, ?, 'texto', 'hola', ?, 1)`, jid(num), 'm' + ++m, deMi, seg - haceH * 3600, por);
const chat = (num, nombre, rojo, a = null) => sql(`INSERT INTO waweb_chats (jid, nombre, numero, es_grupo, ultimo_ts, ultimo_de_mi, espera_desde, necesita, asignado_a, actualizado_en) VALUES (?, ?, ?, 0, ?, 0, ?, ?, ?, 1)`,
  jid(num), nombre, num, seg - 3600, rojo ? seg - 3600 : null, rojo ? 'humano' : null, a);
const tarea = (num, nombre, tipo, x = {}) => ({ clave: num.slice(-9), tipo, jid: jid(num), numero: num, nombre, que_hacer: 'Hacer algo con ' + nombre, orden: ++m, ...x });
const pedir = async (body, token = TOKENS.cliente) => { const r = await (body ? onRequestPost : onRequestGet)({ env, request: new Request('http://x/api/waweb/tareas', { method: body ? 'POST' : 'GET', headers: { 'x-crm-token': token, 'x-crm-usuario': 'Luis' }, body: body ? JSON.stringify(body) : undefined }) }); return { status: r.status, ...(await r.json()) }; };
const una = async (num) => (await listaTareas(env)).tareas.find((t) => t.clave === num.slice(-9));
const [A, B, C, D, E] = ['51911000001', '51911000002', '51911000003', '51911000004', '51911000005'];

await test('sin nada: vacío', async () => assert.deepEqual(await listaTareas(env), { resumen: null, tareas: [] }));
await test('un texto con comillas y SQL entra tal cual', async () => {
  const malo = `L'Orient'); DROP TABLE chat_tareas; -- "ñ" 🙂\notra línea`;
  chat(A, 'Rojo', true); chat(B, 'Cotizar', false); chat(C, 'Seguir', false); chat(D, 'De Álvaro', false, 'alvaro'); chat(E, 'Contestar', false);
  await subir({ visto_hasta: visto, resumen: { fecha: '2026-12-29', texto: malo }, tareas: [tarea(A, 'Rojo', 'contestar', { borrador: malo }), tarea(B, 'Cotizar', 'cotizar'), tarea(C, 'Seguir', 'seguimiento'), tarea(D, 'De Álvaro', 'cotizar'), tarea(E, 'Contestar', 'contestar')] });
  const d = await pedir(); assert.equal(d.status, 200); assert.equal(d.resumen.texto, malo); assert.equal(d.tareas[0].borrador, malo); assert.equal(d.tareas.length, 5);
});
await test('rechaza datos incompletos o de otro momento', async () => {
  await assert.rejects(subir({ visto_hasta: visto, tareas: [{ clave: 'x', nombre: 'x', que_hacer: 'x', tipo: "x'" }] }));
  await assert.rejects(subir({ visto_hasta: ya + H, tareas: [tarea(A, 'a', 'dato')] }));
  await assert.rejects(subir({ visto_hasta: visto, tareas: [tarea(A, 'a', 'dato', { lead_id: '1; DROP' })] }));
  await assert.rejects(subir({ visto_hasta: visto }));
});
await test('Álvaro y los guías no entran', async () => {
  for (const t of [TOKENS.cotizador, TOKENS.operativo, 'nada']) { assert.equal((await pedir(null, t)).status, 401); assert.equal((await pedir({ clave: A.slice(-9), hecha: true }, t)).status, 401); }
});
await test('la guía: suma qué hacer a quien ya estaba y agrega solo a quien no', async () => {
  const f = (await filaGuia(env)).items;
  assert.deepEqual(f.map((i) => [i.paso, i.tipo, i.nombre]), [[3, 'chat', 'Rojo'], [3, 'tarea', 'Contestar'], [4, 'tarea', 'Cotizar']]);
  assert.match(f[0].tarea.que_hacer, /Rojo/);
  assert.deepEqual((await seguimientosGuia(env)).items.filter((i) => i.tipo === 'tarea').map((i) => i.nombre), ['Seguir']);
});
await test('si le escribió el bot no cuenta; si le escribió una persona sale de la guía pero no se tilda sola', async () => {
  msj(E, 1, 1, 'IA'); assert.equal((await filaGuia(env)).items.length, 3);
  msj(E, 1, 0.5); assert.deepEqual((await filaGuia(env)).items.map((i) => i.nombre), ['Rojo', 'Cotizar']);
  const t = await una(E); assert.ok(t.escrito_en); assert.equal(t.hecha_en, null);
  msj(B, 1, 0.5); assert.equal((await filaGuia(env)).items.length, 2, 'una cotización no se da por hecha con un mensaje');
});
await test('"No puedo ahora" la esconde y vuelve si el cliente escribe', async () => {
  await saltar(env, { clave: 'tar:' + B.slice(-9), motivo: 'cliente', nombre: 'Cotizar', ahora: ya - 0.4 * H });
  assert.equal((await filaGuia(env)).items.length, 1);
  msj(B, 0, 0.1); assert.equal((await filaGuia(env)).items.length, 2);
});
await test('tildar y volver atrás', async () => {
  assert.equal((await pedir({ clave: B.slice(-9), hecha: true })).ok, true);
  assert.equal((await una(B)).hecha_por, 'Luis'); assert.equal((await filaGuia(env)).items.length, 1);
  await pedir({ clave: B.slice(-9), hecha: false }); assert.equal((await una(B)).hecha_en, null);
  assert.equal((await pedir({ clave: 'no-existe', hecha: true })).status, 404);
});
await test('al otro día: lo tildado después de leer queda, lo anterior se reabre, y lo cerrado sale', async () => {
  await pedir({ clave: B.slice(-9), hecha: true });
  await subir({ visto_hasta: visto, tareas: [tarea(B, 'Cotizar', 'cotizar')] });
  assert.ok((await una(B)).hecha_en, 'se tildó después de leer los chats');
  await subir({ visto_hasta: ya + H, tareas: [tarea(B, 'Cotizar', 'cotizar', { que_hacer: 'Pide otra fecha' })], cerrar: [C.slice(-9)] }, ya + H);
  const t = await una(B); assert.equal(t.hecha_en, null); assert.equal(t.que_hacer, 'Pide otra fecha'); assert.equal(await una(C), undefined);
  await subir({ visto_hasta: visto, tareas: [tarea(B, 'Cotizar', 'cotizar', { que_hacer: 'viejo' })], cerrar: [B.slice(-9)] });
  assert.equal((await una(B)).que_hacer, 'Pide otra fecha', 'un archivo viejo no pisa lo nuevo');
});
await test('/api/resumen-diario: solo con su llave, y esa llave no abre nada más', async () => {
  const LLAVE = 'r'.repeat(40), H2 = (t) => ({ 'x-crm-token': t });
  const ir = async (ruta, o = {}, e = { ...env, CRM_RESUMEN_TOKEN: LLAVE }) => { const r = await resumenDiario({ env: e, request: new Request('http://x/api/resumen-diario' + ruta, o) }); return { status: r.status, d: await r.json() }; };
  for (const t of [...Object.values(TOKENS), '', 'nada']) assert.equal((await ir('', { headers: H2(t) })).status, 401);
  assert.equal((await ir('', { headers: H2(LLAVE) }, { ...env, CRM_RESUMEN_TOKEN: undefined })).status, 401, 'sin la llave cargada');
  assert.equal((await ir('', { headers: H2('') }, { ...env, CRM_RESUMEN_TOKEN: '' })).status, 401);
  assert.equal((await ir('', { headers: H2('corta') }, { ...env, CRM_RESUMEN_TOKEN: 'corta' })).status, 401);
  const con = new Request('http://x', { headers: H2(LLAVE) }), e = { ...env, CRM_RESUMEN_TOKEN: LLAVE };
  assert.equal(rolDe(con, e), null); assert.equal(rolDeOperacion(con, e), null); assert.equal(rolDePropuestasIA(con, e), null); assert.equal((await pedir(null, LLAVE)).status, 401);

  const base = (await ir('', { headers: { authorization: 'Bearer ' + LLAVE } })).d;
  assert.ok(base.hasta && base.chats.length === 5 && base.leads && base.pedidos && base.chat_tareas.length);
  const total = DB.sqlite.prepare('SELECT COUNT(*) n FROM waweb_mensajes').get().n;
  const m1 = (await ir('?parte=mensajes', { headers: H2(LLAVE) })).d; assert.equal(m1.filas.length, total); assert.equal(m1.sigue, null);
  assert.equal((await ir('?parte=mensajes&despues=' + m1.filas[0].rid, { headers: H2(LLAVE) })).d.filas.length, total - 1);
  assert.deepEqual((await ir('?parte=kapso', { headers: H2(LLAVE) })).d.filas, []);
  assert.equal((await ir('?parte=otra', { headers: H2(LLAVE) })).status, 400);
  assert.equal((await ir('', { method: 'DELETE', headers: H2(LLAVE) })).status, 405);

  const post = (d) => ir('', { method: 'POST', headers: H2(LLAVE), body: JSON.stringify(d) });
  assert.deepEqual((await post({ visto_hasta: ya, resumen: { fecha: '2026-12-30', texto: 'Hoy' }, tareas: [tarea(E, 'Contestar', 'contestar')] })).d, { ok: true, tareas: 1, cerradas: 0 });
  assert.equal((await listaTareas(env)).resumen.texto, 'Hoy');
  assert.equal((await post({ visto_hasta: ya, tareas: [tarea('51911000009', 'Nueva', 'dato'), { clave: 'x' }] })).status, 400);
  assert.equal(await una('51911000009'), undefined, 'si una está mal no se guarda ninguna');
});
await test('sin la migración 111 la guía anda igual y tildar avisa', async () => {
  DB.sqlite.exec('DROP TABLE chat_tareas; DROP TABLE chat_resumenes');
  assert.equal((await pedir()).status, 200); assert.equal((await filaGuia(env)).items.length, 1);
  assert.equal((await pedir({ clave: 'x', hecha: true })).status, 503);
});
console.log(`ok: ${n} pruebas`);
