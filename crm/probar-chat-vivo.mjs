// Pruebas del chat del equipo, fase 3: conexión en vivo. Uso: node crm/probar-chat-vivo.mjs
// La Sala de verdad corre en Cloudflare (Durable Object con WebSockets). Acá se prueba todo lo que no depende de
// eso: el pase firmado, el uso único, el origen, el reparto a las conexiones y que el CRM avise después de cada cambio.
import assert from 'node:assert/strict';
import { abrirD1 } from './banco/d1.mjs';
import { fileURLToPath } from 'node:url';
import { onRequest } from '../functions/api/chat/[[ruta]].js';
import { Sala, leerPase, firmarPase } from '../app-avisos-worker/src/sala.js';
import { firmarPase as firmarCrm } from '../functions/_lib/chat-vivo.js';

const aqui = (f) => fileURLToPath(new URL(f, import.meta.url));
const SECRETO = 'secreto-de-prueba-0123456789';

// Lo que Cloudflare le da a un Durable Object, de mentira.
function estadoFalso() {
  const mapa = new Map(), sockets = [];
  return {
    sockets,
    storage: { get: async (k) => mapa.get(k), put: async (k, v) => { mapa.set(k, v); }, delete: async (ks) => { for (const k of [].concat(ks)) mapa.delete(k); }, list: async ({ prefix }) => new Map([...mapa].filter(([k]) => k.startsWith(prefix))) },
    getWebSockets: () => sockets, acceptWebSocket: (ws) => sockets.push(ws), setWebSocketAutoResponse: () => {},
    _mapa: mapa,
  };
}
const pedido = (pase, origen = 'https://crm-plantilla.pages.dev') => new Request(`https://app-avisos.test/sala?pase=${encodeURIComponent(pase || '')}`, { headers: { Upgrade: 'websocket', ...(origen ? { Origin: origen } : {}) } });
const sala = (env = {}) => { const st = estadoFalso(); return { st, s: new Sala(st, { APP_TICK_SECRET: SECRETO, CRM_URL: 'https://crm-plantilla.pages.dev', ...env }) }; };
const pase = (extra = {}, secreto = SECRETO) => firmarPase(secreto, { p: 1, r: 'admin', e: Date.now() + 30000, n: Math.random().toString(36).slice(2), ...extra });

let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e); process.exit(1); } };

await test('pase: firmado por el CRM, lo lee la Sala; vencido, tocado o de otro secreto no vale', async () => {
  const bueno = await firmarCrm(SECRETO, { p: 7, r: 'cotizador', e: Date.now() + 30000, n: 'abc' });   // el CRM y la Sala firman igual
  assert.deepEqual([(await leerPase(SECRETO, bueno)).p, (await leerPase(SECRETO, bueno)).r], [7, 'cotizador']);
  assert.equal(await leerPase('otro-secreto', bueno), null);
  assert.equal(await leerPase(SECRETO, await pase({ e: Date.now() - 1 })), null, 'vencido');
  assert.equal(await leerPase(SECRETO, await pase({ e: Date.now() + 3600e3 })), null, 'un pase que dura una hora no es un pase');
  const [cuerpo, firma] = bueno.split('.');
  const tocado = Buffer.from(JSON.stringify({ p: 1, r: 'admin', e: Date.now() + 30000, n: 'abc' })).toString('base64url');
  assert.equal(await leerPase(SECRETO, `${tocado}.${firma}`), null, 'cambiar el rol rompe la firma');
  assert.equal(await leerPase(SECRETO, cuerpo), null); assert.equal(await leerPase(SECRETO, ''), null); assert.equal(await leerPase('', bueno), null);
});

await test('Sala: el pase sirve una sola vez, y solo desde el CRM', async () => {
  const { s } = sala();
  const p = await pase();
  assert.ok((await s.revisar(pedido(p))).datos);
  assert.deepEqual(await s.revisar(pedido(p)), { error: 'Ese pase ya se usó', status: 403 });
  assert.equal((await s.revisar(pedido(await pase(), 'https://sitio-malo.test'))).status, 403);
  assert.equal((await s.revisar(pedido('cualquier-cosa'))).status, 403);
  assert.equal((await s.revisar(pedido(await pase(), null))).status, undefined, 'sin Origin (no es un navegador) decide el pase');
  // Sin el encabezado de WebSocket no entra.
  assert.equal((await s.fetch(new Request(`https://app-avisos.test/sala?pase=${await pase()}`))).status, 426);
});

await test('Sala: reparte solo "hay algo nuevo" (sin contenido) a todas las conexiones; una muerta no rompe', async () => {
  const { s, st } = sala();
  const recibidos = [];
  st.sockets.push({ send: (m) => recibidos.push(['a', m]) }, { send: () => { throw new Error('conexión muerta'); } }, { send: (m) => recibidos.push(['c', m]) });
  const r = await s.fetch(new Request('https://app-avisos.test/repartir', { method: 'POST', body: JSON.stringify({ rev: 42, texto: 'esto no tiene que salir' }) }));
  assert.deepEqual(await r.json(), { ok: true, conexiones: 2 });
  assert.deepEqual(recibidos, [['a', '{"t":"rev","rev":42}'], ['c', '{"t":"rev","rev":42}']]);
});

await test('Sala: los pases vencidos anotados se limpian', async () => {
  const { s, st } = sala();
  await s.revisar(pedido(await pase({ n: 'viejo', e: Date.now() + 500 })));
  await s.revisar(pedido(await pase({ n: 'nuevo' })));
  assert.equal(await s.limpiar(Date.now() + 1000), 1);
  assert.deepEqual([...st._mapa.keys()], ['pase:nuevo']);
});

// ---------- el CRM ----------
function crm(extra = {}) {
  const DB = abrirD1();
  DB.sqlite.exec(`CREATE TABLE wa_mensajes (id INTEGER PRIMARY KEY); CREATE TABLE propuesta_alertas (id INTEGER PRIMARY KEY);
    CREATE TABLE op_config (clave TEXT PRIMARY KEY, valor TEXT NOT NULL, actualizado_en TEXT NOT NULL); INSERT INTO op_config VALUES ('equipo', '["Lorenzo","Ana"]', '');
    CREATE TABLE op_tareas (id INTEGER PRIMARY KEY AUTOINCREMENT, titulo TEXT NOT NULL, nota TEXT, venta_id TEXT, lead_id INTEGER, para TEXT NOT NULL, por TEXT, vence TEXT, prioridad TEXT, estado TEXT NOT NULL DEFAULT 'abierta', cierre_nota TEXT, vista_en TEXT, creado_en TEXT NOT NULL, cerrada_en TEXT);`);
  for (const m of ['071-app-celular', '075-equipo-chat', '076-equipo-objetos', '077-equipo-avisos-tareas-archivos']) DB.cargar(aqui(`./migracion-${m}.sql`));
  const env = { DB, CRM_ADMIN_TOKEN: 'tok-admin', CHAT_ACTIVO: '1', APP_RELOJ_URL: 'https://app-avisos.test/', APP_TICK_SECRET: SECRETO, ...extra };
  const pedir = async (metodo, ruta, body) => {
    const pendientes = [];
    const r = await onRequest({ request: new Request('https://crm.test/api/chat/' + ruta, { method: metodo, headers: { 'x-crm-token': 'tok-admin', 'x-crm-usuario': 'Lorenzo', 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env, params: { ruta: ruta.split('?')[0].split('/') }, waitUntil: (p) => pendientes.push(p) });
    await Promise.all(pendientes);
    return { status: r.status, d: await r.json() };
  };
  return { env, pedir };
}
const llamadas = [];
const fetchReal = globalThis.fetch;
globalThis.fetch = async (url, opt = {}) => { llamadas.push({ url: String(url), secreto: opt.headers && opt.headers['x-app-secret'], cuerpo: opt.body }); return new Response('{"ok":true,"conexiones":0}'); };

await test('CRM: entrega un pase que la Sala acepta, con la dirección wss de la Sala', async () => {
  const b = crm();
  await b.pedir('GET', 'inicio');
  const r = await b.pedir('POST', 'pase');
  assert.equal(r.d.vivo, true); assert.equal(r.d.url, 'wss://app-avisos.test/sala');
  const d = await leerPase(SECRETO, r.d.pase);
  assert.equal(d.r, 'admin'); assert.ok(d.e > Date.now() && d.e <= Date.now() + 30000);
  assert.notEqual((await b.pedir('POST', 'pase')).d.pase, r.d.pase, 'cada pase es distinto');
  assert.ok(!r.d.pase.includes('tok-admin') && !r.d.url.includes('tok-admin'), 'el token del CRM nunca va en la URL');
  // Sin token no hay pase.
  const sinToken = await onRequest({ request: new Request('https://crm.test/api/chat/pase', { method: 'POST' }), env: b.env, params: { ruta: ['pase'] } });
  assert.equal(sinToken.status, 401);
});

await test('CRM: después de cada cambio le avisa a la Sala con la revisión nueva; leer y consultar no avisan', async () => {
  const b = crm();
  await b.pedir('GET', 'inicio');
  llamadas.length = 0;
  const canal = b.env.DB.sqlite.prepare(`SELECT id FROM chat_canales WHERE slug = 'general'`).get().id;
  const m = (await b.pedir('POST', 'mensajes', { canal_id: canal, texto: 'hola equipo' })).d.mensaje;
  assert.deepEqual(llamadas, [{ url: 'https://app-avisos.test/repartir', secreto: SECRETO, cuerpo: JSON.stringify({ rev: m.rev }) }]);
  assert.ok(!llamadas[0].cuerpo.includes('hola'), 'el texto del mensaje no viaja a la Sala');
  llamadas.length = 0;
  await b.pedir('PATCH', `mensajes/${m.id}`, { texto: 'hola a todos' });
  await b.pedir('DELETE', `mensajes/${m.id}`);
  assert.equal(llamadas.length, 2);
  llamadas.length = 0;
  await b.pedir('GET', `mensajes?canal=${canal}`); await b.pedir('GET', 'sync?rev=0'); await b.pedir('POST', 'leer', { canal_id: canal, hasta: 1 }); await b.pedir('POST', 'pase');
  await b.pedir('POST', 'mensajes', { canal_id: canal, texto: '   ' });   // rechazado
  assert.equal(llamadas.length, 0);
});

await test('CRM: sin la Sala configurada (o apagada) el chat sigue igual, preguntando cada tanto', async () => {
  for (const extra of [{ APP_RELOJ_URL: '' }, { APP_TICK_SECRET: '' }, { CHAT_VIVO: '0' }]) {
    const b = crm(extra);
    await b.pedir('GET', 'inicio');
    llamadas.length = 0;
    assert.deepEqual((await b.pedir('POST', 'pase')).d, { vivo: false });
    const canal = b.env.DB.sqlite.prepare(`SELECT id FROM chat_canales WHERE slug = 'general'`).get().id;
    assert.equal((await b.pedir('POST', 'mensajes', { canal_id: canal, texto: 'sigue andando' })).status, 201);
    assert.equal(llamadas.length, 0);
  }
});

await test('CRM: si la Sala no contesta, mandar un mensaje no falla', async () => {
  globalThis.fetch = async () => { throw new Error('la Sala está caída'); };
  const b = crm();
  await b.pedir('GET', 'inicio');
  const canal = b.env.DB.sqlite.prepare(`SELECT id FROM chat_canales WHERE slug = 'general'`).get().id;
  assert.equal((await b.pedir('POST', 'mensajes', { canal_id: canal, texto: 'igual se guarda' })).status, 201);
});

globalThis.fetch = fetchReal;
console.log(`chat fase 3: ${n} pruebas OK`);
