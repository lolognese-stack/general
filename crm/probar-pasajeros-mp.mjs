// Pruebas del formulario de pasajeros de Machu Picchu / tren al final de la propuesta.
// Uso: node crm/probar-pasajeros-mp.mjs   (sin red, sin wrangler: D1 de mentira sobre node:sqlite)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { renderPagina } from '../functions/_lib/propuesta-pagina.js';
import {
  detectarMachuPicchu, queEmitimos, validarEnvio, avisosDe, edadEn, asegurarTablas, listarPasajeros, resumenPasajeros, purgarPasajerosMP,
} from '../functions/_lib/propuesta-pasajeros.js';
import { recibirPasajeros } from '../functions/_lib/propuesta-pasajeros-api.js';
import { abrirD1 } from './banco/d1.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const ulises = JSON.parse(fs.readFileSync(path.join(aqui, 'fixtures', 'ulises-datos.json'), 'utf8'));
const clonar = (o) => JSON.parse(JSON.stringify(o));
let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e); process.exit(1); } };
// El formulario está apagado por defecto desde el 21/12/2026 (config pago.formularioPasajeros): acá se prueba prendido.
const pagina = (d = ulises, o = {}) => renderPagina(d, { slug: 'ulises-b69ed5', hoy: '2026-11-13', formularioMP: true, ...o });

// Una propuesta sin Machu Picchu: Lima y un city tour, hotel en Aguas Calientes solo en alojamiento.
const sinMP = () => {
  const d = clonar(ulises);
  d.tags = ['lima'];
  d.precio.filas = [
    { titulo: 'Alojamiento · 2 noches', detalle: '', montoPP: 100, items: ['Hotel en Aguas Calientes (incluido en el tour) · Machu Picchu · 1 noche'] },
    { titulo: 'Tours, entradas y traslados', detalle: '', montoPP: 50, items: ['City Tour Lima colonial y moderna', 'Circuito Mágico del Agua'] },
  ];
  d.incluye = { copy: '', items: [{ title: 'City Tour Lima', detail: 'Con guía.' }], no_incluye: '' };
  return d;
};

// ---------- detección ----------
await test('detecta Machu Picchu y tren en la propuesta de Ulises', () => {
  const mp = detectarMachuPicchu(ulises);
  assert.deepEqual({ aplica: mp.aplica, tren: mp.tren, entrada: mp.entrada }, { aplica: true, tren: true, entrada: true });
  assert.equal(queEmitimos(mp), 'las entradas a Machu Picchu y el tren');
});
await test('no se activa por un hotel en Aguas Calientes ni por los textos de relato', () => {
  const d = sinMP();
  assert.equal(detectarMachuPicchu(d).aplica, false);
  d.flujo = [{ t: 'dia', titulo: 'Machu Picchu al amanecer', relato: 'Machu Picchu' }];
  d.ciudades = [{ nombre: 'Machu Picchu' }];
  assert.equal(detectarMachuPicchu(d).aplica, false);
});
await test('solo el tren, solo la entrada, paquete y fuerza manual', () => {
  const t = sinMP(); t.precio.filas[1].items.push('Tren Expedition Ollantaytambo – Aguas Calientes');
  const mt = detectarMachuPicchu(t);
  assert.deepEqual([mt.aplica, mt.tren, mt.entrada], [true, true, false]);
  assert.equal(queEmitimos(mt), 'el tren a Machu Picchu');
  const e = sinMP(); e.precio.filas[1].items.push('Entrada a Machu Picchu');
  const me = detectarMachuPicchu(e);
  assert.deepEqual([me.aplica, me.tren, me.entrada], [true, false, true]);
  assert.equal(queEmitimos(me), 'las entradas a Machu Picchu');
  const p = sinMP(); p.precio.filas = [{ titulo: 'Paquete completo', items: ['Valle Sagrado VIP + Machu Picchu 2D/1N'] }];
  assert.equal(detectarMachuPicchu(p).aplica, true);
  const f = sinMP(); f.pasajerosMP = true;
  assert.equal(detectarMachuPicchu(f).aplica, true);
  const g = clonar(ulises); g.pasajerosMP = false;
  assert.equal(detectarMachuPicchu(g).aplica, false);
});

// ---------- la página ----------
await test('la sección va al final, después de las preguntas, y "Reservar" lleva al formulario', () => {
  const h = pagina();
  const ids = [...h.matchAll(/<section[^>]*\bid="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids, ['recorrido', 'itinerario', 'incluye', 'autoridad', 'inversion', 'con-nosotros', 'reserva', 'confianza', 'preguntas', 'pasajeros']);
  assert.ok(h.indexOf('id="pasajeros"') < h.indexOf('</main>'));
  assert.ok(/href="#pasajeros"[^>]*data-cta="reservar"/.test(h), 'Quiero reservar');
  assert.ok(h.includes('href="#pasajeros" data-cta="barra-reserva"'), 'barra de abajo');
  assert.ok(h.includes('"machuPicchu":true'));
});
await test('los campos son los del boleto oficial', () => {
  const h = pagina();
  for (const t of ['Procedencia', 'País', 'Tarifa', 'Tipo de documento', 'Nro. de documento', 'Nombre', 'Primer apellido', 'Segundo apellido', 'Fecha de nacimiento', 'Sexo', 'Correo electrónico', '+ Agregar visitante']) {
    assert.ok(h.includes(t), t);
  }
  for (const t of ['Extranjero', 'Peruano', 'Comunidad Andina', 'Ciudadano cusqueño', 'Residente extranjero en el Perú', 'General', 'Estudiante pregrado', 'Menor de edad (3-17 años)', 'Documento de Identidad Extranjero', 'Pasaporte']) {
    assert.ok(h.includes(t), t);
  }
  assert.ok(h.includes('Cada boleto es nominal e intransferible'));
  assert.ok(h.includes('el único documento válido es el DNI'));
  assert.ok(/name="apellido2"(?![^>]*required)/.test(h), 'segundo apellido es opcional');
  assert.ok(/name="correo"(?![^>]*required)/.test(h), 'correo es opcional');
});
await test('orden: datos de pasajeros, términos dentro del formulario, seña; y se avisa que los cupos son limitados', () => {
  const h = pagina();
  const sec = h.slice(h.indexOf('id="pasajeros"'));
  assert.ok(sec.indexOf('Datos de los pasajeros') < sec.indexOf('Términos y condiciones') && sec.indexOf('Términos y condiciones') < sec.indexOf('Seña y pago'));
  assert.ok(sec.indexOf('id="pm-lista"') < sec.indexOf('id="pm-terminos"'), 'términos después de los datos');
  assert.ok(sec.indexOf('id="pm-terminos"') < sec.indexOf('id="pm-enviar"'));
  assert.ok(/<form id="pm-form"[\s\S]*id="pm-terminos"[\s\S]*<\/form>/.test(sec), 'los términos están dentro del formulario');
  assert.ok(sec.includes('Los cupos son limitados'));
  assert.ok(sec.includes('las entradas a Machu Picchu y el tren'.replace(/^l/, 'L')));
  // seña: 50% de 3.457 = USD 1,728.50
  assert.ok(sec.includes('<b>USD 1,728.50</b>'));
  assert.ok(sec.includes('wa.me/51982360927'));
  // "Cómo reservar": datos -> términos -> seña
  const r = h.slice(h.indexOf('id="reserva"'), h.indexOf('id="confianza"'));
  const pos = ['Nos envías los datos de cada pasajero', 'Aceptas los términos y condiciones', 'Abonas la seña del 50%', 'Confirmamos tu reserva'].map((t) => r.indexOf(t));
  assert.ok(pos.every((p) => p > 0) && [...pos].sort((a, b) => a - b).join() === pos.join(), `orden de pasos ${pos}`);
  assert.ok(!r.includes('Coordinamos el medio de pago</h3>'), 'ya no hay un paso aparte de medio de pago antes de los datos');
});
await test('el script y el JSON de la página compilan y no filtran nada interno', () => {
  const h = pagina();
  const sec = h.slice(h.indexOf('id="pasajeros"'), h.indexOf('</main>'));
  const scripts = [...sec.matchAll(/<script(?: [^>]*)?>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 2);
  const datos = JSON.parse(scripts[0][1]);
  assert.deepEqual([datos.slug, datos.personas, datos.terminosVersion, datos.inicio], ['ulises-b69ed5', 2, '2026-11-11', ulises.viaje.inicio]);
  assert.doesNotThrow(() => new vm.Script(scripts[1][1]), 'el script del formulario tiene un error de sintaxis');
  assert.ok(!/neto|margen/i.test(sec));
});
await test('propuesta vencida: formulario bloqueado y "Quiero reservar" va a WhatsApp', () => {
  const h = pagina(ulises, { hoy: '2026-12-01' });
  assert.ok(h.includes('Esta propuesta venció: escríbenos para actualizarla antes de reservar.'));
  assert.ok(!/href="#pasajeros"[^>]*data-cta="reservar"/.test(h));
  assert.ok(/"vencida":true/.test(h.slice(h.indexOf('id="pm-datos"'))));
});
await test('sin Machu Picchu ni tren no hay formulario y "Cómo reservar" pide la foto de los pasaportes', () => {
  const h = pagina(sinMP());
  assert.ok(!h.includes('id="pasajeros"') && !h.includes('pm-form'));
  assert.ok(h.includes('<h3>Coordinamos el medio de pago</h3>'));
  assert.ok(h.includes('Mándanos la foto de los pasaportes') && !h.includes('Machu Picchu va primero.'));
  assert.ok(/href="https:\/\/wa\.me\/[^"]+"[^>]*data-cta="reservar"/.test(h));
  assert.ok(h.includes('"machuPicchu":false'));
});
await test('vista previa interna: el formulario no envía', () => {
  const h = pagina(ulises, { vista: true });
  assert.ok(/"vista":true/.test(h.slice(h.indexOf('id="pm-datos"'))));
});

// ---------- validación ----------
const ok = () => ({
  tipo: 'mp', slug: 'ulises-b69ed5', acepta_terminos: true, terminos_version: '2026-11-11',
  pasajeros: [
    { procedencia: 'extranjero', pais: 'México', tarifa: 'general', doc_tipo: 'pasaporte', doc_numero: 'g12345678', nombre: 'Ulises', apellido1: 'Peña', apellido2: '', nacimiento: '1990-05-17', sexo: 'M', correo: 'u@example.com' },
    { procedencia: 'peruano', pais: 'Perú', tarifa: 'estudiante', doc_tipo: 'dni', doc_numero: '45678912', nombre: 'María José', apellido1: "O'Brien", apellido2: 'Quispe', nacimiento: '2001-01-02', sexo: 'F', correo: '' },
  ],
});
const V = { terminosVersion: '2026-11-11', hoy: '2026-12-14' };
const err = (cambio) => { const b = ok(); cambio(b); return validarEnvio(b, V).error; };

await test('validación: un envío completo pasa y normaliza', () => {
  const r = validarEnvio(ok(), V);
  assert.ok(!r.error, r.error);
  assert.equal(r.pasajeros.length, 2);
  assert.equal(r.pasajeros[0].doc_numero, 'G12345678');
  assert.equal(r.pasajeros[0].apellido2, null);
  assert.equal(r.pasajeros[1].correo, null);
  assert.equal(r.pasajeros[1].orden, 2);
});
await test('validación: términos, procedencia, país, documento, nombre, fecha, sexo, correo', () => {
  assert.match(err((b) => { b.acepta_terminos = false; }), /términos/);
  assert.match(err((b) => { b.terminos_version = '2020-01-01'; }), /términos cambiaron/);
  assert.match(err((b) => { b.pasajeros = []; }), /Faltan los datos/);
  assert.match(err((b) => { b.pasajeros[0].procedencia = 'marciano'; }), /Visitante 1: elige la procedencia/);
  assert.match(err((b) => { b.pasajeros[1].pais = 'Chile'; }), /Visitante 2: para peruanos/);
  assert.match(err((b) => { b.pasajeros[0].procedencia = 'can'; b.pasajeros[0].pais = 'Chile'; }), /Comunidad Andina/);
  assert.match(err((b) => { b.pasajeros[0].tarifa = 'vip'; }), /tarifa/);
  assert.match(err((b) => { b.pasajeros[1].doc_tipo = 'pasaporte'; }), /tipo de documento/);   // un peruano solo con DNI
  assert.match(err((b) => { b.pasajeros[1].doc_numero = '1234'; }), /DNI tiene 8 números/);
  assert.match(err((b) => { b.pasajeros[0].doc_numero = 'ab'; }), /número de documento/);
  assert.match(err((b) => { b.pasajeros[1].doc_tipo = 'dni'; b.pasajeros[1].doc_numero = '45678912'; b.pasajeros[0].procedencia = 'peruano'; b.pasajeros[0].pais = 'Perú'; b.pasajeros[0].doc_tipo = 'dni'; b.pasajeros[0].doc_numero = '45678912'; }), /ya está en otro visitante/);
  assert.match(err((b) => { b.pasajeros[0].nombre = '<b>x</b>'; }), /nombre/);
  assert.match(err((b) => { b.pasajeros[0].apellido1 = ''; }), /primer apellido/);
  assert.match(err((b) => { b.pasajeros[0].nacimiento = '2099-01-01'; }), /fecha de nacimiento/);
  assert.match(err((b) => { b.pasajeros[0].nacimiento = '17/05/1990'; }), /fecha de nacimiento/);
  assert.match(err((b) => { b.pasajeros[0].sexo = 'X'; }), /sexo/);
  assert.match(err((b) => { b.pasajeros[0].correo = 'sin-arroba'; }), /correo/);
});
await test('avisos de tarifa contra la edad el día del viaje (no bloquean)', () => {
  assert.equal(edadEn('2010-06-01', '2027-03-01'), 16);
  assert.deepEqual(avisosDe({ tarifa: 'general', nacimiento: '2015-01-01' }, '2027-03-01'), ['tiene 12 años el día del viaje: ¿corresponde tarifa de menor?']);
  assert.deepEqual(avisosDe({ tarifa: 'menor', nacimiento: '1990-01-01' }, '2027-03-01'), ['tarifa de menor pero tiene 37 años el día del viaje']);
  assert.deepEqual(avisosDe({ tarifa: 'general', nacimiento: '1990-01-01' }, '2027-03-01'), []);
  // menores de 3 años: ingresan gratis, tienen su propia tarifa
  assert.deepEqual(avisosDe({ tarifa: 'gratis', nacimiento: '2025-06-01' }, '2027-03-01'), []);
  assert.deepEqual(avisosDe({ tarifa: 'gratis', nacimiento: '2020-01-01' }, '2027-03-01'), ['tarifa de menor de 3 años (gratis) pero tiene 7 años el día del viaje']);
  assert.deepEqual(avisosDe({ tarifa: 'menor', nacimiento: '2025-06-01' }, '2027-03-01'), ['tarifa de menor pero tiene 1 años el día del viaje']);
  assert.deepEqual(avisosDe({ tarifa: 'general', nacimiento: '2025-06-01' }, '2027-03-01'), ['tiene 1 años el día del viaje: ingresa gratis, ¿corresponde la tarifa de menor de 3 años?']);
});

// ---------- guardado ----------
const PROP = { slug: 'ulises-b69ed5', estado: 'publicada' };
async function entorno({ clave = true, datos = ulises, estado = 'publicada' } = {}) {
  const db = abrirD1();
  db.cargar(path.join(aqui, 'migracion-054-propuestas.sql'));
  await db.exec(`CREATE TABLE ct_propuestas (slug TEXT, estado TEXT, datos_json TEXT)`);
  await db.exec(`INSERT INTO propuestas (slug, numero, cliente, valid_until) VALUES ('ulises-b69ed5', 'CT-9-v1', 'Ulises', '2027-01-31')`);
  db.sqlite.prepare('INSERT INTO ct_propuestas (slug, estado, datos_json) VALUES (?, ?, ?)').run(PROP.slug, estado, JSON.stringify({ ...datos, validUntil: '2099-01-01', status: 'enviada' }));
  const env = { DB: db };
  if (clave) env.PASAPORTES_KEY = crypto.randomBytes(32).toString('base64');
  return { db, env };
}
// Filas guardadas; 0 también si la tabla todavía no existe (nada se guardó nunca).
const guardados = (db) => { try { return db.sqlite.prepare('SELECT count(*) n FROM propuesta_pasajeros').get().n; } catch { return 0; } };
const enviar = (env, b) => recibirPasajeros({ env, b, waitUntil: null }).then(async (r) => ({ status: r.status, ...(await r.json()) }));

await test('guarda cifrado, deja el aviso en el CRM y se puede leer descifrado', async () => {
  const { db, env } = await entorno();
  const r = await enviar(env, ok());
  assert.deepEqual([r.status, r.ok, r.pasajeros], [200, true, 2]);
  const crudo = db.sqlite.prepare('SELECT doc_numero, nacimiento, nombre FROM propuesta_pasajeros ORDER BY orden').all();
  assert.ok(crudo[0].doc_numero.startsWith('enc1:') && crudo[0].nacimiento.startsWith('enc1:'), 'documento y nacimiento cifrados');
  assert.ok(!JSON.stringify(crudo).includes('G12345678') && !JSON.stringify(crudo).includes('1990-05-17'));
  const { envio, pasajeros } = await listarPasajeros(env, 'ulises-b69ed5');
  assert.equal(envio.terminos_version, '2026-11-11');
  assert.ok(envio.terminos_en);
  assert.deepEqual([pasajeros[0].doc_numero, pasajeros[0].nacimiento, pasajeros[1].doc_numero], ['G12345678', '1990-05-17', '45678912']);
  assert.deepEqual((await resumenPasajeros(env))['ulises-b69ed5'].pasajeros, 2);
  const al = db.sqlite.prepare("SELECT tipo, texto FROM propuesta_alertas").all();
  assert.equal(al.length, 1);
  assert.match(al[0].texto, /Ulises \(N° CT-9-v1\) envió los datos de 2 pasajeros para Machu Picchu y aceptó los términos/);
  assert.equal(db.sqlite.prepare("SELECT count(*) n FROM propuesta_eventos WHERE evento = 'reserva'").get().n, 1);
});
await test('si corrige y vuelve a enviar, quedan los últimos datos (no se duplican)', async () => {
  const { db, env } = await entorno();
  await enviar(env, ok());
  const b = ok(); b.pasajeros = [b.pasajeros[0]]; b.pasajeros[0].nombre = 'Ulises Andrés';
  const r = await enviar(env, b);
  assert.equal(r.status, 200);
  const { envio, pasajeros } = await listarPasajeros(env, 'ulises-b69ed5');
  assert.deepEqual([pasajeros.length, pasajeros[0].nombre, envio.envios, envio.cotizados], [1, 'Ulises Andrés', 2, 2]);
  const al = db.sqlite.prepare("SELECT texto FROM propuesta_alertas ORDER BY id").all();
  assert.match(al[1].texto, /corrigió y volvió a enviar los datos de 1 pasajero para Machu Picchu.*la cotización es para 2/);
});
await test('rechazos: sin clave, términos viejos, propuesta que no existe, vencida, confirmada, sin Machu Picchu, datos mal', async () => {
  let e = await entorno({ clave: false });
  assert.equal((await enviar(e.env, ok())).status, 503);
  assert.equal(guardados(e.db), 0, 'sin clave no se guarda nada');
  e = await entorno();
  const viejo = ok(); viejo.terminos_version = '2020-01-01';
  assert.equal((await enviar(e.env, viejo)).status, 409);
  assert.equal((await enviar(e.env, { ...ok(), slug: 'no-existe-123abc' })).status, 404);
  assert.equal((await enviar(e.env, { ...ok(), slug: '../x' })).status, 400);
  const malo = ok(); malo.pasajeros[0].sexo = '';
  const rm = await enviar(e.env, malo);
  assert.deepEqual([rm.status, /Visitante 1/.test(rm.error)], [400, true]);
  e.db.sqlite.prepare("UPDATE ct_propuestas SET datos_json = json_set(datos_json, '$.validUntil', '2020-01-01')").run();
  const rv = await enviar(e.env, ok());
  assert.deepEqual([rv.status, rv.vencida], [409, true]);
  e.db.sqlite.prepare("UPDATE ct_propuestas SET datos_json = json_set(datos_json, '$.validUntil', '2099-01-01', '$.status', 'confirmada')").run();
  assert.equal((await enviar(e.env, ok())).status, 409);
  const s = await entorno({ datos: sinMP() });
  assert.equal((await enviar(s.env, ok())).status, 409);
  const b = await entorno({ estado: 'borrador' });
  assert.equal((await enviar(b.env, ok())).status, 404);
  assert.equal(guardados(e.db), 0);
});
await test('30 días después del viaje se borran documento y nacimiento; queda el nombre', async () => {
  const { db, env } = await entorno();
  await enviar(env, ok());
  assert.equal(await purgarPasajerosMP(env), 0, 'el viaje es futuro: no se borra nada');
  db.sqlite.prepare("UPDATE propuesta_pasajeros_envio SET viaje_inicio = '2020-01-01', viaje_fin = '2020-01-15'").run();
  assert.ok(await purgarPasajerosMP(env) > 0);
  const { pasajeros } = await listarPasajeros(env, 'ulises-b69ed5');
  assert.deepEqual([pasajeros[0].doc_numero, pasajeros[0].nacimiento, pasajeros[0].nombre], [null, null, 'Ulises']);
});
await test('las tablas se crean solas, y sin ellas el CRM no se rompe', async () => {
  const db = abrirD1();
  const env = { DB: db };
  assert.deepEqual(await listarPasajeros(env, 'x-123abc'), { envio: null, pasajeros: [] });
  assert.deepEqual(await resumenPasajeros(env), {});
  assert.equal(await purgarPasajerosMP(env), 0);
  await asegurarTablas(env);
  assert.deepEqual(await listarPasajeros(env, 'x-123abc'), { envio: null, pasajeros: [] });
});
await test('el esquema de la migración 078 es el mismo que crean las Functions', async () => {
  const db = abrirD1(); db.cargar(path.join(aqui, 'migracion-078-pasajeros-machu-picchu.sql'));
  const cols = (t) => db.sqlite.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name).join();
  const db2 = abrirD1(); await asegurarTablas({ DB: db2 });
  for (const t of ['propuesta_pasajeros', 'propuesta_pasajeros_envio']) assert.equal(cols(t), db2.sqlite.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name).join());
});

console.log(`${n} pruebas OK`);
