// Tests de las tarifas por edad del cotizador interno. Correr: node crm/probar-edades.mjs
import assert from 'node:assert/strict';
import { reglaEdadDe, categoriaDe, leerEdades, viajerosDe, viajerosTxt, edadesSolapan } from '../functions/_lib/edades.js';
import { elegirTarifa, precioLinea, totales } from '../functions/_lib/cotizar.js';

let ok = 0;
const t = (nombre, fn) => { try { fn(); ok++; } catch (e) { console.error('FALLA:', nombre, '\n ', e.message); process.exitCode = 1; } };

const VIG = { vigente_desde: '2026-01-01', vigente_hasta: '2027-12-31' };
const tar = (id, cent, extra = {}) => ({ id, neto_cent: cent, moneda: 'USD', pax_desde: 1, pax_hasta: null, temporada: 'todas', es_ilustrativa: 0, edad_desde: null, edad_hasta: null, pct_adulto: null, ...VIG, ...extra });
const CONFIG = { margen_pct: 25, tc_pen_por_usd: 3.75, temporadas: [] };
const FECHA = '2027-03-10';
const lin = (servicio_id, pasajeros, extra = {}) => ({ tipo: 'tren', servicio_id, fecha: FECHA, pasajeros, cantidad: 1, unidades: 1, descripcion: 'x', ...extra });

const perurail = { id: 1, nombre: 'PeruRail Expedition Ollantaytambo - Machu Picchu', ciudad: 'Cusco', tipo: 'tren', precio_es_venta: 0, activo: 1, tarifas: [tar(11, 10000)] };
const incarail = { id: 2, nombre: 'Inca Rail Voyager', ciudad: 'Cusco', tipo: 'tren', precio_es_venta: 0, activo: 1, tarifas: [tar(21, 12000)] };
const incaConNino = { ...incarail, id: 3, tarifas: [tar(21, 12000), tar(22, 7000, { edad_desde: 3, edad_hasta: 11 })] };
const entradaMP = { id: 4, nombre: 'Entrada Machu Picchu', ciudad: 'Cusco', tipo: 'entrada', precio_es_venta: 0, activo: 1, tarifas: [tar(41, 15200)] };
const tour = { id: 5, nombre: 'Montaña de Colores', ciudad: 'Cusco', tipo: 'tour', precio_es_venta: 0, activo: 1, tarifas: [tar(51, 3000)] };
const tourConPct = { ...tour, id: 6, tarifas: [tar(51, 3000), tar(52, 0, { edad_desde: 0, edad_hasta: 4 }), tar(53, 0, { edad_desde: 5, edad_hasta: 11, pct_adulto: 50 })] };
const hotel = { id: 70, nombre: 'Hotel Wayra', ciudad: 'Cusco', categoria: 'confort', precio_es_venta: 0, es_ilustrativo: 0, activo: 1, tarifas: [{ id: 71, habitacion: 'DBL', neto_cent: 10000, moneda: 'USD', temporada: 'todas', es_ilustrativa: 0, ...VIG }] };
const CAT = { servicios: [perurail, incarail, incaConNino, entradaMP, tour, tourConPct], hoteles: [hotel] };
const vj = (adultos, edades) => ({ adultos, edades, total: adultos + edades.length });
const precio = (servicio_id, v, extra) => precioLinea(lin(servicio_id, v.total, extra), { catalogo: CAT, config: CONFIG, pax: v.total, viajeros: v });

t('edades: lectura, "<1", fuera de rango y texto', () => {
  assert.deepEqual(leerEdades('5, 8').edades, [5, 8]);
  assert.deepEqual(leerEdades('<1 2').edades, [0, 2]);
  assert.deepEqual(leerEdades([3, '7 años']).edades, [3, 7]);
  assert.deepEqual(leerEdades('18, 25, x, 4'), { edades: [4], malas: ['18', '25', 'x'] });
  assert.deepEqual(leerEdades('').edades, []);
});

t('viajeros: pedido viejo (solo pasajeros) son adultos; pedido nuevo suma menores', () => {
  assert.deepEqual(viajerosDe({ pasajeros: 3 }), { adultos: 3, edades: [], total: 3 });
  assert.deepEqual(viajerosDe({ adultos: 2, menores: [7, 1], pasajeros: 4 }), { adultos: 2, edades: [7, 1], total: 4 });
  assert.equal(viajerosTxt(vj(2, [7])), '2 adultos y 1 menor (7 años)');
  assert.equal(viajerosTxt(vj(1, [0, 4])), '1 adulto y 2 menores (menos de 1, 4 años)');
});

t('reglas públicas: cada servicio con sus cortes', () => {
  assert.equal(reglaEdadDe(entradaMP).id, 'mp-entrada');
  assert.equal(reglaEdadDe(perurail).id, 'perurail');
  assert.equal(reglaEdadDe(incarail).id, 'inca-rail');
  assert.equal(reglaEdadDe({ tipo: 'tren', nombre: 'Tren a Puno' }).id, 'tren');
  assert.equal(reglaEdadDe({ tipo: 'traslado', nombre: 'Bus Consettur Aguas Calientes' }).id, 'bus-consettur');
  assert.equal(reglaEdadDe(tour), null);
  const mp = reglaEdadDe(entradaMP), tren = reglaEdadDe(perurail), bus = reglaEdadDe({ tipo: 'traslado', nombre: 'Bus Consettur' });
  assert.deepEqual([2, 3, 17, 18].map((e) => categoriaDe(e, mp)), ['gratis', 'menor', 'menor', 'adulto']);
  assert.deepEqual([2, 3, 11, 12, 17].map((e) => categoriaDe(e, tren)), ['gratis', 'menor', 'menor', 'adulto', 'adulto']);
  assert.deepEqual([4, 5, 11, 12].map((e) => categoriaDe(e, bus)), ['gratis', 'menor', 'menor', 'adulto']);
  assert.equal(categoriaDe(9, null), 'menor');
});

t('tarifa con edad: gana sobre la general para esa edad y nunca se elige sin edad', () => {
  const f = { fecha: FECHA, temporada: 'baja', pax: 3 };
  assert.equal(elegirTarifa(incaConNino.tarifas, { ...f, edad: 7 }).id, 22);
  assert.equal(elegirTarifa(incaConNino.tarifas, { ...f, edad: 12 }).id, 21);
  assert.equal(elegirTarifa(incaConNino.tarifas, { ...f, edad: 18 }).id, 21);
  assert.equal(elegirTarifa(incaConNino.tarifas, f).id, 21);   // llamada vieja
  assert.equal(elegirTarifa([tar(1, 100, { edad_desde: 3, edad_hasta: 11 })], f), null);
});

t('PeruRail: 2 adultos + niño de 7 (75%) + bebé de 1 (gratis)', () => {
  const l = precio(1, vj(2, [7, 1]));
  assert.equal(l.problema, null);
  assert.equal(l.neto_cent, 2 * 10000 + 7500 + 0);
  assert.equal(l.venta_cent, Math.round(27500 * 1.25));
  assert.equal(l.aviso_edad, null);
  const d = JSON.parse(l.desglose);
  assert.deepEqual(d.map((g) => [g.c, g.n, g.unit_cent]), [['adulto', 2, 10000], ['menor', 1, 7500], ['gratis', 1, 0]]);
});

t('PeruRail: 12 a 17 pagan como adulto', () => {
  const l = precio(1, vj(1, [12, 17]));
  assert.equal(l.neto_cent, 30000);
  assert.equal(l.aviso_edad, null);
});

t('Inca Rail sin tarifa de niño cargada: se cobra como adulto y avisa; el bebé va gratis', () => {
  const l = precio(2, vj(2, [5, 1]));
  assert.equal(l.neto_cent, 3 * 12000);
  assert.match(l.aviso_edad, /1 menor \(5 años\) sin tarifa de menor cargada: se cobra como adulto/);
  assert.equal(l.problema, null);   // no bloquea
});

t('Inca Rail con tarifa de niño cargada (3 a 11): se usa y no avisa', () => {
  const l = precio(3, vj(2, [5]));
  assert.equal(l.neto_cent, 2 * 12000 + 7000);
  assert.equal(l.aviso_edad, null);
});

t('menores_pct de la configuración reemplaza el 100% de arranque', () => {
  const l = precioLinea(lin(2, 3), { catalogo: CAT, config: { ...CONFIG, menores_pct: 60 }, pax: 3, viajeros: vj(2, [5]) });
  assert.equal(l.neto_cent, 2 * 12000 + 7200);
  assert.match(l.aviso_edad, /60% del adulto/);
});

t('tour sin regla: tarifas de menor cargadas (monto 0 para 0-4 y 50% del adulto de 5 a 11)', () => {
  const l = precio(6, vj(2, [3, 8]), { tipo: 'tour' });
  assert.equal(l.neto_cent, 2 * 3000 + 0 + 1500);
  assert.equal(l.aviso_edad, null);
});

t('tour sin regla ni tarifa de menor: como adulto, con aviso', () => {
  const l = precio(5, vj(1, [10]), { tipo: 'tour' });
  assert.equal(l.neto_cent, 6000);
  assert.match(l.aviso_edad, /sin tarifa de menor cargada/);
});

t('entrada MP: menor de 3 gratis sin aviso; de 3 a 17 sin tarifa cargada avisa', () => {
  const g = precio(4, vj(2, [2]), { tipo: 'entrada' });
  assert.equal(g.neto_cent, 2 * 15200);
  assert.equal(g.aviso_edad, null);
  const m = precio(4, vj(2, [9]), { tipo: 'entrada' });
  assert.equal(m.neto_cent, 3 * 15200);
  assert.match(m.aviso_edad, /sin tarifa de menor/);
});

t('sin menores o con la línea editada a mano: igual que antes', () => {
  const a = precioLinea(lin(1, 3), { catalogo: CAT, config: CONFIG, pax: 3 });
  assert.equal(a.neto_cent, 30000);
  assert.equal(a.desglose, null);
  const b = precioLinea(lin(1, 2), { catalogo: CAT, config: CONFIG, pax: 3, viajeros: vj(2, [7]) });   // la línea dice 2 y el pedido 3: no se reparte
  assert.equal(b.neto_cent, 20000);
  assert.equal(b.desglose, null);
});

t('hotel con menores: precio por habitación y aviso', () => {
  const l = precioLinea({ tipo: 'hotel', hotel_id: 70, habitacion: 'DBL', fecha: FECHA, cantidad: 2, unidades: 1, pasajeros: 2, descripcion: 'h' }, { catalogo: CAT, config: CONFIG, pax: 3, viajeros: vj(2, [4]) });
  assert.equal(l.neto_cent, 20000);
  assert.match(l.aviso_edad, /1 menor: el hotel se cobra por habitación/);
});

t('totales: venta de adultos y de menores', () => {
  const v = vj(2, [7, 1]);
  const lineas = [precio(1, v)];
  const tot = totales(lineas, { pax: v.total, config: CONFIG, viajeros: v });
  assert.equal(tot.venta_cent, lineas[0].venta_cent);
  assert.equal(tot.venta_adultos_cent + tot.venta_menores_cent, tot.venta_cent);
  assert.equal(tot.venta_adultos_cent, Math.round(20000 * 1.25));
  assert.equal(tot.venta_menores_cent, Math.round(7500 * 1.25));
  assert.equal(totales(lineas, { pax: 4, config: CONFIG }).venta_adultos_cent, null);
});

t('tarifas con edad: se pisan solo si cubren una edad en común', () => {
  assert.equal(edadesSolapan({ edad_desde: 3, edad_hasta: 11 }, { edad_desde: 12, edad_hasta: null }), false);
  assert.equal(edadesSolapan({ edad_desde: 3, edad_hasta: 11 }, { edad_desde: 5, edad_hasta: 8 }), true);
  assert.equal(edadesSolapan({ edad_desde: null, edad_hasta: null }, { edad_desde: 3, edad_hasta: 11 }), false);   // la general (adulto) convive con la de menor
  assert.equal(edadesSolapan({ edad_desde: null, edad_hasta: null }, { edad_desde: null, edad_hasta: null }), true);
  assert.equal(edadesSolapan({ edad_desde: 12, edad_hasta: null }, { edad_desde: 3, edad_hasta: 11 }), false);
  assert.equal(edadesSolapan({ edad_desde: 0, edad_hasta: 2 }, { edad_desde: 3, edad_hasta: 11 }), false);
});

console.log(`${ok} tests ok`);
