// Hotel cambiado en un paquete (pedido 42: Luz Garden en vez del Vista): precio, triple y propuesta.
import assert from 'node:assert/strict';
import { precioLinea, cambioHotelPaquete, estadiasPaquete } from '../functions/_lib/cotizar.js';
import { nochesDePaquete } from '../functions/_lib/ct-noches.js';
import { armarDatos, conHotelDelPaquete, conHotelElegidoEnTextos } from '../functions/_lib/ct-propuesta-datos.js';

const tf = (hotel_id, hab, soles) => ({ id: hotel_id * 100 + hab.length, hotel_id, habitacion: hab, temporada: 'todas', neto_cent: soles * 100, moneda: 'PEN', vigente_desde: '2026-01-01', vigente_hasta: '2027-12-31' });
const hoteles = [
  { id: 31, nombre: 'Hotel Luz Garden', ciudad: 'Aguas Calientes', precio_es_venta: 1, activo: 1, tarifas: [tf(31, 'SGL', 200), tf(31, 'DBL', 230), tf(31, 'TPL', 300)] },
  { id: 34, nombre: 'Hotel Vista Machupicchu', ciudad: 'Aguas Calientes', precio_es_venta: 1, activo: 1, tarifas: [tf(34, 'SGL', 200), tf(34, 'DBL', 240), tf(34, 'TPL', 280)] },
];
const serv = { id: 224, nombre: 'VS VIP + MP 2D/1N', tipo: 'paquete', precio_es_venta: 1, noches_incluidas: 1, hoteles: [{ hotel_id: 34, noches: 1, orden: 0 }],
  tarifas: [{ id: 1, servicio_id: 224, temporada: 'todas', pax_desde: 2, pax_hasta: 99, neto_cent: 39500, ganancia_cent: 5000, moneda: 'USD', vigente_desde: '2026-01-01', vigente_hasta: '2027-12-31' }] };
const catalogo = { servicios: [serv], hoteles };
const config = { margen_pct: 20, tc_pen_por_usd: 3.75, temporadas: [] };
const base = { id: 1, tipo: 'paquete', servicio_id: 224, dia: 4, fecha: '2027-04-16', pasajeros: 2, descripcion: serv.nombre };

const sin = precioLinea(base, { catalogo, config, pax: 2 });
assert.equal(sin.venta_cent, 79000);
assert.equal(sin.ajuste_hab, null);

assert.deepEqual(estadiasPaquete(serv, [{ orden: 0, hotel_id: 31 }]).map((e) => [e.hotel_id, e.original_id]), [[31, 34]]);
const con = precioLinea({ ...base, hoteles_paquete: JSON.stringify([{ orden: 0, hotel_id: 31 }]) }, { catalogo, config, pax: 2 });
// S/ 230 − 240 = −10 por habitación doble = −USD 2,67 la línea (−1,33 por persona). La ganancia no cambia.
assert.equal(con.venta_cent, 79000 - 267);
assert.equal(con.venta_cent - con.neto_cent, sin.venta_cent - sin.neto_cent);
assert.match(con.ajuste_hab, /Luz Garden en vez de Hotel Vista/);

// Mismo hotel que el del paquete = sin cambio.
assert.equal(cambioHotelPaquete({ s: serv, catalogo, pasajeros: 2, fecha: base.fecha, tc: 3.75, cambios: [{ orden: 0, hotel_id: 34 }] }).cent, 0);

// Triple (3 pax): baja con la triple del hotel NUEVO. Base 3×395 − 3×(240/2)/3.75 + 300/3.75 = 1185 − 96 + 80.
const t3 = precioLinea({ ...base, pasajeros: 3, hoteles_paquete: [{ orden: 0, hotel_id: 31 }] }, { catalogo, config, pax: 3 });
assert.equal(Math.round(t3.venta_cent / 100), 1185 - 96 + 80);

// Propuesta: el hotel aparte es el elegido.
const out = conHotelDelPaquete([{ ...con, servicio_id: 224, hoteles_paquete: [{ orden: 0, hotel_id: 31 }] }], catalogo, 2, config);
const h = out.find((x) => x.tipo === 'hotel');
assert.equal(h.hotel_id, 31);
assert.equal(out.reduce((a, x) => a + x.venta_cent, 0), con.venta_cent);
// Textos de la ficha y de la IA: el hotel del paquete pasa a ser el elegido (también en minúsculas); sin cambio, quedan igual.
const datos = { dias: [{ pasos: [{ texto: 'Te lleva al Hotel Vista Machupicchu.' }], chips: ['hotel vista machupicchu, en el pueblo'] }], precio: { t: 'noche en Hotel Vista Machupicchu' } };
const vista = { lineas: [{ ...con, hoteles_paquete: [{ orden: 0, hotel_id: 31 }] }] };
const txt = JSON.stringify(conHotelElegidoEnTextos(datos, { vista, catalogo }));
assert.doesNotMatch(txt, /Vista/i);
assert.equal((txt.match(/Hotel Luz Garden/g) || []).length, 3);
assert.deepEqual(conHotelElegidoEnTextos(datos, { vista: { lineas: [base] }, catalogo }), datos);
// Si otra noche del viaje duerme en el Vista, no se toca.
const conVista = { lineas: [...vista.lineas, { tipo: 'hotel', hotel_id: 34, dia: 8 }] };
assert.match(JSON.stringify(conHotelElegidoEnTextos(datos, { vista: conVista, catalogo })), /Vista Machupicchu/);

// Qué noche va en cada hotel (pedido 47: 6 noches en el Auri y 1 en el Vista, que es la segunda, no la séptima).
const auri = { id: 32, nombre: 'Hotel Boutique Auri', ciudad: 'Cusco', activo: 1, tarifas: [] };
const completo = { id: 226, tipo: 'paquete', hoteles: [{ hotel_id: 32, noches: 3, orden: 0 }, { hotel_id: 34, noches: 1, orden: 1 }] };
const paso = (texto) => ({ titulo: 'Noche', texto });
const ficha = { dias_detalle: [{ dia: 2, pasos: [paso('Nuestro personal te lleva al Hotel Vista Machupicchu.')] }, { dia: 4, pasos: [paso('Noche en Santa Teresa, en un hotel sencillo.')] }] };
const cat2 = { hoteles: [...hoteles, auri] };
const nn = nochesDePaquete(completo, { catalogo: cat2, ficha, dias: 6 });
assert.deepEqual(nn.noches.map((x) => (x.hotel ? x.hotel.id : x.ciudad)), [32, 34, 32, 'Santa Teresa', 32]);
assert.equal(nn.seguro, true);
// Sin ficha, el orden del tarifario; y si no alcanza para todas las noches, lo dice.
const sf = nochesDePaquete(completo, { catalogo: cat2, dias: 6 });
assert.deepEqual(sf.noches.map((x) => x.hotel && x.hotel.id), [32, 32, 32, 34, null]);
assert.equal(sf.seguro, false);

// En la propuesta, un bloque por estadía: Cusco, Aguas Calientes y Cusco otra vez al volver.
const servC = { ...completo, nombre: 'Cusco Completo', duracion: '6D/5N', web_id: 'cc', precio_es_venta: 1, tarifas: [] };
const linea = { id: 1, tipo: 'paquete', servicio_id: 226, dia: 1, orden: 0, descripcion: 'Cusco Completo', cantidad: 1, pasajeros: 2, venta_cent: 100000 };
const v6 = { cotizacion: { version: 1, estado: 'borrador', config: {} }, lineas: [linea], totales: { venta_cent: 100000, modo: 'componentes' }, pendientes: {},
  pedido: { id: 9, nombre: 'Ana', pasajeros: 2, adultos: 2, menores: [], fecha_inicio: '2027-04-01', dias: 6, destinos: [{ ciudad: 'Cusco', noches: 4 }, { ciudad: 'Aguas Calientes', noches: 1 }] } };
const web6 = [{ id: 'cc', titulo: 'Cusco Completo', activo: 1, fotos: [], ...ficha }];
const bloques = armarDatos({ vista: v6, catalogo: { hoteles: cat2.hoteles, servicios: [servC] }, web: web6, hoy: '2026-12-22' }).flujo.filter((x) => x.t === 'hotel');
assert.deepEqual(bloques.map((x) => [x.dia, x.nombre, x.noches]), [[1, 'Hotel Boutique Auri', 1], [2, 'Hotel Vista Machupicchu', 1], [3, 'Hotel Boutique Auri', 2]]);
assert.notEqual(bloques[0].foto, bloques[2].foto);
console.log('hotel del paquete: ok');
