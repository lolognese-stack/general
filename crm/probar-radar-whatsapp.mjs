// El Radar de Instagram guarda el WhatsApp que la persona dejó en el chat (radar.js). Uso: node crm/probar-radar-whatsapp.mjs
import assert from 'node:assert/strict';
import { normalizarWhatsapp, whatsappDe, armarReporte } from '../functions/_lib/radar.js';
let n = 0;
const test = (nombre, fn) => { try { fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e.message); process.exitCode = 1; } };

test('celular peruano sin código lleva +51', () => assert.equal(normalizarWhatsapp('913 181 376'), '+51913181376'));
test('con código y signos queda igual', () => assert.equal(normalizarWhatsapp('+54 9 11 2345-6789'), '+5491123456789'));
test('00 adelante es el código internacional', () => assert.equal(normalizarWhatsapp('0034 612 345 678'), '+34612345678'));
test('los números de la agencia no cuentan', () => { assert.equal(normalizarWhatsapp('930299443'), null); assert.equal(normalizarWhatsapp('+51 982 360 927'), null); });
test('corto o vacío = null', () => { assert.equal(normalizarWhatsapp('12345'), null); assert.equal(normalizarWhatsapp(null), null); assert.equal(normalizarWhatsapp(''), null); });
test('manda el del chat; si no, el de ManyChat', () => {
  assert.equal(whatsappDe({ whatsapp: '913181376' }, { whatsapp_phone: '+51999888777' }), '+51913181376');
  assert.equal(whatsappDe({ whatsapp: null }, { whatsapp_phone: '+51999888777' }), '+51999888777');
  assert.equal(whatsappDe({ whatsapp: null }, { phone: '+5215512345678' }), '+5215512345678');
  assert.equal(whatsappDe({ whatsapp: null }, null), null);
});

// Cesar Soto (ManyChat 275809902, 15/12): dejó el 913181376 en el chat de Instagram.
const d = {
  nombre: 'Cesar Soto', situacion: { nivel: 'Organizando', contexto: 'Peruano' }, destinos: ['Machu Picchu', 'Cusco'], dias: { min: 6, max: 8 },
  fecha: { precision: 'sin fecha', desde: null, hasta: null, texto_original: null, anio_inferido: false }, personas: null, desde_donde: 'Perú', whatsapp: '913181376',
  pasajes: 'No dice', senales: { pidio_ayuda: true, acepto_pitch: false, menciona_personas: false }, freno: { categoria: 'Ninguno', texto: null },
  que_busca: 'Cotización', tipo_cotizacion: 'Paquete', origen_chat: 'comentario', contenido: [], material_enviado: [], primera_interaccion: '2026-11-27 14:28',
  seguimientos: [], respondio_tras_fup: 0, hora_primera_respuesta: '15:39', historial: [], sintesis: 's', proxima_accion: 'p',
};
test('el reporte muestra el WhatsApp y lo pasa al lead', () => {
  const r = armarReporte({ d, sub: { name: 'Cesar Soto', ig_username: 'cesarsoto9793' }, subId: '275809902', cls: { piezas: [], nuevoSeguidor: false, cotizoEtiqueta: false }, lead: null, hitos: {}, modelo: 'x' });
  assert.equal(r.paraLead.whatsapp, '+51913181376');
  assert.match(r.texto, /^Perfil: Cesar Soto \(@cesarsoto9793\)\nWhatsApp: \+51913181376\n\n/);
});
test('sin número el reporte no cambia', () => {
  const r = armarReporte({ d: { ...d, whatsapp: null }, sub: { name: 'X' }, subId: '1', cls: { piezas: [], nuevoSeguidor: false, cotizoEtiqueta: false }, lead: null, hitos: {}, modelo: 'x' });
  assert.equal(r.paraLead.whatsapp, null);
  assert.match(r.texto, /^Perfil: X\n\nScore/);
});
console.log(`${n} pruebas OK`);
