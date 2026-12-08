// Pruebas del chat del equipo, fase 2: hilo por objeto, tarjeta de aprobación y "Me toca".
// Uso: node crm/probar-chat-objetos.mjs
// Corre las Functions de verdad (chat y cotizaciones) sobre la base completa del CRM en memoria.
import assert from 'node:assert/strict';
import { baseCompleta, TOKENS } from './banco/base.mjs';
import { onRequest as chat } from '../functions/api/chat/[[ruta]].js';
import { onRequest as ct } from '../functions/api/ct/[[ruta]].js';

const QUIEN = { Lorenzo: 'admin', Ana: 'cliente', Álvaro: 'cotizador', Wilber: 'operativo' };

async function armar() {
  const b = baseCompleta();
  const llamar = (fn, zona) => async (nombre, metodo, ruta, body) => {
    const [camino] = ruta.split('?');
    const request = new Request(`https://crm.test/api/${zona}/${ruta}`, { method: metodo, headers: { 'x-crm-token': TOKENS[QUIEN[nombre]], 'x-crm-usuario': encodeURIComponent(nombre), 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const r = await fn({ request, env: b.env, params: { ruta: camino.split('/') } });
    return { status: r.status, d: await r.json() };
  };
  b.chat = llamar(chat, 'chat'); b.ct = llamar(ct, 'ct');
  for (const p of Object.keys(QUIEN)) await b.chat(p, 'GET', 'inicio');
  b.persona = (nombre) => b.DB.sqlite.prepare('SELECT id FROM chat_personas WHERE nombre = ?').get(nombre).id;
  b.canal = (slug) => b.DB.sqlite.prepare('SELECT id FROM chat_canales WHERE slug = ?').get(slug).id;
  // Un lead, un pedido de ese lead con cotización, y un viaje vendido de esa cotización.
  b.lead = Number(b.DB.sqlite.prepare(`INSERT INTO leads (nombre, creado_en, actualizado_en) VALUES ('Marta Roldán', '2026-12-01', '2026-12-01')`).run().lastInsertRowid);
  const p = await b.ct('Lorenzo', 'POST', 'pedidos', { nombre: 'Familia Roldán', pasajeros: 4, destinos: [{ ciudad: 'Cusco', noches: 3 }], fecha_inicio: '2027-03-14', dias: 4, categoria_hotel: 'sin_hotel', lead_id: b.lead });
  b.pedido = p.d.id; b.cot = p.d.cotizacion_id;
  assert.equal((await b.ct('Lorenzo', 'POST', `cotizaciones/${b.cot}/lineas`, { dia: 1, tipo: 'manual', descripcion: 'City tour privado', neto: '800' })).status < 300, true);
  b.DB.sqlite.prepare(`INSERT INTO ventas (id, lead_id, ct_cotizacion_id, origen, producto_slug, producto_nombre, fecha_inicio, total_centavos, sena_centavos, nombre, email, creado_en, actualizado_en)
    VALUES ('v-roldan', ?, ?, 'manual', 'cusco', 'Cusco 4 días', '2027-03-14', 548000, 274000, 'Marta Roldán', 'm@x.test', '2026-12-01', '2026-12-01')`).run(b.lead, b.cot);
  b.venta = 'v-roldan';
  b.avisos = (usuario) => b.DB.sqlite.prepare(`SELECT a.titulo, a.texto, a.url FROM app_avisos a JOIN app_suscripciones s ON s.id = a.suscripcion_id WHERE s.usuario = ? ORDER BY a.id`).all(usuario);
  const sub = (usuario, rol) => b.DB.sqlite.prepare(`INSERT INTO app_suscripciones (endpoint, usuario, rol, tipos) VALUES (?, ?, ?, '["chat"]')`).run(`https://push.test/${usuario}`, usuario, rol);
  sub('Lorenzo', 'admin'); sub('Álvaro', 'cotizador'); sub('Ana', 'cliente');
  b.estados = () => ({ pedido: b.DB.sqlite.prepare('SELECT estado FROM ct_pedidos WHERE id = ?').get(b.pedido).estado, cot: b.DB.sqlite.prepare('SELECT estado FROM ct_cotizaciones WHERE id = ?').get(b.cot).estado });
  return b;
}
const pedir = (b, nota = 'Mirá el margen', extra = {}) => b.chat('Lorenzo', 'POST', 'aprobaciones', { cotizacion_id: b.cot, a_id: b.persona('Álvaro'), nota, ...extra });
const tarjeta = async (b, quien = 'Álvaro') => (await b.chat(quien, 'GET', `mensajes?canal=${b.canal('cotizaciones')}`)).d.mensajes.filter((m) => m.tipo === 'aprobacion').at(-1);

let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e); process.exit(1); } };

await test('hilo por objeto: nace al escribir desde la ficha, una sola raíz, y se ve en el canal', async () => {
  const b = await armar();
  const vacio = (await b.chat('Lorenzo', 'GET', `objeto?tipo=pedido&id=${b.pedido}`)).d;
  assert.equal(vacio.raiz, null); assert.equal(vacio.canal, 'cotizaciones');
  assert.equal((await b.chat('Lorenzo', 'POST', 'objeto', { tipo: 'pedido', id: b.pedido, texto: 'El cliente quiere tren Vistadome' })).status, 201);
  await b.chat('Álvaro', 'POST', 'objeto', { tipo: 'pedido', id: b.pedido, texto: 'Anotado' });
  const o = (await b.chat('Álvaro', 'GET', `objeto?tipo=pedido&id=${b.pedido}`)).d;
  assert.equal(o.raiz.tipo, 'objeto'); assert.equal(o.raiz.vivo.titulo, 'Familia Roldán'); assert.equal(o.raiz.vivo.estado, 'Borrador listo');
  assert.deepEqual(o.respuestas.map((m) => m.texto), ['El cliente quiere tren Vistadome', 'Anotado']);
  assert.equal(b.DB.sqlite.prepare(`SELECT COUNT(*) AS n FROM chat_mensajes WHERE objeto_tipo = 'pedido' AND hilo_id IS NULL`).get().n, 1);
  const canal = (await b.chat('Álvaro', 'GET', `mensajes?canal=${b.canal('cotizaciones')}`)).d.mensajes;
  assert.equal(canal.length, 1); assert.equal(canal[0].vivo.url, `#/cotizaciones/pedido/${b.pedido}`); assert.equal(canal[0].respuestas_n, 2);
  // Es el mismo hilo que se abre desde el canal.
  assert.equal((await b.chat('Álvaro', 'GET', `hilo?id=${o.raiz.id}`)).d.respuestas.length, 2);
  // La tarjeta lee el estado del pedido en vivo, no una foto.
  b.DB.sqlite.prepare(`UPDATE ct_pedidos SET estado = 'enviada' WHERE id = ?`).run(b.pedido);
  assert.equal((await b.chat('Álvaro', 'GET', `objeto?tipo=pedido&id=${b.pedido}`)).d.raiz.vivo.estado, 'Enviada al cliente');
  assert.equal((await b.chat('Lorenzo', 'GET', 'objeto?tipo=pedido&id=9999')).status, 404);
  assert.equal((await b.chat('Lorenzo', 'GET', 'objeto?tipo=cobro&id=1')).status, 403);
});

await test('cada objeto conversa en su canal: el guía solo entra al hilo del viaje, y ahí no hay montos', async () => {
  const b = await armar();
  const ENTRA = { pedido: ['Lorenzo', 'Ana', 'Álvaro'], lead: ['Lorenzo', 'Ana', 'Álvaro'], venta: ['Lorenzo', 'Ana', 'Álvaro', 'Wilber'] };
  const ids = { pedido: b.pedido, lead: b.lead, venta: b.venta };
  for (const tipo of Object.keys(ENTRA)) await b.chat('Lorenzo', 'POST', 'objeto', { tipo, id: ids[tipo], texto: `nota interna de ${tipo}` });
  for (const p of Object.keys(QUIEN)) for (const tipo of Object.keys(ENTRA)) {
    const ok = ENTRA[tipo].includes(p);
    assert.equal((await b.chat(p, 'GET', `objeto?tipo=${tipo}&id=${ids[tipo]}`)).status, ok ? 200 : 403, `ver ${tipo}: ${p}`);
    assert.equal((await b.chat(p, 'POST', 'objeto', { tipo, id: ids[tipo], texto: 'hola' })).status, ok ? 201 : 403, `escribir en ${tipo}: ${p}`);
  }
  const viaje = JSON.stringify((await b.chat('Wilber', 'GET', `objeto?tipo=venta&id=${b.venta}`)).d);
  assert.ok(!/cent|5480|2740|total|precio|sena|margen/i.test(viaje), 'el hilo del viaje no lleva plata: ' + viaje.match(/.{0,30}(cent|5480|total|precio|sena|margen).{0,30}/i)?.[0]);
  assert.ok(!viaje.includes('Familia Roldán'), 'al guía no se le ofrece el hilo del pedido como hermano');
  const todo = JSON.stringify((await b.chat('Wilber', 'GET', 'sync?rev=0')).d);
  assert.ok(!todo.includes('nota interna de pedido') && !todo.includes('nota interna de lead'));
});

await test('hilos hermanos: del pedido se llega al viaje y a la conversación del lead (si existe)', async () => {
  const b = await armar();
  let h = (await b.chat('Lorenzo', 'GET', `objeto?tipo=pedido&id=${b.pedido}`)).d.hermanos;
  assert.deepEqual(h.map((x) => [x.tipo, x.url]), [['venta', '#/op/venta/v-roldan']], 'el lead todavía no tiene conversación');
  await b.chat('Ana', 'POST', 'objeto', { tipo: 'lead', id: b.lead, texto: 'Llamó dos veces' });
  h = (await b.chat('Lorenzo', 'GET', `objeto?tipo=pedido&id=${b.pedido}`)).d.hermanos;
  assert.equal(h.find((x) => x.tipo === 'lead').titulo, 'Marta Roldán');
  assert.match(h.find((x) => x.tipo === 'lead').url, /^#\/equipo\/\d+\/h\/\d+$/);
  const delViaje = (await b.chat('Lorenzo', 'GET', `objeto?tipo=venta&id=${b.venta}`)).d.hermanos.map((x) => x.tipo).sort();
  assert.deepEqual(delViaje, ['lead', 'pedido']);
  assert.deepEqual((await b.chat('Lorenzo', 'GET', `objeto?tipo=lead&id=${b.lead}`)).d.hermanos.map((x) => x.tipo).sort(), ['pedido', 'venta']);
});

await test('pedir aprobación: hace lo mismo que "Pasar a Álvaro", deja la tarjeta en el hilo y en el canal, y avisa', async () => {
  const b = await armar();
  assert.equal((await b.chat('Álvaro', 'POST', 'aprobaciones', { cotizacion_id: b.cot, a_id: b.persona('Lorenzo') })).status, 403, 'pedir aprobación es del equipo, como hoy');
  assert.equal((await b.chat('Lorenzo', 'POST', 'aprobaciones', { cotizacion_id: b.cot, a_id: b.persona('Wilber') })).status, 400, 'a un guía no');
  assert.equal((await b.chat('Lorenzo', 'POST', 'aprobaciones', { cotizacion_id: b.cot, a_id: b.persona('Lorenzo') })).status, 400, 'a uno mismo no');
  const r = await pedir(b, 'Mirá el margen', { urgente: true });
  assert.equal(r.status, 201);
  assert.deepEqual(b.estados(), { pedido: 'en_revision', cot: 'en_revision' });
  assert.equal(b.DB.sqlite.prepare('SELECT revisor FROM ct_cotizaciones WHERE id = ?').get(b.cot).revisor, 'Álvaro');
  assert.match(r.d.whatsapp, /URGENTE.*Hola Álvaro/s, 'sigue saliendo el mensaje para WhatsApp');
  const t = await tarjeta(b);
  assert.equal(t.en_canal, 1); assert.equal(t.hilo_id, r.d.hilo_id);
  assert.equal(t.vivo.estado, 'pendiente'); assert.equal(t.vivo.pedida_a, 'Álvaro'); assert.equal(t.vivo.pedida_por, 'Lorenzo'); assert.equal(t.vivo.urgente, true);
  assert.equal(t.vivo.pedido.nombre, 'Familia Roldán'); assert.deepEqual(t.vivo.pedido.destinos, ['Cusco']); assert.equal(t.vivo.pedido.pasajeros, 4);
  assert.ok(t.vivo.total_cent > 0 && t.vivo.pp_cent === Math.round(t.vivo.total_cent / 4)); assert.equal(t.vivo.puede_aprobar, true);
  assert.equal(t.vivo.whatsapp, undefined, 'el link de WhatsApp es para el equipo, no para quien aprueba');
  assert.match((await tarjeta(b, 'Lorenzo')).vivo.whatsapp, /Hola Álvaro/);
  const o = (await b.chat('Álvaro', 'GET', `objeto?tipo=pedido&id=${b.pedido}`)).d;
  assert.deepEqual(o.respuestas.map((m) => m.tipo), ['aprobacion'], 'la misma tarjeta está en el hilo del pedido');
  assert.deepEqual(b.avisos('Álvaro').map((a) => a.titulo), ['URGENTE · Lorenzo te pide aprobar: Familia Roldán']);
  assert.equal((await b.chat('Álvaro', 'GET', 'inicio')).d.me_toca, 1);
  // Volver a pedirla (cambiar la nota) no deja dos tarjetas vivas.
  await pedir(b, 'Ahora con otra nota');
  assert.deepEqual(b.DB.sqlite.prepare('SELECT estado FROM chat_aprobaciones ORDER BY id').all().map((x) => x.estado), ['reemplazada', 'pendiente']);
  assert.equal((await b.chat('Álvaro', 'GET', 'metoca')).d.aprobaciones.length, 1);
  // La tarjeta no se edita ni se borra como un mensaje común.
  assert.equal((await b.chat('Lorenzo', 'PATCH', `mensajes/${t.id}`, { texto: 'x' })).status, 409);
});

await test('aprobar desde la tarjeta: mismas reglas de hoy, queda cerrada con quién y cuándo, y avisa a quien la pidió', async () => {
  const b = await armar();
  await pedir(b);
  const t = await tarjeta(b);
  const r = await b.chat('Álvaro', 'POST', `aprobaciones/${t.vivo.id}/aprobar`, { huella: t.vivo.huella, nota: 'OK el margen' });
  assert.equal(r.status, 200);
  assert.deepEqual(b.estados(), { pedido: 'aprobada', cot: 'aprobada' });
  assert.equal(b.DB.sqlite.prepare('SELECT aprobada_por FROM ct_cotizaciones WHERE id = ?').get(b.cot).aprobada_por, 'Álvaro');
  assert.equal(r.d.mensaje.vivo.estado, 'aprobada'); assert.equal(r.d.mensaje.vivo.resuelta_por, 'Álvaro'); assert.ok(r.d.mensaje.vivo.resuelta_en);
  assert.equal(r.d.mensaje.vivo.total_cent, t.vivo.total_cent, 'la tarjeta cerrada guarda lo que valía');
  assert.deepEqual(b.avisos('Lorenzo').map((a) => a.titulo), ['Álvaro aprobó: Familia Roldán']);
  assert.equal((await b.chat('Álvaro', 'GET', 'inicio')).d.me_toca, 0);
  assert.equal((await b.chat('Álvaro', 'POST', `aprobaciones/${t.vivo.id}/aprobar`, { huella: t.vivo.huella })).status, 409, 'no se aprueba dos veces');
  // Lorenzo se entera por sync: la tarjeta cambió.
  assert.ok((await b.chat('Lorenzo', 'GET', 'sync?rev=0')).d.cambios.some((m) => m.id === t.id && m.vivo.estado === 'aprobada'));
});

await test('lo que hoy bloquea, bloquea igual: con algo en "Te falta" la tarjeta no deja aprobar y dice por qué', async () => {
  const b = await armar();
  await b.ct('Lorenzo', 'POST', `cotizaciones/${b.cot}/lineas`, { dia: 2, tipo: 'traslado', que: 'Traslado a Ollantaytambo' });   // sin precio: lo pidió el cliente
  await pedir(b);
  const t = await tarjeta(b);
  assert.equal(t.vivo.puede_aprobar, false); assert.equal(t.vivo.falta_n, 1);
  assert.match(t.vivo.falta[0], /Traslado a Ollantaytambo/); assert.match(t.vivo.bloqueo, /Falta resolver 1 cosa/);
  const r = await b.chat('Álvaro', 'POST', `aprobaciones/${t.vivo.id}/aprobar`, { huella: t.vivo.huella });
  assert.equal(r.status, 409); assert.match(r.d.error, /No se puede aprobar/);
  // El mismo texto que da el botón del pedido.
  const directo = await b.ct('Álvaro', 'POST', `cotizaciones/${b.cot}/aprobar`, {});
  assert.equal(directo.d.error, r.d.error);
  assert.deepEqual(b.estados(), { pedido: 'en_revision', cot: 'en_revision' });
  assert.equal((await tarjeta(b)).vivo.estado, 'pendiente');
});

await test('nadie aprueba algo que no vio: si la cotización cambió, el servidor rechaza y la tarjeta lo dice', async () => {
  const b = await armar();
  await pedir(b);
  const vista = await tarjeta(b);   // lo que Álvaro tiene en pantalla
  await b.ct('Lorenzo', 'POST', `cotizaciones/${b.cot}/lineas`, { dia: 3, tipo: 'manual', descripcion: 'Cena show', neto: '300' });   // mientras tanto, cambia el precio
  const r = await b.chat('Álvaro', 'POST', `aprobaciones/${vista.vivo.id}/aprobar`, { huella: vista.vivo.huella });
  assert.equal(r.status, 409); assert.equal(r.d.cambio, true); assert.match(r.d.error, /cambió desde que la abriste/);
  assert.deepEqual(b.estados(), { pedido: 'en_revision', cot: 'en_revision' });
  const nueva = await tarjeta(b);
  assert.equal(nueva.vivo.cambio, true, 'la tarjeta avisa "cambió desde que se pidió"');
  assert.ok(nueva.vivo.total_cent > vista.vivo.total_cent, 'y muestra el precio de ahora');
  assert.equal((await b.chat('Álvaro', 'POST', `aprobaciones/${nueva.vivo.id}/aprobar`, { huella: nueva.vivo.huella })).status, 200, 'con lo nuevo a la vista, sí');
  // Sin huella tampoco pasa.
  const c = await armar(); await pedir(c);
  assert.equal((await c.chat('Álvaro', 'POST', `aprobaciones/${(await tarjeta(c)).vivo.id}/aprobar`, {})).status, 409);
});

await test('pedir cambios: la nota es obligatoria, vuelve al equipo y la tarjeta queda cerrada con el motivo', async () => {
  const b = await armar();
  await pedir(b);
  const t = await tarjeta(b);
  assert.equal((await b.chat('Álvaro', 'POST', `aprobaciones/${t.vivo.id}/pedir-cambios`, { huella: t.vivo.huella, texto: '  ' })).status, 400);
  assert.equal((await tarjeta(b)).vivo.estado, 'pendiente');
  const r = await b.chat('Álvaro', 'POST', `aprobaciones/${t.vivo.id}/pedir-cambios`, { huella: t.vivo.huella, texto: 'Bajá el hotel a 3 estrellas' });
  assert.equal(r.status, 200);
  assert.deepEqual(b.estados(), { pedido: 'borrador_listo', cot: 'cambios_pedidos' });
  assert.equal(r.d.mensaje.vivo.estado, 'cambios'); assert.equal(r.d.mensaje.vivo.motivo, 'Bajá el hotel a 3 estrellas');
  assert.deepEqual(b.avisos('Lorenzo').map((a) => [a.titulo, a.texto]), [['Álvaro pidió cambios: Familia Roldán', 'Bajá el hotel a 3 estrellas']]);
});

await test('si se resuelve desde el pedido (botón de siempre), la tarjeta también se cierra', async () => {
  const b = await armar();
  await pedir(b);
  assert.equal((await b.ct('Álvaro', 'POST', `cotizaciones/${b.cot}/aprobar`, { nota: 'desde el pedido' })).status, 200);
  const t = await tarjeta(b);
  assert.equal(t.vivo.estado, 'aprobada'); assert.equal(t.vivo.resuelta_por, 'Álvaro');
  assert.equal((await b.chat('Álvaro', 'GET', 'inicio')).d.me_toca, 0);
  assert.deepEqual(b.avisos('Lorenzo').map((a) => a.titulo), ['Álvaro aprobó: Familia Roldán']);
});

await test('una versión nueva deja la tarjeta vieja sin efecto: no se puede aprobar y sale de "Me toca"', async () => {
  const b = await armar();
  await pedir(b);
  const t = await tarjeta(b);
  await b.chat('Álvaro', 'POST', `aprobaciones/${t.vivo.id}/pedir-cambios`, { huella: t.vivo.huella, texto: 'Cambiar fechas' });
  await pedir(b, 'Listo, mirala de nuevo');   // el equipo la vuelve a pasar
  const t2 = await tarjeta(b);
  b.DB.sqlite.prepare(`UPDATE ct_cotizaciones SET estado = 'borrador' WHERE id = ?`).run(b.cot);   // el pedido siguió por otro lado
  const vieja = await tarjeta(b);
  assert.equal(vieja.vivo.caduca, true); assert.ok(vieja.vivo.porque);
  assert.equal((await b.chat('Álvaro', 'POST', `aprobaciones/${t2.vivo.id}/aprobar`, { huella: t2.vivo.huella })).status, 409);
  assert.equal((await b.chat('Álvaro', 'GET', 'metoca')).d.aprobaciones.length, 0);
  assert.equal((await b.chat('Álvaro', 'GET', 'inicio')).d.me_toca, 0, 'y el contador baja solo');
});

await test('"Me toca": aprobaciones que me pidieron, menciones sin responder y tareas a mi nombre', async () => {
  const b = await armar();
  await pedir(b);
  const gen = b.canal('general');
  const m1 = (await b.chat('Lorenzo', 'POST', 'mensajes', { canal_id: gen, texto: '@Álvaro ¿tenés la tarifa del tren?' })).d.mensaje;
  await b.chat('Ana', 'POST', 'mensajes', { canal_id: gen, texto: '@Álvaro y la del hotel' });
  b.DB.sqlite.prepare(`INSERT INTO op_tareas (titulo, para, por, vence, creado_en) VALUES ('Reservar tren', 'Álvaro', 'Lorenzo', '2026-12-10', ''), ('Otra cosa', 'Ana', 'Lorenzo', NULL, ''), ('Ya hecha', 'Álvaro', 'Lorenzo', NULL, '')`).run();
  b.DB.sqlite.prepare(`UPDATE op_tareas SET estado = 'hecha' WHERE titulo = 'Ya hecha'`).run();
  let mt = (await b.chat('Álvaro', 'GET', 'metoca')).d;
  assert.equal(mt.aprobaciones.length, 1); assert.equal(mt.aprobaciones[0].vivo.pedido.nombre, 'Familia Roldán');
  assert.deepEqual(mt.menciones.map((m) => [m.autor, m.canal]), [['Ana', 'general'], ['Lorenzo', 'general']]);
  assert.deepEqual(mt.tareas.map((t) => t.titulo), ['Reservar tren']);
  assert.equal((await b.chat('Álvaro', 'GET', 'inicio')).d.me_toca, 4);
  // Contestar en el hilo da por respondida esa mención.
  await b.chat('Álvaro', 'POST', 'mensajes', { canal_id: gen, hilo_id: m1.id, texto: 'Sí, US$ 78' });
  mt = (await b.chat('Álvaro', 'GET', 'metoca')).d;
  assert.deepEqual(mt.menciones.map((m) => m.autor), ['Ana']);
  // O tocar "Listo". Nadie puede dar por lista la mención de otro.
  assert.equal((await b.chat('Lorenzo', 'POST', `menciones/${mt.menciones[0].mencion_id}/listo`)).d.cambios, 0);
  assert.equal((await b.chat('Álvaro', 'POST', `menciones/${mt.menciones[0].mencion_id}/listo`)).d.cambios, 1);
  assert.equal((await b.chat('Álvaro', 'GET', 'metoca')).d.menciones.length, 0);
  assert.equal((await b.chat('Álvaro', 'GET', 'inicio')).d.me_toca, 2);
  // Cada uno ve lo suyo.
  const deLorenzo = (await b.chat('Lorenzo', 'GET', 'metoca')).d;
  assert.equal(deLorenzo.aprobaciones.length + deLorenzo.menciones.length + deLorenzo.tareas.length, 0);
  // El guía tiene "Me toca" (menciones y tareas) pero nunca aprobaciones.
  b.DB.sqlite.prepare(`INSERT INTO op_tareas (titulo, para, creado_en) VALUES ('Recoger en aeropuerto', 'Wilber', '')`).run();
  const deWilber = (await b.chat('Wilber', 'GET', 'metoca')).d;
  assert.deepEqual([deWilber.aprobaciones.length, deWilber.tareas.map((t) => t.titulo)], [0, ['Recoger en aeropuerto']]);
});

console.log(`chat fase 2: ${n} pruebas OK`);
