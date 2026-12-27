// Follow Me Ads (migración 108): objetivo por seguidor, avisos por creativo y API.
// Uso: node crm/probar-fm-ads.mjs
import assert from 'node:assert/strict';
import { baseCompleta, TOKENS } from './banco/base.mjs';
import { objetivoCps, metricas, aviso } from '../functions/_lib/fm-ads.js';
import * as api from '../functions/api/anuncios-creativos.js';

const obj = objetivoCps(150);
assert.deepEqual([obj.valor, obj.desde, obj.hasta, obj.tope], [1.5, 0.15, 0.45, 0.75]);
assert.equal(objetivoCps(0), null);

const d = (i, o = {}) => ({ fecha: `2026-12-${String(i).padStart(2, '0')}`, inversion: 10, impresiones: 4000, clicks: 100, seguidores: 30, frecuencia: 1.1, ...o });
const dias = (n, f = () => ({})) => Array.from({ length: n }, (_, i) => d(i + 1, f(i)));
const k = (ds, c = {}) => aviso({ inicio: '2026-12-01', ...c }, metricas(ds), obj).k;
assert.equal(k([], { inicio: null }), 'cola');
assert.equal(k([]), 'testeo');
assert.equal(k(dias(2)), 'testeo');                                             // USD 20: no se toca
assert.equal(k(dias(5)), 'seguir');                                             // en objetivo, falta mirar perfiles
assert.equal(k(dias(5), { revisados: 20, encajan: 15 }), 'ganador');
assert.equal(k(dias(5), { revisados: 20, encajan: 5 }), 'rotar');
assert.equal(k(dias(5, () => ({ seguidores: 10 }))), 'apagar');                 // USD 1 por seguidor
assert.equal(k(dias(5, () => ({ seguidores: 0 }))), 'apagar');
assert.equal(k(dias(5, () => ({ seguidores: null }))), 'testeo');              // sin cargar no es lo mismo que cero
assert.equal(k(dias(5, () => ({ seguidores: 18 }))), 'mirar');                  // 0,56: entre objetivo y tope
assert.equal(k(dias(5, () => ({ seguidores: 100 }))), 'mirar');                 // demasiado barato
assert.equal(k(dias(8, (i) => ({ seguidores: i > 4 ? 16 : 30 }))), 'rotar');    // se disparó
assert.equal(k(dias(8, () => ({ frecuencia: 1.7 }))), 'mirar');                 // frecuencia alta, métricas sanas
assert.equal(k(dias(8, (i) => ({ frecuencia: 1.7, clicks: i > 4 ? 60 : 100 }))), 'rotar');
assert.equal(k(dias(5, () => ({ clicks: 10 }))), 'rotar');                      // CTR 0,25 %

const { DB, env } = baseCompleta();
const sql = (q, ...v) => DB.sqlite.prepare(q).run(...v);
sql('PRAGMA foreign_keys = OFF'); sql('DELETE FROM anuncios_dia'); sql('DELETE FROM proyecciones');
sql(`INSERT INTO proyecciones (inicio, partida_json, meta_json, escalera_json, creada_en) VALUES ('2026-12', '{}', '{"ganancia_reserva":150}', '[]', '')`);
for (const x of dias(6)) sql('INSERT INTO anuncios_dia (fecha, inversion, impresiones, clicks, seguidores, frecuencia, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?)', x.fecha, x.inversion, x.impresiones, x.clicks, x.seguidores, x.frecuencia, '');
const pid = Number(sql(`INSERT INTO piezas (tema, estado, creado_en, actualizado_en) VALUES ('Prueba', 'Subido', '', '')`).lastInsertRowid);
const ir = async (m, body, qs = '', token = TOKENS.admin) => {
  const r = await api['onRequest' + m]({ env, request: new Request('http://x/api/anuncios-creativos' + qs, { method: m.toUpperCase(), headers: { 'x-crm-token': token }, body: body && JSON.stringify(body) }) });
  return { s: r.status, d: await r.json() };
};
assert.equal((await ir('Get', null, '', 'nada')).s, 401);
assert.equal((await ir('Post', { pieza_id: 999999 })).s, 400);
let r = await ir('Post', { pieza_id: pid });
assert.equal(r.s, 201); assert.equal(r.d.creativos[0].aviso.k, 'cola'); assert.equal(r.d.objetivo.hasta, 0.45);
const id = r.d.creativos[0].id;
assert.equal((await ir('Patch', { id, fin: '2026-12-05' })).s, 400);
r = await ir('Patch', { id, inicio: '2026-12-02', fin: '2026-12-05' });
assert.equal(r.d.creativos[0].metricas.gasto, 40);                               // solo sus 4 días
assert.equal((await ir('Patch', { id, fin: '2026-12-01' })).s, 400);
assert.equal((await ir('Patch', { id, revisados: 5, encajan: 9 })).s, 400);
assert.equal((await ir('Delete', null, '?id=' + id)).s, 400);                    // ya corrió: no se borra
r = await ir('Post', { pieza_id: pid });
const id2 = r.d.creativos.find((c) => c.id !== id).id;
r = await ir('Patch', { id: id2, inicio: '2026-12-05' });
assert.equal(r.d.creativos.find((c) => c.id === id2).compartidos, 1);
assert.equal((await ir('Delete', null, '?id=' + (await ir('Post', { pieza_id: pid })).d.creativos.at(-1).id)).s, 200);
sql('DROP TABLE anuncios_creativos');
assert.deepEqual((await ir('Get')).d, { creativos: null });
console.log('ok · follow me ads');
