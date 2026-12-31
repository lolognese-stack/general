// La IA arma pedidos y propuestas sola (Plan B 2, functions/_lib/ia-armado.js). Uso: node crm/probar-ia-armado.mjs
// Sin red: base entera del CRM en memoria (crm/banco/base.mjs) y Claude de mentira.
import assert from 'node:assert/strict';
import { baseCompleta } from './banco/base.mjs';
import { correrArmado, combinar, fechaDeTexto, paqueteDelChat, usarPaquete, destinosDeTexto, esMadrugada, cuandoSeAprueba, mensajeMadrugada, mensajeAprobada, aprobarPropuestaIa, avisoNueve, nivelDeLead } from '../functions/_lib/ia-armado.js';
import { servirPropuesta } from '../functions/_lib/ct-propuestas.js';
import { renderPagina } from '../functions/_lib/propuesta-pagina.js';
import { publicarPropuesta } from '../functions/_lib/ct-propuestas.js';

let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e); process.exit(1); } };

// Lima = UTC-5. Domingo 20/12/2026 03:00 en Lima = 08:00 UTC. Martes 22/12/2026 15:00 en Lima = 20:00 UTC.
const DOMINGO_MADRUGADA = new Date('2026-12-20T08:00:00Z');
const MARTES_MADRUGADA = new Date('2026-12-22T07:00:00Z');   // 02:00 en Lima
const MARTES_TARDE = new Date('2026-12-22T20:00:00Z');
const MARTES_NOCHE = new Date('2026-12-23T03:30:00Z');       // martes 22:30 en Lima: espera al equipo
const MARTES_21 = new Date('2026-12-23T02:30:00Z');          // martes 21:30 en Lima: se manda
const SABADO_21 = new Date('2026-12-27T02:30:00Z');          // sábado 21:30 en Lima

// Claude de mentira: Haiku devuelve la lectura del chat; Sonnet (textos de la propuesta) falla → quedan los textos base.
let pedidosClaude = [];
const LECTURA = {
  nombre: 'Ana', situacion: { nivel: 'Organizando', contexto: 'viaja en pareja' }, destinos: ['Cusco'], itinerario: [], alojamiento_propio: false,
  dias: { min: 4, max: 4 }, fecha: { precision: 'exacta', desde: '2027-03-14', hasta: null, texto_original: '14 de marzo', anio_inferido: true },
  personas: 2, hotel: 'confort', menores: { viajan: 'No', edades: [] }, desde_donde: 'Chile', pasajes: 'No dice', presupuesto: null,
  senales: { pidio_ayuda: true, acepto_pitch: true, menciona_personas: true }, freno: { categoria: 'Ninguno', texto: null },
  que_busca: 'cotización', tipo_cotizacion: 'Personalizada', cambios: [], novedades: [], historial: [], sintesis: '', proxima_accion: '',
};
globalThis.fetch = async (url, init) => {
  if (String(url).startsWith('https://api.anthropic.com/')) {
    const b = JSON.parse(init.body);
    pedidosClaude.push({ model: b.model, effort: b.output_config.effort });
    if (/haiku/.test(b.model)) return Response.json({ model: b.model, stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(LECTURA) }], usage: { input_tokens: 9000, output_tokens: 700 } });
    return Response.json({ error: { message: 'sin red en la prueba' } }, { status: 529 });
  }
  throw new Error('fetch inesperado: ' + url);
};

function base({ respuestas = { fecha: '14 de marzo', dias: 4, hotel: 'confort', menores: 'no' }, lead = {} } = {}) {
  const { DB, env } = baseCompleta();
  env.SETTER_INTERNAL_SECRET = 'x';
  env.ANTHROPIC_API_KEY = 'sk-prueba';
  env.enviados = [];
  env.SETTER = { fetch: async (u, init) => { env.enviados.push(JSON.parse(init.body)); return Response.json({ ok: true, conversacion_id: 1 }); } };
  const q = (sql, ...a) => DB.sqlite.prepare(sql).run(...a);
  q(`UPDATE setter_config SET valor = '1' WHERE clave = 'ia_arma_propuestas'`);
  const ahora = new Date().toISOString();
  const L = { nombre: 'Ana Pérez', whatsapp: '56911112222', destinos: 'Cusco', personas: 2, etapa: 'contactado', ...lead };
  const cols = Object.keys(L);
  q(`INSERT INTO leads (${cols.join(', ')}, creado_en, actualizado_en) VALUES (${cols.map(() => '?').join(', ')}, ?, ?)`, ...cols.map((k) => L[k]), ahora, ahora);
  q(`INSERT INTO wa_conversaciones (id, wa_id, lead_id, nombre_perfil, ia_activa, ventana_hasta, creado_en, actualizado_en) VALUES (1, '56911112222', 1, 'Ana', 1, ?, ?, ?)`, new Date(Date.now() + 864e5).toISOString(), ahora, ahora);
  q(`INSERT INTO wa_mensajes (conversacion_id, direccion, autor, tipo, texto, creado_en) VALUES (1, 'in', 'lead', 'text', 'Hola, somos 2 y queremos ir a Cusco el 14 de marzo, 4 días', ?)`, ahora);
  q(`INSERT INTO ia_armados (conversacion_id, lead_id, estado, respuestas_json, creado_en, actualizado_en, completo_en) VALUES (1, 1, 'completo', ?, ?, ?, ?)`, JSON.stringify(respuestas), ahora, ahora, ahora);
  pedidosClaude = [];
  return { DB, env, fila: () => DB.sqlite.prepare('SELECT * FROM ia_armados WHERE id = 1').get() };
}
const correrHasta = async (env, ahora, max = 6) => { const out = []; for (let i = 0; i < max; i++) { const r = await correrArmado(env, { ahora }); if (!r) break; out.push(r); if (r.error || r.cancelado) break; } return out; };

await test('horario: lun a sáb 21-22 y 00:01-8:00, domingo entero; de 22 a 24 no', () => {
  assert.equal(esMadrugada(MARTES_21), true);
  assert.equal(esMadrugada(new Date('2026-12-23T01:59:00Z')), false);  // martes 20:59
  assert.equal(esMadrugada(new Date('2026-12-23T03:00:00Z')), false);  // martes 22:00 en punto
  assert.equal(cuandoSeAprueba(MARTES_21), 'mañana a las 9');
  assert.equal(cuandoSeAprueba(SABADO_21), 'el lunes a las 9');
  assert.equal(esMadrugada(DOMINGO_MADRUGADA), true);
  assert.equal(esMadrugada(new Date('2026-12-20T20:00:00Z')), true);   // domingo 15:00
  assert.equal(esMadrugada(MARTES_MADRUGADA), true);
  assert.equal(esMadrugada(MARTES_TARDE), false);
  assert.equal(esMadrugada(MARTES_NOCHE), false);
  assert.equal(esMadrugada(new Date('2026-12-22T13:00:00Z')), false);  // martes 8:00 en punto
  assert.equal(cuandoSeAprueba(MARTES_MADRUGADA), 'hoy a las 9');
  assert.equal(cuandoSeAprueba(DOMINGO_MADRUGADA), 'el lunes a las 9');
});

await test('textos al cliente: sin signos de apertura, con el link', () => {
  for (const t of [mensajeMadrugada('Ana', 'https://x/ana-1/', DOMINGO_MADRUGADA), mensajeAprobada('Ana', 'https://x/ana-1/')]) {
    assert.doesNotMatch(t, /[¿¡]/);
    assert.match(t, /https:\/\/x\/ana-1\//);
  }
  assert.match(mensajeMadrugada('Ana', 'L', DOMINGO_MADRUGADA), /IA.*maqueta.*error.*el lunes a las 9/s);
});

await test('fechas y niveles de hotel sin IA', () => {
  assert.equal(fechaDeTexto('14 de marzo', '2026-12-18'), '2027-03-14');
  assert.equal(fechaDeTexto('llego el 3/1', '2026-12-18'), '2027-01-03');
  assert.equal(fechaDeTexto('20 de diciembre', '2026-12-18'), '2026-12-20');
  assert.equal(fechaDeTexto('en marzo', '2026-12-18'), null);
  // Rangos y mes primero (leads reales: "Enero 04-10" salió 4 de octubre y "11 al 15 de enero", el 15).
  assert.equal(fechaDeTexto('Enero 04-10', '2026-12-22'), '2027-01-04');
  assert.equal(fechaDeTexto('11 al 15 de enero', '2026-12-23'), '2027-01-11');
  assert.equal(fechaDeTexto('Del 22 al 26 de marzo 2027', '2026-12-26'), '2027-03-22');
  assert.equal(fechaDeTexto('19 marzo - 28 marzo', '2026-12-26'), '2027-03-19');
  assert.equal(fechaDeTexto('30 de diciembre al 5 de enero', '2026-12-18'), '2026-12-30');
  assert.equal(fechaDeTexto('el 23 o 24 de enero', '2026-12-18'), '2027-01-23');
  assert.equal(fechaDeTexto('somos 2 adultos, llegamos el 5 de marzo', '2026-12-18'), '2027-03-05');
  assert.equal(fechaDeTexto('abril 5 días', '2026-12-18'), null);
  assert.equal(fechaDeTexto('marzo 2027', '2026-12-18'), null);
  assert.equal(fechaDeTexto('Desde el 04/04 al 12/04', '2026-12-18'), '2027-04-04');
  assert.equal(nivelDeLead('Hotel 4 estrellas'), 'premium');
  assert.equal(nivelDeLead('económico'), 'economico');
});

await test('combinar: manda lo que contestó con número; sin un dato no arma', () => {
  const lead = { destinos: 'Cusco y Puno', dias: 6, personas: 3, categoria_hotel: 'económico' };
  const { faltan, datos } = combinar({ r: { fecha: '14 de marzo', hotel: 'premium', menores: 'si', edades: [9] }, lead, v: null, hoy: '2026-12-18' });
  assert.deepEqual(faltan, []);
  assert.equal(datos.categoria_hotel, 'premium');
  assert.deepEqual(datos.menores, [9]);
  assert.equal(datos.adultos, 2);
  assert.deepEqual(datos.destinos, [{ ciudad: 'Cusco', noches: 3 }, { ciudad: 'Puno', noches: 2 }]);
  assert.deepEqual(combinar({ r: {}, lead: { destinos: 'Cusco' }, v: null, hoy: '2026-12-18' }).faltan, ['fecha de llegada', 'cuántos días', 'cuántos pasajeros', 'nivel de hotel', 'si viajan menores']);
});

await test('apagado: no hace nada', async () => {
  const { DB, env, fila } = base();
  DB.sqlite.prepare(`UPDATE setter_config SET valor = '0' WHERE clave = 'ia_arma_propuestas'`).run();
  assert.deepEqual(await correrArmado(env, { ahora: DOMINGO_MADRUGADA }), { apagado: true });
  assert.equal(fila().estado, 'completo');
  assert.equal(pedidosClaude.length, 0);
});

await test('madrugada: arma lead → pedido → cotización → propuesta, la publica y se la manda con el aviso', async () => {
  const { DB, env, fila } = base();
  const pasos = await correrHasta(env, DOMINGO_MADRUGADA);
  assert.deepEqual(pasos.map((p) => p.paso), ['datos', 'pedido', 'propuesta', 'envio'], JSON.stringify(pasos));
  assert.equal(fila().estado, 'armada');
  // Haiku leyó el chat (esfuerzo bajo); los textos de la propuesta se pidieron a Sonnet con esfuerzo medio.
  assert.deepEqual(pedidosClaude.map((p) => [/haiku/.test(p.model) ? 'haiku' : 'sonnet', p.effort]), [['haiku', 'low'], ['sonnet', 'medium']]);
  const ped = DB.sqlite.prepare('SELECT * FROM ct_pedidos').get();
  assert.equal(ped.fecha_inicio, '2027-03-14');
  assert.equal(ped.pasajeros, 2);
  assert.equal(ped.categoria_hotel, 'confort');
  assert.equal(ped.creado_por, 'IA');
  const prop = DB.sqlite.prepare('SELECT * FROM ct_propuestas').get();
  assert.equal(prop.estado, 'publicada');
  assert.equal(prop.ia_pendiente, 1);
  assert.ok(prop.ia_enviada_en);
  // Salió por el respaldo (Kapso) con el texto de la madrugada.
  assert.equal(env.enviados.length, 1);
  assert.match(env.enviados[0].texto, /la preparó nuestra IA.*el lunes a las 9/s);
  assert.match(env.enviados[0].texto, new RegExp(prop.slug));
  // Tokens registrados por lead.
  const tok = DB.sqlite.prepare('SELECT uso, entrada, salida, propuesta_id FROM ia_tokens').all().map((x) => ({ ...x }));
  assert.deepEqual(tok, [{ uso: 'lectura_chat', entrada: 9000, salida: 700, propuesta_id: prop.id }]);
  // La página: aviso de IA, "Precio estimado", Reservar bloqueado.
  const html = await (await servirPropuesta(env, prop.slug, { origen: 'https://crm' })).text();
  assert.match(html, /la armó una IA: es una maqueta/);
  assert.match(html, /Precio estimado por pasajero/);
  const reservar = async () => (await servirPropuesta(env, prop.slug, { origen: 'https://crm', reservar: true })).text();
  const htmlR = await reservar();   // "Cómo reservar" es una página aparte: el aviso y el bloqueo también van ahí
  assert.match(htmlR, /la armó una IA: es una maqueta/);
  assert.match(htmlR, /Disponible cuando el equipo la apruebe/);
  assert.doesNotMatch(html + htmlR, /data-cta="(barra-)?reserva"|data-cta="reservar"/);

  // Aprobar: sale el aviso, se habilita Reservar y el cliente recibe el mensaje con el mismo link.
  const ap = await aprobarPropuestaIa(env, prop.id, 'Lorenzo');
  assert.equal(ap.ok, true);
  assert.equal(env.enviados.length, 2);
  assert.match(env.enviados[1].texto, /Ya revisamos tu propuesta y quedó aprobada/);
  assert.match(env.enviados[1].texto, new RegExp(prop.slug));
  const html2 = await (await servirPropuesta(env, prop.slug, { origen: 'https://crm' })).text();
  assert.doesNotMatch(html2, /la armó una IA/);
  assert.match(html2, /Inversión total por pasajero/);
  assert.match(await reservar(), /data-cta="reservar"/);
  const p2 = DB.sqlite.prepare('SELECT ia_pendiente, aprobada_por FROM ct_propuestas').get();
  assert.deepEqual({ ...p2 }, { ia_pendiente: 0, aprobada_por: 'Lorenzo' });
  assert.equal((await aprobarPropuestaIa(env, prop.id, 'Lorenzo')).status, 409);
});

await test('de día: arma todo pero no publica ni manda nada', async () => {
  const { DB, env, fila } = base();
  const pasos = await correrHasta(env, MARTES_TARDE);
  assert.equal(pasos.at(-1).enviada, false);
  assert.equal(fila().estado, 'armada');
  const prop = DB.sqlite.prepare('SELECT * FROM ct_propuestas').get();
  assert.equal(prop.estado, 'borrador');
  assert.equal(prop.ia_pendiente, 1);
  assert.equal(prop.ia_enviada_en, null);
  assert.equal(env.enviados.length, 0);
  // Si de día la publica una persona, ya la revisó: cuenta como aprobada.
  const r = await publicarPropuesta(env, prop.id, {}, 'Lorenzo');
  assert.equal(r.status, 200, await r.clone().text());
  assert.equal(DB.sqlite.prepare('SELECT ia_pendiente FROM ct_propuestas').get().ia_pendiente, 0);
});

await test('de 22 a 24 tampoco manda: espera al equipo', async () => {
  const { DB, env } = base();
  await correrHasta(env, MARTES_NOCHE);
  assert.equal(DB.sqlite.prepare('SELECT estado FROM ct_propuestas').get().estado, 'borrador');
  assert.equal(env.enviados.length, 0);
});

await test('falta un dato: no arma y deja el chat para una persona', async () => {
  const { DB, env, fila } = base({ respuestas: { fecha: '14 de marzo', dias: 4 } });
  LECTURA.hotel = 'no dice'; LECTURA.menores = { viajan: 'No dice', edades: [] };
  const pasos = await correrHasta(env, DOMINGO_MADRUGADA);
  LECTURA.hotel = 'confort'; LECTURA.menores = { viajan: 'No', edades: [] };
  assert.match(pasos.at(-1).error, /faltan datos: nivel de hotel, si viajan menores/);
  assert.equal(fila().estado, 'error');
  assert.equal(DB.sqlite.prepare('SELECT espera_persona FROM wa_conversaciones').get().espera_persona, 1);
  assert.equal(DB.sqlite.prepare('SELECT count(*) n FROM ct_pedidos').get().n, 0);
});

await test('el chat completa lo que no entró en las preguntas (hotel y menores de la lectura de Haiku)', async () => {
  const { DB, env } = base({ respuestas: { fecha: '14 de marzo' } });
  await correrHasta(env, MARTES_TARDE);
  const ped = DB.sqlite.prepare('SELECT categoria_hotel, dias, pasajeros FROM ct_pedidos').get();
  assert.deepEqual({ ...ped }, { categoria_hotel: 'confort', dias: 4, pasajeros: 2 });
});

// Los 7 armados reales que fallaron entre el 20 y el 27/12/2026: el cliente nombra tours como si fueran ciudades.
for (const [destinos, dias, hotel] of [
  ['Trek Huayhuash', 7, 'confort'], ['Cusco, Machu Picchu', 9, 'confort'],
  ['Lima, Paracas, Ica, Huacachina, Nazca, Cusco, Valle Sagrado, Maras, Moray', 13, 'economico'],
  ['Cusco, Machu Picchu, Puno, Titicaca', 7, 'confort'], ['Cusco, Machu Picchu, Montaña de Colores', 5, 'sin_hotel'],
  ['Machu Picchu', 2, 'economico'], ['Cusco y Machu Picchu', 8, 'sin_hotel'],
]) await test(`se arma aunque nombre tours como ciudades: ${destinos}, ${dias} días`, async () => {
  const guardado = { ...LECTURA };
  Object.assign(LECTURA, { destinos: destinos.split(/, | y /), dias: { min: dias, max: dias } });
  const { DB, env, fila } = base({ respuestas: { fecha: '14 de marzo', dias, hotel, menores: 'no' }, lead: { destinos } });
  const pasos = await correrHasta(env, DOMINGO_MADRUGADA);
  Object.assign(LECTURA, guardado);
  assert.equal(fila().estado, 'armada', JSON.stringify(pasos));
  const ped = DB.sqlite.prepare('SELECT * FROM ct_pedidos').get();
  assert.equal(ped.dias, dias);
  assert.doesNotMatch(ped.destinos, /Machu|Titicaca|Colores|Sagrado|Maras|Moray/);
  // Con algo sin definir no sale sola ni de madrugada.
  const revisar = JSON.parse(fila().datos_json).revisar;
  assert.equal(env.enviados.length, revisar.length ? 0 : 1);
  if (process.env.VER) console.log(destinos, dias, '\n  ', ped.destinos, '\n  ', JSON.parse(ped.plan).dias.map((d) => `${d.dia} ${d.desde}>${d.hasta} ${d.medio || ''} ${JSON.stringify(d.tours)}`).join('\n   '), '\n  REVISAR', revisar);
});

await test('un tramo sin ruta cargada queda A confirmar y no se manda sola', async () => {
  const { DB, env, fila } = base({ respuestas: { fecha: '14 de marzo', dias: 5, hotel: 'confort', menores: 'no', destinos: 'Cusco y Nazca' } });
  await correrHasta(env, DOMINGO_MADRUGADA);
  assert.equal(fila().estado, 'armada');
  assert.match(fila().datos_json, /falta cómo va de Cusco a Nazca/);
  assert.equal(env.enviados.length, 0);
  assert.equal(DB.sqlite.prepare('SELECT estado FROM ct_propuestas').get().estado, 'borrador');
});

// El paquete de la web que pidió: Lorenzo mandó justo esos a mano la mañana siguiente (leads 151, 162 y 164).
const FICHAS = [
  { id: 'cusco-completo', tipo: 'paquete', nombre: 'Cusco Completo', dias: 9, url: '/paquetes/cusco-completo/', ciudades: ['Cusco'], ciudad_base: 'Cusco' },
  { id: 'ruta-del-sol', tipo: 'paquete', nombre: 'Cusco – Puno: Ruta del Sol', dias: 6, url: '/paquetes/ruta-del-sol/', ciudades: ['Cusco', 'Puno'], ciudad_base: 'Cusco' },
  { id: 'huayhuash-4', tipo: 'tour', nombre: 'Trek Huayhuash 4D/3N', dias: 4, url: '/tours/huayhuash-4/', ciudades: ['Huaraz'], ciudad_base: 'Huaraz' },
  { id: 'huayhuash-8', tipo: 'tour', nombre: 'Trek Huayhuash 8D/7N', dias: 8, url: '/tours/huayhuash-8/', ciudades: ['Huaraz'], ciudad_base: 'Huaraz' },
];
await test('paqueteDelChat: por el botón de la web, por el link o por el que le ofreció el bot', () => {
  const l = (texto) => ({ direccion: 'in', texto }), ia = (texto) => ({ direccion: 'out', texto });
  const id = (...m) => (paqueteDelChat(m, FICHAS) || {}).id || null;
  assert.equal(id(l('Hola Luna Llena, quiero cotizar: Cusco Completo · 9D / 8N\nFecha aproximada: 27 de marzo de 2027\n(ref LL-1)')), 'cusco-completo');
  assert.equal(id(l('quiero cotizar: Trek Huayhuash 8D/7N · 8D/7N\nViajeros: 1 adulto')), 'huayhuash-8');
  assert.equal(id(l('Hola, quiero el precio y el programa del tour Trek Huayhuash 4D/3N (ref LL-1) para febrero')), 'huayhuash-4');
  assert.equal(id(l('me interesa https://x/paquetes/ruta-del-sol/')), 'ruta-del-sol');
  assert.equal(id(l('el paquete de Cusco-Puno de 6D me interesa'), ia('La Ruta del Sol 6D/5N sale desde USD 661'), ia('https://x/paquetes/ruta-del-sol/')), 'ruta-del-sol');
  // Le ofreció dos: no se sabe cuál. Un viaje a medida: ninguno.
  assert.equal(id(l('qué paquete tienen'), ia('https://x/paquetes/ruta-del-sol/ https://x/paquetes/cusco-completo/')), null);
  assert.equal(id(l('Quiero ir a Cusco 5 días')), null);
  // Cambió de idea: vale el último.
  assert.equal(id(l('quiero cotizar: Cusco Completo · 9D / 8N'), ia('Dale'), l('quiero cotizar: Ruta que no existe · 3D'), l('https://x/tours/huayhuash-8/')), 'huayhuash-8');
});
await test('usarPaquete: tal cual, con lo que no coincide anotado; un tour corto entra en un viaje más largo', () => {
  assert.deepEqual(usarPaquete(FICHAS[0], { dias: 9, destinos: [{ ciudad: 'Cusco' }, { ciudad: 'Machu Picchu' }] }), { id: 'cusco-completo', dias: 9, revisar: [] });
  assert.match(usarPaquete(FICHAS[1], { dias: 7, destinos: [{ ciudad: 'Otro: Puno' }] }).revisar.join(), /^pidió .* es de 6 días, y dijo 7$/);
  assert.match(usarPaquete(FICHAS[0], { dias: 9, destinos: [{ ciudad: 'Lima' }] }).revisar.join(), /nombró Lima/);
  assert.equal(usarPaquete(FICHAS[2], { dias: 7 }).tour.id, 'huayhuash-4');
});
await test('destinosDeTexto: sin paréntesis ni duraciones', () => {
  assert.deepEqual(destinosDeTexto('Cusco, Puno (Ruta del Sol 6D/5N)', 5).map((d) => d.ciudad), ['Cusco', 'Puno']);
  assert.deepEqual(destinosDeTexto('Trek Huayhuash 8D/7N', 8).map((d) => d.ciudad), ['Trek Huayhuash']);
});
await test('el paquete de la web se arma tal cual, sin preguntar los días', async () => {
  const { DB, env, fila } = base({ respuestas: { fecha: '14 de marzo', hotel: 'confort', menores: 'no' } });
  LECTURA.dias = { min: null, max: null };
  const q = (sql, ...a) => DB.sqlite.prepare(sql).run(...a);
  q(`INSERT INTO ct_web_productos (id, tipo, nombre, zona, ciudades, ciudad_base, dias, noches, precio_web_cent, url, activo) VALUES ('cusco-express', 'paquete', 'Cusco Express', 'Cusco', '["Cusco"]', 'Cusco', 3, 2, 40000, '/paquetes/cusco-express/', 1)`);
  for (const k of [1, 2, 3]) q(`INSERT INTO ct_web_dias (producto_id, dia, ciudad, titulo) VALUES ('cusco-express', ?, 'Cusco', ?)`, k, 'Día ' + k);
  q(`UPDATE wa_mensajes SET texto = 'Hola Luna Llena, quiero cotizar: Cusco Express · 3D / 2N' WHERE id = 1`);
  const pasos = await correrHasta(env, DOMINGO_MADRUGADA);
  LECTURA.dias = { min: 4, max: 4 };
  assert.equal(fila().estado, 'armada', JSON.stringify(pasos));
  const ped = DB.sqlite.prepare('SELECT dias, paquete_web_id FROM ct_pedidos').get();
  assert.deepEqual({ ...ped }, { dias: 3, paquete_web_id: 'cusco-express' });
  assert.equal(DB.sqlite.prepare('SELECT total_venta_cent t FROM ct_cotizaciones').get().t, 80000);
});
await test('si Claude no contesta reintenta antes de seguir sin la lectura del chat', async () => {
  const { env, fila } = base();
  const buena = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ error: { message: 'saturado' } }, { status: 529 });
  const r = await correrArmado(env, { ahora: DOMINGO_MADRUGADA });
  globalThis.fetch = buena;
  assert.equal(r.reintenta, true);
  assert.equal(fila().estado, 'armando');
  await correrHasta(env, DOMINGO_MADRUGADA);
  assert.equal(fila().estado, 'armada');
});

await test('una persona tomó el chat (Pausar IA): no arma', async () => {
  const { DB, env, fila } = base();
  DB.sqlite.prepare(`UPDATE wa_conversaciones SET ia_activa = 0, ia_pausa_motivo = 'manual'`).run();
  const r = await correrArmado(env, { ahora: DOMINGO_MADRUGADA });
  assert.equal(r.cancelado, true);
  assert.equal(fila().estado, 'cancelado');
  assert.equal(pedidosClaude.length, 0);
});

await test('aviso de las 9: cuántas hay por aprobar, una vez por día y no los domingos', async () => {
  const { DB, env } = base();
  await correrHasta(env, MARTES_TARDE);
  const estado = new Map();
  const io = { leer: async (_e, k) => estado.get(k) ?? null, guardar: async (_e, k, v) => estado.set(k, v) };
  assert.deepEqual(await avisoNueve(env, { ...io, ahora: new Date('2026-12-22T13:30:00Z') }), []);   // 8:30
  const a = await avisoNueve(env, { ...io, ahora: new Date('2026-12-22T14:05:00Z') });                // 9:05
  assert.equal(a[0].titulo, '1 propuesta de IA por aprobar');
  assert.deepEqual(await avisoNueve(env, { ...io, ahora: new Date('2026-12-22T15:00:00Z') }), []);
  assert.deepEqual(await avisoNueve(env, { ...io, ahora: new Date('2026-12-20T15:00:00Z') }), []);    // domingo
});

await test('la página sin el flag queda igual que antes', () => {
  const d = { numero: 'CT-1-v1', cliente: 'Ana', viaje: { pasajeros: 2 }, precio: { totalPP: 1000 }, ciudades: [], flujo: [] };
  const sin = renderPagina(d, { slug: 'ana-1', hoy: '2026-12-18' });
  const conNull = renderPagina(d, { slug: 'ana-1', hoy: '2026-12-18', ia: null });
  assert.equal(sin, conNull);
  assert.doesNotMatch(sin, /ia-aviso/);
});

console.log(`ok: ${n} pruebas`);
