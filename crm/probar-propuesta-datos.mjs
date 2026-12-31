// Pruebas del armado de la propuesta desde la cotización (ct-propuesta-datos.js). Uso: node crm/probar-propuesta-datos.mjs
import assert from 'node:assert/strict';
import { armarDatos, habitacionesPara, conHotelDelPaquete, bloqueosDe, avisosDe, bandaDe, validarTextos, aplicarCambios, slugDe, datosParaIA, FOTO_RESPALDO, FOTO_HOTEL } from '../functions/_lib/ct-propuesta-datos.js';
import { renderPagina } from '../functions/_lib/propuesta-pagina.js';

let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e); process.exit(1); } };
const clonar = (o) => JSON.parse(JSON.stringify(o));

const linea = (x) => ({ tipo: 'tour', cantidad: 1, unidades: 1, neto_cent: 1234, venta_cent: 5000, nota: 'NOTA INTERNA: margen 40% con el proveedor X', ...x });
const vistaBase = () => ({
  cotizacion: { id: 11, version: 2, estado: 'aprobada', usa_prueba: 0, aprobada_por: 'Álvaro', aprobada_en: '2026-11-13' },
  pedido: { id: 7, nombre: 'Ana Pérez', pais: 'Argentina', pasajeros: 2, fecha_inicio: '2027-03-10', fecha_fin: '2027-03-15', fecha_tentativa: 0, dias: 6, lead_id: 5, conversacion_id: 9,
    destinos: [{ ciudad: 'Cusco', noches: 3 }, { ciudad: 'Puno', noches: 2 }] },
  lineas: [
    linea({ tipo: 'hotel', dia: 1, descripcion: 'Hotel Plaza Cusco · doble', hotel_id: 1, cantidad: 3, habitacion: 'DBL', venta_cent: 30000 }),
    linea({ tipo: 'tour', dia: 2, descripcion: 'City Tour Cusco', servicio_id: 1, venta_cent: 6000 }),
    linea({ tipo: 'tour', dia: 3, descripcion: 'Machu Picchu 2D/1N', web_producto_id: 'machu', web_dia: 1, venta_cent: 25000, origen_precio: 'web' }),
    linea({ tipo: 'hotel', dia: 4, descripcion: 'Hotel Lago Puno · doble', hotel_id: 2, cantidad: 2, habitacion: 'DBL', venta_cent: 16000 }),
    linea({ tipo: 'tour', dia: 5, descripcion: 'Uros y Taquile', servicio_id: 2, venta_cent: 7000 }),
  ],
  totales: { modo: 'componentes', venta_cent: 84000, problemas: 0 },
  pendientes: { ilustrativas: 0, sin_confirmar: 0, paquete_web: 0, total: 0 },
});
const catalogo = { hoteles: [{ id: 1, nombre: 'Hotel Plaza Cusco', categoria: 'confort' }, { id: 2, nombre: 'Hotel Lago Puno', categoria: 'confort' }],
  servicios: [{ id: 1, nombre: 'City Tour Cusco', incluye: 'Guía y transporte', no_incluye: 'Propinas' }, { id: 2, nombre: 'Uros y Taquile', incluye: 'Lancha', no_incluye: '', web_id: 'uros' }] };
const web = [
  { id: 'machu', tipo: 'tour', ciudad_base: 'Cusco', fotos: JSON.stringify(['https://x.test/machu1.jpg']), incluye: JSON.stringify(['Entrada a Machu Picchu', 'Tren']), resumen: '', dias_detalle: [{ dia: 1, relato: 'Subes a la ciudadela con tu guía.', foto: 'https://x.test/machu-dia.jpg' }] },
  { id: 'uros', tipo: 'tour', ciudad_base: 'Puno', fotos: JSON.stringify(['https://x.test/uros.jpg']), incluye: '[]', resumen: 'Navegas hasta las islas flotantes.', dias_detalle: [] },
];
const armar = (v = vistaBase(), extra = {}) => armarDatos({ vista: v, catalogo, web, hoy: '2026-11-13', ...extra });

await test('arma días, capítulos, hoteles y ciudades desde la cotización', () => {
  const d = armar();
  assert.equal(d.viaje.dias, 6);
  assert.equal(d.flujo.filter((x) => x.t === 'dia').length, 6);
  assert.equal(d.flujo.filter((x) => x.t === 'cap').length, 2);
  assert.equal(d.flujo.filter((x) => x.t === 'hotel').length, 2);
  assert.deepEqual(d.ciudades.map((c) => [c.nombre, c.noches, c.hotel]), [['Cusco', 3, 'Hotel Plaza Cusco'], ['Puno', 2, 'Hotel Lago Puno']]);
  const dias = d.flujo.filter((x) => x.t === 'dia');
  assert.deepEqual(dias.map((x) => x.kind), ['llegada', 'principal', 'principal', 'libre', 'principal', 'regreso']);
  assert.equal(dias[0].label, 'DÍA 01 · MIÉ 10 MAR');
  assert.equal(d.viaje.fechas, '10 mar — 15 mar');
});

await test('hotel: el cliente ve las estrellas, nunca el Nivel; sin estrellas no hay fila de Categoría', () => {
  const filas = (cat) => armarDatos({ vista: vistaBase(), catalogo: cat, web, hoy: '2026-11-13' }).flujo.filter((x) => x.t === 'hotel').map((x) => x.filas.find((f) => f[0] === 'Categoría'));
  const conEstrellas = { ...catalogo, hoteles: [{ ...catalogo.hoteles[0], estrellas: 4 }, catalogo.hoteles[1]] };
  const [cusco, puno] = filas(conEstrellas);
  assert.deepEqual(cusco, ['Categoría', '4★']);
  assert.equal(puno, undefined);
  const html = JSON.stringify(armarDatos({ vista: vistaBase(), catalogo: conEstrellas, web, hoy: '2026-11-13' }));
  assert.doesNotMatch(html, /Confort|Intermedio|Básico|Lujo/);
});

await test('el precio sale de venta, por persona, y suma alojamiento + tours', () => {
  const d = armar();
  assert.equal(d.precio.totalPP, 420);
  assert.equal(d.precio.filas.length, 2);
  assert.equal(d.precio.filas[0].montoPP, 230);
  assert.equal(d.precio.filas[1].montoPP, 190);
  assert.equal(d.precio.filas[0].montoPP + d.precio.filas[1].montoPP, d.precio.totalPP);
});

await test('hotel en el desglose: cada habitación con su tipo y su precio total, no por persona (Lorenzo, #34)', () => {
  const v = vistaBase(); v.pedido.pasajeros = 5;
  v.lineas = [
    linea({ tipo: 'hotel', dia: 1, descripcion: 'Hotel Plaza Cusco · 1 hab. doble', hotel_id: 1, cantidad: 1, unidades: 1, habitacion: 'DBL', venta_cent: 6133, orden: 1 }),
    linea({ tipo: 'hotel', dia: 1, descripcion: 'Hotel Plaza Cusco · 1 hab. triple', hotel_id: 1, cantidad: 1, unidades: 1, habitacion: 'TPL', venta_cent: 8000, orden: 2 }),
    linea({ tipo: 'tour', dia: 2, descripcion: 'City Tour Cusco', servicio_id: 1, venta_cent: 5000 }),
  ];
  v.totales = { modo: 'componentes', venta_cent: 19133, problemas: 0 };
  const d = armar(v);
  const aloj = d.precio.filas[0];
  assert.deepEqual(aloj.items.map((x) => [x.t, x.total]), [['Hotel Plaza Cusco · hab. doble · 1 noche', 61.33], ['Hotel Plaza Cusco · hab. triple · 1 noche', 80]]);
  assert.equal(aloj.montoPP, 28.27);   // la fila sigue sumando por persona
  const h = renderPagina(d);
  assert.ok(h.includes('USD 61') && h.includes('<small>total</small>'));
  assert.ok(!/hab\. doble · 1 noche(<em>[^<]*<\/em>)?<\/span><b>[^<]*<small>p\/p/.test(h));
});

await test('chips: si esa noche va en otro hotel cargado aparte, no se nombra el hotel que trae la ficha (Lorenzo, #34)', () => {
  const webH = clonar(web); webH[0].incluye = JSON.stringify(['Entrada a Machu Picchu', 'Hotel Vista Machupicchu, en el pueblo']);
  const chips3 = (v) => armarDatos({ vista: v, catalogo: { ...catalogo, hoteles: [...catalogo.hoteles, { id: 3, nombre: 'Hotel Luz Garden', categoria: 'confort' }] }, web: webH, hoy: '2026-11-13' })
    .flujo.find((x) => x.t === 'dia' && x.dia === 3).chips;
  const sinHotel = vistaBase(); sinHotel.lineas[0].cantidad = 1;   // la noche del día 3 sin hotel cargado: la ficha manda
  assert.ok(chips3(sinHotel).includes('Hotel Vista Machupicchu, en el pueblo'));
  const v = vistaBase(); v.lineas[0].cantidad = 2;
  v.lineas.push(linea({ tipo: 'hotel', dia: 3, descripcion: 'Hotel Luz Garden · 1 hab. doble', hotel_id: 3, cantidad: 1, habitacion: 'DBL', venta_cent: 6000 }));
  const c = chips3(v);
  assert.ok(!c.some((x) => /Vista/.test(x)), c.join(' | '));
  // La mañana siguiente (check-out, día 2 del paquete) tampoco.
  const v2 = vistaBase(); v2.lineas[0].cantidad = 1;
  v2.lineas.push(linea({ tipo: 'hotel', dia: 2, descripcion: 'Hotel Luz Garden · 1 hab. doble', hotel_id: 3, cantidad: 1, habitacion: 'DBL', venta_cent: 6000 }));
  assert.ok(!chips3(v2).some((x) => /Vista/.test(x)));
  assert.ok(c.includes('Entrada a Machu Picchu'));
});

await test('paquete con noche en el Vista: el hotel va aparte, con fotos y su precio, descontado del paquete (Lorenzo, #34)', () => {
  assert.deepEqual(habitacionesPara(5), ['TPL', 'DBL']);
  assert.deepEqual(habitacionesPara(4), ['DBL', 'DBL']);
  assert.deepEqual(habitacionesPara(1), ['SGL']);
  const vista = { id: 34, nombre: 'Hotel Vista Machupicchu', categoria: 'confort', tarifas: [
    { habitacion: 'DBL', neto_cent: 24000, moneda: 'PEN', es_ilustrativa: 0 }, { habitacion: 'TPL', neto_cent: 28000, moneda: 'PEN', es_ilustrativa: 0 }] };
  const cat = { ...catalogo, hoteles: [...catalogo.hoteles, vista], servicios: [...catalogo.servicios, { id: 2, nombre: 'Valle Sagrado VIP + Maras y Moray + Machu Picchu 2D/1N', incluye: 'noche en hotel' }] };
  const v = vistaBase(); v.pedido.pasajeros = 5; v.cotizacion.config = { tc_pen_por_usd: 3.75 };
  v.pedido.destinos = [{ ciudad: 'Cusco', noches: 2 }, { ciudad: 'Aguas Calientes', noches: 1 }, { ciudad: 'Cusco', noches: 2 }];
  v.lineas = [linea({ tipo: 'paquete', dia: 3, descripcion: 'Valle Sagrado VIP + Maras y Moray + Machu Picchu 2D/1N', servicio_id: 2, venta_cent: 197500 })];
  v.totales = { modo: 'componentes', venta_cent: 197500, problemas: 0 };
  const d = armarDatos({ vista: v, catalogo: cat, web, hoy: '2026-11-13' });
  const h = d.flujo.find((x) => x.t === 'hotel');
  assert.equal(h.nombre, 'Hotel Vista Machupicchu');
  assert.ok(/vista-machupicchu-1/.test(h.foto), h.foto);
  assert.equal(d.precio.totalPP, 395);   // el total no cambia
  const [aloj, tours] = d.precio.filas;
  assert.deepEqual(aloj.items.map((x) => [x.t, x.total]), [['Hotel Vista Machupicchu · hab. triple · 1 noche', 74.67], ['Hotel Vista Machupicchu · hab. doble · 1 noche', 64]]);
  assert.equal(tours.items[0].pp, Math.round((197500 - 7467 - 6400) / 5) / 100);
  // Con la noche ya en otro hotel cargado a mano, no se agrega el Vista.
  const v2 = clonar(v); v2.lineas.push(linea({ tipo: 'hotel', dia: 3, descripcion: 'Hotel Luz Garden · 1 hab. doble', hotel_id: 9, cantidad: 1, habitacion: 'DBL', venta_cent: 6133 }));
  assert.equal(conHotelDelPaquete(v2.lineas, cat, 5, v2.cotizacion.config).length, 2);
  // El mismo paquete cargado como servicio 224 (#42) también trae el Vista.
  const v3 = clonar(v); v3.lineas[0].servicio_id = 224;
  assert.equal(conHotelDelPaquete(v3.lineas, cat, 5, v3.cotizacion.config).filter((l) => l.tipo === 'hotel').length, 2);
});

await test('con precio de paquete: una sola fila y el total del paquete', () => {
  const v = vistaBase(); v.totales = { modo: 'paquete_web', venta_cent: 100000, problemas: 0 };
  const d = armar(v);
  assert.equal(d.precio.totalPP, 500);
  assert.equal(d.precio.filas.length, 1);
  assert.equal(d.precio.filas[0].montoPP, 500);
});

await test('fecha tentativa: queda marcada en las fechas de la propuesta', () => {
  const v = vistaBase(); v.pedido.fecha_tentativa = 1;
  assert.ok(armar(v).viaje.fechas.includes('tentativas'));
  assert.ok(armar(v).viaje.tentativa);
});

await test('fotos: las fijas del banco de cada lugar, con o sin ficha de la web; nunca la de otro lugar', () => {
  const d = armar();
  const dias = d.flujo.filter((x) => x.t === 'dia');
  assert.match(dias[2].foto, /fotos\/machu-picchu-\d+\.webp$/);
  assert.match(dias[4].foto, /fotos\/(uros|taquile)-\d+\.webp$/);
  for (const x of d.flujo) if (x.foto !== undefined) assert.ok(/^https:\/\//.test(x.foto), x.foto);
  const sinWeb = armarDatos({ vista: vistaBase(), catalogo, web: [], hoy: '2026-11-13' });
  // Sin web: los hoteles con su foto genérica y los lugares, igual, con la suya.
  assert.ok(sinWeb.flujo.some((x) => x.t === 'hotel'));
  for (const x of sinWeb.flujo) if (x.foto !== undefined) assert.ok(x.t === 'hotel' ? x.foto === FOTO_HOTEL : /fotos\/(cusco|puno|machu-picchu|uros|taquile)-/.test(x.foto), x.foto);
  // Un lugar que nadie conoce y sin ficha: la de respaldo.
  const raro = vistaBase(); raro.pedido.destinos = [{ ciudad: 'Pueblo Nuevo', noches: 5 }]; raro.lineas = [];
  assert.equal(armarDatos({ vista: raro, catalogo, web: [], hoy: '2026-11-13' }).portada.foto, FOTO_RESPALDO);
});

// Camino a Machu Picchu (17/12/2026): el tren, el bus de subida y Aguas Calientes llevan foto; un traslado común no; nada se repite.
const P = (hora, titulo) => ({ hora, titulo, texto: '' });
const webMP = [
  { id: 'mapi-fd', tipo: 'tour', nombre: 'Machu Picchu Full Day', ciudad_base: 'Cusco', fotos: '[]', incluye: '[]', resumen: '', dias_detalle: [{ dia: 1, relato: 'x', pasos: [P('04:30', 'Recojo en tu hotel'), P('05:00', 'Traslado a la estación de Ollantaytambo'), P('06:10', 'Tren de Ollantaytambo a Aguas Calientes'), P('08:00', 'Bus de subida a Machu Picchu'), P('09:00', 'Visita guiada a Machu Picchu'), P('12:30', 'Almuerzo en Aguas Calientes'), P('15:20', 'Tren de regreso a Ollantaytambo'), P('17:30', 'Traslado a Cusco')] }] },
  { id: 'mp2', tipo: 'tour', nombre: 'Valle Sagrado VIP + Machu Picchu 2D/1N', ciudad_base: 'Cusco', fotos: '[]', incluye: '[]', resumen: '', dias_detalle: [
    { dia: 1, relato: 'x', pasos: [P('07:00', 'Recojo en tu hotel'), P('09:00', 'Moray'), P('10:30', 'Salineras de Maras'), P('16:00', 'Tren a Aguas Calientes'), P('18:00', 'Noche en Aguas Calientes')] },
    { dia: 2, relato: 'x', pasos: [P('05:30', 'Bus de subida a Machu Picchu'), P('06:00', 'Visita guiada a Machu Picchu'), P('14:00', 'Tren de regreso a Ollantaytambo'), P('16:00', 'Traslado a Cusco')] }] },
];
const vistaMP = (modo) => ({ ...vistaBase(), pedido: { ...vistaBase().pedido, destinos: modo === 'fd' ? [{ ciudad: 'Cusco', noches: 4 }] : [{ ciudad: 'Cusco', noches: 1 }, { ciudad: 'Aguas Calientes', noches: 1 }, { ciudad: 'Cusco', noches: 2 }] },
  lineas: [modo === 'fd' ? linea({ dia: 3, descripcion: 'Machu Picchu Full Day', web_producto_id: 'mapi-fd', origen_precio: 'web' }) : linea({ dia: 2, descripcion: 'Valle Sagrado VIP + Machu Picchu 2D/1N', web_producto_id: 'mp2', origen_precio: 'web' })] });
const pasosConFoto = (d) => d.flujo.filter((x) => x.t === 'dia').flatMap((x) => x.momentos || []).map((m) => [m.title, (m.image || '').replace(/^.*\//, '').replace(/-\d+\.webp$/, '')]);
const sinRepetir = (d) => { const u = d.flujo.flatMap((x) => (x.t === 'dia' ? [...(x.momentos || []).map((m) => m.image), ...(x.galeria || []).map((g) => g.src)] : [])).filter(Boolean); assert.equal(new Set(u).size, u.length, u.join()); };
await test('full day a Machu Picchu: tren, bus y ciudadela con foto; los traslados sin foto; ninguna repetida', () => {
  const d = armarDatos({ vista: vistaMP('fd'), catalogo, web: webMP, hoy: '2026-11-13' });
  assert.deepEqual(Object.fromEntries(pasosConFoto(d)), { 'Recojo en tu hotel': '', 'Traslado a la estación de Ollantaytambo': '', 'Tren de Ollantaytambo a Aguas Calientes': 'tren', 'Bus de subida a Machu Picchu': 'bus-machu-picchu',
    'Visita guiada a Machu Picchu': 'machu-picchu', 'Almuerzo en Aguas Calientes': 'aguas-calientes', 'Tren de regreso a Ollantaytambo': 'tren', 'Traslado a Cusco': '' });
  sinRepetir(d);
});
await test('2 días con noche en Aguas Calientes: el pueblo con su propia foto, no la de Machu Picchu', () => {
  const d = armarDatos({ vista: vistaMP('2d'), catalogo, web: webMP, hoy: '2026-11-13' });
  const f = Object.fromEntries(pasosConFoto(d));
  assert.equal(f['Noche en Aguas Calientes'], 'aguas-calientes');
  assert.equal(f['Tren a Aguas Calientes'], 'tren');
  assert.equal(f['Bus de subida a Machu Picchu'], 'bus-machu-picchu');
  assert.equal(f['Traslado a Cusco'], '');
  sinRepetir(d);
});

await test('el texto base del día sale de la ficha de la web', () => {
  const d = armar();
  const dias = d.flujo.filter((x) => x.t === 'dia');
  assert.ok(dias[2].relato.includes('Subes a la ciudadela'));
  assert.ok(dias[4].relato.includes('islas flotantes'));
  assert.equal(dias[3].titulo, 'Día libre');
  assert.equal(dias[5].titulo, 'Regreso');
});

await test('lo interno no llega a datos_json ni a la página: netos, notas, márgenes', () => {
  const d = armar();
  const todo = JSON.stringify(d) + renderPagina(d, { slug: 'ana-abc123', hoy: '2026-11-13' });
  assert.ok(!/NOTA INTERNA|proveedor X|1234|12\.34|neto_cent|margen_fijo/i.test(todo.replace(/<script id="venta-datos"[\s\S]*?<\/script>/, '')));
});

await test('plantilla corta: la llevan las nuevas; la que ya se mandó con la anterior la conserva al rearmarla', () => {
  assert.equal(armar().plantilla, 2);
  assert.equal(armar(vistaBase(), { previo: { version: 1, changelog: [] } }).plantilla, 2);
  assert.equal(armar(vistaBase(), { previo: { version: 1, changelog: [], plantillaVieja: true } }).plantilla, undefined);
});

await test('la página armada con datos reales se dibuja completa', () => {
  const h = renderPagina(armar(), { slug: 'ana-abc123', hoy: '2026-11-13' });
  const reserva = renderPagina(armar(), { slug: 'ana-abc123', hoy: '2026-11-13', pagina: 'reservar' });
  for (const id of ['itinerario', 'incluye', 'autoridad', 'inversion']) assert.ok(h.includes(`id="${id}"`), id);
  for (const id of ['reserva', 'confianza', 'preguntas']) assert.ok(reserva.includes(`id="${id}"`) && !h.includes(`id="${id}"`), id);
  assert.ok(h.includes('Ana, Perú los está esperando.'));          // son 2: en plural
  const sola = vistaBase(); sola.pedido.pasajeros = 1;
  assert.ok(renderPagina(armarDatos({ vista: sola, catalogo, web, hoy: '2026-11-13' }), { slug: 'ana-abc123', hoy: '2026-11-13' }).includes('Ana, Perú te está esperando.'));
  assert.ok(h.includes('Hotel Plaza Cusco'));
  assert.equal((h.match(/class="day day--/g) || []).length, 6);
});

await test('bloqueos: versión vieja, sin precio e ilustrativas; sin aprobar, de prueba y sin confirmar solo avisan', () => {
  assert.deepEqual(bloqueosDe(vistaBase()), []);
  const v = vistaBase();
  v.cotizacion.estado = 'borrador'; v.cotizacion.usa_prueba = 1; v.totales.problemas = 1;
  v.pendientes = { ilustrativas: 1, sin_confirmar: 2, paquete_web: 1, total: 4 };
  const b = bloqueosDe(v, { vigente: false });
  assert.equal(b.length, 3);
  for (const re of [/versión más nueva/, /líneas sin precio/, /ilustrativa/]) assert.ok(b.some((x) => re.test(x)), String(re));
  assert.ok(/^BORRADOR/.test(bandaDe(b)));
  const a = avisosDe(v);
  assert.equal(a.length, 4);
  for (const re of [/no está aprobada/, /precios de prueba/, /sin confirmar/, /paquete no está confirmado/]) assert.ok(a.some((x) => re.test(x)), String(re));
  assert.deepEqual(avisosDe(vistaBase()), []);
  assert.ok(/^Se puede publicar/.test(bandaDe([], a)));
  assert.equal(bandaDe([]), null);
  assert.ok(/^BORRADOR/.test(bandaDe(['La cotización no está aprobada'])));
});

await test('validarTextos: descarta precios, días que no existen y ciudades ajenas', () => {
  const d = armar();
  const t = validarTextos({
    recorrido: 'Un viaje por Cusco y Puno.',
    ciudades: [{ nombre: 'Cusco', titulo: 'Cusco imperial', linea: 'Cuesta USD 400', copy: 'ok' }, { nombre: 'Lima', titulo: 'x', linea: 'x', copy: 'x' }],
    dias: [{ dia: 2, kicker: 'Cusco', titulo: 'Entre piedras', relato: 'Recorren la ciudad.' }, { dia: 2, kicker: 'x', titulo: 'duplicado', relato: 'x' }, { dia: 99, kicker: 'x', titulo: 'x', relato: 'x' }, { dia: 3, kicker: 'k', titulo: 't', relato: 'Paga 50 soles' }],
    final: { titulo: 'Hasta pronto', nota: 'ignorada' },
  }, d);
  assert.equal(t.ciudades.length, 1);
  assert.equal(t.ciudades[0].linea, '');
  assert.deepEqual(t.dias.map((x) => x.dia), [2, 3]);
  assert.equal(t.dias[1].relato, '');
  assert.equal(t.final.nota, '');
  assert.deepEqual(validarTextos(null, d).dias, []);
});

await test('los textos de la IA reemplazan a los base solo donde llegaron', () => {
  const d0 = armar();
  const textos = validarTextos({ recorrido: 'Viaje redondo.', ciudades: [{ nombre: 'Cusco', titulo: 'Cusco imperial', linea: 'La capital inca.', copy: '' }],
    dias: [{ dia: 2, kicker: 'Cusco', titulo: 'Entre piedras', relato: 'Recorren la ciudad con guía.' }], final: { titulo: 'Hasta pronto', nota: '' } }, d0);
  const d = armar(vistaBase(), { textos });
  const dias = d.flujo.filter((x) => x.t === 'dia');
  assert.equal(dias[1].titulo, 'Entre piedras');
  assert.ok(dias[2].relato.includes('Subes a la ciudadela'));   // sin texto de IA: queda el de la ficha
  assert.equal(d.recorrido.copy, 'Viaje redondo.');
  assert.equal(d.ciudades[0].linea, 'La capital inca.');
  assert.equal(d.final.titulo, 'Hasta pronto');
});

await test('lo que se le manda a la IA no tiene precios', () => {
  const s = JSON.stringify(datosParaIA(armar()));
  assert.ok(!/USD|precio|venta|cent/i.test(s));
});

await test('aplicarCambios: solo textos, fotos y vencimiento; rechaza lo demás', () => {
  const d = armar();
  const { datos, errores } = aplicarCambios(d, [
    { ruta: 'flujo.1.relato', valor: 'Nuevo relato' }, { ruta: 'validUntil', valor: '2026-12-31' }, { ruta: 'portada.foto', valor: 'https://x.test/p.jpg' }, { ruta: 'ciudades.0.linea', valor: 'Línea nueva' },
  ]);
  assert.deepEqual(errores, []);
  assert.equal(datos.flujo[1].relato, 'Nuevo relato');
  assert.equal(datos.validUntil, '2026-12-31');
  assert.equal(d.validUntil, '2026-11-28', 'no toca el original');
  for (const mala of [{ ruta: 'precio.totalPP', valor: '1' }, { ruta: 'precio.filas.0.montoPP', valor: '1' }, { ruta: 'portada.foto', valor: 'javascript:alert(1)' }, { ruta: 'validUntil', valor: 'mañana' }, { ruta: 'flujo.99.relato', valor: 'x' }, { ruta: 'status', valor: 'confirmada' }, { ruta: 'tags', valor: 'x' }]) {
    assert.ok(aplicarCambios(d, [mala]).errores.length, mala.ruta);
  }
});

await test('vuelo con número: precio normal, sin "Tarifa estimativa"; sin número sigue estimativo', () => {
  const v = vistaBase();
  v.lineas.push(linea({ tipo: 'manual', dia: 4, descripcion: 'Vuelo Cusco → Juliaca', venta_cent: 20000, aerolinea: 'LATAM', numero_vuelo: 'LA2047', sin_confirmar: 1 }));
  v.lineas.push(linea({ tipo: 'manual', dia: 6, descripcion: 'Vuelo Juliaca → Lima', venta_cent: 30000 }));
  const d = armar(v);
  const vuelos = d.precio.filas.find((f) => /^Vuelos internos/.test(f.titulo));
  assert.deepEqual(vuelos.items.map((x) => x.nota), ['', 'Tarifa estimativa']);
  assert.equal(vuelos.detalle, 'Por persona · los vuelos sin reservar son tarifa estimativa');
  const bloques = d.flujo.filter((x) => x.t === 'vuelo');
  assert.deepEqual(bloques.map((x) => x.confirmado), [true, false]);
  const html = renderPagina(d);
  assert.equal((html.match(/Tarifa estimativa<\/small><\/div><\/div>/g) || []).length, 1, 'solo el vuelo sin número lleva la marca');
  v.lineas[v.lineas.length - 1].numero_vuelo = 'H21234';
  assert.equal(armar(v).precio.filas.find((f) => /^Vuelos internos/.test(f.titulo)).detalle, 'Por persona');
  // Elegido en el buscador (con número y precio) pero sin reservar: sigue estimativo.
  v.lineas[v.lineas.length - 1].vuelo_estimado = 1;
  assert.deepEqual(armar(v).flujo.filter((x) => x.t === 'vuelo').map((x) => x.confirmado), [true, false]);
});

await test('slug: <nombre sin acentos>-<6 al azar>', () => {
  assert.match(slugDe('Ana Pérez'), /^ana-[0-9a-f]{6}$/);
  assert.match(slugDe('Álvaro'), /^alvaro-[0-9a-f]{6}$/);
  assert.match(slugDe(''), /^cliente-[0-9a-f]{6}$/);
  assert.notEqual(slugDe('Ana'), slugDe('Ana'));
});

console.log(`${n} tests ok`);
