// Pruebas del chat interno (sección Equipo), fase 1. Uso: node crm/probar-chat.mjs
// Corre la Function de verdad (functions/api/chat) contra una D1 de mentira en memoria.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { abrirD1 } from './banco/d1.mjs';
import { onRequest } from '../functions/api/chat/[[ruta]].js';
import { mencionados } from '../functions/_lib/chat.js';

const aqui = (f) => fileURLToPath(new URL(f, import.meta.url));
const TOKENS = { admin: 'tok-admin', cliente: 'tok-equipo', cotizador: 'tok-cotizador', operativo: 'tok-operativo' };

function armar({ activo = true } = {}) {
  const DB = abrirD1();
  // Lo mínimo que la migración 075 espera encontrar de migraciones anteriores.
  DB.sqlite.exec(`CREATE TABLE wa_mensajes (id INTEGER PRIMARY KEY); CREATE TABLE propuesta_alertas (id INTEGER PRIMARY KEY);
    CREATE TABLE op_config (clave TEXT PRIMARY KEY, valor TEXT NOT NULL, actualizado_en TEXT NOT NULL);
    INSERT INTO op_config VALUES ('equipo', '["Lorenzo","Álvaro","Ana"]', ''), ('guias', '["Wilber","Rosa"]', ''), ('choferes', '["Edgar"]', '');`);
  DB.cargar(aqui('./migracion-071-app-celular.sql'));
  // Celulares con avisos activados ANTES de la migración: tienen que quedar con el tipo "chat".
  const sub = (usuario, rol) => DB.sqlite.prepare('INSERT INTO app_suscripciones (endpoint, usuario, rol) VALUES (?, ?, ?)').run(`https://push.test/${rol}-${usuario}`, usuario, rol);
  sub('Lorenzo', 'admin'); sub('Ana', 'cliente'); sub('Álvaro', 'cotizador'); sub('Wilber', 'operativo');
  sub('Lorenzo', 'operativo');   // un guía que puso "Lorenzo" en su celular: no tiene que recibir lo de Lorenzo
  DB.cargar(aqui('./migracion-075-equipo-chat.sql'));
  DB.cargar(aqui('./migracion-076-equipo-objetos.sql'));
  DB.sqlite.exec(`CREATE TABLE op_tareas (id INTEGER PRIMARY KEY AUTOINCREMENT, titulo TEXT NOT NULL, nota TEXT, venta_id TEXT, lead_id INTEGER, para TEXT NOT NULL, por TEXT, vence TEXT, prioridad TEXT, estado TEXT NOT NULL DEFAULT 'abierta', cierre_nota TEXT, vista_en TEXT, creado_en TEXT NOT NULL, cerrada_en TEXT)`);
  DB.cargar(aqui('./migracion-077-equipo-avisos-tareas-archivos.sql'));
  const env = { DB, CRM_ADMIN_TOKEN: TOKENS.admin, CRM_TOKEN: TOKENS.cliente, CRM_COTIZADOR_TOKEN: TOKENS.cotizador, CRM_OPERATIVO_TOKEN: TOKENS.operativo, ...(activo ? { CHAT_ACTIVO: '1' } : {}) };
  const pedir = async (rol, nombre, metodo, ruta, body) => {
    const [camino, query = ''] = ruta.split('?');
    const request = new Request('https://crm.test/api/chat/' + camino + (query ? '?' + query : ''), {
      method: metodo, headers: { ...(rol ? { 'x-crm-token': TOKENS[rol] || rol } : {}), 'x-crm-usuario': encodeURIComponent(nombre || ''), 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const r = await onRequest({ request, env, params: { ruta: camino.split('/') } });
    return { status: r.status, d: await r.json() };
  };
  return { DB, env, pedir };
}
const QUIEN = { Lorenzo: 'admin', Ana: 'cliente', Álvaro: 'cotizador', Wilber: 'operativo', Rosa: 'operativo', Edgar: 'operativo' };
const como = (b, nombre) => (metodo, ruta, body) => b.pedir(QUIEN[nombre], nombre, metodo, ruta, body);
const canalDe = async (b, nombre, slug) => (await como(b, nombre)('GET', 'inicio')).d.canales.find((c) => c.slug === slug);
const idCanal = (b, slug) => b.DB.sqlite.prepare('SELECT id FROM chat_canales WHERE slug = ?').get(slug).id;
const avisosDe = (b, usuario, rol) => b.DB.sqlite.prepare(`SELECT a.titulo, a.texto, a.url FROM app_avisos a JOIN app_suscripciones s ON s.id = a.suscripcion_id WHERE s.usuario = ? AND s.rol = ? ORDER BY a.id`).all(usuario, rol);

let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e); process.exit(1); } };

await test('apagado: sin CHAT_ACTIVO la sección no existe', async () => {
  const b = armar({ activo: false });
  assert.deepEqual((await b.pedir('admin', 'Lorenzo', 'GET', 'inicio')).d, { activo: false });
  assert.equal((await b.pedir('admin', 'Lorenzo', 'POST', 'mensajes', { canal_id: 1, texto: 'hola' })).status, 404);
});

await test('sin las tablas tampoco existe (CRM de otro cliente sin la migración)', async () => {
  const b = armar();
  b.DB.sqlite.exec('DROP TABLE chat_personas');
  assert.deepEqual((await b.pedir('admin', 'Lorenzo', 'GET', 'inicio')).d, { activo: false });
});

await test('sin token o con uno inventado: 401', async () => {
  const b = armar();
  assert.equal((await b.pedir(null, 'Lorenzo', 'GET', 'inicio')).status, 401);
  assert.equal((await b.pedir('cualquiera', 'Lorenzo', 'GET', 'inicio')).status, 401);
});

await test('la lista de personas sale de Operación: equipo, Álvaro cotizador, guías y choferes', async () => {
  const b = armar();
  const { d } = await como(b, 'Lorenzo')('GET', 'inicio');
  assert.equal(d.yo.nombre, 'Lorenzo');
  assert.deepEqual(d.personas.map((p) => `${p.nombre}:${p.grupo}`).sort(), ['Ana:equipo', 'Edgar:operativo', 'Lorenzo:equipo', 'Rosa:operativo', 'Wilber:operativo', 'Álvaro:cotizador'].sort());
});

await test('el nombre tiene que ser del grupo del token: un guía no puede escribir como Lorenzo', async () => {
  const b = armar();
  await como(b, 'Lorenzo')('GET', 'inicio');
  const r = await b.pedir('operativo', 'Lorenzo', 'GET', 'inicio');
  assert.equal(r.d.elegir, true);
  assert.deepEqual(r.d.personas.map((p) => p.nombre).sort(), ['Edgar', 'Rosa', 'Wilber']);   // solo le ofrece los de su grupo
  const op = idCanal(b, 'operacion');
  assert.equal((await b.pedir('operativo', 'Lorenzo', 'POST', 'mensajes', { canal_id: op, texto: 'soy Lorenzo' })).status, 403);
  assert.equal((await b.pedir('operativo', 'Lorenzo', 'GET', `mensajes?canal=${op}`)).status, 403);
  assert.equal((await b.pedir('cotizador', 'Ana', 'POST', 'mensajes', { canal_id: op, texto: 'soy Ana' })).status, 403);
  assert.equal((await b.pedir('admin', 'Nadie', 'GET', 'inicio')).d.elegir, true);   // nombre libre que no está en la lista
  assert.equal((await b.pedir('admin', 'lorenzo', 'GET', 'inicio')).d.yo.nombre, 'Lorenzo');   // mayúsculas no importan
});

// La matriz completa: cada rol contra cada canal, para leer, escribir, abrir un hilo y enterarse por sync.
const ENTRA = { general: ['Lorenzo', 'Ana', 'Álvaro'], cotizaciones: ['Lorenzo', 'Ana', 'Álvaro'], operacion: ['Lorenzo', 'Ana', 'Álvaro', 'Wilber'], administracion: ['Lorenzo', 'Ana'] };
await test('matriz de permisos: cada rol contra cada canal (lista, leer, escribir, hilo, sync)', async () => {
  const b = armar();
  for (const p of Object.keys(QUIEN)) await como(b, p)('GET', 'inicio');
  const revs = {};
  for (const p of ['Lorenzo', 'Ana', 'Álvaro', 'Wilber']) revs[p] = (await como(b, p)('GET', 'inicio')).d.rev;
  const raices = {};
  for (const slug of Object.keys(ENTRA)) raices[slug] = (await como(b, 'Lorenzo')('POST', 'mensajes', { canal_id: idCanal(b, slug), texto: `secreto de ${slug}: US$ 1.200` })).d.mensaje.id;
  for (const p of ['Lorenzo', 'Ana', 'Álvaro', 'Wilber']) {
    const yo = como(b, p);
    const visibles = (await yo('GET', 'inicio')).d.canales.filter((c) => c.tipo === 'canal').map((c) => c.slug).sort();
    assert.deepEqual(visibles, Object.keys(ENTRA).filter((s) => ENTRA[s].includes(p)).sort(), `canales de ${p}`);
    const s = await yo('GET', `sync?rev=${revs[p]}`);
    assert.deepEqual([...new Set(s.d.cambios.map((m) => m.canal_id))].sort(), Object.keys(ENTRA).filter((x) => ENTRA[x].includes(p)).map((x) => idCanal(b, x)).sort(), `sync de ${p}`);
    for (const slug of Object.keys(ENTRA)) {
      const id = idCanal(b, slug), ok = ENTRA[slug].includes(p), que = `${p} en ${slug}`;
      assert.equal((await yo('GET', `mensajes?canal=${id}`)).status, ok ? 200 : 403, 'leer: ' + que);
      assert.equal((await yo('GET', `hilo?id=${raices[slug]}`)).status, ok ? 200 : 404, 'hilo: ' + que);
      assert.equal((await yo('POST', 'mensajes', { canal_id: id, texto: 'hola' })).status, ok ? 201 : 403, 'escribir: ' + que);
      assert.equal((await yo('POST', 'mensajes', { canal_id: id, hilo_id: raices[slug], texto: 'respuesta' })).status, ok ? 201 : 403, 'responder: ' + que);
      assert.equal((await yo('POST', 'leer', { canal_id: id, hasta: 999 })).status, ok ? 200 : 403, 'marcar leído: ' + que);
    }
  }
  // Nada de #administración le llega nunca a Álvaro ni a un guía, ni por la puerta de atrás.
  for (const p of ['Álvaro', 'Wilber']) {
    const todo = JSON.stringify((await como(b, p)('GET', 'sync?rev=0')).d);
    assert.ok(!todo.includes('administra'), `${p} no ve ni el nombre de #administración`);
    assert.ok(!todo.includes('secreto de administracion'));
  }
  assert.ok(!JSON.stringify((await como(b, 'Wilber')('GET', 'sync?rev=0')).d).includes('secreto de cotizaciones'));
});

await test('directos: solo las dos personas; nadie más lo ve, ni el admin', async () => {
  const b = armar();
  for (const p of Object.keys(QUIEN)) await como(b, p)('GET', 'inicio');
  const personas = (await como(b, 'Ana')('GET', 'inicio')).d.personas;
  const id = (nombre) => personas.find((p) => p.nombre === nombre).id;
  const { d } = await como(b, 'Ana')('POST', 'directos', { persona_id: id('Wilber') });
  assert.equal(d.canal.nombre, 'Wilber');
  assert.equal((await como(b, 'Ana')('POST', 'directos', { persona_id: id('Wilber') })).d.canal.id, d.canal.id, 'no se duplica');
  assert.equal((await como(b, 'Wilber')('POST', 'directos', { persona_id: id('Ana') })).d.canal.id, d.canal.id, 'es el mismo desde el otro lado');
  assert.equal((await como(b, 'Ana')('POST', 'directos', { persona_id: id('Ana') })).status, 400);
  const m = (await como(b, 'Ana')('POST', 'mensajes', { canal_id: d.canal.id, texto: 'Wilber, mañana 6:30 en el aeropuerto' })).d.mensaje;
  const wilber = (await como(b, 'Wilber')('GET', 'inicio')).d.canales.find((c) => c.id === d.canal.id);
  assert.equal(wilber.nombre, 'Ana'); assert.equal(wilber.no_leidos, 1);
  assert.equal((await como(b, 'Wilber')('GET', `mensajes?canal=${d.canal.id}`)).d.mensajes[0].texto, 'Wilber, mañana 6:30 en el aeropuerto');
  for (const p of ['Lorenzo', 'Álvaro', 'Rosa']) {
    assert.equal((await como(b, p)('GET', `mensajes?canal=${d.canal.id}`)).status, 403, `${p} no lee el directo`);
    assert.equal((await como(b, p)('GET', `hilo?id=${m.id}`)).status, 404);
    assert.equal((await como(b, p)('POST', 'mensajes', { canal_id: d.canal.id, texto: 'me meto' })).status, 403);
    assert.ok(!JSON.stringify((await como(b, p)('GET', 'sync?rev=0')).d).includes('aeropuerto'), `${p} no se entera por sync`);
    assert.ok(!(await como(b, p)('GET', 'inicio')).d.canales.some((c) => c.id === d.canal.id));
  }
  // El directo avisa siempre al otro, sin nombrarlo.
  assert.deepEqual(avisosDe(b, 'Wilber', 'operativo').map((a) => a.titulo), ['Ana']);
});

await test('hilos: las respuestas no van al canal, se cuentan en la raíz, y no hay hilo dentro de un hilo', async () => {
  const b = armar();
  for (const p of ['Lorenzo', 'Álvaro']) await como(b, p)('GET', 'inicio');
  const ct = idCanal(b, 'cotizaciones'), gen = idCanal(b, 'general');
  const raiz = (await como(b, 'Lorenzo')('POST', 'mensajes', { canal_id: ct, texto: 'Pedido Roldán' })).d.mensaje;
  const r1 = (await como(b, 'Álvaro')('POST', 'mensajes', { canal_id: ct, hilo_id: raiz.id, texto: 'Falta el hotel' })).d.mensaje;
  await como(b, 'Lorenzo')('POST', 'mensajes', { canal_id: ct, hilo_id: raiz.id, texto: 'Dale' });
  const canal = (await como(b, 'Lorenzo')('GET', `mensajes?canal=${ct}`)).d.mensajes;
  assert.equal(canal.length, 1); assert.equal(canal[0].respuestas_n, 2);
  const h = (await como(b, 'Lorenzo')('GET', `hilo?id=${raiz.id}`)).d;
  assert.deepEqual(h.respuestas.map((m) => m.texto), ['Falta el hotel', 'Dale']);
  assert.equal((await como(b, 'Lorenzo')('POST', 'mensajes', { canal_id: ct, hilo_id: r1.id, texto: 'x' })).status, 404, 'no se responde a una respuesta');
  assert.equal((await como(b, 'Lorenzo')('POST', 'mensajes', { canal_id: gen, hilo_id: raiz.id, texto: 'x' })).status, 404, 'el hilo es de otro canal');
  assert.equal((await como(b, 'Lorenzo')('GET', `hilo?id=${r1.id}`)).status, 404);
});

await test('no leídos: cuentan lo ajeno, se cortan en 99 y se limpian al leer', async () => {
  const b = armar();
  for (const p of ['Lorenzo', 'Ana']) await como(b, p)('GET', 'inicio');
  const gen = idCanal(b, 'general');
  for (let i = 0; i < 3; i++) await como(b, 'Lorenzo')('POST', 'mensajes', { canal_id: gen, texto: 'm' + i });
  assert.equal((await canalDe(b, 'Ana', 'general')).no_leidos, 3);
  assert.equal((await canalDe(b, 'Lorenzo', 'general')).no_leidos, 0, 'lo propio no cuenta');
  const c = await canalDe(b, 'Ana', 'general');
  await como(b, 'Ana')('POST', 'leer', { canal_id: gen, hasta: c.ultimo_id });
  assert.equal((await canalDe(b, 'Ana', 'general')).no_leidos, 0);
  const ins = b.DB.sqlite.prepare(`INSERT INTO chat_mensajes (canal_id, autor_id, autor, texto, rev) VALUES (?, 1, 'Lorenzo', 'x', 0)`);
  for (let i = 0; i < 150; i++) ins.run(gen);
  b.DB.sqlite.exec(`UPDATE chat_canales SET ultimo_id = (SELECT MAX(id) FROM chat_mensajes) WHERE id = ${gen}`);
  const lleno = await canalDe(b, 'Ana', 'general');
  assert.equal(lleno.no_leidos, 99); assert.equal(lleno.mas, true);
  // Alguien que se suma después no arranca con todo el historial como pendiente.
  await como(b, 'Lorenzo')('POST', 'personas', { nombre: 'Marta', grupo: 'equipo' });
  assert.equal((await b.pedir('cliente', 'Marta', 'GET', 'inicio')).d.canales.find((x) => x.slug === 'general').no_leidos, 0);
});

await test('menciones: avisan al celular del nombrado, y solo si ve ese canal', async () => {
  const b = armar();
  for (const p of Object.keys(QUIEN)) await como(b, p)('GET', 'inicio');
  assert.equal(b.DB.sqlite.prepare(`SELECT COUNT(*) AS n FROM app_suscripciones WHERE tipos LIKE '%"chat"%'`).get().n, 5, 'la migración sumó el tipo chat a los celulares que ya estaban');
  const ct = idCanal(b, 'cotizaciones'), adm = idCanal(b, 'administracion'), op = idCanal(b, 'operacion');
  const m = (await como(b, 'Lorenzo')('POST', 'mensajes', { canal_id: ct, texto: '@alvaro mirá el pedido Roldán' })).d.mensaje;
  assert.deepEqual(avisosDe(b, 'Álvaro', 'cotizador').map((a) => [a.titulo, a.url]), [['Lorenzo en #cotizaciones', `/panel-4c1f6a?app=1#/equipo/${ct}`]]);
  assert.equal((await canalDe(b, 'Álvaro', 'cotizaciones')).menciones, 1);
  // En el hilo, el aviso abre el hilo.
  await como(b, 'Álvaro')('POST', 'mensajes', { canal_id: ct, hilo_id: m.id, texto: 'Listo @Lorenzo' });
  assert.equal(avisosDe(b, 'Lorenzo', 'admin').at(-1).url, `/panel-4c1f6a?app=1#/equipo/${ct}/h/${m.id}`);
  // El celular de un guía que se puso "Lorenzo" no recibe nada de eso.
  assert.equal(avisosDe(b, 'Lorenzo', 'operativo').length, 0);
  // Nombrar en #administración a quien no entra: ni mención ni aviso (el aviso llevaría el texto).
  await como(b, 'Ana')('POST', 'mensajes', { canal_id: adm, texto: '@Álvaro @Wilber cobro vencido de US$ 900' });
  assert.equal(avisosDe(b, 'Álvaro', 'cotizador').length, 1);
  assert.equal(avisosDe(b, 'Wilber', 'operativo').length, 0);
  assert.equal(b.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM chat_menciones WHERE canal_id = ?').get(adm).n, 0);
  // Un mensaje común no avisa a nadie.
  const antes = b.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM app_avisos').get().n;
  await como(b, 'Lorenzo')('POST', 'mensajes', { canal_id: op, texto: 'Buen día' });
  assert.equal(b.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM app_avisos').get().n, antes);
  // @todos: solo el equipo lo puede usar.
  await como(b, 'Álvaro')('POST', 'mensajes', { canal_id: op, texto: '@todos reunión' });
  assert.equal(b.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM app_avisos').get().n, antes);
  await como(b, 'Lorenzo')('POST', 'mensajes', { canal_id: op, texto: '@todos reunión a las 5' });
  assert.equal(avisosDe(b, 'Wilber', 'operativo').length, 1);
  assert.equal(avisosDe(b, 'Ana', 'cliente').length, 1);
  assert.equal(avisosDe(b, 'Lorenzo', 'admin').filter((a) => /reunión/.test(a.texto)).length, 0, 'no se avisa a sí mismo');
});

await test('menciones: nombres con espacio, sin acentos, y sin confundir "Ana" con "Anabel"', () => {
  const gente = [{ id: 1, nombre: 'Ana' }, { id: 2, nombre: 'Ana María' }, { id: 3, nombre: 'Álvaro' }];
  const ids = (t) => mencionados(t, gente).map((p) => p.id).sort();
  assert.deepEqual(ids('hola @Ana María, ¿venís?'), [2]);
  assert.deepEqual(ids('hola @ana, y @ALVARO.'), [1, 3]);
  assert.deepEqual(ids('@Anabel no existe'), []);
  assert.deepEqual(ids('mail ana@alvaro.com'), [3]);
  assert.deepEqual(ids('@Ana y @Ana María'), [1, 2]);
});

await test('editar y borrar: solo lo propio; el borrado queda vacío y los demás se enteran', async () => {
  const b = armar();
  for (const p of ['Lorenzo', 'Ana']) await como(b, p)('GET', 'inicio');
  const gen = idCanal(b, 'general');
  const m = (await como(b, 'Lorenzo')('POST', 'mensajes', { canal_id: gen, texto: 'El saldo es US$ 500' })).d.mensaje;
  const rev = (await como(b, 'Ana')('GET', 'inicio')).d.rev;
  assert.equal((await como(b, 'Ana')('PATCH', `mensajes/${m.id}`, { texto: 'hackeado' })).status, 403);
  assert.equal((await como(b, 'Ana')('DELETE', `mensajes/${m.id}`)).status, 403);
  const ed = await como(b, 'Lorenzo')('PATCH', `mensajes/${m.id}`, { texto: 'El saldo es US$ 600' });
  assert.equal(ed.d.mensaje.editado, true);
  let s = (await como(b, 'Ana')('GET', `sync?rev=${rev}`)).d;
  assert.deepEqual(s.cambios.map((x) => [x.id, x.texto]), [[m.id, 'El saldo es US$ 600']]);
  const del = await como(b, 'Lorenzo')('DELETE', `mensajes/${m.id}`);
  assert.equal(del.d.mensaje.borrado, true); assert.equal(del.d.mensaje.texto, '');
  s = (await como(b, 'Ana')('GET', `sync?rev=${s.rev}`)).d;
  assert.deepEqual(s.cambios.map((x) => [x.id, x.texto, x.borrado]), [[m.id, '', true]]);
  assert.ok(!JSON.stringify((await como(b, 'Ana')('GET', `mensajes?canal=${gen}`)).d).includes('600'), 'el texto borrado no vuelve a salir');
  assert.equal(b.DB.sqlite.prepare('SELECT texto FROM chat_mensajes WHERE id = ?').get(m.id).texto, '', 'tampoco queda en la base');
  assert.equal((await como(b, 'Lorenzo')('PATCH', `mensajes/${m.id}`, { texto: 'vuelve' })).status, 409);
  assert.equal((await como(b, 'Lorenzo')('POST', 'mensajes', { canal_id: gen, texto: '   ' })).status, 400);
  assert.equal((await como(b, 'Lorenzo')('POST', 'mensajes', { canal_id: gen, texto: 'x'.repeat(4001) })).status, 400);
});

await test('sync: sin cambios responde solo la rev, sin tocar nada más', async () => {
  const b = armar();
  await como(b, 'Lorenzo')('GET', 'inicio');
  const { rev } = (await como(b, 'Lorenzo')('GET', 'inicio')).d;
  assert.deepEqual((await como(b, 'Lorenzo')('GET', `sync?rev=${rev}`)).d, { rev });
  const gen = idCanal(b, 'general');
  await como(b, 'Lorenzo')('POST', 'mensajes', { canal_id: gen, texto: 'uno' });
  const s = (await como(b, 'Lorenzo')('GET', `sync?rev=${rev}`)).d;
  assert.equal(s.rev, rev + 1); assert.equal(s.cambios.length, 1);
  assert.equal((await como(b, 'Lorenzo')('GET', 'sync')).d.recargar, true, 'sin rev: que recargue');
});

await test('personas: solo el equipo las administra; al desactivar a alguien deja de poder escribir', async () => {
  const b = armar();
  await como(b, 'Lorenzo')('GET', 'inicio');
  assert.equal((await como(b, 'Álvaro')('GET', 'personas')).status, 403);
  assert.equal((await como(b, 'Wilber')('POST', 'personas', { nombre: 'Yo', grupo: 'equipo' })).status, 403);
  assert.equal((await como(b, 'Ana')('POST', 'personas', { nombre: 'lorenzo', grupo: 'equipo' })).status, 400, 'nombre repetido');
  assert.equal((await como(b, 'Ana')('POST', 'personas', { nombre: 'Todos', grupo: 'equipo' })).status, 400, 'nombre reservado');
  assert.equal((await como(b, 'Ana')('POST', 'personas', { nombre: 'José', grupo: 'jefe' })).status, 400);
  const { d } = await como(b, 'Ana')('POST', 'personas', { nombre: 'José', grupo: 'cotizador' });
  const jose = d.personas.find((p) => p.nombre === 'José');
  const ct = idCanal(b, 'cotizaciones');
  assert.equal((await b.pedir('cotizador', 'José', 'POST', 'mensajes', { canal_id: ct, texto: 'hola' })).status, 201);
  await como(b, 'Ana')('PATCH', `personas/${jose.id}`, { activo: false });
  assert.equal((await b.pedir('cotizador', 'José', 'POST', 'mensajes', { canal_id: ct, texto: 'sigo acá' })).status, 403);
  assert.ok(!(await como(b, 'Ana')('GET', 'inicio')).d.personas.some((p) => p.nombre === 'José'));
});

console.log(`chat: ${n} pruebas OK`);
