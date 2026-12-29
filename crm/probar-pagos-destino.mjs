// "Se paga en destino" (functions/_lib/pagos-destino.js, migración 086): alta con fuente, unión a los días y total aproximado.
// Uso: node crm/probar-pagos-destino.mjs
import assert from 'node:assert/strict';
import { pedidoIA } from './banco/pedido-ia.mjs';
import { leerPago, conPagosDestino, montoTxt } from '../functions/_lib/pagos-destino.js';
import { renderPagina } from '../functions/_lib/propuesta-pagina.js';

let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e); process.exit(1); } };

await test('la migración carga los 5 de Lorenzo (Valle Sagrado parcial e integral)', async () => {
  const { s } = pedidoIA();
  const xs = s.prepare(`SELECT lugar, usd_aprox, en_total, fuente FROM ct_pagos_destino ORDER BY id`).all();
  assert.deepEqual(xs.map((x) => [x.lugar, x.usd_aprox, x.en_total]), [
    ['huacachina', 2.3, 1], ['ballestas', 4.6, 1], ['valle-sagrado', 20.1, 1], ['valle-sagrado', 37.35, 0], ['montana-colores', 8.6, 1], ['humantay', 5.75, 1]]);
  assert.ok(xs.every((x) => /Lorenzo 15\/12\/2026, a verificar/.test(x.fuente)));
});

await test('validación: lugar del banco, monto, fuente', () => {
  assert.deepEqual(leerPago({ lugar: 'humantay', concepto: 'Ingreso', monto_pen: 20, fuente: 'web oficial' }).errores, []);
  assert.match(leerPago({ lugar: 'no-existe', concepto: 'x', monto_pen: 1, fuente: 'y' }).errores.join(), /no está en el banco/);
  assert.match(leerPago({ lugar: 'humantay', concepto: 'x', fuente: 'y' }).errores.join(), /Falta el monto/);
  assert.match(leerPago({ lugar: 'humantay', concepto: 'x', monto_pen: 3 }).errores.join(), /Falta la fuente/);
  assert.match(leerPago({ concepto: 'x', monto_pen: 3, fuente: 'y' }).errores.join(), /servicio_id o lugar/);
  assert.match(leerPago({ lugar: 'humantay', concepto: 'x', monto_pen: -3, fuente: 'y' }).errores.join(), /monto_pen no válido/);
});

await test('alta y edición por la llave (con fuente) y por el equipo', async () => {
  const b = pedidoIA();
  const r = await b.ia('POST', 'pagos-destino', { body: { lugar: 'humantay', concepto: 'Ingreso a la Laguna Humantay', monto_pen: 20, usd_aprox: 5.4, fuente: 'municipalidad de Mollepata, 2026', verificado_en: '2026-12-16' } });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  const e = await b.ia('POST', 'pagos-destino', { body: { id: 5, lugar: 'montana-colores', concepto: 'Ingreso a la Montaña de Colores (Vinicunca)', monto_pen: 30, usd_aprox: 8.6, fuente: 'comunidad de Pitumarca', verificado_en: '2026-12-16' } });
  assert.equal(e.status, 200);
  const f = b.s.prepare(`SELECT monto_pen, verificado_en, cargado_por FROM ct_pagos_destino WHERE id = 5`).get();
  assert.deepEqual({ ...f }, { monto_pen: 30, verificado_en: '2026-12-16', cargado_por: 'Opus (Proyecto Propuestas)' });
  assert.equal((await b.ia('POST', 'pagos-destino', { body: { lugar: 'humantay', concepto: 'x', monto_pen: 1 } })).status, 400, 'sin fuente');
  const eq = await b.ct('PUT', 'pagos-destino/1', { body: { lugar: 'huacachina', concepto: 'Tasa de ingreso a Huacachina', monto_pen: 8.6, usd_aprox: 2.3, fuente: 'Lorenzo' } });
  assert.equal(eq.status, 200);
  assert.equal((await b.ct('GET', 'pagos-destino')).j.pagos.length, 7);
});

const dia = (d, x) => ({ t: 'dia', dia: d, kind: 'principal', ciudad: 'Cusco', empieza_en: 'Cusco', lugares: [], ruta: [], se_hace: [], momentos: [], ...x });
const PAGOS = [
  { id: 3, lugar: 'valle-sagrado', concepto: 'Boleto parcial', usd_aprox: 20.1, monto_pen: 70, en_total: 1 },
  { id: 4, lugar: 'valle-sagrado', concepto: 'Boleto integral', usd_aprox: 37.35, monto_pen: 130, en_total: 0, nota: 'alternativa' },
  { id: 5, lugar: 'montana-colores', concepto: 'Vinicunca', usd_aprox: 8.6, monto_pen: 30, en_total: 1 },
  { id: 9, servicio_id: 77, concepto: 'Por servicio', usd_aprox: 1, monto_pen: 3.5, en_total: 1 },
  { id: 6, lugar: 'humantay', concepto: 'Humantay', usd_aprox: 5.75, en_total: 1, activo: 0 },
];

await test('cada pago va una sola vez en el viaje, por lugar (también el de arriba: Maras es del Valle) o por servicio', () => {
  const d = conPagosDestino({ flujo: [
    dia(1, { se_hace: ['Maras Moray'] }),
    dia(2, { lugares: ['valle-sagrado'], se_hace: ['Valle Sagrado VIP'] }),
    dia(3, { se_hace: ['Montaña de 7 Colores'] }),
    dia(4, { kind: 'libre', se_hace: ['Montaña de Colores'] }),
    dia(5, { servicios: [77], se_hace: ['Algo'] }),
  ] }, PAGOS);
  const por = Object.fromEntries(d.flujo.map((x) => [x.dia, x.pagos.map((p) => p.id)]));
  assert.deepEqual(por, { 1: [3, 4], 2: [], 3: [5], 4: [], 5: [9] });
  assert.equal(d.pagosDestino.totalUsd, 29.7);   // 20.10 + 8.60 + 1 (el integral es alternativa; Humantay inactivo)
  assert.equal(d.pagosDestino.totalPen, 103.5);
});

await test('sin soles en alguno que suma, no hay total en soles', () => {
  const d = conPagosDestino({ flujo: [dia(1, { se_hace: ['Montaña de Colores'] }), dia(2, { se_hace: ['Laguna Humantay'] })] },
    [{ id: 1, lugar: 'montana-colores', concepto: 'A', usd_aprox: 8.6, monto_pen: 30, en_total: 1 }, { id: 2, lugar: 'humantay', concepto: 'B', usd_aprox: 5.75, en_total: 1 }]);
  assert.equal(d.pagosDestino.totalPen, null);
  assert.equal(d.pagosDestino.totalUsd, 14.35);
});

await test('pagos_incluidos: lo que la cotización ya incluye (paquete con boleto) no se cobra allá', () => {
  const pagos = [{ id: 1, lugar: 'montana-colores', concepto: 'A', usd_aprox: 8.6, en_total: 1 }, { id: 2, lugar: 'humantay', concepto: 'B', usd_aprox: 5.75, en_total: 1 }];
  const flujo = [dia(1, { se_hace: ['Montaña de Colores'] }), dia(2, { se_hace: ['Laguna Humantay'] })];
  const d = conPagosDestino({ flujo, pagos_incluidos: [1] }, pagos);
  assert.deepEqual(d.flujo.map((x) => x.pagos.map((p) => p.id)), [[], [2]]);
  assert.equal(d.pagosDestino.totalUsd, 5.75);
  assert.equal(conPagosDestino({ flujo, pagos_incluidos: [1, 2] }, pagos).pagosDestino, null);
});

await test('montoTxt', () => {
  assert.equal(montoTxt({ monto_pen: 75, usd_aprox: 20.1 }), 'S/ 75.00 (~USD 20.10)');
  assert.equal(montoTxt({ usd_aprox: 2.3 }), '~USD 2.30');
});

await test('la propuesta generada por el equipo los trae y la página los muestra en el día y al final', async () => {
  const b = pedidoIA();
  const g = await b.ct('POST', `pedidos/${b.pedido}/propuesta`, { body: { con_ia: false } });
  assert.equal(g.status, 200, JSON.stringify(g.j));
  const datos = JSON.parse(b.s.prepare(`SELECT borrador_json FROM ct_propuestas WHERE id = ?`).get(g.j.id).borrador_json);
  assert.ok(datos.pagosDestino.items.length >= 2);
  const html = renderPagina(datos, { slug: 'ana-x', vista: true });
  assert.match(html, /<summary><span>Se paga allá<\/span><small>~USD [\d.]+ allá<\/small><\/summary><div class="pl__c"><div class="dx__b"><ul class="ck ck--punto"><li><i aria-hidden="true"><\/i><span>Ingreso a la Montaña de Colores \(Vinicunca\): ~USD 8.60<\/span><\/li>/);
  // El resumen del final es chico: un párrafo y la lista, sin título propio (Lorenzo, 22/12/2026).
  assert.match(html, /<div class="alla rv"><p><b>Lo que pagas allá<\/b>, aprox\. ~USD 28\.70 por persona\./);
  assert.doesNotMatch(html, /<h4>Lo que pagas allá/);
  // En cada día, "Se paga allá" va debajo de "No incluye".
  const dia = datos.flujo.find((x) => x.t === 'dia' && (x.pagos || []).length);
  dia.no_incluye = ['Almuerzo'];
  const h2 = renderPagina(datos, { slug: 'ana-x', vista: true });
  assert.match(h2, /<span>No incluye y se paga allá<\/span>(?:(?!<\/details>)[\s\S])*?<p class="tl__t">No incluye<\/p>(?:(?!<\/details>)[\s\S])*?<p class="tl__t">Se paga allá<\/p>/);
});

console.log(`pagos-destino: ${n} pruebas OK`);
