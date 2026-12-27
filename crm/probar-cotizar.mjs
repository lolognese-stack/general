// Tests del cálculo de precios del cotizador interno. Correr: node crm/probar-cotizar.mjs
import assert from 'node:assert/strict';
import { temporadaDe, elegirTarifa, aUsd, conMargen, habitaciones, precioLinea, totales, usaPrueba, armarBorrador, sumarDias } from '../functions/_lib/cotizar.js';

let ok = 0;
const t = (nombre, fn) => { try { fn(); ok++; } catch (e) { console.error('FALLA:', nombre, '\n ', e.message); process.exitCode = 1; } };

const VIG = { vigente_desde: '2026-01-01', vigente_hasta: '2027-12-31' };
const tar = (id, cent, desde, hasta, extra = {}) => ({ id, neto_cent: cent, moneda: 'USD', pax_desde: desde, pax_hasta: hasta, temporada: 'todas', es_ilustrativa: 0, ...VIG, ...extra });
const TEMPS = [{ temporada: 'alta', desde_md: '06-01', hasta_md: '08-31' }, { temporada: 'alta', desde_md: '12-20', hasta_md: '01-05' }];
const CONFIG = { margen_pct: 25, tc_pen_por_usd: 3.75, recargo_tarjeta_pct: 6, igv_pct: 18, temporadas: TEMPS };

const cityTour = { id: 1, nombre: 'City Tour Cusco', ciudad: 'Cusco', tipo: 'tour', duracion: 'Medio día', pax_min: 1, precio_es_venta: 0, activo: 1,
  tarifas: [tar(11, 4000, 1, 1), tar(12, 2800, 2, 3), tar(13, 2200, 4, 6), tar(14, 1800, 7, null)] };
const valle = { id: 2, nombre: 'Valle VIP + MP 2D/1N', ciudad: 'Cusco', tipo: 'paquete', duracion: '2D/1N', pax_min: 1, precio_es_venta: 0, activo: 1,
  tarifas: [tar(21, 43000, 2, 3, { temporada: 'baja' }), tar(22, 47300, 2, 3, { temporada: 'alta' })] };
const circuito = { id: 3, nombre: 'Circuito Mágico del Agua', ciudad: 'Lima', tipo: 'entrada', duracion: '2 horas', pax_min: 1, precio_es_venta: 0, activo: 1,
  tarifas: [{ ...tar(31, 1500, 1, null), moneda: 'PEN' }] };
const propio = { id: 4, nombre: 'Humantay (propio)', ciudad: 'Cusco', tipo: 'tour', duracion: 'Día completo', pax_min: 2, precio_es_venta: 1, activo: 1, tarifas: [tar(41, 2700, 2, null)] };
const hotelCusco = { id: 50, nombre: 'Hotel Wayra', ciudad: 'Cusco', categoria: 'confort', precio_es_venta: 0, es_ilustrativo: 0, activo: 1, tarifas: [
  { id: 51, habitacion: 'DBL', neto_cent: 10000, moneda: 'USD', temporada: 'baja', es_ilustrativa: 0, ...VIG },
  { id: 52, habitacion: 'DBL', neto_cent: 13000, moneda: 'USD', temporada: 'alta', es_ilustrativa: 0, ...VIG },
  { id: 53, habitacion: 'SGL', neto_cent: 8500, moneda: 'USD', temporada: 'todas', es_ilustrativa: 0, ...VIG },
  { id: 54, habitacion: 'TPL', neto_cent: 13000, moneda: 'USD', temporada: 'todas', es_ilustrativa: 0, ...VIG }] };
const hotelPrueba = { id: 60, nombre: 'Hotel Ejemplo (prueba)', ciudad: 'Cusco', categoria: 'confort', precio_es_venta: 0, es_ilustrativo: 1, activo: 1, tarifas: [
  { id: 61, habitacion: 'DBL', neto_cent: 9000, moneda: 'USD', temporada: 'todas', es_ilustrativa: 1, ...VIG }] };
const CAT = { servicios: [cityTour, valle, circuito, propio], hoteles: [hotelPrueba, hotelCusco] };

t('temporadas, también cruzando el año', () => {
  assert.equal(temporadaDe('2027-07-15', TEMPS), 'alta');
  assert.equal(temporadaDe('2027-05-31', TEMPS), 'baja');
  assert.equal(temporadaDe('2027-12-31', TEMPS), 'alta');
  assert.equal(temporadaDe('2027-01-03', TEMPS), 'alta');
  assert.equal(temporadaDe('2027-01-06', TEMPS), 'baja');
  assert.equal(temporadaDe('2027-07-15', []), 'baja');
});

t('tramos de pasajeros: 1, 2-3, 4-6, 7+', () => {
  const f = { fecha: '2027-03-10', temporada: 'baja' };
  assert.equal(elegirTarifa(cityTour.tarifas, { ...f, pax: 1 }).id, 11);
  assert.equal(elegirTarifa(cityTour.tarifas, { ...f, pax: 2 }).id, 12);
  assert.equal(elegirTarifa(cityTour.tarifas, { ...f, pax: 3 }).id, 12);
  assert.equal(elegirTarifa(cityTour.tarifas, { ...f, pax: 4 }).id, 13);
  assert.equal(elegirTarifa(cityTour.tarifas, { ...f, pax: 6 }).id, 13);
  assert.equal(elegirTarifa(cityTour.tarifas, { ...f, pax: 7 }).id, 14);
  assert.equal(elegirTarifa(cityTour.tarifas, { ...f, pax: 25 }).id, 14);
  assert.equal(elegirTarifa(valle.tarifas, { ...f, pax: 1 }), null);          // sin tramo para 1
});

t('temporada alta y baja', () => {
  assert.equal(elegirTarifa(valle.tarifas, { pax: 2, fecha: '2027-07-10', temporada: 'alta' }).id, 22);
  assert.equal(elegirTarifa(valle.tarifas, { pax: 2, fecha: '2027-03-10', temporada: 'baja' }).id, 21);
  // Una específica gana sobre 'todas'.
  const ts = [tar(1, 100, 1, null), tar(2, 200, 1, null, { temporada: 'alta' })];
  assert.equal(elegirTarifa(ts, { pax: 2, fecha: '2027-07-10', temporada: 'alta' }).id, 2);
  assert.equal(elegirTarifa(ts, { pax: 2, fecha: '2027-03-10', temporada: 'baja' }).id, 1);
});

t('vigencia, real antes que de prueba, tramo más angosto', () => {
  const ts = [tar(1, 100, 1, null, { es_ilustrativa: 1 }), tar(2, 200, 1, null), tar(3, 300, 2, 3), tar(4, 400, 1, null, { vigente_desde: '2028-01-01', vigente_hasta: '2028-12-31' })];
  assert.equal(elegirTarifa(ts, { pax: 2, fecha: '2027-03-10', temporada: 'baja' }).id, 3);
  assert.equal(elegirTarifa(ts, { pax: 5, fecha: '2027-03-10', temporada: 'baja' }).id, 2);
  assert.equal(elegirTarifa(ts, { pax: 5, fecha: '2028-03-10', temporada: 'baja' }).id, 4);
  assert.equal(elegirTarifa(ts, { pax: 5, fecha: '2025-03-10', temporada: 'baja' }), null);
});

t('cambio de moneda PEN a USD', () => {
  assert.equal(aUsd(1500, 'PEN', 3.75), 400);          // S/ 15 = US$ 4,00
  assert.equal(aUsd(1000, 'PEN', 3.72), 269);          // S/ 10 / 3,72 = 2,688 -> 2,69
  assert.equal(aUsd(1000, 'USD', 3.72), 1000);
  assert.throws(() => aUsd(1000, 'PEN', 0), /tipo de cambio/);
  assert.throws(() => aUsd(1000, 'EUR', 3.7), /Moneda/);
});

t('margen', () => {
  assert.equal(conMargen(10000, 25), 12500);
  assert.equal(conMargen(2800, 20), 3360);
  assert.equal(conMargen(333, 10), 366);                // 366,3 -> 366
  assert.equal(conMargen(1000, 0), 1000);
});

t('habitaciones por cantidad de pasajeros', () => {
  assert.deepEqual(habitaciones(1), { SGL: 1 });
  assert.deepEqual(habitaciones(2), { DBL: 1 });
  assert.deepEqual(habitaciones(3), { TPL: 1 });
  assert.deepEqual(habitaciones(4), { DBL: 2 });
  assert.deepEqual(habitaciones(5), { TPL: 1, DBL: 1 });
});

const ctx = (pax) => ({ catalogo: CAT, config: CONFIG, pax });

t('línea de servicio: tramo por grupo, margen y moneda', () => {
  const l = precioLinea({ tipo: 'tour', servicio_id: 1, pasajeros: 2, fecha: '2027-03-10' }, ctx(2));
  assert.equal(l.neto_cent, 5600); assert.equal(l.venta_cent, 7000); assert.equal(l.margen_pct, 25); assert.equal(l.problema, null);
  const p = precioLinea({ tipo: 'entrada', servicio_id: 3, pasajeros: 4, fecha: '2027-03-10' }, ctx(4));
  assert.equal(p.neto_cent, 1600); assert.equal(p.venta_cent, 2000); assert.equal(p.moneda, 'PEN');
  const alta = precioLinea({ tipo: 'paquete', servicio_id: 2, pasajeros: 2, fecha: '2027-07-10' }, ctx(2));
  assert.equal(alta.neto_cent, 94600); assert.equal(alta.tarifa_id, 22);
});

t('precio propio (ya es de venta): sin margen', () => {
  const l = precioLinea({ tipo: 'tour', servicio_id: 4, pasajeros: 2, fecha: '2027-03-10' }, ctx(2));
  assert.equal(l.neto_cent, 5400); assert.equal(l.venta_cent, 5400); assert.equal(l.margen_pct, 0);
});

t('sin tarifa y mínimo de pasajeros: problema, no inventa precio', () => {
  const l = precioLinea({ tipo: 'paquete', servicio_id: 2, pasajeros: 1, fecha: '2027-03-10' }, ctx(1));
  assert.match(l.problema, /Sin tarifa para 1/); assert.equal(l.neto_cent, 0);
  const m = precioLinea({ tipo: 'tour', servicio_id: 4, pasajeros: 1, fecha: '2027-03-10' }, ctx(1));
  assert.match(m.problema, /desde 2/);
});

t('hotel: noche por noche, cruzando temporada', () => {
  // 30/05 baja, 31/05 baja, 01/06 alta: 100 + 100 + 130 = 330 por habitación, 2 habitaciones
  const l = precioLinea({ tipo: 'hotel', hotel_id: 50, habitacion: 'DBL', unidades: 2, cantidad: 3, fecha: '2027-05-30' }, ctx(4));
  assert.equal(l.neto_cent, 66000); assert.equal(l.venta_cent, 82500);
  const sinTpl = precioLinea({ tipo: 'hotel', hotel_id: 60, habitacion: 'TPL', unidades: 1, cantidad: 2, fecha: '2027-05-30' }, ctx(3));
  assert.match(sinTpl.problema, /Sin tarifa TPL/);
  assert.equal(precioLinea({ tipo: 'hotel', hotel_id: 60, habitacion: 'DBL', unidades: 1, cantidad: 1, fecha: '2027-05-30' }, ctx(2)).es_ilustrativa, 1);
});

t('precios pisados a mano se respetan', () => {
  const n = precioLinea({ tipo: 'tour', servicio_id: 1, pasajeros: 2, fecha: '2027-03-10', pisado_neto: 1, neto_cent: 5000 }, ctx(2));
  assert.equal(n.neto_cent, 5000); assert.equal(n.venta_cent, 6250);
  const v = precioLinea({ tipo: 'tour', servicio_id: 1, pasajeros: 2, fecha: '2027-03-10', pisado_venta: 1, venta_cent: 9999 }, ctx(2));
  assert.equal(v.neto_cent, 5600); assert.equal(v.venta_cent, 9999);
  const sinTarifa = precioLinea({ tipo: 'paquete', servicio_id: 2, pasajeros: 1, fecha: '2027-03-10', pisado_neto: 1, neto_cent: 50000 }, ctx(1));
  assert.equal(sinTarifa.problema, null); assert.equal(sinTarifa.venta_cent, 62500);
  // Solo el precio de venta puesto a mano (sin costo): tampoco queda como "sin tarifa" (caso Saul, 14/12/2026).
  const soloVenta = precioLinea({ tipo: 'paquete', servicio_id: 2, pasajeros: 2, fecha: '2020-01-15', pisado_venta: 1, venta_cent: 82000 }, ctx(2));
  assert.equal(soloVenta.problema, null); assert.equal(soloVenta.venta_cent, 82000);
  const margen = precioLinea({ tipo: 'tour', servicio_id: 1, pasajeros: 2, fecha: '2027-03-10', margen_fijo: 10 }, ctx(2));
  assert.equal(margen.venta_cent, 6160);
  const manual = precioLinea({ tipo: 'manual', neto_cent: 2000, descripcion: 'Cena show' }, ctx(2));
  assert.equal(manual.venta_cent, 2500);
});

t('totales, por persona, IGV y tarjeta', () => {
  const ls = [{ neto_cent: 10000, venta_cent: 12500 }, { neto_cent: 5400, venta_cent: 5400, problema: 'x' }];
  const r = totales(ls, { pax: 2, config: CONFIG });
  assert.equal(r.venta_cent, 17900); assert.equal(r.neto_cent, 15400); assert.equal(r.ganancia_cent, 2500);
  assert.equal(r.venta_por_persona_cent, 8950); assert.equal(r.con_factura_cent, 21122); assert.equal(r.con_tarjeta_cent, 18974);
  assert.equal(r.problemas, 1); assert.equal(r.margen_efectivo_pct, 16.2);
});

t('precios de prueba: tarifa de prueba o configuración sin confirmar', () => {
  assert.equal(usaPrueba([{ es_ilustrativa: 1 }], {}), true);
  assert.equal(usaPrueba([{ es_ilustrativa: 0, precio_es_venta: 0 }], { es_prueba: { margen_pct: 1 } }), true);
  assert.equal(usaPrueba([{ es_ilustrativa: 0, precio_es_venta: 1 }], { es_prueba: { margen_pct: 1 } }), false);
  assert.equal(usaPrueba([{ es_ilustrativa: 0, moneda: 'PEN', precio_es_venta: 1 }], { es_prueba: { tc_pen_por_usd: 1 } }), true);
  assert.equal(usaPrueba([{ es_ilustrativa: 0, precio_es_venta: 0 }], { es_prueba: {} }), false);
});

t('borrador automático: hoteles por destino, servicios por día', () => {
  const pedido = { fecha_inicio: '2027-03-01', fecha_fin: '2027-03-05', pasajeros: 2, categoria_hotel: 'confort',
    destinos: [{ ciudad: 'Lima', noches: 1 }, { ciudad: 'Cusco', noches: 3 }], servicios: [3, 1, 2] };
  const { lineas, avisos, dias } = armarBorrador(pedido, CAT);
  assert.equal(dias, 5);
  assert.deepEqual(avisos.filter((a) => /Lima/.test(a) && /hotel/i.test(a)), []);
  const hotel = lineas.filter((l) => l.tipo === 'hotel');
  // Lima (sin hotel cargado) + Cusco cortado en dos: la noche del día 3 va incluida en el paquete 2D/1N.
  assert.equal(hotel.length, 3);
  const cusco = hotel.filter((l) => l.hotel_id === 50);            // el real antes que el de prueba
  assert.deepEqual(cusco.map((l) => [l.dia, l.cantidad, l.habitacion, l.fecha]), [[2, 1, 'DBL', '2027-03-02'], [4, 1, 'DBL', '2027-03-04']]);
  assert.equal(hotel.find((l) => l.hotel_id === null).dia, 1);
  const dia = (id) => lineas.find((l) => l.servicio_id === id).dia;
  assert.equal(dia(3), 2);                                         // Lima: 1 noche, va el día siguiente (el de salida)
  assert.equal(dia(2), 3);                                         // Cusco (llega el 2, se va el 5): el paquete primero, 3 y 4
  assert.equal(lineas.find((l) => l.servicio_id === 2).fecha, sumarDias('2027-03-01', 2));
  assert.equal(dia(1), 4);                                         // no queda día libre: aviso
  assert.ok(avisos.some((x) => /City Tour Cusco no entra/.test(x)));
  assert.ok(avisos.some((x) => /Valle VIP.*1 noche de alojamiento: se sacó del hotel \(noche del día 3\)/.test(x)));
  assert.ok(!avisos.some((x) => /cobre doble hotel/.test(x)), 'ya se sacó la noche: no hay que pedir que la revisen');
  // Solo Cusco, 3 noches (días 1 a 4): paquete 2-3, Humantay no entra (aviso), el city tour de medio día va la tarde de llegada.
  const c = armarBorrador({ ...pedido, destinos: [{ ciudad: 'Cusco', noches: 3 }], servicios: [1, 2, 4] }, CAT);
  const dc = (id) => c.lineas.find((l) => l.servicio_id === id).dia;
  assert.equal(dc(2), 2); assert.equal(dc(4), 3); assert.equal(dc(1), 1);
  assert.ok(c.avisos.some((x) => /Humantay/.test(x) && /no entra/.test(x)));
  assert.ok(!c.lineas.some((l) => l.tipo !== 'hotel' && l.dia === 4));     // el día 4 es de salida
  // Un paquete de 2 días puede terminar el día de salida (Puno 2 noches: días 1 a 3, paquete 2-3).
  const pu = armarBorrador({ ...pedido, destinos: [{ ciudad: 'Cusco', noches: 2 }], servicios: [2] }, CAT);
  assert.equal(pu.lineas.find((l) => l.servicio_id === 2).dia, 2);
  assert.ok(!pu.avisos.some((x) => /no entra/.test(x)));
  const precio = lineas.map((l) => precioLinea(l, ctx(2)));
  assert.match(precio.find((l) => l.tipo === 'hotel' && !l.hotel_id).problema, /Falta elegir el hotel/);
});

t('borrador: avisos de fechas, servicio fuera de destino y sin fecha', () => {
  const a = armarBorrador({ fecha_inicio: '2027-03-01', fecha_fin: '2027-03-10', pasajeros: 2, categoria_hotel: 'sin_hotel', destinos: [{ ciudad: 'Cusco', noches: 2 }], servicios: [3] }, CAT);
  assert.ok(a.avisos.some((x) => /10 días/.test(x)));
  assert.ok(a.avisos.some((x) => /Lima, que no está/.test(x)));
  assert.equal(a.lineas.filter((l) => l.tipo === 'hotel').length, 0);
  const b = armarBorrador({ pasajeros: 2, destinos: [{ ciudad: 'Cusco', noches: 1 }], servicios: [1] }, CAT);
  assert.ok(b.avisos.some((x) => /fecha de inicio/.test(x)));
  assert.match(precioLinea(b.lineas[0], ctx(2)).problema, /Falta la fecha/);
});

// ---------- pipeline: "Te falta" como lista y excepciones ----------
const { pendientesDe, avisoFechaPasada, excepcionesDe, duenoDe } = await import('../functions/_lib/ct-cotizaciones.js');
const { mensajePase, linkPedido } = await import('../functions/_lib/ct-revision.js');
const lin = (id, extra = {}) => ({ id, dia: 1, tipo: 'tour', servicio_id: 1, descripcion: 'L' + id, venta_cent: 1000, neto_cent: 800, pisado_neto: 0, pisado_venta: 0, es_ilustrativa: 0, sin_confirmar: 0, origen_precio: 'tarifario', problema: null, ...extra });
const TOT = { modo: 'componentes' };

t('pendientes: lista con línea, día y tipo; los avisos no bloquean', () => {
  const ls = [lin(1), lin(2, { problema: 'Sin tarifa para 2 pasajeros', dia: 2 }), lin(3, { es_ilustrativa: 1, origen_precio: 'ilustrativa', dia: 3 }),
    lin(4, { tipo: 'hotel', es_ilustrativa: 1, dia: 1 }), lin(5, { sin_confirmar: 1, origen_precio: 'web', dia: 4 })];
  const pe = pendientesDe({ avisos: JSON.stringify(['No entra el City Tour']), paquete_web_confirmado: 0 }, ls, TOT);
  assert.equal(pe.total, 4);
  assert.deepEqual(pe.items.filter((x) => x.bloquea).map((x) => [x.tipo, x.linea_id, x.dia]), [['sin_precio', 2, 2], ['ilustrativa', 3, 3], ['ejemplo', 4, 1], ['sin_confirmar', 5, 4]]);
  assert.equal(pe.items.find((x) => x.tipo === 'aviso').bloquea, false);
  assert.equal(pe.avisos, 1);
  assert.match(pe.items.find((x) => x.tipo === 'ejemplo').texto, /hotel de ejemplo/);
});

t('pendientes: paquete web sin confirmar cuenta; ejemplo con precio a mano ya no', () => {
  const pe = pendientesDe({ avisos: [], paquete_web_confirmado: 0 }, [lin(1, { es_ilustrativa: 1, pisado_neto: 1 })], { modo: 'paquete_web' });
  assert.equal(pe.total, 1);
  assert.equal(pe.items[0].tipo, 'paquete_web');
  assert.equal(pendientesDe({ avisos: [], paquete_web_confirmado: 1 }, [], { modo: 'paquete_web' }).total, 0);
  // Año mal puesto: se avisa con la fecha que seguramente es, y bloquea la aprobación.
  assert.equal(avisoFechaPasada('2027-01-13', '2026-12-14'), null); assert.equal(avisoFechaPasada(null, '2026-12-14'), null); assert.equal(avisoFechaPasada('2026-12-14', '2026-12-14'), null);
  const fp = avisoFechaPasada('2026-01-13', '2026-12-14');
  assert.match(fp, /13\/01\/2026.*ya pasó.*13\/01\/2027/);
  const pf = pendientesDe({ avisos: [], paquete_web_confirmado: 1 }, [], { modo: 'componentes' }, fp);
  assert.equal(pf.total, 1); assert.equal(pf.fecha, 1); assert.ok(pf.items[0].bloquea);
});

const PED = { pasajeros: 2 }, CFG = { margen_pct: 20 };
t('excepciones: todo del tarifario lo aprueba el equipo, sin versión anterior', () => {
  assert.deepEqual(excepcionesDe([lin(1), lin(2, { servicio_id: 9, descripcion: 'Otro tour' }), lin(3, { tipo: 'manual', descripcion: 'Día libre', venta_cent: 0, neto_cent: 0 })], PED, CFG), []);
});
t('excepciones: grupo de 6, precio a mano, línea manual y margen más bajo las aprueba Goat o Álvaro', () => {
  assert.match(excepcionesDe([lin(1)], { pasajeros: 6 }, CFG).join(), /6 personas/);
  assert.deepEqual(excepcionesDe([lin(1)], { pasajeros: 5 }, CFG), []);
  assert.equal(excepcionesDe([lin(1, { pisado_venta: 1, venta_cent: 900 })], PED, CFG).length, 1);
  assert.equal(excepcionesDe([lin(7, { tipo: 'manual', descripcion: 'Traslado extra' })], PED, CFG).length, 1);
  assert.match(excepcionesDe([lin(1, { margen_fijo: 5 })], PED, CFG).join(), /margen más bajo/);
  assert.deepEqual(excepcionesDe([lin(1, { margen_fijo: 25 })], PED, CFG), []);
});
t('excepciones: un vuelo con número y lo que ya estaba aprobado no se vuelven a pedir', () => {
  assert.deepEqual(excepcionesDe([lin(1, { pisado_neto: 1, numero_vuelo: 'LA2041' })], PED, CFG), []);
  assert.equal(excepcionesDe([lin(1, { pisado_neto: 1, pisado_venta: 1, numero_vuelo: 'LA2041' })], PED, CFG).length, 1);
  const antes = [lin(1, { pisado_venta: 1, venta_cent: 1500 })];
  assert.deepEqual(excepcionesDe(antes, PED, CFG, antes), []);
  assert.equal(excepcionesDe([lin(1, { pisado_venta: 1, venta_cent: 1700 })], PED, CFG, antes).length, 1);
});

t('dueño del pedido según estado', () => {
  assert.equal(duenoDe('en_revision'), 'cotizador');
  for (const e of ['nuevo', 'borrador_listo', 'aprobada', 'enviada']) assert.equal(duenoDe(e), 'equipo');
});

t('mensaje del pase para WhatsApp', () => {
  const link = linkPedido('https://crm.example', 3);
  assert.equal(link, 'https://crm.example/panel-4c1f6a#/cotizaciones/pedido/3');
  const m = mensajePase({ pedido: { nombre: 'Ana', pasajeros: 2, fecha_inicio: '2027-03-01', fecha_fin: '2027-03-08', destinos: [{ ciudad: 'Cusco' }, { ciudad: 'Lima' }] }, revisor: 'Álvaro', nota: 'quiere hotel con vista', urgente: 1, link, pendientes: 2 });
  assert.match(m, /^🔴 URGENTE/);
  assert.match(m, /\*Ana\* · 2 pax · 01\/03 al 08\/03 · Cusco, Lima/);
  assert.match(m, /Te faltan 2 cosas/);
  assert.match(m, /Nota: quiere hotel con vista/);
  assert.ok(m.endsWith(link));
  assert.doesNotMatch(mensajePase({ pedido: { nombre: 'B', pasajeros: 1, destinos: [] }, revisor: 'Álvaro', link, pendientes: 0 }), /URGENTE|Nota|Te faltan/);
});

t('servicio de venta con ganancia: costo = precio - ganancia, venta = precio, sin margen', () => {
  const conGan = { ...propio, id: 5, tarifas: [tar(51, 36500, 1, null, { ganancia_cent: 6000 })] };
  const ctx5 = { catalogo: { servicios: [conGan], hoteles: [] }, config: CONFIG, pax: 2 };
  const l = precioLinea({ tipo: 'paquete', servicio_id: 5, pasajeros: 2, fecha: '2027-03-10' }, ctx5);
  assert.equal(l.venta_cent, 73000);
  assert.equal(l.neto_cent, 61000);
  assert.equal(l.margen_pct, 0);
  assert.equal(totales([l], { pax: 2, config: CONFIG }).ganancia_cent, 12000);
  // sin ganancia conocida queda como antes: neto = venta
  const sinGan = precioLinea({ tipo: 'tour', servicio_id: 4, pasajeros: 2, fecha: '2027-03-10' }, { catalogo: CAT, config: CONFIG, pax: 2 });
  assert.equal(sinGan.neto_cent, sinGan.venta_cent);
  // precio pisado a mano: no se toca con la ganancia
  const pis = precioLinea({ tipo: 'paquete', servicio_id: 5, pasajeros: 2, fecha: '2027-03-10', pisado_neto: 1, neto_cent: 50000 }, ctx5);
  assert.equal(pis.neto_cent, 50000); assert.equal(pis.venta_cent, 50000);
});

t('paquete en base doble: la triple se cobra con la tarifa triple del hotel', () => {
  const pen = (id, hab, soles) => ({ id, habitacion: hab, neto_cent: soles * 100, moneda: 'PEN', temporada: 'todas', es_ilustrativa: 0, ...VIG });
  const vista = { id: 34, nombre: 'Hotel Vista Machupicchu', ciudad: 'Aguas Calientes', precio_es_venta: 1, activo: 1, tarifas: [pen(1, 'SGL', 200), pen(2, 'DBL', 240), pen(3, 'TPL', 280)] };
  const lima = { id: 25, nombre: 'Hotel 3★ Lima', ciudad: 'Lima', precio_es_venta: 1, activo: 1, tarifas: [{ ...tar(4, 7000, null, null), habitacion: 'DBL' }] };
  const conexion = { id: 7, nombre: 'Machu Picchu Conexión 2D/1N', ciudad: 'Cusco', tipo: 'paquete', duracion: '2D/1N', pax_min: 1, precio_es_venta: 1, activo: 1,
    tarifas: [tar(70, 39500, 1, null, { ganancia_cent: 5500 })], hoteles: [{ hotel_id: 34, noches: 1, orden: 0 }] };
  const conLima = { ...conexion, id: 8, hoteles: [{ hotel_id: 25, noches: 2, orden: 0 }, { hotel_id: 34, noches: 1, orden: 1 }] };
  const cat = { servicios: [conexion, conLima], hoteles: [vista, lima] };
  const linea = (id, pax) => precioLinea({ tipo: 'paquete', servicio_id: id, pasajeros: pax, fecha: '2027-03-10' }, { catalogo: cat, config: CONFIG, pax });
  // (240 / 2 − 280 / 3) / 3,75 = 7,11 USD menos por persona en triple
  const dos = linea(7, 2), tres = linea(7, 3), cinco = linea(7, 5);
  assert.equal(dos.venta_cent, 79000); assert.equal(dos.ajuste_hab, null);
  assert.equal(tres.venta_cent, 3 * 39500 - 3 * 711);
  assert.equal(tres.venta_cent - tres.neto_cent, 3 * 5500, 'la ganancia no cambia');
  assert.match(tres.ajuste_hab, /7\.11 menos por persona/);
  assert.equal(cinco.venta_cent, 5 * 39500 - 3 * 711, 'DBL + TPL: solo bajan los 3 de la triple');
  // Lima sin triple cargada: avisa y esas noches quedan en doble; Vista sí se ajusta.
  const l3 = linea(8, 3);
  assert.equal(l3.venta_cent, 3 * 39500 - 3 * 711);
  assert.match(l3.aviso_edad, /Falta tarifa triple de Hotel 3★ Lima/);
  // Un paquete sin hoteles cargados no cambia.
  assert.equal(precioLinea({ tipo: 'paquete', servicio_id: 2, pasajeros: 3, fecha: '2027-03-10' }, { catalogo: CAT, config: CONFIG, pax: 3 }).ajuste_hab, null);
});

console.log(`${ok} tests ok`);
