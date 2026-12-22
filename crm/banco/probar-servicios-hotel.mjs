// Servicios del hotel (migración 097, 21/12/2026): se cargan uno por renglón en el panel y la propuesta muestra la primera
// frase de la descripción + los servicios como checklist ✓. Sin servicios, la descripción entera como antes.
// Uso: node crm/banco/probar-servicios-hotel.mjs
import assert from 'node:assert/strict';
import { baseCompleta, TOKENS } from './base.mjs';
import { onRequest as ct } from '../../functions/api/ct/[[ruta]].js';
import { agregarLinea, crearPedido } from '../../functions/_lib/ct-cotizaciones.js';
import { generarPropuesta } from '../../functions/_lib/ct-propuestas.js';
import { renderPagina } from '../../functions/_lib/propuesta-pagina.js';

const { DB, env } = baseCompleta();
const llamar = async (metodo, ruta, body) => {
  const r = await ct({ request: new Request(`http://x/api/ct/${ruta}`, { method: metodo, headers: { 'x-crm-token': TOKENS.admin, 'x-crm-usuario': 'Lorenzo', 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env, params: { ruta: ruta.split('/') } });
  const j = await r.json(); if (r.status >= 400) throw new Error(`${ruta}: ${j.error}`); return j;
};
let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e); process.exit(1); } };

const h = DB.sqlite.prepare(`SELECT * FROM ct_hoteles WHERE ciudad = 'Lima' ORDER BY id LIMIT 1`).get();
const base = { nombre: h.nombre, ciudad: h.ciudad, categoria: h.categoria, estrellas: h.estrellas, precio_es_venta: h.precio_es_venta, es_ilustrativo: h.es_ilustrativo, activo: h.activo };

await test('el panel guarda los servicios limpios (sin renglones vacíos ni viñetas) y la descripción no cambia', async () => {
  await llamar('PUT', `hoteles/${h.id}`, { ...base, descripcion: 'En Miraflores, cerca del malecón. Desayuno incluido.\nSegundo párrafo.', servicios: '- Desayuno incluido\n\n• Wifi en todo el hotel\r\n  Recepción las 24 horas  \n' });
  const r = DB.sqlite.prepare('SELECT descripcion, servicios FROM ct_hoteles WHERE id = ?').get(h.id);
  assert.equal(r.servicios, 'Desayuno incluido\nWifi en todo el hotel\nRecepción las 24 horas');
  assert.equal(r.descripcion, 'En Miraflores, cerca del malecón. Desayuno incluido.\nSegundo párrafo.');
});

await test('guardar sin el campo servicios no los borra; vacío sí', async () => {
  await llamar('PUT', `hoteles/${h.id}`, { ...base });
  assert.ok(DB.sqlite.prepare('SELECT servicios FROM ct_hoteles WHERE id = ?').get(h.id).servicios);
  await llamar('PUT', `hoteles/${h.id}`, { ...base, servicios: ' \n ' });
  assert.equal(DB.sqlite.prepare('SELECT servicios FROM ct_hoteles WHERE id = ?').get(h.id).servicios, null);
});

const propuesta = async () => {
  await crearPedido(env, { nombre: 'Prueba', pasajeros: 2, destinos: [{ ciudad: 'Lima', noches: 1 }], fecha_inicio: '2027-03-14', dias: 2, categoria_hotel: 'sin_hotel' }, 'prueba');
  const pid = DB.sqlite.prepare('SELECT id FROM ct_pedidos ORDER BY id DESC').get().id;
  const v = await (await agregarLinea(env, pid, { tipo: 'hotel', hotel_id: h.id, dia: 1, noches: 1, habitacion: 'DBL', unidades: 1 }, 'prueba')).json();
  if (!v.lineas) throw new Error(JSON.stringify(v));
  await generarPropuesta(env, pid, 'prueba', { conIA: false });
  const d = JSON.parse(DB.sqlite.prepare('SELECT borrador_json FROM ct_propuestas WHERE pedido_id = ? ORDER BY id DESC').get(pid).borrador_json);
  return { d, bloque: d.flujo.find((x) => x.t === 'hotel') };
};

await test('con servicios: la propuesta lleva la primera frase y los servicios como checklist ✓', async () => {
  await llamar('PUT', `hoteles/${h.id}`, { ...base, descripcion: 'En Miraflores, cerca del malecón. Desayuno incluido.\nSegundo párrafo.', servicios: 'Desayuno incluido\nWifi en todo el hotel' });
  const { d, bloque } = await propuesta();
  assert.deepEqual(bloque.descripcion, ['En Miraflores, cerca del malecón.']);
  assert.deepEqual(bloque.servicios, ['Desayuno incluido', 'Wifi en todo el hotel']);
  const html = renderPagina(d, { slug: 'x', hoy: '2027-01-01' });
  const art = html.match(/<article class="hotel rv">[\s\S]*?<\/article>/)[0];
  assert.match(art, /<p class="hotel__desc">En Miraflores, cerca del malecón\.<\/p><div class="hotel__srv"><ul class="ck ck--si"><li><svg[^>]*>[\s\S]*?<\/svg><span>Desayuno incluido<\/span><\/li>/);
  assert.ok(!art.includes('Segundo párrafo'));
});

await test('sin servicios: la descripción entera, sin checklist (como antes)', async () => {
  await llamar('PUT', `hoteles/${h.id}`, { ...base, descripcion: 'Primer párrafo. Con dos frases.\nSegundo párrafo.', servicios: '' });
  const { d, bloque } = await propuesta();
  assert.deepEqual(bloque.descripcion, ['Primer párrafo. Con dos frases.', 'Segundo párrafo.']);
  assert.deepEqual(bloque.servicios, []);
  assert.ok(!renderPagina(d, { slug: 'x', hoy: '2027-01-01' }).includes('hotel__srv'));
});

console.log(`servicios del hotel: ${n} pruebas ok`);
