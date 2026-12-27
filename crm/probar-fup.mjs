// Pruebas del primer seguimiento automático (functions/_lib/fup-propuesta.js), sobre la base entera en memoria.
// Uso: node crm/probar-fup.mjs
import assert from 'node:assert/strict';
import { baseCompleta } from './banco/base.mjs';
import { ingerir } from '../functions/_lib/waweb.js';
import { listaHoy } from '../functions/api/seguimientos.js';
import { correrFup, cancelarFup, venceDe, esAcuse, primerNombre, slugsDe, mensajesFup, VARIANTES, SIN_ABRIR } from '../functions/_lib/fup-propuesta.js';

let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e); process.exit(1); } };
const LINK = 'https://luna-llena-propuestas.vercel.app/ana-abc123/';
const ENVIO = Date.parse('2026-12-15T16:00:00Z');                 // 11:00 de Lima
const en = (h) => new Date(ENVIO + h * 3600e3);
let mid = 0;
function banco({ whatsapp = '+51 999 888 777', nombre = 'ana pérez', desde = '2026-12-15T00:00:00Z' } = {}) {
  const { DB, env } = baseCompleta();
  const s = DB.sqlite;
  s.exec(`UPDATE setter_config SET valor = '${desde}' WHERE clave = 'fup1_desde'`);
  const lead = Number(s.prepare(`INSERT INTO leads (nombre, whatsapp, creado_en, actualizado_en) VALUES (?, ?, '', '')`).run(nombre, whatsapp).lastInsertRowid);
  const conv = Number(s.prepare(`INSERT INTO wa_conversaciones (wa_id, lead_id, creado_en, actualizado_en) VALUES ('51999888777', ?, '2026-12-01T00:00:00Z', '')`).run(lead).lastInsertRowid);
  s.prepare(`INSERT INTO propuestas (slug, numero, cliente) VALUES ('ana-abc123', 'LL-1', 'Ana')`).run();
  s.prepare(`INSERT INTO propuesta_seguimientos (slug, conversacion_id, lead_id, dia0) VALUES ('ana-abc123', ?, ?, '2026-12-15')`).run(conv, lead);
  const jid = '51999888777@s.whatsapp.net';
  const msj = (h, de_mi, texto, extra = {}) => ingerir(env, { mensajes: [{ jid, id: 'm' + ++mid, de_mi, ts: Math.floor(en(h).getTime() / 1000), tipo: 'texto', texto, nuevo: true, ...extra }] });
  const salidas = [];
  const correr = (h, o = {}) => correrFup(env, { ahora: en(h), pausa: async () => {}, puente: async () => ({ conectado: true }), enviar: async (_e, m) => { salidas.push(m); }, ...o });
  const fila = () => s.prepare(`SELECT * FROM propuesta_fup WHERE slug = 'ana-abc123'`).get();
  const abrir = () => s.prepare(`INSERT INTO propuesta_eventos (slug, evento) VALUES ('ana-abc123', 'apertura')`).run();
  return { env, s, jid, msj, correr, salidas, fila, abrir, conv };
}

await test('la hora: 23 h después, y si cae entre las 21 y las 8 de Perú espera a las 8', () => {
  const v = (lima) => venceDe(Date.parse(lima + ':00-05:00'));
  assert.equal(v('2026-12-15T11:00'), '2026-12-16T15:00:00.000Z');            // 10:00 de Lima
  assert.equal(v('2026-12-15T09:00'), '2026-12-16T13:00:00.000Z');            // 8:00 justo
  assert.equal(v('2026-12-15T08:30'), '2026-12-16T13:00:00.000Z');            // serían 7:30 → 8:00
  assert.equal(v('2026-12-15T21:59'), '2026-12-17T01:59:00.000Z');            // 20:59
  assert.equal(v('2026-12-15T22:30'), '2026-12-17T13:00:00.000Z');            // serían 21:30 → 8:00 del día siguiente
  assert.equal(v('2026-12-16T00:30'), '2026-12-17T13:00:00.000Z');            // serían 23:30
});
await test('nombre, link y textos', () => {
  assert.equal(primerNombre('masiel moran'), 'Masiel'); assert.equal(primerNombre('Carlota 🪼'), 'Carlota'); assert.equal(primerNombre('JOSÉ LUIS'), 'José');
  assert.equal(primerNombre('+51 983 028 263'), null); assert.equal(primerNombre(null), null);
  assert.deepEqual(slugsDe(`Hola! ${LINK} y https://lunallenatravel.vercel.app/cotizar/paquetes/`), ['ana-abc123']);
  assert.equal(VARIANTES.length, 5);
  for (const v of [...VARIANTES, SIN_ABRIR]) for (const nom of ['Ana', null]) {
    const m = mensajesFup(v, nom), t = m.join(' ');
    assert.equal(m.length, 3); assert.ok(!/[{}¿¡]|null|undefined/.test(t), t); assert.equal(/Ana/.test(m[0]), !!nom);
    assert.equal(m[1].split('?').length, 3, 'dos preguntas en el segundo'); assert.ok(!m[2].includes('?'));
  }
  assert.deepEqual(mensajesFup(VARIANTES[0], 'Ana'), ['Hola Ana!', 'Qué te pareció tu propuesta? Qué parte te generó dudas?', 'Cuéntame, así ajustamos tu viaje juntos!']);
  assert.equal(mensajesFup(VARIANTES[4], null)[0], 'Hola, cómo estás?');
});
await test('"gracias, lo veo" es un acuse; una pregunta o un cambio no (mensajes reales)', () => {
  for (const t of ['Gracias', 'Gracias! Se lo pasaré a mi compañero y les digo algo ☺️', 'Gracias, mañana lo Voy a veer', 'ok', '👍', 'Perfecto, lo reviso y te aviso']) assert.equal(esAcuse(t), true, t);
  for (const t of ['hola! pero es lo mismo que antes no?', 'Gracias, pero quiero cambiar el hotel', 'Ya tenemos separados los Airbnb', 'y seríamos 2 personas', '¿Cuánto sale sin hotel?']) assert.equal(esAcuse(t), false, t);
});
await test('pegar el link programa; a las 23 h sale una sola vez y cierra el día 2', async () => {
  const b = banco(); b.abrir();
  await b.msj(0, 1, LINK); await b.msj(0.05, 1, 'Cualquier duda me escribes'); await b.msj(0.2, 0, 'Gracias, mañana lo voy a ver');
  assert.equal(b.fila().estado, 'pendiente');
  await b.correr(22.9); assert.equal(b.salidas.length, 0);
  await Promise.all([b.correr(23), b.correr(23)]); await b.correr(23.1);
  assert.deepEqual(b.salidas.map((x) => x.texto), mensajesFup(VARIANTES[0], 'Ana'), 'tres mensajes, una sola vez');
  assert.ok(b.salidas.every((x) => x.jid === b.jid && x.por === 'Setter IA')); assert.equal(b.fila().partes, 3);
  assert.equal(b.fila().estado, 'enviado');
  const t = b.s.prepare(`SELECT * FROM propuesta_toques WHERE slug = 'ana-abc123'`).all(); assert.equal(t.length, 1); assert.equal(t[0].dia, 2); assert.equal(t[0].accion, 'enviado');
  await b.msj(30, 1, LINK); await b.correr(60); assert.equal(b.salidas.length, 3, 'mandar el link otra vez no repite el seguimiento');
});
await test('las variantes van rotando', async () => {
  const b = banco(); const vistos = [];
  for (let i = 0; i < 6; i++) {
    const slug = `cliente-${i}aaaaa`;
    b.s.prepare(`INSERT INTO propuestas (slug, cliente) VALUES (?, 'Luis')`).run(slug); b.s.prepare(`INSERT INTO propuesta_eventos (slug, evento) VALUES (?, 'apertura')`).run(slug);
    await ingerir(b.env, { mensajes: [{ jid: `5197777000${i}@s.whatsapp.net`, id: 'v' + i, de_mi: 1, ts: ENVIO / 1000 + i * 60, tipo: 'texto', texto: `https://luna-llena-propuestas.vercel.app/${slug}/`, nuevo: true }] });
    await b.correr(23 + (i + 1) / 60);
    vistos.push(b.s.prepare(`SELECT variante FROM propuesta_fup WHERE slug = ?`).get(slug).variante);
  }
  assert.deepEqual(vistos, [1, 2, 3, 4, 5, 1]);
});
await test('si no abrió la propuesta, pregunta si la pudo ver', async () => {
  const b = banco(); await b.msj(0, 1, LINK); await b.correr(23);
  assert.match(b.salidas[1].texto, /^Pudiste ver la propuesta/); assert.equal(b.fila().variante, 0);
});
await test('reenviar el link (versión corregida) vuelve a contar desde ahí', async () => {
  const b = banco(); await b.msj(0, 1, LINK); await b.msj(1, 0, 'es sin hotel'); await b.msj(4, 1, LINK); await b.msj(4.1, 0, 'Gracias!');
  await b.correr(23); assert.equal(b.salidas.length, 0); await b.correr(27); assert.equal(b.salidas.length, 3);
});
const noSale = async (nombre, motivo, preparar) => test(nombre, async () => {
  const b = banco(); await b.msj(0, 1, LINK); await preparar(b); await b.correr(23.5);
  assert.equal(b.salidas.length, 0); assert.equal(b.fila().estado, 'cancelado'); assert.match(b.fila().motivo, motivo);
});
await noSale('no sale: el cliente escribió más tarde', /cliente ya escribió/, (b) => b.msj(6, 0, 'Nos encantó'));
await noSale('no sale: el equipo siguió la charla', /equipo siguió/, (b) => b.msj(5, 1, 'Te paso otro dato'));
await noSale('no sale: preguntó algo y nadie le contestó', /sin contestar/, (b) => b.msj(0.3, 0, '¿Incluye el tren?'));
await noSale('no sale: seguimiento pausado', /pausada/, (b) => b.s.exec(`UPDATE propuesta_seguimientos SET estado = 'pausada'`));
await noSale('no sale: ya reservó', /ya reservó/, (b) => b.s.exec(`INSERT INTO ventas (id, origen, producto_slug, producto_nombre, fecha_inicio, total_centavos, sena_centavos, nombre, email, propuesta_slug, creado_en, actualizado_en) VALUES ('v1', 'manual', 'x', 'x', '2027-01-01', 1, 1, 'Ana', 'a@x.test', 'ana-abc123', '', '')`));
await test('el link mandado a otra persona (Álvaro, un compañero) o antes de prenderlo no programa nada', async () => {
  const b = banco();
  await ingerir(b.env, { mensajes: [{ jid: '51930299443@s.whatsapp.net', id: 'z1', de_mi: 1, ts: ENVIO / 1000, tipo: 'texto', texto: LINK }] }); assert.equal(b.fila(), undefined);
  await ingerir(b.env, { mensajes: [{ jid: '123-456@g.us', id: 'z2', de_mi: 1, ts: ENVIO / 1000, tipo: 'texto', texto: LINK }] }); assert.equal(b.fila(), undefined);
  await b.msj(0.1, 0, LINK); assert.equal(b.fila(), undefined, 'lo manda el cliente');
  const v = banco({ desde: '2026-12-16T00:00:00Z' }); await v.msj(0, 1, LINK); assert.equal(v.fila(), undefined);
});
await test('chat sin número a la vista (@lid): igual se programa', async () => {
  const b = banco({ whatsapp: null });
  await ingerir(b.env, { mensajes: [{ jid: '27049771171915@lid', id: 'l1', de_mi: 1, ts: ENVIO / 1000, tipo: 'texto', texto: LINK }] });
  assert.equal(b.fila().jid, '27049771171915@lid');
});
await test('PC apagada: espera y sale cuando vuelve; pasado un día queda para hacerlo a mano', async () => {
  const b = banco(); await b.msj(0, 1, LINK);
  const off = { puente: async () => ({ conectado: false }) };
  await b.correr(23, off); assert.equal(b.fila().estado, 'pendiente'); await b.correr(23.1); assert.equal(b.salidas.length, 0, 'reintenta a los 10 minutos');
  await b.correr(23.2); assert.equal(b.salidas.length, 3);
  const c = banco(); await c.msj(0, 1, LINK); await c.correr(23, off); await c.correr(48); assert.equal(c.fila().estado, 'vencido'); assert.equal(c.salidas.length, 0);
  assert.equal(c.s.prepare('SELECT count(*) n FROM propuesta_toques').get().n, 0);
});
await test('si el puente se corta a mitad, no se repite', async () => {
  const b = banco(); await b.msj(0, 1, LINK); let veces = 0;
  const corta = { enviar: async () => { veces++; throw Object.assign(new Error('no responde'), { status: 503, sin_respuesta: true }); } };
  await b.correr(23, corta); await b.correr(24, corta); assert.equal(veces, 1); assert.equal(b.fila().estado, 'dudoso');
});
await test('el WhatsApp se cae después del saludo: sigue por el que falta, sin repetir; si el cliente contestó, corta', async () => {
  for (const contesta of [false, true]) {
    const b = banco(); b.abrir(); await b.msj(0, 1, LINK); const ok = [];
    const cae = async (_e, m) => { if (ok.length === 1) throw Object.assign(new Error('desvinculado'), { status: 503 }); ok.push(m.texto); await b.msj(23, 1, m.texto); };
    await b.correr(23, { enviar: cae }); assert.equal(b.fila().estado, 'pendiente'); assert.equal(b.fila().partes, 1);
    if (contesta) await b.msj(23.1, 0, 'Hola!');
    await b.correr(23.5); assert.equal(b.salidas.length, contesta ? 0 : 2); assert.equal(b.fila().estado, contesta ? 'cancelado' : 'enviado');
    if (!contesta) assert.deepEqual([...ok, ...b.salidas.map((x) => x.texto)], mensajesFup(VARIANTES[0], 'Ana'));
  }
});
await test('de noche no sale, y se puede apagar o frenar', async () => {
  const b = banco(); await b.msj(0, 1, LINK);
  assert.ok((await b.correr(34)).fuera_de_horario);                                // 21:00 de Lima
  b.s.exec(`UPDATE setter_config SET valor = '0' WHERE clave = 'fup1_activo'`); await b.correr(23); assert.equal(b.salidas.length, 0);
  b.s.exec(`UPDATE setter_config SET valor = '1' WHERE clave = 'fup1_activo'`);
  assert.equal(await cancelarFup(b.env, { jid: b.jid }, 'Lorenzo'), 1); await b.correr(23.5); assert.equal(b.salidas.length, 0); assert.match(b.fila().motivo, /Lorenzo/);
});
await test('mientras está programado, no aparece en "Seguimientos hoy" y el setter de 20 h saltea el chat', async () => {
  const b = banco(); await b.msj(0, 1, LINK);
  const datos = globalThis.fetch; globalThis.fetch = async () => new Response('', { status: 404 });
  assert.equal((await listaHoy(b.env, '2026-12-17')).total, 0);
  b.s.prepare(`UPDATE wa_conversaciones SET ultimo_in_en = ? WHERE id = ?`).run(en(0.2).toISOString(), b.conv);
  await b.correr(1); await b.correr(2);
  assert.equal(b.s.prepare(`SELECT count(*) n FROM setter_eventos WHERE tipo = 'seguimiento_omitido' AND conversacion_id = ?`).get(b.conv).n, 1);
  await b.correr(23);
  globalThis.fetch = datos;
});
await test('al mandar el link por el QR arranca la secuencia aunque no haya chat en el Inbox', async () => {
  const b = banco();
  b.s.exec(`DELETE FROM propuesta_seguimientos; DELETE FROM wa_conversaciones; INSERT INTO ct_pedidos (id, lead_id, nombre, estado) VALUES (900, (SELECT max(id) FROM leads), 'Ana', 'enviada')`);
  b.s.exec(`INSERT INTO ct_cotizaciones (id, pedido_id, version, estado, config_json) VALUES (900, 900, 1, 'aprobada', '{}'); INSERT INTO ct_propuestas (pedido_id, cotizacion_id, slug, estado, borrador_json) VALUES (900, 900, 'ana-abc123', 'publicada', '{}')`);
  await b.msj(0, 1, `Hola! ${LINK}`);
  const s = b.s.prepare(`SELECT * FROM propuesta_seguimientos WHERE slug = 'ana-abc123'`).get();
  assert.equal(s.estado, 'activa'); assert.equal(s.dia0, '2026-12-15'); assert.ok(s.lead_id > 0); assert.equal(s.conversacion_id, null);
});

console.log(`${n} tests ok`);
