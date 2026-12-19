// Pre-pedido día por día -> líneas (functions/_lib/ct-plan.js). Uso: node crm/probar-plan.mjs
import assert from 'node:assert/strict';
import { leerPlan, revisarPlan, destinosDePlan, armarDesdePlan, precargarPlan, planDePaquete, planEsPaquete, completarMedios, sugerirParaLibres, paqueteDeServicio, paquetesDelTarifario, ponerPaqueteEnPlan } from '../functions/_lib/ct-plan.js';
import { paqueteEnItinerario } from '../functions/_lib/ct-dias.js';
let n = 0;
const pendientes = [];
const test = (nombre, fn) => pendientes.push(Promise.resolve().then(fn).then(() => { n++; }, (e) => { console.error(`FALLA: ${nombre}\n`, e.message); process.exitCode = 1; }));

// Catálogo chico, con los mismos nombres que el tarifario real.
const tarifa = (usd) => [{ id: 1, neto_cent: usd * 100, moneda: 'USD', pax_desde: 1, pax_hasta: null, temporada: 'todas', vigente_desde: '2026-01-01', vigente_hasta: '2027-12-31', es_ilustrativa: 0 }];
const S = (id, nombre, ciudad, tipo, duracion, extra = {}) => ({ id, nombre, ciudad, tipo, duracion, activo: 1, precio_es_venta: 1, noches_incluidas: 0, tarifas: tarifa(50), ...extra });
const catalogo = {
  servicios: [
    S(1, 'City Tour Cusco', 'Cusco', 'tour', 'Medio día', { web_id: 'city-tour' }),
    S(2, 'Valle Sagrado VIP + Machu Picchu 2D/1N', 'Cusco', 'paquete', '2D/1N', { noches_incluidas: 1, termina_en: 'Cusco', hoteles: [{ hotel_id: 3, noches: 1, orden: 0 }] }),
    S(204, 'Paquete Cusco Tradicional 5D/4N', 'Cusco', 'paquete', '5D/4N', { noches_incluidas: 4, hoteles: [{ hotel_id: 2, noches: 4, orden: 0 }] }),
    S(23, 'Recojo aeropuerto de Lima', 'Lima', 'traslado', 'Privado'),
    S(24, 'Traslado aeropuerto de Lima', 'Lima', 'traslado', 'Privado'),
    S(25, 'Recojo aeropuerto de Cusco', 'Cusco', 'traslado', 'Privado'),
    S(26, 'Traslado aeropuerto de Cusco', 'Cusco', 'traslado', 'Privado'),
    S(31, 'Cusco - Puno Ruta del Sol 2D/1N', 'Cusco', 'paquete', '2D/1N', { termina_en: 'Puno', noches_incluidas: 1 }),
    S(33, 'Valle Sagrado VIP + Maras Moray', 'Cusco', 'tour', 'Full day', { web_id: 'valle-vip' }),
    S(92, 'Machu Picchu desde Aguas Calientes (tren Expedition) + regreso a Cusco', 'Aguas Calientes', 'paquete', 'Día completo', { termina_en: 'Cusco' }),
    S(150, 'Montaña Palccoyo', 'Cusco', 'tour', 'Full day', { tarifas: [] }),
    S(202, 'Tren Ollantaytambo ↔ Aguas Calientes', 'Cusco', 'tren', 'Por tramo', { tarifas: tarifa(75) }),
  ],
  hoteles: [
    { id: 1, nombre: 'Hotel Lima', ciudad: 'Lima', categoria: 'confort', activo: 1, es_ilustrativo: 0, tarifas: [] },
    { id: 2, nombre: 'Hotel Cusco', ciudad: 'Cusco', categoria: 'confort', activo: 1, es_ilustrativo: 0, tarifas: [] },
    { id: 3, nombre: 'Hotel Aguas', ciudad: 'Aguas Calientes', categoria: 'confort', activo: 1, es_ilustrativo: 0, tarifas: [] },
    { id: 4, nombre: 'Hotel Puno', ciudad: 'Puno', categoria: 'confort', activo: 1, es_ilustrativo: 0, tarifas: [] },
  ],
};
const web = [
  { id: 'valle-vip', tipo: 'tour', nombre: 'Valle Sagrado VIP + Maras Moray', ciudad_base: 'Cusco', dias: 1, ciudades: ['Cusco'],
    dias_detalle: [{ dia: 1, ciudad: 'Cusco', titulo: 'Cusco – Chinchero – Moray – Maras – Urubamba – Ollantaytambo – Pisac – Cusco', pasos: '[]' }] },
  { id: 'city-tour', tipo: 'tour', nombre: 'City Tour Cusco', ciudad_base: 'Cusco', dias: 1, ciudades: ['Cusco'], dias_detalle: [{ dia: 1, ciudad: 'Cusco', titulo: 'Cusco' }] },
  { id: 'cusco-3d', tipo: 'paquete', nombre: 'Cusco Tradicional 3D/2N', ciudad_base: 'Cusco', dias: 3, ciudades: ['Cusco'], precio_web_cent: 30000,
    dias_detalle: [{ dia: 1, ciudad: 'Cusco', titulo: 'City Tour' }, { dia: 2, ciudad: 'Cusco', titulo: 'Valle' }, { dia: 3, ciudad: 'Cusco', titulo: 'Salida' }] },
];
const rutas = [
  { id: 1, desde: 'Lima', hasta: 'Cusco', medio: 'avion' },
  { id: 2, desde: 'Cusco', hasta: 'Puno', medio: 'bus_turistico', servicio_id: 31, nota: 'Ruta del Sol' },
  { id: 3, desde: 'Cusco', hasta: 'Aguas Calientes', medio: 'tren', servicio_id: 202, punto_desde: 'Ollantaytambo' },
  { id: 4, desde: 'Lima', hasta: 'Puno', medio: 'avion', punto_hasta: 'Juliaca' },
];
const pedido = { pasajeros: 2, fecha_inicio: '2027-03-10' };
const dia = (desde, hasta, medio, tours = []) => ({ desde, hasta, medio, tours });
const armar = (dias, extra = {}) => {
  const { errores, plan } = leerPlan({ hoteles: true, nivel: 'confort', ...extra, dias });
  assert.deepEqual(errores, []);
  assert.deepEqual(revisarPlan(plan, { catalogo, web }), []);
  return armarDesdePlan({ pedido, plan, catalogo, web, rutas });
};
const desc = (r, d) => r.lineas.filter((l) => l.dia === d).map((l) => l.descripcion);
const noHotel = (r, d) => r.lineas.filter((l) => l.dia === d && l.tipo !== 'hotel').map((l) => l.descripcion);

test('Lima → Cusco con 2D/1N: traslados del vuelo, y el 2D/1N sin tren duplicado ni noche de hotel en Aguas', () => {
  const r = armar([dia('Llegada', 'Lima', 'avion'), dia('Lima', 'Cusco', 'avion'), dia('Cusco', 'Aguas Calientes', 'incluido', [{ servicio_id: 2 }]), dia('Aguas Calientes', 'Cusco', 'incluido', [{ parte: 2, de: 2 }]), dia('Cusco', 'Lima', 'avion')]);
  assert.deepEqual(desc(r, 1).filter((x) => !/Hotel/.test(x)), ['Recojo aeropuerto de Lima']);
  assert.deepEqual(noHotel(r, 2), ['Traslado aeropuerto de Lima', 'Vuelo Lima → Cusco', 'Recojo aeropuerto de Cusco']);
  assert.deepEqual(noHotel(r, 3), ['Valle Sagrado VIP + Machu Picchu 2D/1N']);
  assert.deepEqual(noHotel(r, 4), []);
  assert.equal(r.lineas.some((l) => l.tipo === 'hotel' && l.dia === 3), false, 'la noche en Aguas la trae el 2D/1N');
  assert.deepEqual(noHotel(r, 5), ['Traslado aeropuerto de Cusco', 'Vuelo Cusco → Lima'], 'el último día no hay recojo en Lima: es conexión');
  assert.equal(r.lineas.find((l) => /^Vuelo Lima/.test(l.descripcion)).sin_confirmar, 1, 'vuelo sin servicio = A confirmar');
  assert.ok(!r.lineas.some((l) => /Tren/.test(l.descripcion)));
});

test('Vuelo con aerolínea y número: la línea del vuelo y el recojo llevan el número aparte', () => {
  const d2 = { ...dia('Lima', 'Cusco', 'avion'), vuelo: { aerolinea: 'LATAM', numero: 'la 2047', hora: '10:30' } };
  const r = armar([dia('Llegada', 'Lima', 'avion'), d2, dia('Cusco', 'Lima', 'avion')]);
  const v = r.lineas.find((l) => /^Vuelo Lima/.test(l.descripcion));
  assert.equal(v.aerolinea, 'LATAM'); assert.equal(v.numero_vuelo, 'LA2047');
  assert.equal(r.lineas.find((l) => /^Recojo aeropuerto de Cusco/.test(l.descripcion)).numero_vuelo, 'LA2047');
  assert.equal(r.lineas.find((l) => /^Traslado aeropuerto de Lima/.test(l.descripcion) && l.dia === 2).numero_vuelo, undefined);
});

test('Valle VIP que pasa por Ollantaytambo + noche en Aguas: solo el tren', () => {
  const r = armar([dia('Llegada', 'Cusco', 'avion'), dia('Cusco', 'Aguas Calientes', 'tren', [{ servicio_id: 33 }]), dia('Aguas Calientes', 'Cusco', 'incluido', [{ servicio_id: 92 }]), dia('Cusco', 'Salida', 'avion')]);
  assert.deepEqual(noHotel(r, 2), ['Valle Sagrado VIP + Maras Moray', 'Tren Ollantaytambo → Aguas Calientes']);
  assert.equal(r.lineas.find((l) => /^Tren/.test(l.descripcion)).servicio_id, 202);
  assert.deepEqual(noHotel(r, 3), ['Machu Picchu desde Aguas Calientes (tren Expedition) + regreso a Cusco'], 'el 92 termina en Cusco: sin traslado');
  assert.deepEqual(noHotel(r, 4), ['Traslado aeropuerto de Cusco']);
});

test('City Tour + noche en Aguas: traslado a Ollantaytambo (A confirmar) + tren', () => {
  const r = armar([dia('Llegada', 'Cusco', 'avion'), dia('Cusco', 'Aguas Calientes', 'tren', [{ servicio_id: 1 }]), dia('Aguas Calientes', 'Cusco', 'tren'), dia('Cusco', 'Salida', 'avion')]);
  assert.deepEqual(noHotel(r, 2), ['City Tour Cusco', 'Traslado Cusco → Ollantaytambo', 'Tren Ollantaytambo → Aguas Calientes']);
  assert.deepEqual(noHotel(r, 3), ['Tren Aguas Calientes → Ollantaytambo', 'Traslado Ollantaytambo → Cusco']);
});

test('Cusco → Puno con Ruta del Sol como tour: sin bus extra', () => {
  const r = armar([dia('Llegada', 'Cusco', 'avion'), dia('Cusco', 'Puno', 'incluido', [{ servicio_id: 31 }]), dia('Puno', 'Salida', 'avion')]);
  assert.deepEqual(noHotel(r, 2), ['Bus turístico Cusco → Puno (Ruta del Sol)']);
  assert.equal(r.lineas.find((l) => l.dia === 2 && l.tipo !== 'hotel').servicio_id, 31);
  assert.deepEqual(noHotel(r, 3), ['Traslado hotel → aeropuerto de Juliaca'], 'Puno vuela por Juliaca');
});

test('Ruta del Sol al revés (Puno → Cusco) elegida como tour: es el viaje, sin bus duplicado ni noche quitada', () => {
  const r = armar([dia('Llegada', 'Puno', 'avion'), dia('Puno', 'Cusco', 'incluido', [{ servicio_id: 31 }]), dia('Cusco', 'Salida', 'avion')]);
  assert.deepEqual(noHotel(r, 2), ['Bus turístico Puno → Cusco (Ruta del Sol)']);
  assert.ok(r.lineas.some((l) => l.tipo === 'hotel' && l.dia === 2), 'la noche en Cusco sigue');
});

test('Cusco → Puno sin tour: la ruta pone la Ruta del Sol con su precio', () => {
  const r = armar([dia('Llegada', 'Cusco', 'avion'), dia('Cusco', 'Puno', 'bus_turistico'), dia('Puno', 'Salida', 'avion')]);
  const bus = r.lineas.find((l) => /^Bus turístico/.test(l.descripcion));
  assert.equal(bus.descripcion, 'Bus turístico Cusco → Puno (Ruta del Sol)');
  assert.equal(bus.servicio_id, 31);
  assert.equal(r.lineas.filter((l) => l.dia === 2 && /terminal/.test(l.descripcion)).length, 0, 'el bus turístico recoge y deja en el hotel');
});

test('Hoteles No: cero líneas de hotel', () => {
  const r = armar([dia('Llegada', 'Lima', 'avion'), dia('Lima', 'Cusco', 'avion'), dia('Cusco', 'Cusco', null, [{ servicio_id: 1 }]), dia('Cusco', 'Salida', 'avion')], { hoteles: false });
  assert.equal(r.lineas.filter((l) => l.tipo === 'hotel').length, 0);
});

test('Hoteles Sí: una línea por noche y ciudad (habitación doble para 2)', () => {
  const r = armar([dia('Llegada', 'Lima', 'avion'), dia('Lima', 'Cusco', 'avion'), dia('Cusco', 'Cusco'), dia('Cusco', 'Salida', 'avion')]);
  const h = r.lineas.filter((l) => l.tipo === 'hotel').map((l) => `${l.dia}:${l.hotel_id}×${l.cantidad}`);
  assert.deepEqual(h, ['1:1×1', '2:2×2']);
  assert.deepEqual(r.destinos, [{ ciudad: 'Lima', noches: 1 }, { ciudad: 'Cusco', noches: 2 }]);
});

test('ruta que no está en la tabla: hay que elegir el medio (ámbar)', () => {
  const { plan } = leerPlan({ dias: [dia('Llegada', 'Arequipa', 'avion'), dia('Arequipa', 'Nazca', null), dia('Nazca', 'Salida', 'avion')] });
  completarMedios(plan, { catalogo, web, rutas });
  assert.equal(plan.dias[1].medio, null);
  assert.match(revisarPlan(plan, { catalogo, web }).join(), /día 2: elegí cómo va de Arequipa a Nazca/);
  plan.dias[1].medio = 'bus';
  const r = armarDesdePlan({ pedido, plan, catalogo, web, rutas });
  assert.equal(r.lineas.find((l) => /^Bus Arequipa/.test(l.descripcion)).sin_confirmar, 1);
});

test('lo no reconocido en ámbar bloquea; "dejar A confirmar" lo deja pasar sin precio', () => {
  const amb = leerPlan({ dias: [dia('Llegada', 'Cusco', 'avion', [{ texto: 'Mountain View', pendiente: true }]), dia('Cusco', 'Salida', 'avion')] });
  assert.match(amb.errores.join(), /elegí un tour para "Mountain View"/);
  const r = armar([dia('Llegada', 'Cusco', 'avion', [{ texto: 'Mountain View' }]), dia('Cusco', 'Salida', 'avion')]);
  const l = r.lineas.find((x) => x.descripcion === 'Mountain View');
  assert.equal(l.sin_confirmar, 1); assert.equal(l.venta_cent, 0);
});

test('tour sin tarifa = A confirmar (con su servicio, para la foto y las noches)', () => {
  const r = armar([dia('Llegada', 'Cusco', 'avion'), dia('Cusco', 'Cusco', null, [{ servicio_id: 150 }]), dia('Cusco', 'Salida', 'avion')]);
  const l = r.lineas.find((x) => x.descripcion === 'Montaña Palccoyo');
  assert.equal(l.tipo, 'manual'); assert.equal(l.sin_confirmar, 1); assert.equal(l.servicio_id, 150);
});

test('día sin tour = Día libre: no se rellena', () => {
  const r = armar([dia('Llegada', 'Cusco', 'avion'), dia('Cusco', 'Cusco'), dia('Cusco', 'Cusco'), dia('Cusco', 'Salida', 'avion')]);
  assert.deepEqual(noHotel(r, 2), []); assert.deepEqual(noHotel(r, 3), []);
});

test('validación: días encadenados, Llegada/Salida en su lugar, tour largo que no entra', () => {
  assert.match(leerPlan({ dias: [dia('Llegada', 'Lima'), dia('Cusco', 'Cusco')] }).errores.join(), /sale de Cusco pero el día 1 termina en Lima/);
  assert.match(leerPlan({ dias: [dia('Lima', 'Lima'), dia('Llegada', 'Cusco')] }).errores.join(), /"Llegada" va solo en el día 1/);
  const { plan } = leerPlan({ dias: [dia('Llegada', 'Cusco', 'avion', [{ servicio_id: 2 }])] });
  assert.match(revisarPlan(plan, { catalogo, web }).join(), /dura 2 días/);
});

test('paquete intacto: precio del paquete; paquete tocado: componentes', () => {
  const p = web.find((x) => x.id === 'cusco-3d');
  const plan = planDePaquete(p);
  assert.equal(planEsPaquete(plan, p), true);
  const r = armarDesdePlan({ pedido, plan, catalogo, web, rutas });
  assert.equal(r.precio_modo, 'paquete_web'); assert.equal(r.paquete_web_cent, 60000);
  const tocado = JSON.parse(JSON.stringify(plan)); tocado.dias[1].tours.push({ servicio_id: 1 });
  assert.equal(planEsPaquete(tocado, p), false);
  const r2 = armarDesdePlan({ pedido, plan: tocado, catalogo, web, rutas });
  assert.equal(r2.precio_modo, 'componentes');
  assert.ok(r2.lineas.some((l) => l.web_producto_id === 'cusco-3d' && l.web_dia === 2 && l.sin_confirmar));
});

test('precarga del chat (Saul): días Desde → Hasta, tours elegidos y lo desconocido en ámbar', () => {
  const plan = precargarPlan({ destinos: [{ ciudad: 'Cusco', noches: 2 }, { ciudad: 'Aguas Calientes', noches: 1 }, { ciudad: 'Cusco', noches: 2 }], dias: 6, categoria_hotel: 'sin_hotel',
    excursiones: ['City Tour Cusco (día 1)', 'Mountain View con picnic en Maras (día 2)', 'Valle Sagrado Maras Moray (día 3)', 'Machu Picchu (día 4)', 'Palccoyo (día 5)'] }, { catalogo, web, rutas });
  assert.equal(plan.hoteles, false);
  assert.deepEqual(plan.dias.map((d) => `${d.desde}>${d.hasta}`), ['Llegada>Cusco', 'Cusco>Cusco', 'Cusco>Aguas Calientes', 'Aguas Calientes>Cusco', 'Cusco>Cusco', 'Cusco>Lima']);
  assert.deepEqual(plan.dias[0].tours, [{ servicio_id: 1 }]);
  assert.deepEqual(plan.dias[1].tours, [{ texto: 'Mountain View con picnic en Maras', pendiente: true }]);
  assert.deepEqual(plan.dias[2].tours, [{ servicio_id: 33 }]);
  assert.deepEqual(plan.dias[3].tours, [{ servicio_id: 92 }]);
  assert.deepEqual(plan.dias[4].tours, [{ servicio_id: 150 }]);
  assert.deepEqual(plan.dias.map((d) => d.medio), ['avion', null, 'tren', 'incluido', null, 'avion']);
});

test('precarga: Palccoyo no se confunde con otra montaña si no hay coincidencia segura', () => {
  const cat = { ...catalogo, servicios: catalogo.servicios.filter((s) => s.id !== 150).concat([S(3, 'Montaña de 7 Colores', 'Cusco', 'tour', 'Full day')]) };
  const plan = precargarPlan({ destinos: [{ ciudad: 'Cusco', noches: 2 }], excursiones: ['Montaña de Colores de Palccoyo (día 2)'] }, { catalogo: cat, web, rutas });
  assert.equal(plan.dias[1].tours[0].pendiente, true);
});

test('destinos derivados: la última ciudad nueva queda sin noche; Lima de conexión no', () => {
  assert.deepEqual(destinosDePlan({ dias: [dia('Llegada', 'Cusco'), dia('Cusco', 'Puno'), dia('Puno', 'Arequipa')] }), [{ ciudad: 'Cusco', noches: 1 }, { ciudad: 'Puno', noches: 1 }, { ciudad: 'Arequipa', noches: 0 }]);
  assert.deepEqual(destinosDePlan({ dias: [dia('Llegada', 'Cusco'), dia('Cusco', 'Lima')] }), [{ ciudad: 'Cusco', noches: 1 }]);
});

test('sugerir tours solo en los días libres de verdad', async () => {
  const { plan } = leerPlan({ dias: [dia('Llegada', 'Cusco', 'avion'), dia('Cusco', 'Cusco'), dia('Cusco', 'Cusco', null, [{ servicio_id: 1 }]), dia('Cusco', 'Salida', 'avion')] });
  const r = await sugerirParaLibres({ plan, lineasActuales: [{ dia: 3, tipo: 'tour', servicio_id: 1, descripcion: 'City Tour Cusco' }], pedido, catalogo, web });
  assert.deepEqual(r.lineas.map((l) => l.dia), [2]);
  assert.notEqual(r.lineas[0].servicio_id, 1, 'no repite un tour que ya está');
});

// ---------- "+ Paquete desde este día" ----------
const seisDias = () => leerPlan({ hoteles: true, nivel: 'confort', dias: [dia('Llegada', 'Lima', 'avion'), dia('Lima', 'Cusco', 'avion'), dia('Cusco', 'Cusco'),
  dia('Cusco', 'Cusco', null, [{ servicio_id: 1 }]), dia('Cusco', 'Cusco'), dia('Cusco', 'Lima', 'avion')] }).plan;
const paq = (id) => paqueteDeServicio(catalogo.servicios.find((s) => s.id === id), { catalogo, web });

test('paquete del tarifario: noches según sus hoteles y dónde termina', () => {
  assert.deepEqual(paq(2).hastas, ['Aguas Calientes', 'Cusco']);
  assert.deepEqual(paq(204).hastas, ['Cusco', 'Cusco', 'Cusco', 'Cusco', 'Cusco']);
  assert.deepEqual(paq(31).hastas, ['Puno', 'Puno'], 'sin hoteles ni ficha: duerme donde termina');
  assert.deepEqual(paquetesDelTarifario({ catalogo, web }).map((p) => p.servicio_id).sort(), [2, 204, 31]);
});

test('paquete desde el día 3 que alarga el viaje: 6 → 8 días, el último sigue último, avisa lo pisado', () => {
  const r = ponerPaqueteEnPlan(seisDias(), 3, paq(204));
  assert.equal(r.error, undefined);
  assert.equal(r.de, 6); assert.equal(r.a, 8);
  assert.deepEqual(r.ocupados, [4], 'el día 4 tenía el City Tour');
  assert.deepEqual(r.plan.dias.map((d) => `${d.desde}>${d.hasta}`), ['Llegada>Lima', 'Lima>Cusco', 'Cusco>Cusco', 'Cusco>Cusco', 'Cusco>Cusco', 'Cusco>Cusco', 'Cusco>Cusco', 'Cusco>Lima']);
  assert.deepEqual(r.plan.dias[2].tours, [{ servicio_id: 204 }]);
  assert.deepEqual(r.plan.dias.slice(3, 7).map((d) => d.tours), [2, 3, 4, 5].map((k) => [{ parte: k, de: 5 }]));
  assert.equal(r.plan.dias[7].medio, 'avion', 'el vuelo de regreso queda');
  // Armado: el paquete es una sola línea, sin hotel en sus 4 noches ni traslados adentro; vuelve el hotel la última noche.
  const { errores, plan } = leerPlan(r.plan);
  assert.deepEqual(errores, []);
  assert.deepEqual(revisarPlan(plan, { catalogo, web }), []);
  const a = armarDesdePlan({ pedido, plan, catalogo, web, rutas });
  assert.equal(a.lineas.filter((l) => l.servicio_id === 204).length, 1);
  assert.equal(a.lineas.find((l) => l.servicio_id === 204).dia, 3);
  const noches = new Set(a.lineas.filter((l) => l.tipo === 'hotel').flatMap((h) => Array.from({ length: h.cantidad }, (_, k) => h.dia + k)));
  assert.deepEqual([...noches].sort((x, y) => x - y), [1, 2, 7], 'Lima, Cusco antes del paquete y la noche después');
  assert.deepEqual([3, 4, 5, 6, 7].flatMap((d) => noHotel(a, d)), ['Paquete Cusco Tradicional 5D/4N']);
});

test('paquete que entra en el viaje: no alarga, cambia las ciudades y el día siguiente sale de donde termina', () => {
  const r = ponerPaqueteEnPlan(seisDias(), 3, paq(2));
  assert.equal(r.a, 6);
  assert.deepEqual(r.ocupados, [4]);
  assert.deepEqual(r.plan.dias.slice(2, 5).map((d) => `${d.desde}>${d.hasta}:${d.medio}`), ['Cusco>Aguas Calientes:incluido', 'Aguas Calientes>Cusco:incluido', 'Cusco>Cusco:null']);
  const a = armarDesdePlan({ pedido, plan: leerPlan(r.plan).plan, catalogo, web, rutas });
  assert.deepEqual(noHotel(a, 3).concat(noHotel(a, 4)), ['Valle Sagrado VIP + Machu Picchu 2D/1N']);
  assert.ok(!a.lineas.some((l) => l.tipo === 'hotel' && l.dia <= 3 && l.dia + l.cantidad > 3), 'la noche en Aguas Calientes la trae el paquete');
});

test('paquete desde el último día o en un Pre-pedido nuevo de un solo día', () => {
  const r = ponerPaqueteEnPlan(seisDias(), 6, paq(2));
  assert.equal(r.a, 8);
  assert.deepEqual(r.ocupados, []);
  assert.deepEqual(r.plan.dias.slice(5).map((d) => `${d.desde}>${d.hasta}`), ['Cusco>Aguas Calientes', 'Aguas Calientes>Cusco', 'Cusco>Lima']);
  const nuevo = ponerPaqueteEnPlan({ hoteles: true, nivel: 'confort', dias: [{ dia: 1, desde: 'Llegada', hasta: '', medio: 'avion', tours: [] }] }, 1, paq(2));
  assert.deepEqual(nuevo.plan.dias.map((d) => `${d.desde}>${d.hasta}:${d.medio}`), ['Llegada>Aguas Calientes:avion', 'Aguas Calientes>Cusco:incluido', 'Cusco>:null']);
});

test('paquete: no arranca en medio de otro tour de varios días y saca las partes de lo que pisa', () => {
  const { plan } = leerPlan({ dias: [dia('Llegada', 'Cusco', 'avion'), dia('Cusco', 'Aguas Calientes', 'incluido', [{ servicio_id: 2 }]), dia('Aguas Calientes', 'Cusco', 'incluido', [{ parte: 2, de: 2 }]), dia('Cusco', 'Cusco'), dia('Cusco', 'Salida', 'avion')] });
  assert.match(ponerPaqueteEnPlan(plan, 3, paq(2)).error, /parte de un tour/);
  const r = ponerPaqueteEnPlan(plan, 2, paq(31));
  assert.deepEqual(r.ocupados, [2, 3]);
  assert.ok(!r.plan.dias.some((d) => d.tours.some((t) => t.parte && t.de === 2 && d.dia > 3)));
});

test('Itinerario: paquete desde el día 3 que alarga — borra lo pisado, corre el último día y sus líneas', () => {
  const lineas = [
    { id: 1, dia: 1, tipo: 'hotel', cantidad: 1, descripcion: 'Hotel Lima' },
    { id: 2, dia: 2, tipo: 'hotel', cantidad: 4, descripcion: 'Hotel Cusco' },
    { id: 3, dia: 4, tipo: 'tour', servicio_id: 1, descripcion: 'City Tour Cusco' },
    { id: 4, dia: 6, tipo: 'traslado', descripcion: 'Traslado aeropuerto de Cusco' },
  ];
  const destinos = [{ ciudad: 'Lima', noches: 1 }, { ciudad: 'Cusco', noches: 4 }];
  const r = paqueteEnItinerario({ dia: 3, paq: paq(204), lineas, destinos, plan: seisDias(), servicioDe: (id) => catalogo.servicios.find((s) => s.id === id) });
  assert.equal(r.error, undefined);
  assert.deepEqual(r.borradas, [3]);
  assert.equal(r.de, 6); assert.equal(r.a, 8);
  const c = new Map(r.cambiadas.map((l) => [l.id, l]));
  assert.equal(c.get(4).dia, 8, 'el traslado del último día se corre con él');
  assert.equal(c.get(2).cantidad, 6, 'el hotel suma las noches nuevas (el paquete después le corta las suyas)');
  assert.equal(r.plan.dias.length, 8);
  assert.deepEqual(r.destinos, [{ ciudad: 'Lima', noches: 1 }, { ciudad: 'Cusco', noches: 6 }]);
});

test('Itinerario: no pone un paquete en medio de una actividad de varios días', () => {
  const lineas = [{ id: 1, dia: 2, tipo: 'paquete', servicio_id: 2, descripcion: 'Valle Sagrado VIP + Machu Picchu 2D/1N' }];
  const r = paqueteEnItinerario({ dia: 3, paq: paq(31), lineas, destinos: [{ ciudad: 'Cusco', noches: 4 }], plan: null, servicioDe: (id) => catalogo.servicios.find((s) => s.id === id) });
  assert.match(r.error, /parte de Valle Sagrado/);
});

await Promise.all(pendientes);
console.log(`${n} pruebas OK${process.exitCode ? ' (con fallas)' : ''}`);
