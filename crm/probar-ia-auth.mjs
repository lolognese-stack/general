// La llave limitada del Proyecto Claude (CRM_PROPUESTAS_IA_TOKEN): solo /api/ia/*, deja borradores y nunca publica.
// Uso: node crm/probar-ia-auth.mjs
import assert from 'node:assert/strict';
import { pedidoIA, TOKEN_IA } from './banco/pedido-ia.mjs';
import { TOKENS } from './banco/base.mjs';
import { rolDe, rolDeCotizaciones, rolDeOperacion, rolDePropuestasIA, checkInbox } from '../functions/_lib/auth.js';
import { onRequestGet as leads } from '../functions/api/leads.js';
import { onRequest as chat } from '../functions/api/chat/[[ruta]].js';

let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e); process.exit(1); } };
const req = (token, h = 'x-crm-token') => new Request('http://crm.test/x', { headers: { [h]: h === 'authorization' ? `Bearer ${token}` : token } });

await test('la llave no entra en ningún otro rol', async () => {
  const { env } = pedidoIA();
  const r = req(TOKEN_IA);
  assert.equal(rolDe(r, env), null);
  assert.equal(rolDeCotizaciones(r, env), null);
  assert.equal(rolDeOperacion(r, env), null);
  assert.equal(checkInbox(r, env), false);
  assert.equal(rolDePropuestasIA(r, env), 'propuestas_ia');
  assert.equal(rolDePropuestasIA(req(TOKEN_IA, 'authorization'), env), 'propuestas_ia');
  // y los tokens del equipo no entran a /api/ia
  assert.equal(rolDePropuestasIA(req(TOKENS.admin), env), null);
  // sin el secret cargado, nadie entra
  assert.equal(rolDePropuestasIA(req(TOKEN_IA), { ...env, CRM_PROPUESTAS_IA_TOKEN: undefined }), null);
});

await test('con la llave, el resto de la API da 401', async () => {
  const b = pedidoIA();
  for (const ruta of ['pedidos', `pedidos/${b.pedido}`, `pedidos/${b.pedido}/propuesta`, 'tarifario', 'propuestas']) {
    assert.equal((await b.ct('GET', ruta, { token: TOKEN_IA })).status, 401, `ct/${ruta}`);
  }
  assert.equal((await b.ct('POST', `pedidos/${b.pedido}/propuesta`, { token: TOKEN_IA, body: {} })).status, 401);
  const l = await leads({ request: new Request('http://crm.test/api/leads', { headers: { 'x-crm-token': TOKEN_IA } }), env: b.env, params: {} });
  assert.equal(l.status, 401, 'leads');
  const c = await chat({ request: new Request('http://crm.test/api/chat/canales', { headers: { 'x-crm-token': TOKEN_IA } }), env: b.env, params: { ruta: ['canales'] } });
  assert.equal(c.status, 401, 'chat');
});

await test('sin llave o con otra, /api/ia da 401', async () => {
  const b = pedidoIA();
  assert.equal((await b.ia('GET', `pedidos/${b.pedido}/contexto`, { token: 'otra' })).status, 401);
  assert.equal((await b.ia('GET', `pedidos/${b.pedido}/contexto`, { token: TOKENS.admin })).status, 401);
});

await test('con la llave: contexto, borrador y pagos; nada más', async () => {
  const b = pedidoIA();
  const c = await b.ia('GET', `pedidos/${b.pedido}/contexto`);
  assert.equal(c.status, 200);
  assert.match(c.j.markdown, /# Pedido #/);
  for (const [m, ruta] of [['POST', `pedidos/${b.pedido}/publicar`], ['POST', 'propuestas/1/publicar'], ['POST', 'propuestas/1/enviar'], ['PUT', `cotizaciones/${b.cot}/lineas/1`], ['GET', 'leads'], ['DELETE', `pedidos/${b.pedido}`]]) {
    assert.equal((await b.ia(m, ruta, m === 'GET' ? {} : { body: {} })).status, 404, `${m} ${ruta}`);
  }
});

await test('PUT deja un BORRADOR: no publica, no cambia el estado ni el precio', async () => {
  const b = pedidoIA();
  const antes = b.s.prepare(`SELECT estado, total_venta_cent FROM ct_cotizaciones WHERE id = ?`).get(b.cot);
  const lineas = b.s.prepare(`SELECT id, venta_cent FROM ct_lineas WHERE cotizacion_id = ? ORDER BY id`).all(b.cot);
  const r = await b.ia('PUT', `pedidos/${b.pedido}/propuesta`, { body: { modelo: 'claude-opus-5-5', recorrido: 'Cuatro días en Cusco, del centro a Machu Picchu.' } });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.match(r.j.vista_previa, /panel-4c1f6a#\/cotizaciones\/pedido\/\d+$/);
  const p = b.s.prepare(`SELECT * FROM ct_propuestas WHERE pedido_id = ?`).get(b.pedido);
  assert.equal(p.estado, 'borrador');
  assert.equal(p.datos_json, null, 'no hay nada publicado');
  assert.equal(p.publicada_en, null);
  assert.equal(p.ia_modelo, 'claude-opus-5-5');
  assert.equal(p.datos_ia_json, p.borrador_json);
  assert.deepEqual(b.s.prepare(`SELECT estado, total_venta_cent FROM ct_cotizaciones WHERE id = ?`).get(b.cot), antes);
  assert.deepEqual(b.s.prepare(`SELECT id, venta_cent FROM ct_lineas WHERE cotizacion_id = ? ORDER BY id`).all(b.cot), lineas);
  assert.equal(b.s.prepare(`SELECT estado FROM ct_pedidos WHERE id = ?`).get(b.pedido).estado, 'enviada');
  assert.equal(b.s.prepare(`SELECT count(*) AS n FROM propuestas`).get().n, 0, 'no se registró una publicación');
});

await test('PUT sobre una propuesta publicada: el cliente sigue viendo lo publicado', async () => {
  const b = pedidoIA();
  await b.ia('PUT', `pedidos/${b.pedido}/propuesta`, { body: { recorrido: 'Primera versión.' } });
  const id = b.s.prepare(`SELECT id FROM ct_propuestas WHERE pedido_id = ?`).get(b.pedido).id;
  b.s.prepare(`UPDATE ct_propuestas SET estado = 'publicada', datos_json = borrador_json, publicada_en = '2026-12-05' WHERE id = ?`).run(id);
  const r = await b.ia('PUT', `pedidos/${b.pedido}/propuesta`, { body: { recorrido: 'Segunda versión.' } });
  assert.equal(r.status, 200);
  const p = b.s.prepare(`SELECT * FROM ct_propuestas WHERE id = ?`).get(id);
  assert.equal(p.estado, 'publicada');
  assert.equal(JSON.parse(p.datos_json).recorrido.copy, 'Primera versión.');
  assert.equal(JSON.parse(p.borrador_json).recorrido.copy, 'Segunda versión.');
});

console.log(`ia-auth: ${n} pruebas OK`);
