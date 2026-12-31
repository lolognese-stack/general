// Audio que acompaña la propuesta (migración 113). Uso: node crm/probar-audio-propuesta.mjs (sin red: Claude, ElevenLabs y el puente son de mentira)
import assert from 'node:assert/strict';
import { baseCompleta, TOKENS } from './banco/base.mjs';
import { onRequest as ct } from '../functions/api/ct/[[ruta]].js';
import { onRequestGet as audioGet, onRequestPost as audioPost } from '../functions/api/waweb/audio.js';
import { onRequestGet as vocesGet, onRequestPost as vocesPost } from '../functions/api/waweb/voces.js';
import { onRequestPost as enviar } from '../functions/api/waweb/enviar.js';
import { enPalabras, precioDicho, buscarCita, problemaDe, textoListo } from '../functions/_lib/audio-propuesta.js';

let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e); process.exit(1); } };
const { DB, env } = baseCompleta();
Object.assign(env, { PUENTE_SECRET: 'secreto-de-prueba-del-banco-123', PUENTE_URL: 'http://puente.test', ANTHROPIC_API_KEY: 'x', ELEVENLABS_API_KEY: 'x' });
const sql = (q, ...a) => DB.sqlite.prepare(q).run(...a), una = (q, ...a) => DB.sqlite.prepare(q).get(...a);

// ---------- lo de afuera, de mentira ----------
let ia = [], pedidosIA = [], voz = [], alPuente = [], fallaVoz = null, fallaPuente = false;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url);
  if (u.host === 'api.anthropic.com') { const b = JSON.parse(init.body); pedidosIA.push(b.messages[0].content); return Response.json({ model: 'm', content: [{ type: 'text', text: JSON.stringify(ia.length > 1 ? ia.shift() : ia[0]) }], usage: { input_tokens: 1, output_tokens: 1 } }); }
  if (u.host === 'api.elevenlabs.io') {
    voz.push({ m: init.method, ruta: u.pathname, q: u.search, key: init.headers['xi-api-key'], b: typeof init.body === 'string' ? JSON.parse(init.body) : init.body });
    if (fallaVoz) return Response.json({ detail: fallaVoz.detail }, { status: fallaVoz.status });
    if (u.pathname === '/v1/voices/add') return Response.json({ voice_id: 'v-' + voz.length, requires_verification: false });
    return new Response('mp3', { headers: { 'content-type': 'audio/mpeg' } });
  }
  if (u.pathname === '/wa/enviar') {
    if (fallaPuente) return Response.json({ error: 'sin conexión' }, { status: 503 });
    const b = JSON.parse(init.body); alPuente.push(b);
    return Response.json({ ok: true, mensaje: { jid: b.jid, id: 'X' + alPuente.length, de_mi: 1, ts: Math.floor(Date.now() / 1000), tipo: b.archivo ? 'audio' : 'texto', texto: b.texto || null } });
  }
  throw new Error('salió a la red: ' + url);
};
const req = (metodo, ruta, { token = TOKENS.admin, usuario = 'Ana', body, form } = {}) => new Request('http://x/api/' + ruta, { method: metodo, headers: { 'x-crm-token': token, 'x-crm-usuario': encodeURIComponent(usuario), ...(form ? {} : { 'content-type': 'application/json' }) }, body: form || (body ? JSON.stringify(body) : undefined) });
const pedir = async (fn, ...a) => { const r = await fn({ request: req(...a), env, waitUntil: () => {} }); return { status: r.status, d: /json/.test(r.headers.get('content-type')) ? await r.json() : await r.text() }; };
const ctApi = async (metodo, ruta, body) => { const r = await ct({ request: req(metodo, 'ct/' + ruta, { body }), env, params: { ruta: ruta.split('/') }, waitUntil: () => {} }); return r.json(); };

// ---------- un pedido con la propuesta publicada y su chat ----------
const ahora = Math.floor(Date.now() / 1000), A = '51911222333@s.whatsapp.net', B = '51977888999@s.whatsapp.net';
const lead = Number(sql(`INSERT INTO leads (nombre, whatsapp, creado_en, actualizado_en) VALUES ('martín prueba', '+51 911 222 333', '2026-12-01', '2026-12-01')`).lastInsertRowid);
sql(`INSERT INTO waweb_chats (jid, nombre, numero, es_grupo, ultimo_ts, lead_id, actualizado_en) VALUES (?, 'Martín', '51911222333', 0, ?, ?, 1), (?, 'Otro', '51977888999', 0, ?, 0, 1)`, A, ahora, lead, B, ahora);
const msj = (id, deMi, hace, tipo, texto) => sql(`INSERT INTO waweb_mensajes (jid, id, de_mi, ts, tipo, texto, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, 1)`, A, id, deMi, ahora - hace, tipo, texto);
msj('m1', 0, 900, 'texto', 'Hola! La montaña de colores, la tengo PENDIENTE hace años 😅'); msj('m2', 1, 800, 'texto', 'También podrían ir a Humantay con niños'); msj('m3', 0, 700, 'audio', null);
const ped = await ctApi('POST', 'pedidos', { nombre: 'Martín Prueba', pasajeros: 2, destinos: [{ ciudad: 'Cusco', noches: 3 }], fecha_inicio: '2027-06-14', dias: 4, categoria_hotel: 'confort', lead_id: lead });
await ctApi('POST', `cotizaciones/${ped.cotizacion_id}/lineas`, { dia: 2, tipo: 'manual', descripcion: 'Valle Sagrado', neto: '800' });
const prop = await ctApi('POST', `pedidos/${ped.id}/propuesta`, { con_ia: false });
assert.ok(prop.id, JSON.stringify(prop));

const relleno = (k) => Array.from({ length: k }, () => 'viaje').join(' ');
const bueno = { citas: ['la tengo pendiente hace años'], texto: `Hola Martín, me dijiste que la Montaña de Colores la tienes pendiente. ${relleno(95)}. Queda en {PRECIO}, con los tours.`, puntos: [{ titulo: 'El precio', decir: 'Queda en {PRECIO}' }] };
const mensajes = [{ cliente: true, t: 1, texto: 'Hola! La montaña de colores, la tengo PENDIENTE hace años 😅' }, { cliente: false, t: 2, texto: 'También podrían ir a Humantay con niños' }];

await test('precio en palabras, igual que en la propuesta', () => {
  assert.deepEqual([0, 16, 21, 100, 101, 555, 1000, 1240, 21000, 31500].map(enPalabras), ['cero', 'dieciséis', 'veintiuno', 'cien', 'ciento uno', 'quinientos cincuenta y cinco', 'mil', 'mil doscientos cuarenta', 'veintiún mil', 'treinta y un mil quinientos']);
  assert.equal(precioDicho({ precio: { totalPP: 901 }, viaje: {} }), 'novecientos un dólares por persona');
  assert.equal(precioDicho({ precio: { totalPP: 890.5 }, viaje: {} }), 'ochocientos noventa dólares con cincuenta por persona');
  assert.equal(precioDicho({ precio: { totalPP: 500, totalGrupo: 2000 }, viaje: { menores: [8, 5], pasajeros: 4 } }), 'dos mil dólares en total por los cuatro');
  assert.equal(precioDicho({ precio: { totalPP: 0 }, viaje: {} }), null);
});
await test('una cita vale solo si está en un mensaje del cliente', () => {
  assert.equal(buscarCita('la tengo pendiente hace años', mensajes).t, 1);
  assert.equal(buscarCita('ir a Humantay con niños', mensajes), null, 'eso lo escribió la agencia');
  assert.equal(buscarCita('es nuestro aniversario', mensajes), null);
  assert.equal(buscarCita('tengo pendiente hace a', mensajes), null, 'palabras cortadas');
});
await test('borradores que no pasan: cita inventada, "me dijiste" sin cita, precio de más, números', () => {
  const p = (x) => problemaDe({ ...bueno, ...x }, { tipo: 'primera', mensajes });
  assert.equal(p({}), null);
  assert.match(p({ citas: ['es nuestro aniversario'] }), /no están en ningún mensaje/);
  for (const t of ['Me dijiste que', 'Como me contaste', 'Nos comentaste que', 'Mencionaste que', 'Lo que querían']) assert.match(p({ citas: [], texto: `${t} van. ${relleno(110)} {PRECIO}` }), /ninguna cita/, t);
  assert.equal(p({ citas: [], texto: `Como son dos, lo armé así. ${relleno(105)} {PRECIO}. Si prefieres otro, me dices y lo cambio.` }), null);
  assert.match(p({ texto: bueno.texto.replace('{PRECIO}', 'ochocientos dólares') }), /una sola vez/);
  assert.match(p({ texto: bueno.texto + ' La seña son cien dólares.' }), /montos/);
  assert.match(p({ texto: bueno.texto + ' El día 5.' }), /en palabras/);
  assert.match(p({ texto: 'Queda en {PRECIO}' }), /palabras y van de/);
});
await test('sin propuesta publicada no hay audio, y quien no tiene acceso no entra', async () => {
  assert.deepEqual((await pedir(audioGet, 'GET', 'waweb/audio?jid=' + A)).d.propuestas, []);
  assert.equal((await pedir(audioPost, 'POST', 'waweb/audio', { body: { jid: A, accion: 'redactar', tipo: 'primera' } })).status, 404);
  assert.equal((await pedir(audioGet, 'GET', 'waweb/audio?jid=' + A, { token: 'nada' })).status, 401);
  assert.equal((await pedir(audioGet, 'GET', 'waweb/audio?jid=' + A, { token: TOKENS.cotizador, usuario: 'Álvaro' })).status, 403);
});
const pub = await ctApi('POST', `propuestas/${prop.id}/publicar`, {});
assert.ok(pub.ok, JSON.stringify(pub));

let borrador;
await test('redacta con la frase del cliente a la vista y el precio de la propuesta', async () => {
  const g = (await pedir(audioGet, 'GET', 'waweb/audio?jid=' + A)).d;
  assert.deepEqual([g.propuestas.length, g.propuestas[0].tipo, g.propuestas[0].mandada, g.voz], [1, 'primera', false, false]);
  ia = [bueno];
  const r = await pedir(audioPost, 'POST', 'waweb/audio', { body: { jid: A, accion: 'redactar', tipo: 'primera' } });
  assert.equal(r.status, 200, JSON.stringify(r.d)); borrador = r.d;
  const pp = JSON.parse(una(`SELECT datos_json AS j FROM ct_propuestas`).j);
  assert.equal(borrador.precio, precioDicho(pp));
  assert.ok(borrador.texto.includes(borrador.precio) && !/[{}]/.test(borrador.texto) && !/\{/.test(borrador.puntos[0].decir));
  assert.deepEqual(borrador.frases.map((f) => f.texto), ['Hola! La montaña de colores, la tengo PENDIENTE hace años 😅']);
  assert.equal(borrador.audios_sin_leer, 1);
  assert.match(pedidosIA.at(-1), /Cliente: Martín\n/); assert.match(pedidosIA.at(-1), /\[AGENCIA\] También podrían/); assert.match(pedidosIA.at(-1), /hotel/i);
});
await test('una cita inventada se corrige; si insiste, no hay texto', async () => {
  const antes = una('SELECT count(*) AS n FROM wa_audios').n, malo = { ...bueno, citas: ['viajamos por nuestro aniversario'] };
  ia = [malo, bueno]; pedidosIA = [];
  assert.equal((await pedir(audioPost, 'POST', 'waweb/audio', { body: { jid: A, accion: 'redactar', tipo: 'primera' } })).status, 200);
  assert.equal(pedidosIA.length, 2); assert.match(pedidosIA[1], /TU BORRADOR ANTERIOR NO SIRVE/);
  ia = [malo];
  const r = await pedir(audioPost, 'POST', 'waweb/audio', { body: { jid: A, accion: 'redactar', tipo: 'primera' } });
  assert.equal(r.status, 502); assert.match(r.d.error, /grabalo vos/);
  assert.equal(una('SELECT count(*) AS n FROM wa_audios').n, antes + 1);
});
await test('cambio: sin versión anterior pide qué cambió', async () => {
  const c = { citas: [], texto: `Listo Martín, ya está con los cambios. ${relleno(45)} {PRECIO}.`, puntos: [] };
  ia = [c];
  const r = await pedir(audioPost, 'POST', 'waweb/audio', { body: { jid: A, accion: 'redactar', tipo: 'cambio' } });
  assert.deepEqual([r.status, r.d.falta_cambio], [409, true]);
  assert.equal((await pedir(audioPost, 'POST', 'waweb/audio', { body: { jid: A, accion: 'redactar', tipo: 'cambio', cambio: 'Sumé Puno' } })).status, 200);
  assert.match(pedidosIA.at(-1), /SEGÚN EL VENDEDOR[^]*Sumé Puno/);
});

// ---------- voces ----------
const PERMISO = 'Autorizo a Luna Llena Travel a clonar mi voz. Ana, 30 de diciembre.';
const formVoz = (x = {}) => { const f = new FormData(); for (const [k, v] of Object.entries({ persona: 'Ana', permiso_fecha: '2026-12-30', permiso_texto: PERMISO, pin: '4821', archivo: new File(['voz'], 'ana.mp3', { type: 'audio/mpeg' }), ...x })) if (v !== null) f.append(k, v); return f; };
await test('las voces las carga solo el administrador', async () => {
  assert.equal((await pedir(vocesGet, 'GET', 'waweb/voces', { token: TOKENS.cliente })).status, 403);
  assert.equal((await pedir(vocesPost, 'POST', 'waweb/voces', { token: TOKENS.cliente, form: formVoz() })).status, 403);
  assert.equal((await pedir(vocesPost, 'POST', 'waweb/voces', { token: 'nada', form: formVoz() })).status, 401);
});
await test('sin permiso por escrito, fecha, PIN o audio no se clona nada', async () => {
  voz = [];
  for (const x of [{ permiso_texto: '' }, { permiso_texto: 'dijo que sí' }, { permiso_fecha: '' }, { permiso_fecha: '2999-01-01' }, { pin: '12' }, { archivo: null }, { persona: '' }, { archivo: new File(['x'], 'a.pdf', { type: 'application/pdf' }) }])
    assert.equal((await pedir(vocesPost, 'POST', 'waweb/voces', { usuario: 'Lorenzo', form: formVoz(x) })).status, 400, JSON.stringify(Object.keys(x)));
  assert.equal(voz.length, 0);
});
await test('cargar una voz deja quién dio el permiso, cuándo y quién lo registró', async () => {
  const r = await pedir(vocesPost, 'POST', 'waweb/voces', { usuario: 'Lorenzo', form: formVoz() });
  assert.equal(r.status, 200, JSON.stringify(r.d));
  const f = una('SELECT * FROM wa_voces');
  assert.deepEqual([f.persona, f.permiso_fecha, f.permiso_texto, f.registrado_por], ['Ana', '2026-12-30', PERMISO, 'Lorenzo']);
  assert.ok(!JSON.stringify(f).includes('4821') && !JSON.stringify(r.d).includes('pin_hash') && !JSON.stringify(r.d).includes(f.voice_id));
  assert.equal((await pedir(vocesPost, 'POST', 'waweb/voces', { usuario: 'Lorenzo', form: formVoz() })).status, 409);
});
const generar = (x = {}, o = {}) => pedir(audioPost, 'POST', 'waweb/audio', { ...o, body: { jid: A, accion: 'generar', id: borrador.id, texto: borrador.texto, pin: '4821', ...x } });
await test('cada uno genera con su voz: otro nombre o un PIN equivocado no', async () => {
  voz = [];
  assert.equal((await generar({}, { usuario: 'Lorenzo' })).status, 409);
  assert.equal((await generar({ pin: '0000' })).status, 403);
  assert.equal((await generar({ pin: '' })).status, 403);
  assert.equal((await generar({ jid: B })).status, 404);
  assert.equal(voz.length, 0);
});
const NOTA = { nombre: 'nota-de-voz.mp3', mime: 'audio/mpeg', base64: 'AAAA', nota_voz: true };
const mandar = (ap, archivo = NOTA) => pedir(enviar, 'POST', 'waweb/enviar', { body: { jid: A, texto: '', archivo, audio_propuesta: ap } });
await test('no se manda como voz generada algo que no se generó', async () => { assert.equal((await mandar({ id: borrador.id, origen: 'voz' })).status, 409); assert.equal(alPuente.length, 0); });
await test('genera el texto editado con el pedido que documenta ElevenLabs, y no manda nada', async () => {
  const r = await generar({ texto: borrador.texto + ' Un abrazo.' }, { usuario: 'ana' });
  assert.deepEqual([r.status, r.d], [200, 'mp3']);
  const v = voz.at(-1), f = una('SELECT * FROM wa_audios WHERE id = ?', borrador.id);
  assert.equal(v.ruta, '/v1/text-to-speech/' + una('SELECT voice_id FROM wa_voces').voice_id); assert.equal(v.q, '?output_format=mp3_44100_128');
  assert.deepEqual(v.b, { text: borrador.texto + ' Un abrazo.', model_id: 'eleven_multilingual_v2' });
  assert.deepEqual([f.texto, f.veces, f.enviado_en], [borrador.texto + ' Un abrazo.', 1, null]);
  assert.equal(alPuente.length, 0);
  for (const t of ['', 'Hola [nombre]', 'x'.repeat(1201)]) assert.equal((await generar({ texto: t })).status, 400);
  assert.throws(() => textoListo('{PRECIO}'));
});
await test('cinco PIN equivocados bloquean 15 minutos, también al correcto', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await generar({ pin: '1111' })).status, 403);
  assert.equal((await generar()).status, 429);
  sql(`UPDATE wa_voces SET pin_bloqueado = '2020-01-01T00:00:00.000Z'`);
  assert.equal((await generar({ pin: '1111' })).status, 403);
  assert.equal((await generar()).status, 200);
  assert.deepEqual([una('SELECT pin_fallas AS f FROM wa_voces').f, una('SELECT pin_bloqueado AS b FROM wa_voces').b], [0, null]);
});
await test('errores de ElevenLabs en palabras claras, sin cobrar en el registro', async () => {
  const antes = una('SELECT veces FROM wa_audios WHERE id = ?', borrador.id).veces;
  fallaVoz = { status: 401, detail: { status: 'quota_exceeded', message: 'x' } }; assert.match((await generar()).d.error, /cupo del mes/);
  fallaVoz = { status: 429, detail: {} }; assert.match((await generar()).d.error, /muchos pedidos/);
  fallaVoz = null; const k = env.ELEVENLABS_API_KEY; delete env.ELEVENLABS_API_KEY; assert.match((await generar()).d.error, /ELEVENLABS_API_KEY/); env.ELEVENLABS_API_KEY = k;
  assert.equal(una('SELECT veces FROM wa_audios WHERE id = ?', borrador.id).veces, antes);
});
await test('mandar: sale como nota de voz, una sola vez y queda anotado; si falla el puente se puede reintentar', async () => {
  fallaPuente = true; assert.equal((await mandar({ id: borrador.id, origen: 'voz', aviso: true })).status, 503); assert.equal(una('SELECT enviado_en AS e FROM wa_audios WHERE id = ?', borrador.id).e, null);
  fallaPuente = false; assert.equal((await mandar({ id: borrador.id, origen: 'voz', aviso: true })).status, 200);
  assert.equal(alPuente.length, 1); assert.equal(alPuente[0].archivo.nota_voz, true);
  const f = una('SELECT * FROM wa_audios WHERE id = ?', borrador.id);
  assert.ok(f.enviado_en); assert.deepEqual([f.enviado_por, f.origen, f.aviso, f.mensaje_id], ['Ana', 'voz', 1, 'X1']);
  assert.equal((await mandar({ id: borrador.id, origen: 'voz' })).status, 409); assert.equal((await generar()).status, 409); assert.equal(alPuente.length, 1);
  assert.ok((await pedir(audioGet, 'GET', 'waweb/audio?jid=' + A)).d.propuestas[0].enviado_en);
});
await test('cambio: compara con lo que se contó en el último audio', async () => {
  await ctApi('POST', `cotizaciones/${ped.cotizacion_id}/lineas`, { dia: 3, tipo: 'manual', descripcion: 'Laguna Humantay', neto: '300' });
  await ctApi('POST', `pedidos/${ped.id}/propuesta`, { con_ia: false }); assert.ok((await ctApi('POST', `propuestas/${prop.id}/publicar`, {})).ok);
  ia = [{ citas: [], texto: `Listo Martín, ya está con los cambios. ${relleno(45)} {PRECIO}.`, puntos: [] }];
  const g = (await pedir(audioGet, 'GET', 'waweb/audio?jid=' + A)).d.propuestas[0];
  assert.deepEqual([g.tipo, g.version, g.enviado_en], ['cambio', 2, null]);
  assert.equal((await pedir(audioPost, 'POST', 'waweb/audio', { body: { jid: A, accion: 'redactar', tipo: 'cambio' } })).status, 200);
  const [, hoy, antes] = pedidosIA.at(-1).match(/EL VIAJE ===([^]*)=== CÓMO ERA ANTES ===([^]*)=== CHAT/);
  assert.match(hoy, /Humantay/); assert.doesNotMatch(antes, /Humantay/);
});
await test('grabado a mano también se manda, sin voz ni PIN', async () => {
  const id = una('SELECT max(id) AS i FROM wa_audios').i;
  assert.equal((await mandar({ id, origen: 'mano' })).status, 200);
  assert.deepEqual([una('SELECT origen FROM wa_audios WHERE id = ?', id).origen, una('SELECT voz_id FROM wa_audios WHERE id = ?', id).voz_id], ['mano', null]);
});
await test('dar de baja borra la voz en ElevenLabs y deja la constancia; si allá falla, sigue activa', async () => {
  const id = una('SELECT id FROM wa_voces').id, baja = () => pedir(vocesPost, 'POST', 'waweb/voces', { usuario: 'Lorenzo', body: { accion: 'baja', id } });
  fallaVoz = { status: 500, detail: {} }; assert.equal((await baja()).status, 502); assert.equal(una('SELECT baja_en AS b FROM wa_voces').b, null);
  fallaVoz = null; assert.equal((await baja()).status, 200);
  assert.equal(voz.at(-1).m, 'DELETE');
  const f = una('SELECT * FROM wa_voces'); assert.ok(f.baja_en); assert.deepEqual([f.baja_por, f.permiso_texto], ['Lorenzo', PERMISO]);
  assert.equal((await generar({ id: una('SELECT max(id) AS i FROM wa_audios').i })).status, 409);
  assert.equal((await pedir(vocesPost, 'POST', 'waweb/voces', { usuario: 'Lorenzo', form: formVoz() })).status, 200, 'se puede volver a cargar');
});
await test('sin la migración 113 el chat anda igual', async () => {
  DB.sqlite.exec('DROP TABLE wa_audios');
  assert.deepEqual((await pedir(audioGet, 'GET', 'waweb/audio?jid=' + A)).d, { propuestas: [] });
  assert.equal((await pedir(enviar, 'POST', 'waweb/enviar', { body: { jid: A, texto: 'hola' } })).status, 200);
});
console.log(`${n} pruebas ok`);
