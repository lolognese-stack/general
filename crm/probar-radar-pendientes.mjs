// Reportes de Instagram pendientes: se anotan al completar /cotizar/ y los vacía la extensión Radar.
// Uso: node crm/probar-radar-pendientes.mjs   (sin red: D1 de mentira y Claude interceptado)
import assert from 'node:assert/strict';
import { baseCompleta, TOKENS } from './banco/base.mjs';
import { onRequestPost as cotizar } from '../functions/api/cotizar-web.js';
import { onRequestPost as paquete } from '../functions/api/cotizacion-web.js';
import { onRequestGet as lista, onRequestPost as pendientes } from '../functions/api/radar/pendientes.js';
import { onRequestPost as reporte } from '../functions/api/radar/reporte.js';
import { tomarPendiente, anotarFallo, reintentarTodos, MAX_INTENTOS } from '../functions/_lib/radar-pendientes.js';

const IA = {
  nombre: 'Ana', situacion: { nivel: 'Investigando', contexto: '' }, destinos: ['Cusco'], dias: { min: 5, max: 5 }, personas: 2, desde_donde: null, whatsapp: null, pasajes: 'No dice',
  fecha: { precision: 'sin fecha', desde: null, hasta: null, texto_original: null, anio_inferido: false }, senales: { pidio_ayuda: false, acepto_pitch: false, menciona_personas: true },
  freno: { categoria: 'Ninguno', texto: null }, que_busca: '', tipo_cotizacion: 'No se sabe', origen_chat: 'dm_directo', contenido: [], material_enviado: [], primera_interaccion: null,
  seguimientos: [], respondio_tras_fup: 0, hora_primera_respuesta: null, historial: [], sintesis: 's', proxima_accion: 'p',
};
let n = 0;
const test = async (nombre, fn) => { try { await fn(baseCompleta()); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e); process.exitCode = 1; } };
const llamar = async (fn, env, body, token) => {
  const r = await fn({ request: new Request('http://x/', { method: body ? 'POST' : 'GET', headers: token ? { 'x-crm-token': token } : {}, body: body && JSON.stringify(body) }), env });
  return { status: r.status, ...(await r.json()) };
};
const form = (mas = {}) => ({ submission_id: 's1', manychat_id: '111', contacto: { nombre: 'Ana', whatsapp: '+51987654321' }, viaje: { adultos: 2 }, ...mas });
const ficha = (mas = {}) => ({ nombre: 'Ana', telefono: '+51987654321', manychat_id: '111', pagina: '/cotizar/paquetes/', paquete_nombre: 'Cusco', ...mas });
const filas = (DB) => DB.sqlite.prepare('SELECT * FROM radar_pendientes').all();

await test('el envío parcial no anota; el final sí, y un reintento no lo duplica ni lo revive', async ({ DB, env }) => {
  await llamar(cotizar, env, form({ parcial: true })); assert.equal(filas(DB).length, 0);
  await llamar(cotizar, env, form()); assert.equal(filas(DB).length, 1);
  DB.sqlite.exec("UPDATE radar_pendientes SET hecho_en = 'ya'");
  await llamar(cotizar, env, form()); assert.equal(filas(DB)[0].hecho_en, 'ya');
});
await test('sin ManyChat ID o prueba interna: no anota', async ({ DB, env }) => {
  await llamar(cotizar, env, form({ manychat_id: null })); await llamar(cotizar, env, form({ submission_id: 's2', interno: true }));
  assert.equal(filas(DB).length, 0);
});
await test('el ManyChat ID puede estar en el lead al que se suma', async ({ DB, env }) => {
  const now = new Date().toISOString();
  DB.sqlite.prepare("INSERT INTO leads (nombre, manychat_id, codigo_web, creado_en, actualizado_en) VALUES ('Ana', '222', 'LL-123456', ?, ?)").run(now, now);
  await llamar(cotizar, env, form({ manychat_id: null, codigo: 'LL-123456' })); assert.equal(filas(DB)[0].manychat_id, '222');
});
await test('/cotizar/paquetes/ anota (alta y actualización); una ficha suelta o interna, no', async ({ DB, env }) => {
  await llamar(paquete, env, ficha({ pagina: '/tours/x/' })); await llamar(paquete, env, ficha({ interno: true })); assert.equal(filas(DB).length, 0);
  await llamar(paquete, env, ficha()); await llamar(paquete, env, ficha({ manychat_id: '333' }));
  assert.deepEqual(filas(DB).map((f) => f.manychat_id).sort(), ['111', '333']);
});
await test('sin la migración, el formulario anda igual', async ({ DB, env }) => {
  DB.sqlite.exec('DROP TABLE radar_pendientes'); assert.equal((await llamar(cotizar, env, form())).ok, true);
});
await test('se toma una sola vez, se reintenta con espera, se rinde y se puede reactivar', async ({ DB, env }) => {
  await llamar(cotizar, env, form());
  let t = Date.now() + 1000;
  assert.equal((await tomarPendiente(DB, new Date(t))).manychat_id, '111');
  assert.equal(await tomarPendiente(DB, new Date(t)), null);
  await anotarFallo(DB, '111', 'sin sesión');
  for (let i = 1; i < MAX_INTENTOS; i++) { t += 12 * 3600e3; assert.ok(await tomarPendiente(DB, new Date(t)), `intento ${i + 1}`); }
  t += 48 * 3600e3; assert.equal(await tomarPendiente(DB, new Date(t)), null);
  await reintentarTodos(DB, new Date(t).toISOString()); assert.ok(await tomarPendiente(DB, new Date(t)));
});
await test('la API pide llave, y el reporte guardado lo saca de la lista', async ({ DB, env }) => {
  await llamar(cotizar, env, form());
  assert.equal((await llamar(lista, env)).status, 401); assert.equal((await llamar(pendientes, env, { accion: 'tomar' })).status, 401);
  assert.equal((await llamar(lista, env, null, TOKENS.cliente)).pendientes[0].nombre, 'Ana');
  assert.equal((await llamar(pendientes, env, { accion: 'tomar' }, TOKENS.cliente)).pendiente.manychat_id, '111');
  env.ANTHROPIC_API_KEY = 'x';
  const real = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(IA) }] });
  try { assert.equal((await llamar(reporte, env, { manychat_id: '111', transcript: 'Hola, quiero ir a Cusco en julio con mi pareja' }, TOKENS.cliente)).ok, true); } finally { globalThis.fetch = real; }
  assert.ok(filas(DB)[0].hecho_en); assert.equal((await llamar(lista, env, null, TOKENS.cliente)).pendientes.length, 0);
  assert.equal(DB.sqlite.prepare('SELECT count(*) AS n FROM leads').get().n, 1);
});
console.log(`${n} pruebas bien`);
