// Machu Picchu con montaña (23/12/2026): ruta 1-A o 3-A suma USD 10 por persona a la línea y a la cotización.
// Correr: node crm/probar-recargo-montana.mjs
import assert from 'node:assert/strict';
import { baseCompleta, TOKENS } from './banco/base.mjs';
import { onRequest as ct } from '../functions/api/ct/[[ruta]].js';

let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e); process.exit(1); } };
const { DB, env } = baseCompleta();
const api = async (method, ruta, body) => {
  const r = await ct({ request: new Request(`http://x/api/ct/${ruta}`, { method, headers: { 'x-crm-token': TOKENS.admin, 'x-crm-usuario': 'Lorenzo', 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env, params: { ruta: ruta.split('/') } });
  const j = await r.json();
  assert.ok(r.ok, `${method} ${ruta}: ${j.error}`);
  return j;
};
const q = DB.sqlite;
q.exec(`INSERT INTO ct_servicios (id, clave, nombre, ciudad, tipo, duracion) VALUES (9001, 'entrada|cusco|prueba mp', 'Entrada Machu Picchu', 'Cusco', 'entrada', '1D')`);
q.exec(`INSERT INTO ct_tarifas (servicio_id, neto_cent, moneda, pax_desde, pax_hasta, temporada, vigente_desde, vigente_hasta, es_ilustrativa) VALUES (9001, 6000, 'USD', 1, NULL, 'todas', '2026-01-01', '2027-12-31', 0)`);
const nuevo = async (pasajeros = 2) => (await api('POST', 'pedidos', { nombre: 'Prueba', pasajeros, destinos: [{ ciudad: 'Cusco', noches: 3 }], fecha_inicio: '2027-03-14', dias: 4, categoria_hotel: 'sin_hotel' })).cotizacion_id;
const agregar = async (id, linea) => { const r = await api('POST', `cotizaciones/${id}/lineas`, linea); return r.lineas.find((l) => /Machu Picchu/.test(l.descripcion)); };
const poner = async (id, lid, body) => { const c = await api('PUT', `cotizaciones/${id}/lineas/${lid}`, body); return { c, l: c.lineas.find((x) => x.id === lid) }; };
const deTarifario = { tipo: 'servicio', dia: 2, servicio_id: 9001 };

await test('tarifario: 1-A y 3-A suman 10 por persona, las demás no; la ganancia no cambia', async () => {
  const id = await nuevo(3), l0 = await agregar(id, deTarifario);
  const t0 = (await api('GET', `cotizaciones/${id}`)).totales;
  for (const [ruta, extra] of [['1-A', 3000], ['3-A', 3000], ['2-A', 0], ['3-B', 0], ['3-A', 3000], ['', 0]]) {
    const { c, l } = await poner(id, l0.id, { circuito_mp: ruta });
    assert.equal(l.venta_cent - l0.venta_cent, extra, ruta);
    assert.equal(l.neto_cent - l0.neto_cent, extra, ruta);
    assert.equal(c.totales.venta_cent - t0.venta_cent, extra, ruta);
    assert.equal(c.totales.ganancia_cent, t0.ganancia_cent, ruta);
  }
});
await test('no se acumula al recargar y sigue a la cantidad de pasajeros', async () => {
  const id = await nuevo(2), l0 = await agregar(id, deTarifario);
  await poner(id, l0.id, { circuito_mp: '3-A' });
  for (let i = 0; i < 3; i++) await api('GET', `cotizaciones/${id}`);
  const { l } = await poner(id, l0.id, { pasajeros: 1 });
  assert.equal(l.recargo_mp_cent, 1000);
  assert.equal(l.neto_cent, 7000);
});
await test('línea manual: suma, no se acumula y vuelve al precio de antes', async () => {
  const id = await nuevo(2), l0 = await agregar(id, { tipo: 'manual', dia: 2, descripcion: 'Entrada a Machu Picchu', neto: 60 });
  await poner(id, l0.id, { circuito_mp: '1-A' });
  await api('GET', `cotizaciones/${id}`);
  let l = (await poner(id, l0.id, { circuito_mp: '3-A' })).l;
  assert.deepEqual([l.neto_cent, l.venta_cent], [l0.neto_cent + 2000, l0.venta_cent + 2000]);
  l = (await poner(id, l0.id, { circuito_mp: '' })).l;
  assert.deepEqual([l.neto_cent, l.venta_cent], [l0.neto_cent, l0.venta_cent]);
});
await test('precio a mano: el circuito suma sobre él; un precio escrito después es el final', async () => {
  const id = await nuevo(2), l0 = await agregar(id, deTarifario);
  await poner(id, l0.id, { venta: '200' });
  assert.equal((await poner(id, l0.id, { circuito_mp: '3-A' })).l.venta_cent, 22000);
  assert.equal((await poner(id, l0.id, { venta: '300' })).l.venta_cent, 30000);
  assert.equal((await poner(id, l0.id, { circuito_mp: '2-A' })).l.venta_cent, 28000);
  const { l } = await poner(id, l0.id, { circuito_mp: '1-A', venta: '250' });
  assert.deepEqual([l.venta_cent, l.neto_cent], [25000, l0.neto_cent + 2000]);
});
await test('guardar en el tarifario no mete el recargo en la tarifa', async () => {
  const id = await nuevo(2), l0 = await agregar(id, deTarifario);
  await poner(id, l0.id, { circuito_mp: '3-A' });
  const { l } = await poner(id, l0.id, { neto: '160', guardar_tarifario: true });
  assert.equal(l.neto_unit_cent, 7000);
  assert.equal(l.neto_cent, 16000);
  assert.equal(l.pisado_neto, 0);
});
await test('precio de paquete web: el total suma el recargo una sola vez', async () => {
  const id = await nuevo(2), l0 = await agregar(id, deTarifario);
  q.prepare(`UPDATE ct_cotizaciones SET precio_modo = 'paquete_web', paquete_web_cent = 121000 WHERE id = ?`).run(id);
  assert.equal((await poner(id, l0.id, { circuito_mp: '3-A' })).c.totales.venta_cent, 123000);
  assert.equal((await api('GET', `cotizaciones/${id}`)).totales.venta_cent, 123000);
});
await test('aprobadas y precios a mano de antes de la regla no cambian; una versión nueva no duplica', async () => {
  const id = await nuevo(2), l0 = await agregar(id, deTarifario);
  q.prepare(`UPDATE ct_lineas SET circuito_mp = '3-A', venta_cent = 20000, pisado_venta = 1, recargo_mp_cent = NULL WHERE id = ?`).run(l0.id);
  let c = await api('GET', `cotizaciones/${id}`);
  assert.equal(c.lineas.find((l) => l.id === l0.id).venta_cent, 20000);
  await poner(id, l0.id, { circuito_mp: '' });
  const con = (await poner(id, l0.id, { circuito_mp: '3-A' })).c.totales.venta_cent;
  q.prepare(`UPDATE ct_cotizaciones SET estado = 'aprobada', aprobada_en = '2026-12-23' WHERE id = ?`).run(id);
  assert.equal((await api('GET', `cotizaciones/${id}`)).totales.venta_cent, con);
  const v2 = (await api('POST', `cotizaciones/${id}/nueva-version`, {})).cotizacion_id;
  assert.equal((await api('GET', `cotizaciones/${v2}`)).totales.venta_cent, con);
});
console.log(`${n} tests ok`);
