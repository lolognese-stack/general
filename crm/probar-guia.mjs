// Guía del setter: el orden de la fila y "No puedo ahora" (migración 109). Uso: node crm/probar-guia.mjs (sin red)
import assert from 'node:assert/strict';
import { baseCompleta, TOKENS } from './banco/base.mjs';
import { onRequestGet as ver, onRequestPost as accion } from '../functions/api/waweb/guia.js';
import { filaGuia, seguimientosGuia, saltar, proximas8, RE_RESERVA } from '../functions/_lib/guia.js';

let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e); process.exit(1); } };
const { DB, env } = baseCompleta();
const sql = (q, ...a) => DB.sqlite.prepare(q).run(...a);
const ya = Date.now(), seg = Math.floor(ya / 1000), H = 3600;
const iso = (ms) => new Date(ms).toISOString();
let nro = 51911000000;
const lead = (nombre, num, extra = {}) => Number(sql(`INSERT INTO leads (nombre, whatsapp, fuente, etapa, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?)`,
  nombre, '+' + num, extra.fuente || 'WhatsApp', extra.etapa || 'conversando', extra.en || iso(ya), iso(ya)).lastInsertRowid);
let idm = 0;
const msj = (jid, texto, haceH, deMi = 0, por = null) => sql(`INSERT INTO waweb_mensajes (jid, id, de_mi, ts, tipo, texto, enviado_por, actualizado_en) VALUES (?, ?, ?, ?, 'texto', ?, ?, 1)`, jid, 'm' + ++idm, deMi, seg - haceH * H, texto, por);
// Un chat que espera hace `h` horas con ese texto (h = null: no espera a nadie).
function chat(nombre, texto, h, o = {}) {
  const num = String(++nro), jid = num + '@s.whatsapp.net', l = o.sinLead ? 0 : lead(nombre, num);
  sql(`INSERT INTO waweb_chats (jid, nombre, numero, es_grupo, archivado, ultimo_ts, ultimo_de_mi, lead_id, espera_desde, necesita, asignado_a, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    jid, nombre, num, o.grupo ? 1 : 0, o.archivado ? 1 : 0, seg - (h ?? 50) * H, h == null ? 1 : 0, l, h == null ? null : seg - h * H, h == null ? null : o.necesita || 'humano', o.a || null);
  if (texto) msj(jid, texto, h ?? 50);
  return { jid, num, lead: l };
}
const pedido = (leadId, nombre, estado, haceDias = 0, propuesta = null) => Number(sql(`INSERT INTO ct_pedidos (lead_id, nombre, estado, creado_en, propuesta_en) VALUES (?, ?, ?, ?, ?)`,
  leadId, nombre, estado, iso(ya - haceDias * 864e5).slice(0, 19).replace('T', ' '), propuesta).lastInsertRowid);
const propuesta = (ped, leadId, slug, o = {}) => {
  const cot = Number(sql(`INSERT INTO ct_cotizaciones (pedido_id, version, estado, config_json) VALUES (?, 1, 'aprobada', '{}')`, ped).lastInsertRowid);
  return Number(sql(`INSERT INTO ct_propuestas (pedido_id, cotizacion_id, lead_id, slug, estado, borrador_json, ia_pendiente, ia_enviada_en) VALUES (?, ?, ?, ?, 'publicada', '{}', ?, ?)`, ped, cot, leadId, slug, o.ia ? 1 : 0, o.ia || null).lastInsertRowid);
};
const falta = (jid, texto, vence = null) => Number(sql(`INSERT INTO waweb_pendientes (jid, texto, vence, creado_en) VALUES (?, ?, ?, ?)`, jid, texto, vence, ya).lastInsertRowid);
const req = (body, token = TOKENS.cliente, parte = '') => new Request('http://crm.test/api/waweb/guia' + parte, { method: body ? 'POST' : 'GET', headers: { 'x-crm-token': token, 'x-crm-usuario': 'Luis' }, body: body ? JSON.stringify(body) : undefined });
const post = async (body, token) => { const r = await accion({ request: req(body, token), env }); return { status: r.status, ...(await r.json()) }; };
const get = async (parte, token) => { const r = await ver({ request: req(null, token, parte), env }); return { status: r.status, ...(await r.json()) }; };
const fila = async () => (await filaGuia(env)).items;
const nombres = async () => (await fila()).map((i) => `${i.paso} ${i.nombre}`);

await test('sin nada: fila vacía', async () => assert.deepEqual((await filaGuia(env)).cuenta, [0, 0, 0, 0, 0, 0]));

const nuevo = chat('Nuevo rojo', 'Hola, precio para 2 personas?', 2);
const viejo = chat('Viejo rojo', 'Info del tour', 9, { necesita: 'info' });
const reserva = chat('Quiere reservar', 'Perfecto, quiero reservar', 1);
const pago = chat('Ya pagó', 'A qué hora me buscan?', 1);
sql(`INSERT INTO ventas (id, lead_id, origen, producto_slug, producto_nombre, fecha_inicio, total_centavos, sena_centavos, nombre, email, creado_en, actualizado_en) VALUES ('v1', ?, 'manual', 'cusco', 'Cusco', '2027-03-14', 1000, 500, 'x', 'x@x.test', '2026-12-01', '2026-12-01')`, pago.lead);
const cotizar = chat('Falta cotizar', 'ok', null);
const idFalta = falta(cotizar.jid, 'hotel en Lima');
lead('Formulario', '51922000001', { fuente: 'Formulario viaje', etapa: 'lead_nuevo' });
chat('Derivado', 'quiero pagar', 5, { a: 'alvaro' });
chat('Grupo', 'precio?', 5, { grupo: true });
chat('Archivado', 'precio?', 5, { archivado: true });

await test('el orden de la mañana', async () => assert.deepEqual(await nombres(),
  ['1 Ya pagó', '2 Quiere reservar', '3 Viejo rojo', '3 Nuevo rojo', '4 Falta cotizar', '5 Formulario']));

await test('un compañero del equipo no es un cliente', async () => {
  sql(`INSERT INTO waweb_chats (jid, nombre, numero, es_grupo, ultimo_ts, espera_desde, necesita, actualizado_en) VALUES ('51930299443@s.whatsapp.net', 'Álvaro', '51930299443', 0, 1, ?, 'humano', 1)`, seg - H);
  assert.equal((await fila()).length, 6);
});

await test('qué es querer reservar', () => {
  for (const t of ['Quiero reservar', 'cómo reservo?', 'Cómo te pago?', 'me pasas el link de pago', 'ya transferí', 'Queremos dejar la seña', 'ready to book', 'quisiéramos reservar para marzo', 'cómo hacemos para reservar']) assert.ok(RE_RESERVA.test(t), t);
  for (const t of ['Precio para 2 personas?', 'Me mandas la propuesta?', 'Cuánto cuesta el tour?', 'Qué incluye el paquete?', 'Aceptan pagos con tarjeta?', 'te enseña el guía?']) assert.ok(!RE_RESERVA.test(t), t);
});

await test('un cliente aparece una sola vez, en su paso más urgente', async () => {
  const id = falta(viejo.jid, 'vuelo');
  assert.equal((await fila()).filter((i) => i.nombre === 'Viejo rojo').length, 1);
  sql(`UPDATE waweb_chats SET espera_desde = NULL, necesita = NULL WHERE jid = ?`, viejo.jid);   // le contestaron
  assert.deepEqual((await fila()).filter((i) => i.nombre === 'Viejo rojo').map((i) => [i.paso, i.falta]), [[4, 'vuelo']]);
  sql(`UPDATE waweb_pendientes SET estado = 'hecho' WHERE id = ?`, id);
  assert.equal((await fila()).some((i) => i.nombre === 'Viejo rojo'), false);
});

await test('tocó Reservar en la propuesta: paso 2 hasta que le escribe una persona', async () => {
  const c = chat('Clic', null, null); const p = pedido(c.lead, 'Clic', 'enviada', 5, iso(ya - 5 * 864e5)); propuesta(p, c.lead, 'clic-abc123');
  sql(`INSERT INTO propuesta_eventos (slug, evento, detalle, creado_en) VALUES ('clic-abc123', 'cta', 'reservar', ?)`, iso(ya - 3600e3).slice(0, 19).replace('T', ' '));
  const i = (await fila()).find((x) => x.nombre === 'Clic'); assert.equal(i.paso, 2); assert.equal(i.clic, true);
  msj(c.jid, 'Gracias por tu interés', 0.5, 1, 'IA');
  assert.ok((await nombres()).includes('2 Clic'), 'la IA no cuenta como persona');
  msj(c.jid, 'Hola! Te paso los datos', 0.2, 1, 'Luis');
  assert.ok(!(await nombres()).includes('2 Clic'));
});

await test('pedidos: sin terminar, y publicado pero sin mandar', async () => {
  const a = chat('Pedido a medias', null, null); pedido(a.lead, 'Pedido a medias', 'borrador_listo', 2);
  const v = chat('Pedido viejísimo', null, null); pedido(v.lead, 'Pedido viejísimo', 'nuevo', 40);
  const s = chat('Publicado', null, null); const p = pedido(s.lead, 'Publicado', 'enviada', 1, iso(ya - 3600e3)); propuesta(p, s.lead, 'publicado-abc123');
  let f = await nombres();
  assert.ok(f.includes('4 Pedido a medias') && f.includes('4 Publicado') && !f.includes('4 Pedido viejísimo'), f.join());
  msj(s.jid, 'Mirá: https://luna-llena-propuestas.vercel.app/publicado-abc123', 0, 1, 'Luis');
  assert.ok(!(await nombres()).includes('4 Publicado'));
  pedido(a.lead, 'Pedido a medias', 'enviada', 0, iso(ya - 10 * 864e5));   // el último pedido manda
  assert.ok(!(await nombres()).includes('4 Pedido a medias'));
});

await test('las propuestas que la IA mandó sola van primeras en el paso 3', async () => {
  const c = chat('De la IA', null, null); const p = pedido(c.lead, 'De la IA', 'enviada', 0, iso(ya - 10 * 864e5)); const id = propuesta(p, c.lead, 'ia-abc123', { ia: iso(ya - 8 * 3600e3) });
  assert.deepEqual((await nombres()).filter((x) => x[0] === '3'), ['3 De la IA', '3 Nuevo rojo']);
  sql(`UPDATE ct_propuestas SET ia_pendiente = 0 WHERE id = ?`, id);
  assert.deepEqual((await nombres()).filter((x) => x[0] === '3'), ['3 Nuevo rojo']);
});

await test('No puedo ahora: un rojo no se esconde esperando al cliente', async () => {
  const r = await post({ accion: 'saltar', clave: 'chat:' + nuevo.jid, motivo: 'cliente' });
  assert.equal(r.status, 409); assert.ok((await nombres()).includes('3 Nuevo rojo'));
});

await test('No puedo ahora: falta una tarifa, vuelve en 3 h y queda en "Falta cotizar"', async () => {
  assert.equal((await post({ accion: 'saltar', clave: 'chat:' + nuevo.jid, motivo: 'tarifa' })).status, 400);
  const r = await post({ accion: 'saltar', clave: 'chat:' + nuevo.jid, motivo: 'tarifa', nota: 'hotel en Paracas', nombre: 'Nuevo rojo' });
  assert.equal(r.status, 200); assert.ok(Math.abs(r.vuelve_en - Date.now() - 3 * 3600e3) < 5000);
  const g = await filaGuia(env);
  assert.ok(!g.items.some((i) => i.nombre === 'Nuevo rojo')); assert.equal(g.luego[0].nota, 'hotel en Paracas');
  assert.equal(DB.sqlite.prepare(`SELECT count(*) AS n FROM waweb_pendientes WHERE jid = ? AND texto = 'hotel en Paracas' AND vence = ?`).get(nuevo.jid, r.vuelve_en).n, 1);
  assert.ok((await filaGuia(env, { ahora: Date.now() + 3 * 3600e3 + 1000 })).items.some((i) => i.nombre === 'Nuevo rojo'));
  await post({ accion: 'saltar', clave: 'chat:' + nuevo.jid, motivo: 'tarifa', nota: 'hotel en Paracas' });
  assert.equal(DB.sqlite.prepare(`SELECT count(*) AS n FROM waweb_pendientes WHERE texto = 'hotel en Paracas'`).get().n, 1, 'no se duplica');
});

await test('si el cliente vuelve a escribir, aparece antes', async () => {
  msj(nuevo.jid, 'Y? alguna novedad?', -0.01);
  assert.ok((await nombres()).includes('3 Nuevo rojo'));
});

await test('No puedo ahora: espero que conteste el cliente, vuelve mañana a las 8', async () => {
  const r = await post({ accion: 'saltar', clave: 'pend:' + idFalta, motivo: 'cliente' });
  assert.equal(r.vuelve_en, proximas8(Date.now())); assert.ok(!(await nombres()).includes('4 Falta cotizar'));
});

await test('las 8 de Lima, y el domingo pasa al lunes', () => {
  assert.equal(iso(proximas8(Date.parse('2026-12-28T12:00:00Z'))), '2026-12-28T13:00:00.000Z');   // lunes 7:00
  assert.equal(iso(proximas8(Date.parse('2026-12-28T13:00:00Z'))), '2026-12-29T13:00:00.000Z');   // lunes 8:00 en punto
  assert.equal(iso(proximas8(Date.parse('2026-12-26T20:00:00Z'))), '2026-12-28T13:00:00.000Z');   // sábado a la tarde
  assert.equal(iso(proximas8(Date.parse('2026-12-29T02:00:00Z'))), '2026-12-29T13:00:00.000Z');   // lunes 21:00 en Lima
});

await test('No puedo ahora: pedir el OK, contestarlo y que vuelva con la respuesta', async () => {
  const clave = 'chat:' + reserva.jid;
  assert.equal((await post({ accion: 'saltar', clave, motivo: 'ok', nota: 'descuento del 10 %', nombre: 'Quiere reservar' })).status, 200);
  assert.ok(!(await nombres()).includes('2 Quiere reservar'));
  assert.equal((await get('?parte=ok')).status, 403, 'el setter no se aprueba solo');
  assert.equal((await post({ accion: 'responder', clave, valor: 'si' })).status, 403);
  const p = (await get('?parte=ok', TOKENS.cotizador)).pedidos; assert.equal(p.length, 1); assert.equal(p[0].nota, 'descuento del 10 %'); assert.equal(p[0].por, 'Luis');
  assert.equal((await post({ accion: 'responder', clave, valor: 'no' }, TOKENS.admin)).status, 200);
  assert.equal((await post({ accion: 'responder', clave, valor: 'si' }, TOKENS.cotizador)).status, 409, 'ya contestado');
  const i = (await fila()).find((x) => x.nombre === 'Quiere reservar'); assert.equal(i.respuesta.valor, 'no');
});

await test('por contactar sin WhatsApp: sale de la fila', async () => {
  const c = (await fila()).find((i) => i.paso === 5).clave;
  assert.equal((await post({ accion: 'saltar', clave: 'chat:' + pago.jid, motivo: 'sin_whatsapp' })).status, 400);
  await post({ accion: 'saltar', clave: c, motivo: 'sin_whatsapp' });
  assert.ok(!(await fila()).some((i) => i.paso === 5));
});

await test('permisos y paso 6', async () => {
  assert.equal((await get('', 'nada')).status, 401);
  assert.equal((await get('', TOKENS.cotizador)).status, 403, 'Álvaro no ve la fila del setter');
  assert.deepEqual((await get('?parte=seguimientos')).items, []);
});

await test('pedir la aprobación esconde el pedido hasta que la contesten, sin sumarla a los OK sueltos', async () => {
  const c = chat('Espera OK', null, null), p = pedido(c.lead, 'Espera OK', 'en_revision'); falta(c.jid, 'cena');
  await saltar(env, { clave: 'ped:' + p, motivo: 'ok', nota: 'son 7 personas', nombre: 'Espera OK', por: 'Luis' });
  assert.ok(!(await nombres()).includes('4 Espera OK'));
  assert.ok(!(await get('?parte=ok', TOKENS.admin)).pedidos.some((x) => x.clave === 'ped:' + p));
  sql(`UPDATE ct_pedidos SET estado = 'aprobada' WHERE id = ?`, p);
  assert.ok((await nombres()).includes('4 Espera OK'));
});

const D = 24, callado = async () => (await seguimientosGuia(env)).items.filter((i) => i.tipo === 'callado');
const nuestro = (nombre, horas) => { const c = chat(nombre, 'Hola, info?', null); sql(`UPDATE waweb_mensajes SET ts = ? WHERE jid = ?`, seg - (Math.max(...horas) + 1) * H, c.jid);
  for (const h of horas) msj(c.jid, 'Qué fechas tienes?', h, 1, 'Luis'); sql(`UPDATE waweb_chats SET ultimo_ts = ? WHERE jid = ?`, seg - Math.min(...horas) * H, c.jid); return c; };
await test('dejó de contestar sin cotización: días 1 y 4, y después Curiosos', async () => {
  nuestro('Hoy', [0]); nuestro('Uno', [D]); nuestro('Dos', [3 * D, 2 * D]); nuestro('Cuatro', [4 * D, 3 * D]); const f = nuestro('Fin', [8 * D, 7 * D, 3 * D]); nuestro('Viejo', [20 * D]);
  const l = await callado(), de = (n) => (l.find((i) => i.nombre === n) || {}).dia;
  assert.deepEqual(['Hoy', 'Uno', 'Dos', 'Cuatro', 'Fin', 'Viejo'].map(de), [undefined, 1, undefined, 4, 'curioso', undefined]);
  assert.match(l.find((i) => i.nombre === 'Uno').texto, /^Hola Uno! .*\?/);
  assert.equal((await post({ accion: 'curiosos', clave: 'sil:' + f.jid })).ok, true);
  assert.equal(DB.sqlite.prepare('SELECT etapa FROM leads WHERE id = ?').get(f.lead).etapa, 'curioso');
  assert.ok(!(await callado()).some((i) => i.nombre === 'Fin'));
});

await test('seguimiento de una propuesta mandada por el QR: el toque del día, con quien lo manda, y se frena si contesta', async () => {
  const c = chat('Sofía Paz', null, null), p = pedido(c.lead, 'Sofía Paz', 'enviada', 16, iso(ya - 16 * 864e5)); propuesta(p, c.lead, 'sofia-abc123');
  const dia = (d) => new Date(ya - 5 * 3600e3 - d * 864e5).toISOString().slice(0, 10);
  sql(`INSERT INTO propuestas (slug, numero, cliente) VALUES ('sofia-abc123', 'LL-9', 'Sofía')`);
  sql(`INSERT INTO propuesta_seguimientos (slug, lead_id, dia0, estado, creado_en) VALUES ('sofia-abc123', ?, ?, 'activa', ?)`, c.lead, dia(16), iso(ya - 16 * 864e5));
  for (const [d, f] of [[2, 14], [5, 11], [8, 8], [12, 4]]) sql(`INSERT INTO propuesta_toques (slug, dia, accion, por, fecha, creado_en) VALUES ('sofia-abc123', ?, 'manual', 'Luis', ?, ?)`, d, dia(f), iso(ya - f * 864e5));
  const suyo = async () => (await seguimientosGuia(env, { por: 'Luis Rojas' })).items.find((i) => i.slug === 'sofia-abc123');
  const i = await suyo();
  assert.equal(i.dia, 15); assert.equal(i.medio, 'video'); assert.equal(i.jid, c.jid); assert.match(i.texto, /Soy Luis, de Luna Llena/); assert.ok(!/Álvaro/.test(i.texto));
  msj(c.jid, 'Gracias!', 1); assert.ok(await suyo(), 'un gracias no la frena');
  msj(c.jid, 'Podemos sumar un día en Lima?', 1); assert.equal(await suyo(), undefined);
  assert.equal(DB.sqlite.prepare(`SELECT estado FROM propuesta_seguimientos WHERE slug = 'sofia-abc123'`).get().estado, 'respondio');
});

await test('con 40 propuestas activas no pasa de las 50 consultas por llamada (plan gratis de D1)', async () => {
  for (let k = 0; k < 40; k++) {
    const c = chat('Tope ' + k, null, null), slug = 'tope-' + k, f = Math.floor(ya / 1000) - 6 * 86400;
    sql(`INSERT INTO propuesta_seguimientos (slug, lead_id, dia0, estado, creado_en) VALUES (?, ?, ?, 'activa', ?)`, slug, c.lead, iso(f * 1000).slice(0, 10), iso(f * 1000));
    sql(`INSERT INTO propuesta_toques (slug, dia, accion, por, fecha, creado_en) VALUES (?, 2, 'manual', 'Luis', ?, ?)`, slug, iso(ya - 4 * 864e5).slice(0, 10), iso(ya - 4 * 864e5));
    if (k % 2) msj(c.jid, 'Podemos cambiar el hotel?', 1);
  }
  let consultas = 0;
  const contar = (st) => ({ st, bind: (...a) => contar(st.bind(...a)), first: (...a) => { consultas++; return st.first(...a); }, all: () => { consultas++; return st.all(); }, run: () => { consultas++; return st.run(); } });
  const DB2 = { prepare: (q) => contar(DB.prepare(q)), batch: (l) => { consultas++; return DB.batch(l.map((x) => x.st)); } };
  const real = globalThis.fetch; let paginas = 0;
  globalThis.fetch = async () => { paginas++; await new Promise((r) => setTimeout(r, paginas * 3)); return new Response('', { status: 404 }); };
  try {
    const r = await seguimientosGuia({ ...env, DB: DB2 }, { por: 'Luis' });
    assert.equal(r.items.filter((i) => /^tope-/.test(i.slug)).length, 20, 'las 20 que contestaron salen y las otras 20 quedan');
  } finally { globalThis.fetch = real; }
  assert.ok(consultas <= 45, `hizo ${consultas} consultas`); assert.ok(paginas <= 5, `bajó ${paginas} páginas`);
  console.log(`  40 activas: ${consultas} consultas, ${paginas} páginas`);
});

await test('sin la migración 109 la fila anda igual', async () => {
  sql('DROP TABLE guia_saltos');
  assert.ok((await fila()).length > 0);
  assert.equal((await post({ accion: 'saltar', clave: 'pend:1', motivo: 'cliente' })).status, 503);
});
console.log(`ok: ${n} pruebas`);
