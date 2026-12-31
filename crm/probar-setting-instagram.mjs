// Setting › Instagram: promedios y tabla. Uso: node crm/probar-setting-instagram.mjs
import assert from 'node:assert/strict';
import { baseCompleta, TOKENS } from './banco/base.mjs';
import { onRequestGet } from '../functions/api/setting/instagram.js';
import { fechaDeViaje, filaDe, resumir, senalesDe } from '../functions/_lib/setting-instagram.js';
import { calcularScore } from '../functions/_lib/radar.js';

let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e); process.exitCode = 1; } };
const f = (precision, desde, hasta) => fechaDeViaje({ precision, desde, hasta });

await test('fechas: día, mes, rango, año suelto y basura', () => {
  assert.deepEqual(f('exacta', '2027-03-12', '2027-03-20'), { texto: '12 mar 2027', dia: '2027-03-12', fin: '2027-03-12' });
  assert.deepEqual(f('mes', '2027-02', '2027-02'), { texto: 'feb 2027', dia: '2027-02-14', fin: '2027-02-28' });
  assert.equal(f('rango', '2027-06', '2027-08').texto, 'jun a ago 2027');
  assert.equal(f('rango', '2027-12', '2028-01').texto, 'dic 2027 a ene 2028');
  assert.deepEqual(f('año', '2027', '2027'), { texto: '2027', dia: null, fin: null });
  assert.equal(f('año', '2027-01', '2027-12').dia, null);
  for (const x of [null, '', '2027-13', '2027-02-31', 'pronto']) assert.equal(f('mes', x, x), null);
  assert.equal(f('sin fecha', null, null), null);
});
await test('el desglose que escribe el Radar se lee entero y suma la puntuación', () => {
  const s = calcularScore({ pidioAyuda: true, destinos: ['Cusco'], diasMin: 5, diasMax: 5, precision: 'mes', personas: true, cotizo: false, respondioTrasFup: 0, yaCompro: false, freno: 'Presupuesto' });
  const x = senalesDe(s.desglose);
  assert.equal(x.reduce((t, [, p]) => t + p, 0), s.score);
  assert.ok(x.some(([k, p]) => k === 'fecha' && p === 2) && x.some(([k, p]) => k === 'freno' && p === -1));
});
await test('días y fecha: manda el lead, y el rango del reporte no se pierde', () => {
  const rep = { score: 6, dias_min: 5, dias_max: 7, fecha_precision: 'mes', fecha_desde: '2027-04', fecha_hasta: '2027-04' };
  const a = filaDe({ rep, lead: { id: 1, nombre: 'A', dias: 7, creado_en: '2026-12-01T02:00:00Z' } });
  assert.deepEqual([a.dias_min, a.dias_max, a.viaje, a.entro], [5, 7, 'abr 2027', '2026-11-30']);
  const b = filaDe({ rep, lead: { id: 1, dias: 10, fecha_viaje: '25/06/2027' } });
  assert.deepEqual([b.dias_min, b.dias_max, b.viaje], [10, 10, '25 jun 2027']);
});
await test('promedios: sin dato no cuenta como cero y las fechas pasadas van aparte', () => {
  const x = (o) => ({ score: null, desglose: '', viaje_dia: null, viaje_fin: null, dias_min: null, dias_max: null, ...o });
  const r = resumir([x({ score: 8, desglose: 'pidió ayuda +3', viaje_dia: '2027-03-01', viaje_fin: '2027-03-01', dias_min: 5, dias_max: 7 }),
    x({ score: 5, viaje_dia: '2027-03-11', viaje_fin: '2027-03-11', dias_min: 9, dias_max: 9 }), x({ viaje_dia: '2026-05-15', viaje_fin: '2026-05-31' }), x({})], '2026-12-31');
  assert.deepEqual([r.personas, r.score.promedio, r.score.personas, r.score.altos, r.score.medios], [4, 6.5, 2, 1, 1]);
  assert.deepEqual([r.fecha.promedio, r.fecha.personas, r.fecha.pasadas, r.fecha.meses], ['2027-03-06', 2, 1, [{ mes: '2027-03', personas: 2 }]]);
  assert.deepEqual([r.dias.promedio, r.dias.personas], [7.5, 2]);
  assert.equal(r.score.senales[0].aporte, 1.5);
  assert.equal(resumir([]).score.promedio, null);
});
await test('API: llave, sin repetir personas, unidos, pruebas y período', async () => {
  const { DB, env } = baseCompleta(), q = DB.sqlite;
  q.exec('PRAGMA foreign_keys = OFF; DELETE FROM leads');
  const lead = (id, o = {}) => { const c = { id, nombre: 'L' + id, creado_en: '2026-12-10T15:00:00Z', actualizado_en: '', ...o }; q.prepare(`INSERT INTO leads (${Object.keys(c)}) VALUES (${Object.keys(c).map(() => '?')})`).run(...Object.values(c)); };
  const rep = (mc, id, fila) => q.prepare("INSERT INTO radar_reportes (manychat_id, lead_id, texto, datos_json, creado_en, actualizado_en) VALUES (?, ?, '', ?, '', '')").run(mc, id, JSON.stringify({ fila }));
  lead(1, { manychat_id: '11' }); rep('11', 1, { score: 9, primera_interaccion: '2026-11-02 10:00' });
  lead(2, { manychat_id: '11' });                                   // la misma persona, otro formulario
  lead(3, { fuente: 'Instagram' }); lead(4, { fuente: 'Página web' });  // el 4 no es de Instagram
  lead(5, { manychat_id: '55', unido_a: 3 }); rep('55', 5, { score: 4 });
  lead(6, { manychat_id: '66', notas: 'PRUEBA INTERNA' });
  rep('77', null, { score: 2, nombre: 'Sin lead', entro_manychat: '2026-12-20 09:00' });
  const pedir = async (qs = '', token = TOKENS.cliente) => { const r = await onRequestGet({ env, request: new Request('http://x/' + qs, { headers: { 'x-crm-token': token } }) }); return { status: r.status, ...(await r.json()) }; };
  const d = await pedir();
  assert.deepEqual(d.personas.map((p) => [p.lead_id, p.score]).sort(), [[1, 9], [3, 4], [null, 2]].sort());
  assert.equal((await pedir('?desde=2026-12-01&hasta=2026-12-31')).personas.length, 2);
  assert.equal((await pedir('', TOKENS.cotizador)).status, 401);
});
console.log(`${n} pruebas ok`);
