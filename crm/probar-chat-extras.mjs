// Pruebas del chat del equipo, fases 4 y 5: avisos del sistema, adjuntos y tareas desde un mensaje.
// Uso: node crm/probar-chat-extras.mjs
import assert from 'node:assert/strict';
import { baseCompleta, TOKENS } from './banco/base.mjs';
import { onRequest as chat } from '../functions/api/chat/[[ruta]].js';
import { onRequest as ct } from '../functions/api/ct/[[ruta]].js';
import { onRequest as op } from '../functions/api/op/[[ruta]].js';
import { revisar } from '../functions/_lib/app-avisos.js';
import { TOPE_IMAGEN, TOPE_PDF } from '../functions/_lib/chat-extras.js';

const QUIEN = { Lorenzo: 'admin', Ana: 'cliente', Álvaro: 'cotizador', Wilber: 'operativo' };
const hoyLima = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);

async function armar() {
  const b = baseCompleta();
  const llamar = (fn, zona) => async (nombre, metodo, ruta, body) => {
    const [camino] = ruta.split('?');
    const request = new Request(`https://crm.test/api/${zona}/${ruta}`, { method: metodo, headers: { 'x-crm-token': TOKENS[QUIEN[nombre]], 'x-crm-usuario': encodeURIComponent(nombre), 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const r = await fn({ request, env: b.env, params: { ruta: camino.split('/') } });
    const tipo = r.headers.get('content-type') || '';
    return { status: r.status, tipo, d: tipo.includes('json') ? await r.json() : new Uint8Array(await r.arrayBuffer()), cab: r.headers };
  };
  b.chat = llamar(chat, 'chat'); b.ct = llamar(ct, 'ct'); b.op = llamar(op, 'op');
  for (const p of Object.keys(QUIEN)) await b.chat(p, 'GET', 'inicio');
  b.persona = (nombre) => b.DB.sqlite.prepare('SELECT id FROM chat_personas WHERE nombre = ?').get(nombre).id;
  b.canal = (slug) => b.DB.sqlite.prepare('SELECT id FROM chat_canales WHERE slug = ?').get(slug).id;
  b.msjs = async (quien, slug) => (await b.chat(quien, 'GET', `mensajes?canal=${b.canal(slug)}`)).d.mensajes;
  b.pushes = () => b.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM app_avisos').get().n;
  b.tick = (o) => revisar(b.env, { fetchImpl: async () => ({ ok: true, status: 201 }), ...o });
  return b;
}
const b64 = (n, relleno = 65) => Buffer.alloc(n, relleno).toString('base64');
let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e); process.exit(1); } };

// ------------------------------ fase 4: avisos del sistema ------------------------------
await test('propuesta vista: cae en la conversación del pedido y en #cotizaciones; cinco vistas en el día son UN mensaje', async () => {
  const b = await armar();
  const p = await b.ct('Lorenzo', 'POST', 'pedidos', { nombre: 'Familia Roldán', pasajeros: 4, destinos: [{ ciudad: 'Cusco', noches: 3 }], fecha_inicio: '2027-03-14', dias: 4, categoria_hotel: 'sin_hotel' });
  b.DB.sqlite.prepare(`INSERT INTO ct_propuestas (pedido_id, cotizacion_id, slug, borrador_json) VALUES (?, ?, 'roldan-ab12cd', '{}')`).run(p.d.id, p.d.cotizacion_id);
  const alerta = b.DB.sqlite.prepare(`INSERT INTO propuesta_alertas (slug, tipo, texto, creado_en) VALUES (?, ?, ?, ?)`);
  alerta.run('roldan-ab12cd', 'apertura', 'historial viejo', `${hoyLima()} 15:00:00`);
  await b.tick();   // primera vuelta: arranca desde lo último, no publica el historial
  assert.equal((await b.msjs('Álvaro', 'cotizaciones')).length, 0);
  alerta.run('roldan-ab12cd', 'apertura', 'Abrió la propuesta', `${hoyLima()} 18:05:00`);
  await b.tick();
  let lista = await b.msjs('Álvaro', 'cotizaciones');
  assert.deepEqual(lista.map((m) => m.tipo), ['objeto', 'aviso']);
  assert.equal(lista[1].autor, 'Sistema'); assert.equal(lista[1].en_canal, 1); assert.equal(lista[1].hilo_id, lista[0].id);
  assert.deepEqual([lista[1].datos.clase, lista[1].datos.titulo, lista[1].datos.sub, lista[1].datos.url], ['propuesta_vista', 'Familia Roldán', 'Vista 1 vez, a las 13:05.', `#/cotizaciones/pedido/${p.d.id}`]);
  const rev = (await b.chat('Álvaro', 'GET', 'inicio')).d.rev;
  for (const h of ['19:10', '20:20', '21:30', '21:40']) alerta.run('roldan-ab12cd', 'reabrio', 'Volvió a abrir', `${hoyLima()} ${h}:00`);
  await b.tick();
  lista = await b.msjs('Álvaro', 'cotizaciones');
  assert.equal(lista.filter((m) => m.tipo === 'aviso').length, 1, 'no se publican cinco');
  assert.equal(lista[1].datos.sub, 'Vista 5 veces, la última 16:40.');
  // Las pantallas abiertas se enteran del cambio, y el canal no vuelve a quedar "sin leer" por eso.
  const s = (await b.chat('Álvaro', 'GET', `sync?rev=${rev}`)).d;
  assert.ok(s.cambios.some((m) => m.id === lista[1].id && /5 veces/.test(m.datos.sub)));
  // Aceptar la propuesta sí es un aviso aparte.
  alerta.run('roldan-ab12cd', 'aceptada', 'Marta aceptó la propuesta', `${hoyLima()} 22:00:00`);
  await b.tick();
  assert.deepEqual((await b.msjs('Álvaro', 'cotizaciones')).map((m) => m.datos && m.datos.clase).filter(Boolean), ['propuesta_vista', 'propuesta_aceptada']);
  // Y también está en la pestaña Conversación del pedido.
  assert.equal((await b.chat('Lorenzo', 'GET', `objeto?tipo=pedido&id=${p.d.id}`)).d.respuestas.length, 2);
});

await test('lead caliente: se anuncia una sola vez, en su conversación y en #general; los que ya eran calientes no', async () => {
  const b = await armar();
  const lead = b.DB.sqlite.prepare(`INSERT INTO leads (nombre, destinos, personas, ia_calificacion, creado_en, actualizado_en) VALUES (?, ?, ?, ?, '2026-12-01', '2026-12-01')`);
  lead.run('Viejo caliente', 'Cusco', 2, 'caliente');
  await b.tick();
  assert.equal((await b.msjs('Lorenzo', 'general')).length, 0, 'el historial no se publica');
  lead.run('Marta Quiroga', 'Cusco y Puno', 6, 'caliente');
  lead.run('Un curioso', 'Lima', 1, 'curioso');
  await b.tick(); await b.tick();
  const lista = await b.msjs('Álvaro', 'general');
  assert.deepEqual(lista.map((m) => m.tipo), ['objeto', 'aviso']);
  assert.equal(lista[0].vivo.titulo, 'Marta Quiroga');
  assert.deepEqual([lista[1].datos.clase, lista[1].datos.titulo, lista[1].datos.sub], ['lead_caliente', 'Marta Quiroga', '6 pasajeros · Cusco y Puno']);
  assert.equal((await b.chat('Wilber', 'GET', 'sync?rev=0')).d.cambios.some((m) => JSON.stringify(m).includes('Quiroga')), false, 'los guías no ven leads');
});

await test('diario de las 8: cobros vencidos solo en #administración; servicios del día en #operación y sin montos', async () => {
  const b = await armar();
  const hoy = hoyLima();
  b.DB.sqlite.prepare(`INSERT INTO ventas (id, origen, producto_slug, producto_nombre, fecha_inicio, total_centavos, sena_centavos, nombre, email, estado, adultos, menores, creado_en, actualizado_en)
    VALUES ('v-mendez', 'manual', 'cusco', 'Cusco clásico', ?, 240000, 120000, 'Grupo Méndez', 'g@x.test', 'pendiente_pago', 4, 0, '2026-11-01', '2026-11-01')`).run(hoy);
  b.DB.sqlite.prepare(`INSERT INTO venta_servicios (venta_id, fecha, hora, descripcion, punto_recojo, guia, chofer, estado, del_pasajero, creado_en, actualizado_en) VALUES ('v-mendez', ?, '06:30', 'Traslado aeropuerto', 'Hotel Sol', 'Wilber', 'Edgar', 'pendiente', 0, '', '')`).run(hoy);
  const antes = b.pushes();
  const r = await b.tick({ forzarDiario: true });
  assert.equal(r.chat.fallas, undefined, 'ninguna parte falló: ' + JSON.stringify(r.chat));
  const adm = await b.msjs('Lorenzo', 'administracion');
  assert.equal(adm.length, 1); assert.equal(adm[0].datos.clase, 'cobro_vencido');
  assert.match(adm[0].datos.titulo, /1 cobro vencido · /); assert.match(adm[0].datos.lineas[0].t, /Grupo Méndez · /); assert.equal(adm[0].datos.lineas[0].url, '#/op/venta/v-mendez/cobros');
  const ops = await b.msjs('Wilber', 'operacion');
  assert.equal(ops.length, 1); assert.equal(ops[0].datos.clase, 'servicios');
  assert.match(ops[0].datos.lineas[0].t, /06:30 Traslado aeropuerto · Grupo Méndez, 4 pax · Wilber y Edgar · Hotel Sol/);
  // La plata no le llega a Álvaro ni a los guías por ningún lado.
  for (const p of ['Álvaro', 'Wilber']) {
    const todo = JSON.stringify((await b.chat(p, 'GET', 'sync?rev=0')).d);
    assert.ok(!/cobro|vencid|2\.?400|1\.?200|US\$|S\/ /i.test(todo), `${p} no ve cobros ni montos: ${todo.match(/.{0,40}(cobro|vencid|US\$).{0,40}/i)?.[0]}`);
    assert.equal((await b.chat(p, 'GET', `mensajes?canal=${b.canal('administracion')}`)).status, 403);
  }
  // Estos mensajes no mandan un aviso propio al celular: solo salen los de siempre.
  assert.equal(b.DB.sqlite.prepare(`SELECT COUNT(*) AS n FROM app_avisos WHERE tipo = 'chat'`).get().n, 0);
  assert.ok(b.pushes() >= antes);
  // Una vez por día.
  await b.tick();
  assert.equal((await b.msjs('Lorenzo', 'administracion')).length, 1);
});

await test('con el chat apagado el reloj no publica nada (CRM de otro cliente)', async () => {
  const b = await armar();
  delete b.env.CHAT_ACTIVO;
  b.DB.sqlite.prepare(`INSERT INTO leads (nombre, ia_calificacion, creado_en, actualizado_en) VALUES ('X', 'caliente', '', '')`).run();
  const r = await b.tick({ forzarDiario: true });
  assert.equal(r.chat.publicados, 0);
  assert.equal(b.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM chat_mensajes').get().n, 0);
});

// ------------------------------ fase 5: adjuntos ------------------------------
await test('adjuntos: imagen y PDF chicos se guardan, se listan sin el contenido y se bajan con permiso', async () => {
  const b = await armar();
  const gen = b.canal('general');
  const r = await b.chat('Lorenzo', 'POST', 'mensajes', { canal_id: gen, texto: '', archivos: [{ nombre: 'voucher hotel.webp', mime: 'image/webp', datos: b64(2000), ancho: 800, alto: 600 }, { nombre: 'tarifas.pdf', mime: 'application/pdf', datos: 'data:application/pdf;base64,' + b64(5000) }] });
  assert.equal(r.status, 201, JSON.stringify(r.d));
  assert.deepEqual(r.d.mensaje.archivos.map((a) => [a.nombre, a.mime, a.tamano, a.ancho]), [['voucher hotel.webp', 'image/webp', 2000, 800], ['tarifas.pdf', 'application/pdf', 5000, null]]);
  assert.ok(!JSON.stringify(r.d).includes(b64(2000).slice(0, 40)), 'el contenido no viaja en la lista de mensajes');
  const lista = await b.msjs('Álvaro', 'general');
  assert.equal(lista[0].archivos.length, 2);
  const a = lista[0].archivos[0];
  const bajado = await b.chat('Álvaro', 'GET', `archivos/${a.id}`);
  assert.equal(bajado.status, 200); assert.equal(bajado.tipo, 'image/webp'); assert.equal(bajado.d.length, 2000); assert.equal(bajado.d[0], 65);
  assert.equal(bajado.cab.get('x-content-type-options'), 'nosniff');
  assert.equal((await b.chat('Wilber', 'GET', `archivos/${a.id}`)).status, 404, 'un guía no baja adjuntos de #general');
  // Un directo: solo las dos personas.
  const dm = (await b.chat('Lorenzo', 'POST', 'directos', { persona_id: b.persona('Ana') })).d.canal.id;
  const priv = (await b.chat('Lorenzo', 'POST', 'mensajes', { canal_id: dm, texto: 'pasaporte', archivos: [{ nombre: 'p.jpg', mime: 'image/jpeg', datos: b64(100) }] })).d.mensaje.archivos[0].id;
  assert.equal((await b.chat('Ana', 'GET', `archivos/${priv}`)).status, 200);
  assert.equal((await b.chat('Álvaro', 'GET', `archivos/${priv}`)).status, 404);
  // Borrar el mensaje se lleva el adjunto (libera lugar).
  await b.chat('Lorenzo', 'DELETE', `mensajes/${lista[0].id}`);
  assert.equal(b.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM chat_archivos WHERE mensaje_id = ?').get(lista[0].id).n, 0);
  assert.equal((await b.chat('Álvaro', 'GET', `archivos/${a.id}`)).status, 404);
});

await test('adjuntos: topes de tamaño, de cantidad y de tipo; y el techo total del chat', async () => {
  const b = await armar();
  const gen = b.canal('general');
  const mandar = (archivos) => b.chat('Lorenzo', 'POST', 'mensajes', { canal_id: gen, texto: 'x', archivos });
  assert.equal((await mandar([{ nombre: 'grande.jpg', mime: 'image/jpeg', datos: b64(TOPE_IMAGEN + 1) }])).status, 400);
  assert.equal((await mandar([{ nombre: 'justo.jpg', mime: 'image/jpeg', datos: b64(TOPE_IMAGEN) }])).status, 201);
  assert.equal((await mandar([{ nombre: 'grande.pdf', mime: 'application/pdf', datos: b64(TOPE_PDF + 1) }])).status, 400);
  assert.match((await mandar([{ nombre: 'virus.exe', mime: 'application/x-msdownload', datos: b64(10) }])).d.error, /Solo se pueden adjuntar/);
  assert.equal((await mandar([{ nombre: 'x.svg', mime: 'image/svg+xml', datos: b64(10) }])).status, 400, 'SVG no: puede traer scripts');
  assert.equal((await mandar([{ nombre: 'a.png', mime: 'image/png', datos: '<script>' }])).status, 400);
  assert.equal((await mandar(Array.from({ length: 5 }, (_, i) => ({ nombre: i + '.png', mime: 'image/png', datos: b64(10) })))).status, 400);
  assert.equal((await b.chat('Lorenzo', 'POST', 'mensajes', { canal_id: gen, texto: '', archivos: [] })).status, 400, 'ni texto ni adjunto');
  // Techo total: con la tabla "llena", no entra ni uno más.
  b.DB.sqlite.prepare(`INSERT INTO chat_archivos (mensaje_id, nombre, mime, tamano, datos) VALUES (0, 'relleno', 'image/png', ?, 'AA==')`).run(150 * 1024 * 1024);
  const lleno = await mandar([{ nombre: 'uno.png', mime: 'image/png', datos: b64(10) }]);
  assert.equal(lleno.status, 507); assert.match(lleno.d.error, /tope de adjuntos/);
  assert.equal((await b.chat('Lorenzo', 'POST', 'mensajes', { canal_id: gen, texto: 'el texto solo sigue andando' })).status, 201);
});

// ------------------------------ fase 5: tareas desde un mensaje ------------------------------
await test('tarea desde un mensaje: es una fila de Operación, aparece en "Me toca" y cerrarla en un lado la cierra en el otro', async () => {
  const b = await armar();
  const sub = (usuario, rol) => b.DB.sqlite.prepare(`INSERT INTO app_suscripciones (endpoint, usuario, rol, tipos) VALUES (?, ?, ?, '["chat"]')`).run(`https://push.test/${usuario}`, usuario, rol);
  sub('Álvaro', 'cotizador');
  const gen = b.canal('general');
  const m = (await b.chat('Lorenzo', 'POST', 'mensajes', { canal_id: gen, texto: 'Hay que reservar el tren de los Roldán' })).d.mensaje;
  assert.equal((await b.chat('Wilber', 'POST', `mensajes/${m.id}/tarea`, { para_id: b.persona('Wilber') })).status, 403, 'los guías no arman tareas (igual que en Operación)');
  assert.equal((await b.chat('Lorenzo', 'POST', `mensajes/${m.id}/tarea`, { para_id: 999 })).status, 400);
  assert.equal((await b.chat('Lorenzo', 'POST', `mensajes/${m.id}/tarea`, { para_id: b.persona('Álvaro'), vence: '10/12' })).status, 400);
  const r = await b.chat('Lorenzo', 'POST', `mensajes/${m.id}/tarea`, { para_id: b.persona('Álvaro'), vence: '2026-12-10' });
  assert.equal(r.status, 201);
  assert.deepEqual([r.d.mensaje.tarea.para, r.d.mensaje.tarea.vence, r.d.mensaje.tarea.hecha, r.d.mensaje.tarea.titulo], ['Álvaro', '2026-12-10', false, 'Hay que reservar el tren de los Roldán']);
  assert.equal((await b.chat('Lorenzo', 'POST', `mensajes/${m.id}/tarea`, { para_id: b.persona('Ana') })).status, 409, 'una tarea por mensaje');
  // Es la misma tarea de Operación › Hoy.
  const enOp = (await b.op('Álvaro', 'GET', 'tareas')).d;
  assert.deepEqual(enOp.map((t) => [t.titulo, t.para, t.por, t.estado]), [['Hay que reservar el tren de los Roldán', 'Álvaro', 'Lorenzo', 'abierta']]);
  assert.deepEqual((await b.chat('Álvaro', 'GET', 'metoca')).d.tareas.map((t) => t.titulo), ['Hay que reservar el tren de los Roldán']);
  assert.equal(b.DB.sqlite.prepare(`SELECT titulo FROM app_avisos WHERE tipo = 'chat'`).get().titulo, 'Lorenzo te dejó una tarea');
  // Álvaro la cierra en Operación: el mensaje del chat pasa a "hecha" y las pantallas se enteran.
  const rev = (await b.chat('Lorenzo', 'GET', 'inicio')).d.rev;
  assert.equal((await b.op('Álvaro', 'POST', `tareas/${enOp[0].id}/cerrar`, {})).status, 200);
  const s = (await b.chat('Lorenzo', 'GET', `sync?rev=${rev}`)).d;
  assert.equal(s.cambios.find((x) => x.id === m.id).tarea.hecha, true);
  assert.equal((await b.chat('Álvaro', 'GET', 'metoca')).d.tareas.length, 0);
  // Al revés: otra tarea, cerrada desde el chat, queda hecha en Operación.
  const m2 = (await b.chat('Ana', 'POST', 'mensajes', { canal_id: gen, texto: 'Llamar al hotel' })).d.mensaje;
  const t2 = (await b.chat('Ana', 'POST', `mensajes/${m2.id}/tarea`, { para_id: b.persona('Lorenzo'), titulo: 'Confirmar late check-out' })).d.mensaje.tarea;
  assert.equal(t2.titulo, 'Confirmar late check-out');
  assert.equal((await b.chat('Álvaro', 'POST', `tareas/${t2.id}/cerrar`)).status, 403, 'no es suya ni la pidió, y no es del equipo');
  assert.equal((await b.chat('Lorenzo', 'POST', `tareas/${t2.id}/cerrar`)).status, 200);
  assert.equal(b.DB.sqlite.prepare('SELECT estado FROM op_tareas WHERE id = ?').get(t2.id).estado, 'hecha');
  assert.equal((await b.msjs('Ana', 'general')).find((x) => x.id === m2.id).tarea.hecha, true);
});

await test('una tarea armada en la conversación de un viaje queda unida a ese viaje', async () => {
  const b = await armar();
  b.DB.sqlite.prepare(`INSERT INTO ventas (id, origen, producto_slug, producto_nombre, fecha_inicio, total_centavos, sena_centavos, nombre, email, creado_en, actualizado_en) VALUES ('v-1', 'manual', 'c', 'Cusco', '2027-03-14', 100, 50, 'Marta', 'm@x.test', '', '')`).run();
  const m = (await b.chat('Lorenzo', 'POST', 'objeto', { tipo: 'venta', id: 'v-1', texto: 'Falta el voucher del tren' })).d.mensaje;
  await b.chat('Lorenzo', 'POST', `mensajes/${m.id}/tarea`, { para_id: b.persona('Ana') });
  assert.equal(b.DB.sqlite.prepare('SELECT venta_id FROM op_tareas WHERE chat_mensaje_id = ?').get(m.id).venta_id, 'v-1');
});

console.log(`chat fases 4 y 5: ${n} pruebas OK`);
