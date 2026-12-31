// Chat interno del equipo (sección "Equipo"), fase 1: personas, canales, directos, hilos, menciones y no leídos.
//
// Tres reglas que sostienen todo lo demás:
//   1. El rol sale del token (auth.js). El nombre sale de una lista cerrada (chat_personas) y tiene que ser del
//      mismo grupo que el token: con el token de guías nadie puede escribir como alguien del equipo.
//   2. Qué canal ve cada uno lo decide SOLO puedeVer(), acá. La pantalla no filtra nada.
//   3. Cada cambio (mensaje nuevo, edición, borrado, respuesta) sube un número global, la "rev". La pantalla
//      pregunta "¿cambió algo desde la rev N?" y eso cuesta una sola fila leída cuando no cambió nada.
import { json } from './auth.js';
import { avisar } from './push.js';
import { hidratar, cuantoMeToca } from './chat-objetos.js';
import { leerArchivos, hayLugar, guardarArchivos } from './chat-extras.js';

export const GRUPO = { admin: 'equipo', cliente: 'equipo', cotizador: 'cotizador', operativo: 'operativo' };
export const ROLES_DE = { equipo: ['admin', 'cliente'], cotizador: ['cotizador'], operativo: ['operativo'] };
const PANEL = '/panel-4c1f6a?app=1#/equipo/';
const MAX_TEXTO = 4000;
const TOPE_NO_LEIDOS = 99;

export const chatActivo = (env) => String(env.CHAT_ACTIVO || '').trim() === '1';
export const esEquipo = (rol) => rol === 'admin' || rol === 'cliente';
export const limpiarNombre = (s) => String(s ?? '').replace(/[^\p{L}\p{N} .'-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 40);
const sinAcentos = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export const error = (texto, status = 400, extra = {}) => json({ error: texto, ...extra }, status);

// ---------- personas ----------
// La primera vez la lista se arma con lo que ya está cargado en Operación › Ajustes (equipo, guías, choferes).
async function sembrarPersonas(env) {
  const hay = await env.DB.prepare('SELECT 1 AS x FROM chat_personas LIMIT 1').first();
  if (hay) return;
  let filas = [];
  try { filas = (await env.DB.prepare(`SELECT clave, valor FROM op_config WHERE clave IN ('equipo', 'guias', 'choferes')`).all()).results; } catch { filas = []; }
  const lista = (clave) => {
    const f = filas.find((x) => x.clave === clave);
    let v = []; try { v = JSON.parse(f ? f.valor : '[]'); } catch {}
    return (Array.isArray(v) ? v : []).map((x) => limpiarNombre(x && typeof x === 'object' ? x.nombre : x)).filter(Boolean);
  };
  const vistos = new Set(), st = [];
  const sumar = (nombre, grupo) => {
    const k = nombre.toLowerCase();
    if (vistos.has(k)) return;
    vistos.add(k);
    st.push(env.DB.prepare('INSERT OR IGNORE INTO chat_personas (nombre, grupo) VALUES (?, ?)').bind(nombre, grupo));
  };
  // Álvaro entra con el token de cotizador aunque figure en la lista del equipo de Operación.
  for (const n of lista('equipo')) sumar(n, sinAcentos(n) === 'alvaro' ? 'cotizador' : 'equipo');
  sumar('Álvaro', 'cotizador');
  for (const n of lista('guias').concat(lista('choferes'))) sumar(n, 'operativo');
  if (st.length) await env.DB.batch(st);
}

export async function personasActivas(env) {
  return (await env.DB.prepare('SELECT id, nombre, grupo FROM chat_personas WHERE activo = 1 ORDER BY nombre').all()).results;
}

// Quién escribe: el nombre del encabezado, si está en la lista y es del grupo de este token. Si no, null.
// activas: la lista de personasActivas, si ya se leyó (ahorra una consulta).
export async function personaDe(env, request, rol, activas = null) {
  let u = request.headers.get('x-crm-usuario') || '';
  try { u = decodeURIComponent(u); } catch {}
  const nombre = limpiarNombre(u);
  if (!nombre) return null;
  // La columna es NOCASE: "lorenzo" también es Lorenzo (solo A-Z, igual que SQLite).
  const igual = (x) => x.replace(/[A-Z]/g, (l) => l.toLowerCase());
  if (activas) { const p = activas.find((x) => igual(x.nombre) === igual(nombre)); return p && p.grupo === GRUPO[rol] ? p : null; }
  const p = await env.DB.prepare('SELECT id, nombre, grupo FROM chat_personas WHERE nombre = ? AND activo = 1').bind(nombre).first();
  return p && p.grupo === GRUPO[rol] ? p : null;
}

// ---------- permisos ----------
const rolesDe = (canal) => { try { const r = JSON.parse(canal.roles || '[]'); return Array.isArray(r) ? r : []; } catch { return []; } };
export function puedeVer(canal, rol, persona) {
  if (!canal || !persona) return false;
  if (canal.tipo === 'directo') return canal.a_id === persona.id || canal.b_id === persona.id;
  return rolesDe(canal).includes(rol);
}
// A quién se puede nombrar en un canal: a las personas que lo ven.
function personaVeCanal(canal, p) {
  if (canal.tipo === 'directo') return canal.a_id === p.id || canal.b_id === p.id;
  const roles = rolesDe(canal);
  return (ROLES_DE[p.grupo] || []).some((r) => roles.includes(r));
}

async function canalesVisibles(env, rol, persona) {
  const { results } = await env.DB.prepare(`SELECT * FROM chat_canales WHERE tipo = 'canal' OR a_id = ? OR b_id = ? ORDER BY tipo, orden, id`).bind(persona.id, persona.id).all();
  return results.filter((c) => puedeVer(c, rol, persona));
}

// Canales con sus no leídos. Solo se cuenta donde hay algo más nuevo que lo último que leyó la persona.
async function estadoCanales(env, rol, persona, personas) {
  const [canales, lecturas] = await Promise.all([
    canalesVisibles(env, rol, persona),
    env.DB.prepare('SELECT canal_id, ultimo_id FROM chat_lecturas WHERE persona_id = ?').bind(persona.id).all(),
  ]);
  const lect = new Map(lecturas.results.map((l) => [l.canal_id, l.ultimo_id]));
  // Canal que la persona ve por primera vez: arranca al día, sin el historial como "no leído".
  const nuevos = canales.filter((c) => !lect.has(c.id));
  if (nuevos.length) {
    await env.DB.batch(nuevos.map((c) => env.DB.prepare('INSERT OR IGNORE INTO chat_lecturas (persona_id, canal_id, ultimo_id) VALUES (?, ?, ?)').bind(persona.id, c.id, c.ultimo_id)));
    for (const c of nuevos) lect.set(c.id, c.ultimo_id);
  }
  const nombreDe = new Map((personas || []).map((p) => [p.id, p.nombre]));
  // Los canales se cuentan a la vez, no de a uno.
  return Promise.all(canales.map(async (c) => {
    const leido = lect.get(c.id) || 0;
    let no_leidos = 0, menciones = 0;
    if (c.ultimo_id > leido) {
      no_leidos = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM chat_mensajes WHERE canal_id = ? AND id > ? AND autor_id <> ? AND borrado_en IS NULL LIMIT ${TOPE_NO_LEIDOS + 1})`).bind(c.id, leido, persona.id).first()).n;
      if (no_leidos && c.tipo === 'canal') menciones = (await env.DB.prepare('SELECT COUNT(*) AS n FROM chat_menciones WHERE persona_id = ? AND resuelta_en IS NULL AND canal_id = ? AND mensaje_id > ?').bind(persona.id, c.id, leido).first()).n;
    }
    const con_id = c.tipo === 'directo' ? (c.a_id === persona.id ? c.b_id : c.a_id) : null;
    return {
      id: c.id, tipo: c.tipo, slug: c.slug, nombre: c.tipo === 'directo' ? (nombreDe.get(con_id) || 'Directo') : c.nombre,
      roles: c.tipo === 'canal' ? rolesDe(c) : undefined, con_id, ultimo_id: c.ultimo_id, leido,
      no_leidos: Math.min(no_leidos, TOPE_NO_LEIDOS), mas: no_leidos > TOPE_NO_LEIDOS, menciones: Math.min(menciones, TOPE_NO_LEIDOS),
    };
  }));
}

export const fila = (m) => ({
  id: m.id, canal_id: m.canal_id, hilo_id: m.hilo_id, autor_id: m.autor_id, autor: m.autor, tipo: m.tipo,
  objeto_tipo: m.objeto_tipo || undefined, objeto_id: m.objeto_id || undefined, en_canal: m.en_canal ? 1 : undefined,
  datos: (() => { try { return m.datos ? JSON.parse(m.datos) : undefined; } catch { return undefined; } })(),
  texto: m.borrado_en ? '' : m.texto, creado_en: m.creado_en, editado: !!m.editado_en, borrado: !!m.borrado_en,
  respuestas_n: m.respuestas_n, ultima_respuesta_id: m.ultima_respuesta_id, ultima_respuesta_en: m.ultima_respuesta_en, rev: m.rev,
});

export const revActual = async (env) => ((await env.DB.prepare(`SELECT n FROM chat_estado WHERE clave = 'rev'`).first()) || { n: 0 }).n;
export const SUBIR_REV = `UPDATE chat_estado SET n = n + 1 WHERE clave = 'rev'`;
export const REV = `(SELECT n FROM chat_estado WHERE clave = 'rev')`;

// ---------- menciones ----------
// "@Nombre" contra la lista de personas que ven el canal. Primero los nombres más largos ("Ana María" antes que "Ana").
export function mencionados(texto, candidatos) {
  const t = sinAcentos(texto);
  const vistos = [];
  let resto = t;
  for (const p of [...candidatos].sort((a, b) => b.nombre.length - a.nombre.length)) {
    const clave = '@' + sinAcentos(p.nombre);
    let i = resto.indexOf(clave), hallado = false;
    while (i >= 0) {
      const sig = resto[i + clave.length];
      if (!sig || !/[\p{L}\p{N}]/u.test(sig)) { hallado = true; resto = resto.slice(0, i) + ' '.repeat(clave.length) + resto.slice(i + clave.length); }
      i = resto.indexOf(clave, i + clave.length);
    }
    if (hallado) vistos.push(p);
  }
  return vistos;
}
const nombraATodos = (texto) => /(^|[^\p{L}\p{N}])@todos(?![\p{L}\p{N}])/iu.test(sinAcentos(texto));

export async function avisarChat(env, { canal, mensaje, autor, destinatarios, esperar, titulo: tituloDado }) {
  if (!destinatarios.length) return;
  const titulo = tituloDado || (canal.tipo === 'directo' ? autor.nombre : `${autor.nombre} en #${canal.nombre}`);
  const url = PANEL + canal.id + (mensaje.hilo_id ? '/h/' + mensaje.hilo_id : '');
  const avisos = destinatarios.map((p) => ({ tipo: 'chat', titulo, texto: String(mensaje.texto || '').slice(0, 160), url, tag: 'chat-' + canal.id, usuario: p.nombre, roles: ROLES_DE[p.grupo] }));
  const tarea = avisar(env, avisos).catch(() => null);
  if (esperar) esperar(tarea); else await tarea;
}

// ---------- pantalla ----------
export async function inicio(env, request, rol) {
  // La rev se lee antes que los canales: si justo entra un mensaje, el próximo sync lo trae (al revés se perdería).
  let [personas, rev] = await Promise.all([personasActivas(env), revActual(env)]);
  if (!personas.length) { await sembrarPersonas(env); personas = await personasActivas(env); }
  const persona = await personaDe(env, request, rol, personas);
  if (!persona) {
    return json({ activo: true, elegir: true, rol, puede_sumar: esEquipo(rol), personas: personas.filter((p) => p.grupo === GRUPO[rol]) });
  }
  const [canales, me_toca] = await Promise.all([estadoCanales(env, rol, persona, personas), cuantoMeToca(env, rol, persona)]);
  return json({ activo: true, rol, yo: persona, puede_personas: esEquipo(rol), personas, canales, me_toca, rev });
}

// Lo que cambió desde la rev que tiene la pantalla. Sin cambios responde solo { rev }: una fila leída.
export async function sync(env, request, rol, desde) {
  const rev = await revActual(env);
  if (Number.isFinite(desde) && desde === rev) return json({ rev });
  const personas = await personasActivas(env);
  const persona = await personaDe(env, request, rol, personas);
  if (!persona) return error('Elegí quién sos', 403, { elegir: true });
  const [canales, me_toca] = await Promise.all([estadoCanales(env, rol, persona, personas), cuantoMeToca(env, rol, persona)]);
  const ids = new Set(canales.map((c) => c.id));
  let cambios = [], recargar = !Number.isFinite(desde);
  if (!recargar) {
    const { results } = await env.DB.prepare('SELECT * FROM chat_mensajes WHERE rev > ? ORDER BY rev LIMIT 201').bind(desde).all();
    if (results.length > 200) recargar = true;
    else cambios = await hidratar(env, results.filter((m) => ids.has(m.canal_id)).map(fila), rol, persona);
  }
  return json({ rev, canales, personas, cambios, recargar, me_toca });
}

export async function canalSi(env, id, rol, persona) {
  const c = Number.isInteger(id) ? await env.DB.prepare('SELECT * FROM chat_canales WHERE id = ?').bind(id).first() : null;
  return puedeVer(c, rol, persona) ? c : null;
}

export async function mensajes(env, rol, persona, { canal, antes }) {
  const c = await canalSi(env, canal, rol, persona);
  if (!c) return error('No tenés ese canal', 403);
  const tope = Number.isInteger(antes) && antes > 0 ? antes : 9e15;
  // En el canal van las raíces y las respuestas marcadas "también en el canal" (tarjetas de aprobación).
  const { results } = await env.DB.prepare('SELECT * FROM chat_mensajes WHERE canal_id = ? AND (hilo_id IS NULL OR en_canal = 1) AND id < ? ORDER BY id DESC LIMIT 51').bind(c.id, tope).all();
  return json({ mensajes: await hidratar(env, results.slice(0, 50).reverse().map(fila), rol, persona), hay_mas: results.length > 50 });
}

export async function hilo(env, rol, persona, id) {
  const raiz = Number.isInteger(id) ? await env.DB.prepare('SELECT * FROM chat_mensajes WHERE id = ? AND hilo_id IS NULL').bind(id).first() : null;
  if (!raiz || !(await canalSi(env, raiz.canal_id, rol, persona))) return error('No existe ese hilo', 404);
  const { results } = await env.DB.prepare('SELECT * FROM chat_mensajes WHERE hilo_id = ? ORDER BY id LIMIT 500').bind(raiz.id).all();
  const [r0, ...resto] = await hidratar(env, [raiz, ...results].map(fila), rol, persona);
  return json({ raiz: r0, respuestas: resto });
}

export async function enviar(env, rol, persona, b, esperar) {
  const texto = String(b.texto ?? '').replace(/\r\n/g, '\n').trim();
  const adj = leerArchivos(b.archivos);
  if (adj.err) return error(adj.err);
  if (!texto && !adj.lista.length) return error('Escribí algo');
  if (adj.lista.length && !(await hayLugar(env, adj.lista.reduce((s, a) => s + a.tamano, 0)))) return error('El chat llegó al tope de adjuntos. Avisale a Lorenzo para liberar lugar.', 507);
  if (texto.length > MAX_TEXTO) return error(`El mensaje es muy largo (máximo ${MAX_TEXTO} letras)`);
  const c = await canalSi(env, Number(b.canal_id), rol, persona);
  if (!c) return error('No tenés ese canal', 403);
  let raiz = null;
  if (b.hilo_id != null) {
    raiz = await env.DB.prepare('SELECT id, canal_id, hilo_id FROM chat_mensajes WHERE id = ?').bind(Number(b.hilo_id)).first();
    if (!raiz || raiz.canal_id !== c.id || raiz.hilo_id) return error('No existe ese hilo', 404);
  }
  // Todo junto: la rev y el mensaje se guardan en el mismo paso, así nadie ve una rev sin su mensaje.
  const st = [
    env.DB.prepare(SUBIR_REV),
    env.DB.prepare(`INSERT INTO chat_mensajes (canal_id, hilo_id, autor_id, autor, tipo, texto, rev) VALUES (?, ?, ?, ?, 'texto', ?, ${REV})`).bind(c.id, raiz ? raiz.id : null, persona.id, persona.nombre, texto),
    env.DB.prepare('UPDATE chat_canales SET ultimo_id = (SELECT MAX(id) FROM chat_mensajes WHERE canal_id = ?) WHERE id = ?').bind(c.id, c.id),
    env.DB.prepare(`INSERT INTO chat_lecturas (persona_id, canal_id, ultimo_id) VALUES (?, ?, (SELECT MAX(id) FROM chat_mensajes WHERE canal_id = ?))
      ON CONFLICT(persona_id, canal_id) DO UPDATE SET ultimo_id = excluded.ultimo_id, actualizado_en = datetime('now')`).bind(persona.id, c.id, c.id),
  ];
  if (raiz) st.push(env.DB.prepare(`UPDATE chat_mensajes SET respuestas_n = respuestas_n + 1, ultima_respuesta_id = (SELECT MAX(id) FROM chat_mensajes WHERE hilo_id = ?),
    ultima_respuesta_en = datetime('now'), rev = ${REV} WHERE id = ?`).bind(raiz.id, raiz.id));
  // Contestar en el hilo da por respondidas las menciones que me hicieron ahí (salen de "Me toca").
  if (raiz) st.push(env.DB.prepare(`UPDATE chat_menciones SET resuelta_en = datetime('now') WHERE persona_id = ? AND resuelta_en IS NULL AND (hilo_id = ? OR mensaje_id = ?)`).bind(persona.id, raiz.id, raiz.id));
  const r = await env.DB.batch(st);
  const m = await env.DB.prepare('SELECT * FROM chat_mensajes WHERE id = ?').bind(r[1].meta.last_row_id).first();
  await guardarArchivos(env, m.id, adj.lista);

  // Menciones y avisos al celular. Un directo avisa siempre; un canal, solo a quien se nombra.
  const candidatos = (await personasActivas(env)).filter((p) => p.id !== persona.id && personaVeCanal(c, p));
  const nombrados = mencionados(texto, candidatos);
  if (nombrados.length) await env.DB.batch(nombrados.map((p) => env.DB.prepare('INSERT INTO chat_menciones (mensaje_id, canal_id, hilo_id, persona_id) VALUES (?, ?, ?, ?)').bind(m.id, c.id, m.hilo_id, p.id)));
  let destinatarios = nombrados;
  if (c.tipo === 'directo') destinatarios = candidatos;
  else if (esEquipo(rol) && nombraATodos(texto)) destinatarios = candidatos;
  await avisarChat(env, { canal: c, mensaje: texto ? m : { ...m, texto: adj.lista.length === 1 ? `Adjunto: ${adj.lista[0].nombre}` : `${adj.lista.length} adjuntos` }, autor: persona, destinatarios, esperar });
  const [hid] = await hidratar(env, [fila(m)], rol, persona);
  return json({ mensaje: hid, rev: m.rev }, 201);
}

async function mioSi(env, id, rol, persona) {
  const m = Number.isInteger(id) ? await env.DB.prepare('SELECT * FROM chat_mensajes WHERE id = ?').bind(id).first() : null;
  if (!m) return { resp: error('No existe ese mensaje', 404) };
  const c = await canalSi(env, m.canal_id, rol, persona);
  if (!c) return { resp: error('No existe ese mensaje', 404) };
  if (m.autor_id !== persona.id) return { resp: error('Solo podés cambiar tus mensajes', 403) };
  if (m.borrado_en) return { resp: error('Ese mensaje ya está borrado', 409) };
  if (m.tipo !== 'texto') return { resp: error('Ese mensaje no se puede cambiar', 409) };
  return { m, c };
}

export async function editar(env, rol, persona, id, b, esperar) {
  const { m, c, resp } = await mioSi(env, id, rol, persona);
  if (resp) return resp;
  const texto = String(b.texto ?? '').replace(/\r\n/g, '\n').trim();
  if (!texto && !(await env.DB.prepare('SELECT 1 AS x FROM chat_archivos WHERE mensaje_id = ?').bind(m.id).first().catch(() => null))) return error('Escribí algo');
  if (texto.length > MAX_TEXTO) return error(`El mensaje es muy largo (máximo ${MAX_TEXTO} letras)`);
  if (texto === m.texto) return json({ mensaje: (await hidratar(env, [fila(m)], rol, persona))[0], rev: m.rev });
  await env.DB.batch([
    env.DB.prepare(SUBIR_REV),
    env.DB.prepare(`UPDATE chat_mensajes SET texto = ?, editado_en = datetime('now'), rev = ${REV} WHERE id = ?`).bind(texto, m.id),
  ]);
  // Menciones: se suman las nuevas (con aviso) y se sacan las que ya no están.
  const candidatos = (await personasActivas(env)).filter((p) => p.id !== persona.id && personaVeCanal(c, p));
  const ahora = mencionados(texto, candidatos);
  const antes = (await env.DB.prepare('SELECT id, persona_id FROM chat_menciones WHERE mensaje_id = ?').bind(m.id).all()).results;
  const nuevas = ahora.filter((p) => !antes.some((x) => x.persona_id === p.id));
  const sobran = antes.filter((x) => !ahora.some((p) => p.id === x.persona_id));
  const st = nuevas.map((p) => env.DB.prepare('INSERT INTO chat_menciones (mensaje_id, canal_id, hilo_id, persona_id) VALUES (?, ?, ?, ?)').bind(m.id, c.id, m.hilo_id, p.id))
    .concat(sobran.map((x) => env.DB.prepare('DELETE FROM chat_menciones WHERE id = ?').bind(x.id)));
  if (st.length) await env.DB.batch(st);
  const n = await env.DB.prepare('SELECT * FROM chat_mensajes WHERE id = ?').bind(m.id).first();
  if (c.tipo === 'canal') await avisarChat(env, { canal: c, mensaje: n, autor: persona, destinatarios: nuevas, esperar });
  return json({ mensaje: (await hidratar(env, [fila(n)], rol, persona))[0], rev: n.rev });
}

export async function borrar(env, rol, persona, id) {
  const { m, resp } = await mioSi(env, id, rol, persona);
  if (resp) return resp;
  await env.DB.batch([
    env.DB.prepare(SUBIR_REV),
    env.DB.prepare(`UPDATE chat_mensajes SET texto = '', borrado_en = datetime('now'), rev = ${REV} WHERE id = ?`).bind(m.id),
    env.DB.prepare('DELETE FROM chat_menciones WHERE mensaje_id = ?').bind(m.id),
    env.DB.prepare('DELETE FROM chat_archivos WHERE mensaje_id = ?').bind(m.id),   // el adjunto se va con el mensaje: libera lugar
  ]);
  const n = await env.DB.prepare('SELECT * FROM chat_mensajes WHERE id = ?').bind(m.id).first();
  return json({ mensaje: fila(n), rev: n.rev });
}

export async function leer(env, rol, persona, b) {
  const c = await canalSi(env, Number(b.canal_id), rol, persona);
  if (!c) return error('No tenés ese canal', 403);
  const hasta = Math.min(Math.max(0, Math.floor(Number(b.hasta) || 0)), c.ultimo_id);
  await env.DB.prepare(`INSERT INTO chat_lecturas (persona_id, canal_id, ultimo_id) VALUES (?, ?, ?)
    ON CONFLICT(persona_id, canal_id) DO UPDATE SET ultimo_id = MAX(ultimo_id, excluded.ultimo_id), actualizado_en = datetime('now')`).bind(persona.id, c.id, hasta).run();
  return json({ ok: true, canal_id: c.id, leido: hasta });
}

// Abre (o crea) el directo con otra persona. Cualquiera de la lista le puede escribir a cualquiera.
export async function directo(env, rol, persona, b) {
  const otra = await env.DB.prepare('SELECT id, nombre, grupo FROM chat_personas WHERE id = ? AND activo = 1').bind(Number(b.persona_id)).first();
  if (!otra) return error('Esa persona no está en la lista', 404);
  if (otra.id === persona.id) return error('Ese sos vos');
  const a = Math.min(persona.id, otra.id), z = Math.max(persona.id, otra.id), slug = `d-${a}-${z}`;
  await env.DB.prepare(`INSERT OR IGNORE INTO chat_canales (tipo, slug, roles, a_id, b_id, orden) VALUES ('directo', ?, '[]', ?, ?, 100)`).bind(slug, a, z).run();
  const c = await env.DB.prepare('SELECT * FROM chat_canales WHERE slug = ?').bind(slug).first();
  // Los dos arrancan en cero: lo primero que se escriba le queda como no leído al otro.
  await env.DB.batch([a, z].map((pid) => env.DB.prepare('INSERT OR IGNORE INTO chat_lecturas (persona_id, canal_id, ultimo_id) VALUES (?, ?, 0)').bind(pid, c.id)));
  return json({ canal: { id: c.id, tipo: 'directo', slug: c.slug, nombre: otra.nombre, con_id: otra.id, ultimo_id: c.ultimo_id, leido: c.ultimo_id, no_leidos: 0, menciones: 0 } });
}

// ---------- administrar la lista de personas (solo el equipo) ----------
export async function listarPersonas(env, rol) {
  if (!esEquipo(rol)) return error('Esto lo ve el equipo', 403);
  return json({ personas: (await env.DB.prepare('SELECT id, nombre, grupo, activo FROM chat_personas ORDER BY activo DESC, grupo, nombre').all()).results });
}
export async function guardarPersona(env, rol, id, b) {
  if (!esEquipo(rol)) return error('Esto lo ve el equipo', 403);
  const actual = id ? await env.DB.prepare('SELECT * FROM chat_personas WHERE id = ?').bind(id).first() : null;
  if (id && !actual) return error('No existe esa persona', 404);
  const nombre = b.nombre !== undefined || !actual ? limpiarNombre(b.nombre) : actual.nombre;
  const grupo = b.grupo !== undefined || !actual ? String(b.grupo || '') : actual.grupo;
  const act = b.activo !== undefined ? (b.activo ? 1 : 0) : actual ? actual.activo : 1;
  if (!nombre) return error('Falta el nombre');
  if (sinAcentos(nombre) === 'todos' || sinAcentos(nombre) === 'sistema') return error('Ese nombre está reservado');
  if (!ROLES_DE[grupo]) return error('Elegí con qué acceso entra: equipo, cotizador o guía');
  const otro = await env.DB.prepare('SELECT id FROM chat_personas WHERE nombre = ? AND id <> ?').bind(nombre, id || 0).first();
  if (otro) return error('Ya hay alguien con ese nombre');
  if (actual) await env.DB.prepare('UPDATE chat_personas SET nombre = ?, grupo = ?, activo = ? WHERE id = ?').bind(nombre, grupo, act, id).run();
  else await env.DB.prepare('INSERT INTO chat_personas (nombre, grupo, activo) VALUES (?, ?, ?)').bind(nombre, grupo, act).run();
  await env.DB.prepare(SUBIR_REV).run();   // las pantallas abiertas vuelven a pedir la lista
  return listarPersonas(env, rol);
}
