// Plan A (17/12): traslados del arranque y del final cambiables en el Itinerario (Rearmar los respeta) y vuelo en el Pre-pedido.
import assert from 'node:assert/strict';
import { baseCompleta, TOKENS } from './banco/base.mjs';
import { onRequest as ct } from '../functions/api/ct/[[ruta]].js';

const { DB, env } = baseCompleta();
const llamar = async (metodo, ruta, body) => {
  const r = await ct({ request: new Request(`http://x/api/ct/${ruta}`, { method: metodo, headers: { 'x-crm-token': TOKENS.admin, 'x-crm-usuario': 'Lorenzo', 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env, params: { ruta: ruta.split('/') } });
  const j = await r.json(); if (r.status >= 400) throw new Error(`${metodo} ${ruta}: ${j.error}`); return j;
};
let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error('FALLA:', nombre, '\n', e); process.exit(1); } };

const plan = { hoteles: true, nivel: 'confort', dias: [
  { desde: 'Llegada', hasta: 'Cusco', medio: 'avion', vuelo: { aerolinea: 'LATAM', numero: 'LA2011', hora: '10:40' }, tours: [] },
  { desde: 'Cusco', hasta: 'Cusco', tours: [] },
  { desde: 'Cusco', hasta: 'Lima', medio: 'avion', vuelo: { aerolinea: 'Sky', numero: 'H2 5011', hora: '15:20' }, tours: [] },
] };
const ped = await llamar('POST', 'pedidos', { nombre: 'Prueba traslados', adultos: 2, fecha_inicio: '2027-03-15', plan, origen: 'manual' });
const vista = (cid) => llamar('GET', `cotizaciones/${cid}`);
let v = await vista(ped.cotizacion_id);
const trasladosDe = (v, dia) => v.lineas.filter((l) => l.dia === dia && (l.tipo === 'traslado' || /^(traslado|recojo)/i.test(l.descripcion)));

await test('el vuelo del Pre-pedido queda en el plan y pasa al traslado y a la línea del vuelo', async () => {
  const p = await llamar('GET', `pedidos/${ped.id}`);
  const pl = typeof p.pedido.plan === 'string' ? JSON.parse(p.pedido.plan) : p.pedido.plan;
  assert.deepEqual(pl.dias[0].vuelo, { aerolinea: 'LATAM', numero: 'LA2011', hora: '10:40' });
  const rec = trasladosDe(v, 1)[0];
  assert.ok(rec, 'hay recojo el día 1: ' + v.lineas.map((l) => l.dia + ' ' + l.descripcion).join(' | '));
  assert.equal(rec.horario, '10:40');
  assert.match(rec.nota, /LATAM LA2011 llega 10:40/);
  const vuelo = v.lineas.find((l) => l.dia === 3 && /^Vuelo/.test(l.descripcion));
  assert.ok(vuelo);
  assert.equal(vuelo.aerolinea, 'Sky H2 5011');
  assert.equal(vuelo.hora_salida, '15:20');
});

let recojo;
await test('sacar el traslado del arranque: se borra y queda anotado en el plan', async () => {
  recojo = trasladosDe(v, 1)[0];
  const r = await llamar('POST', `cotizaciones/${ped.cotizacion_id}/traslado/${recojo.id}`, { sacar: true });
  assert.equal(trasladosDe(r, 1).length, 0);
  assert.deepEqual(r.traslados_mano, [{ dia: 1, original: recojo.descripcion, sacar: true }]);
});

let finalId, finalOrig;
await test('cambiar el lugar del traslado del final: nueva descripción y marcado a mano', async () => {
  v = await vista(ped.cotizacion_id);
  const t = trasladosDe(v, 3)[0];
  assert.ok(t, 'hay traslado al aeropuerto el día 3');
  finalOrig = t.descripcion;
  const r = await llamar('POST', `cotizaciones/${ped.cotizacion_id}/traslado/${t.id}`, { desde: 'Hotel Luz Garden', hasta: 'aeropuerto de Cusco' });
  const x = r.lineas.find((l) => l.id === t.id);
  assert.equal(x.descripcion, 'Traslado Hotel Luz Garden → aeropuerto de Cusco');
  assert.equal(x.nota, 'Traslado cambiado a mano.');
  finalId = t.id;
  // Volver a cambiarlo sigue atado al original del armado (no se apilan).
  const r2 = await llamar('POST', `cotizaciones/${ped.cotizacion_id}/traslado/${t.id}`, { desde: 'Hotel Ñusta', hasta: 'aeropuerto de Cusco' });
  assert.equal(r2.traslados_mano.length, 2);
  assert.equal(r2.traslados_mano.find((o) => o.dia === 3).original, finalOrig);
});

await test('cambiar a otro servicio del tarifario', async () => {
  DB.sqlite.prepare(`INSERT INTO ct_servicios (clave, nombre, ciudad, tipo) VALUES ('traslado|cusco|prueba-compartido', 'Traslado hotel → aeropuerto Cusco · compartido', 'Cusco', 'traslado')`).run();
  const s = DB.sqlite.prepare(`SELECT id, nombre FROM ct_servicios WHERE clave = 'traslado|cusco|prueba-compartido'`).get();
  const r = await llamar('POST', `cotizaciones/${ped.cotizacion_id}/traslado/${finalId}`, { servicio_id: s.id });
  const x = r.lineas.find((l) => l.id === finalId);
  assert.equal(x.servicio_id, s.id);
  assert.equal(x.descripcion, s.nombre);
  assert.equal(r.traslados_mano.find((o) => o.dia === 3).original, finalOrig);
  // y de nuevo a un lugar a mano, para el rearmado
  await llamar('POST', `cotizaciones/${ped.cotizacion_id}/traslado/${finalId}`, { desde: 'Hotel Ñusta', hasta: 'aeropuerto de Cusco' });
});

await test('una línea que no es traslado no se cambia así', async () => {
  v = await vista(ped.cotizacion_id);
  const h = v.lineas.find((l) => l.tipo === 'hotel');
  await assert.rejects(() => llamar('POST', `cotizaciones/${ped.cotizacion_id}/traslado/${h.id}`, { sacar: true }), /no es un traslado/);
});

await test('Rearmar desde el Pre-pedido respeta los cambios a mano aunque el Pre-pedido no los mande', async () => {
  const r = await llamar('POST', `pedidos/${ped.id}/rearmar`, { nombre: 'Prueba traslados', adultos: 2, fecha_inicio: '2027-03-15', plan });
  const v2 = await vista(r.cotizacion_id);
  assert.equal(trasladosDe(v2, 1).length, 0, 'el recojo sacado no vuelve');
  const t = trasladosDe(v2, 3)[0];
  assert.equal(t.descripcion, 'Traslado Hotel Ñusta → aeropuerto de Cusco');
});

await test('si el día ya no existe, avisa que el cambio se perdió', async () => {
  const corto = { ...plan, dias: [plan.dias[0], { ...plan.dias[2], desde: 'Cusco' }] };
  const r = await llamar('POST', `pedidos/${ped.id}/rearmar`, { nombre: 'Prueba traslados', adultos: 2, fecha_inicio: '2027-03-15', plan: corto });
  const v3 = await vista(r.cotizacion_id);
  const avisos = JSON.stringify(v3.cotizacion.avisos || v3.avisos || '');
  assert.match(avisos, /día 3.*se perdió/);
});

console.log(`${n} pruebas OK`);
