// Contexto del pedido para Opus (functions/_lib/ia-contexto.js): trae todo lo útil y nada sensible.
// Uso: node crm/probar-ia-contexto.mjs
import assert from 'node:assert/strict';
import { pedidoIA } from './banco/pedido-ia.mjs';
import { contextoPedido, sinSensibles } from '../functions/_lib/ia-contexto.js';

let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e); process.exit(1); } };

await test('excluye pasaporte, nacimiento, netos, notas internas y tokens', async () => {
  const b = pedidoIA();
  const { json, markdown } = await contextoPedido(b.env, b.pedido);
  const todo = JSON.stringify(json) + markdown;
  assert.ok(!/fecha_nacimiento|1990-01-01/.test(todo), 'nacimiento');
  assert.ok(!/"pasaporte"/.test(JSON.stringify(json.lead)), 'pasaporte en el formulario');
  for (const neto of ['7777', '11111', '61234', '80000']) assert.ok(!todo.includes(neto), `neto ${neto}`);
  assert.ok(!/NOTA INTERNA|proveedor Juan/.test(todo), 'nota interna de la línea');
  assert.ok(!/neto_cent|margen|ganancia/i.test(JSON.stringify(json.cotizacion)), 'campos de costo');
  assert.ok(!todo.includes('tok-'), 'token');
});

await test('incluye pedido, cotización con venta p/p, lead y formulario sin sensibles', async () => {
  const b = pedidoIA();
  const { json, markdown } = await contextoPedido(b.env, b.pedido);
  assert.equal(json.numero, `#${b.pedido}`);
  assert.equal(json.pedido.pedidos_especiales, 'Aniversario');
  assert.equal(json.cotizacion.lineas.length, 3);
  assert.equal(json.cotizacion.lineas[0].venta_pp, 'USD 50.00');
  assert.equal(json.lead.formulario.destinos, 'Cusco y Machu Picchu');
  assert.match(markdown, new RegExp(`# Pedido #${b.pedido} · Ana Pérez`));
  assert.match(markdown, /\| 2 \| tour \| Montaña de 7 Colores \| USD 75.00/);
});

await test('trae el chat entero con fecha y autor, y el hilo del chat Equipo', async () => {
  const b = pedidoIA();
  const { json, markdown } = await contextoPedido(b.env, b.pedido);
  assert.equal(json.chat.length, 5);
  assert.deepEqual(json.chat[0], { en: '2026-12-01 10:00', de: 'Cliente', canal: 'whatsapp', texto: 'Hola! Queremos ir a Cusco 4 días en abril' });
  assert.equal(json.chat[1].de, 'Equipo');
  assert.equal(json.equipo.length, 1);
  assert.match(markdown, /Lorenzo: Ojo que es su aniversario/);
});

await test('marca aparte los mensajes del cliente después de mandar la propuesta', async () => {
  const b = pedidoIA();
  const { json, markdown } = await contextoPedido(b.env, b.pedido);
  assert.equal(json.propuesta_enviada_en, '2026-12-05 07:00');
  assert.equal(json.despues_de_la_propuesta.length, 2);
  assert.equal(json.despues_de_la_propuesta[0].pregunta, true);
  assert.equal(json.despues_de_la_propuesta[1].pregunta, false);
  assert.match(markdown, /\*\*\(pregunta\)\*\*: Gracias! Cuánto se paga de entrada/);
});

await test('días de la propuesta (sin crearla), lugares con fotos del banco y "Se paga en destino"', async () => {
  const b = pedidoIA();
  const { json, markdown } = await contextoPedido(b.env, b.pedido);
  assert.equal(json.propuesta, null);
  assert.ok(json.dias.length >= 4);
  const ids = json.lugares_y_fotos.map((x) => x.id);
  for (const id of ['cusco', 'machu-picchu', 'montana-colores']) assert.ok(ids.includes(id), id);
  assert.ok(json.lugares_y_fotos.find((x) => x.id === 'machu-picchu').fotos.includes('machu-picchu-1'));
  assert.equal(json.se_paga_en_destino.cargados.length, 6);
  const en = json.se_paga_en_destino.en_este_viaje.items.map((x) => x.concepto);
  assert.ok(en.some((x) => /Montaña de Colores/.test(x)), 'Vinicunca en el viaje');
  assert.ok(en.some((x) => /Boleto turístico del Cusco, parcial/.test(x)), 'boleto del Valle Sagrado en el viaje');
  assert.ok(!en.some((x) => /Huacachina/.test(x)), 'Huacachina no es de este viaje');
  assert.match(markdown, /Se paga allá: Ingreso a la Montaña de Colores \(Vinicunca\): ~USD 8.60/);
});

await test('sinSensibles limpia a cualquier profundidad', () => {
  assert.deepEqual(sinSensibles({ a: 1, pasaporte: 'x', b: [{ nacimiento: 1, ok: 2 }], c: { ganancia_cent: 5, d: 3 } }), { a: 1, b: [{ ok: 2 }], c: { d: 3 } });
});

await test('pedido que no existe: null', async () => {
  const b = pedidoIA();
  assert.equal(await contextoPedido(b.env, 9999), null);
});

console.log(`ia-contexto: ${n} pruebas OK`);
