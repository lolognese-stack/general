// El pedido de quien llenó el formulario y todavía no escribió por WhatsApp (ficha-radar.js). Uso: node crm/probar-ficha-radar.mjs
import assert from 'node:assert/strict';
import { rutaDeFicha, fechaDeFicha, trasladosDeFicha, armarReporteFicha, hayFicha, mensajeFicha, fichaVieja } from '../functions/_lib/ficha-radar.js';
import { camposParaAplicar } from '../functions/_lib/wa-radar.js';
let n = 0;
const test = (nombre, fn) => { try { fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e.message); process.exitCode = 1; } };
const c = (ciudad, noches) => ({ ciudad, noches });
const suma = (xs) => xs.reduce((s, d) => s + d.noches, 0);

// Como llegó el 14/12: 15 días, mayo 2027, Lima 4 → Cusco 5 → Puno 3 → Puno 3, con dos noches en Aguas Calientes en el texto libre.
const orden = [{ nombre: 'Lima', dias: 4 }, { nombre: 'Cusco', dias: 5 }, { nombre: 'Puno', dias: 3 }, { nombre: 'Puno', dias: 3 }];
const ale = {
  id: 122, nombre: 'Martinez', pais: 'Argentina', personas: 2, dias: 15, fecha_viaje: 'Mayo 2027', llegada: null, destinos: 'Lima, Cusco, Puno', presupuesto_pp: 'US$ 500 – 1.000', fuente: 'Formulario viaje',
  notas: '★ SCORE 7/10 · CALIENTE\nDuración: 15 días\nLo que nos contó: dormir en Aguas Calientes dos noches\nAcción sugerida: Contactar\nRef: 6c46', meta_json: JSON.stringify({ formulario: 'cotizar-web', orden }),
};
const ia = {
  situacion: { nivel: 'Investigando', contexto: '' }, destinos: ['Lima', 'Cusco', 'Machu Picchu', 'Puno y Titicaca'],
  ruta: [c('Lima', 3), c('Cusco', 4), c('Aguas Calientes', 2), c('Puno', 5)], excursiones: ['Machupicchu con guía', 'Puno', 'Islas de los Uros'],
  traslados: [{ tipo: 'Bus', desde: 'Cusco', hasta: 'Puno' }, { tipo: 'Avión', desde: 'Puno', hasta: 'Lima' }], alojamiento_propio: false,
  dias: { min: 2, max: 3 }, fecha: { precision: 'sin fecha', desde: null, hasta: null, texto_original: null, anio_inferido: false }, personas: null, desde_donde: 'Argentina', pasajes: 'No', presupuesto: null,
  senales: { pidio_ayuda: true, acepto_pitch: true, menciona_personas: true }, freno: { categoria: 'Ninguno', texto: null }, que_busca: 'Machu Picchu con guía', tipo_cotizacion: 'Personalizada', novedades: ['Compra excursiones en Lima por su cuenta'], sintesis: 's', proxima_accion: 'p',
};
const radar = { texto: 'reporte', actualizado_en: '2026-12-14T23:12:01Z' };

test('Ale: días, fecha y personas son los del formulario, no los de Instagram', () => {
  const { datos } = armarReporteFicha({ d: ia, lead: ale, radar, hoy: '2026-12-14' });
  assert.equal(datos.viaje.dias_max, 15); assert.equal(datos.viaje.personas, 2); assert.equal(datos.presupuesto, 'US$ 500 – 1.000');
  assert.equal(datos.viaje.fecha.precision, 'mes'); assert.equal(datos.viaje.fecha.desde, '2027-05');
  assert.equal(datos.origen, 'ficha'); assert.deepEqual(datos.fuentes, ['formulario', 'instagram']);
});
test('Ale: la ruta lleva Aguas Calientes y suma 14 noches; las excursiones no repiten ciudades', () => {
  const { datos } = armarReporteFicha({ d: ia, lead: ale, radar, hoy: '2026-12-14' });
  assert.deepEqual(datos.viaje.ruta.destinos, [c('Lima', 3), c('Cusco', 3), c('Aguas Calientes', 2), c('Cusco', 1), c('Puno', 5)]);
  assert.deepEqual(datos.viaje.traslados, [{ que: 'Bus Cusco → Puno', dia: 10, modalidad: 'GRU' }]);
  assert.deepEqual(datos.viaje.ruta.excursiones, ['Machu Picchu', 'Titicaca']);
});
test('sin chat no hay cambios: "Actualizar el lead" no toca nada', () => {
  const r = armarReporteFicha({ d: { ...ia, cambios: [{ dato: 'dias', antes: '15', ahora: '3', frase: '' }] }, lead: ale, radar });
  assert.deepEqual(r.datos.cambios, []); assert.deepEqual(camposParaAplicar(r.datos), {});
});
test('con itinerario ya cargado mandan sus días: no se propone otra ruta', () => assert.equal(armarReporteFicha({ d: ia, lead: { ...ale, itinerario: '[{}]' }, radar }).datos.viaje.ruta, null));
test('si Claude no da ruta, salen los días por ciudad del formulario', () => assert.deepEqual(rutaDeFicha({ ruta: [], orden, dias: 15 }), [c('Lima', 4), c('Cusco', 5), c('Puno', 5)]));
test('las noches siempre suman los días menos uno, sin tocar las de Aguas Calientes', () => {
  for (const dias of [8, 12, 15, 20]) {
    const r = rutaDeFicha({ ruta: ia.ruta, dias });
    assert.equal(suma(r), dias - 1); assert.equal(r.find((d) => d.ciudad === 'Aguas Calientes').noches, 2);
  }
});
test('una excursión puesta como ciudad va a su base', () => assert.deepEqual(rutaDeFicha({ ruta: [c('Cusco', 2), c('Valle Sagrado', 1), c('Machu Picchu', 1)], dias: 5 }), [c('Cusco', 3), c('Aguas Calientes', 1)]));
test('después de Aguas Calientes se duerme en Cusco antes de seguir, sin repetir si ya estaba', () => {
  assert.deepEqual(rutaDeFicha({ ruta: [c('Cusco', 2), c('Aguas Calientes', 1), c('Cusco', 1), c('Puno', 1)], dias: 6 }), [c('Cusco', 2), c('Aguas Calientes', 1), c('Cusco', 1), c('Puno', 1)]);
  assert.deepEqual(rutaDeFicha({ ruta: [c('Cusco', 2), c('Aguas Calientes', 1)], dias: 4 }), [c('Cusco', 2), c('Aguas Calientes', 1)]);
});
test('un tour de un día, sin ruta y sin días', () => {
  assert.deepEqual(rutaDeFicha({ ruta: [c('Cusco', 1)], dias: 1 }), [c('Cusco', 0)]);
  assert.equal(rutaDeFicha({ ruta: [], orden: [], dias: 5 }), null); assert.deepEqual(rutaDeFicha({ ruta: [c('Cusco', 3)], dias: null }), [c('Cusco', 3)]);
});
test('el traslado cae el día que cambia de ciudad, y la vuelta a Lima la pone el armado', () => {
  assert.deepEqual(trasladosDeFicha([{ tipo: 'Avión', desde: 'Lima', hasta: 'Cusco' }, ...ia.traslados], [c('Lima', 3), c('Cusco', 4), c('Puno', 2)]),
    [{ que: 'Avión Lima → Cusco', dia: 4, modalidad: 'GRU' }, { que: 'Bus Cusco → Puno', dia: 8, modalidad: 'GRU' }]);
  assert.equal(trasladosDeFicha([{ tipo: 'Avión', desde: 'Puno', hasta: 'Lima' }], [c('Lima', 1), c('Puno', 2), c('Lima', 1)])[0].dia, 4);
});
test('las fechas que guarda el formulario', () => {
  assert.equal(fechaDeFicha({ fecha_viaje: '25/06/2027' }).desde, '2027-06-25'); assert.deepEqual(fechaDeFicha({ fecha_viaje: 'Mayo 2027' }), { precision: 'mes', desde: '2027-05', hasta: '2027-05' });
  assert.equal(fechaDeFicha({ fecha_viaje: '2027-02' }).precision, 'mes'); assert.equal(fechaDeFicha({ fecha_viaje: 'cuando pueda' }), null); assert.equal(fechaDeFicha({ llegada: '2027-06-25', fecha_viaje: 'Mayo 2027' }).desde, '2027-06-25');
});
test('lo interno del formulario no se le pasa a Claude', () => { const m = mensajeFicha({ lead: ale, radar }); assert.ok(!/SCORE|Acción sugerida|6c46/.test(m)); assert.ok(/dos noches/.test(m) && /dias_por_ciudad/.test(m)); });
test('cuándo hay algo para analizar y cuándo queda viejo', () => {
  assert.ok(hayFicha(ale, null)); assert.ok(hayFicha({ id: 1 }, radar)); assert.ok(!hayFicha({ id: 1 }, null)); assert.ok(!hayFicha(null, radar));
  const fila = { actualizado_en: '2026-12-15T00:00:00Z' };
  assert.ok(fichaVieja(fila, { escribio: true })); assert.ok(!fichaVieja(fila, { escribio: false, radar })); assert.ok(fichaVieja(fila, { radar: { actualizado_en: '2026-12-16' } }));
});
console.log(`${n} pruebas bien`);
