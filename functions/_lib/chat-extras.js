// Chat del equipo, fase 5: adjuntos chicos y tareas que nacen de un mensaje.
//
// Adjuntos: van en base64 a la D1 (no hay disco aparte). El navegador achica las imágenes antes de mandarlas;
// acá se vuelve a controlar el tamaño y hay un tope total para que el chat nunca llene la base.
// Tareas: son filas de op_tareas, las mismas de Operación › Hoy. Cerrarla en un lado la cierra en el otro.
import { json } from './auth.js';
import { avisar } from './push.js';
import { SUBIR_REV, REV, ROLES_DE, error, esEquipo, canalSi, fila } from './chat.js';
import { hidratar } from './chat-objetos.js';

const MIME_OK = { 'image/jpeg': 'imagen', 'image/png': 'imagen', 'image/webp': 'imagen', 'application/pdf': 'pdf' };
export const TOPE_IMAGEN = 400 * 1024;            // la pantalla apunta a 300 KB; acá hay un margen
export const TOPE_PDF = 1024 * 1024;
export const MAX_POR_MENSAJE = 4;
export const TOPE_TOTAL = 150 * 1024 * 1024;      // todo el chat junto: la D1 gratis tiene 500 MB para el CRM entero

// Revisa los adjuntos de un mensaje antes de guardarlo. Devuelve { lista } o { err }.
export function leerArchivos(crudos) {
  if (crudos === undefined || crudos === null) return { lista: [] };
  if (!Array.isArray(crudos)) return { err: 'Adjuntos mal formados' };
  if (crudos.length > MAX_POR_MENSAJE) return { err: `Hasta ${MAX_POR_MENSAJE} adjuntos por mensaje` };
  const lista = [];
  for (const a of crudos) {
    const mime = String((a && a.mime) || '').toLowerCase();
    const clase = MIME_OK[mime];
    if (!clase) return { err: 'Solo se pueden adjuntar imágenes (JPG, PNG, WebP) y PDF' };
    const datos = String((a && a.datos) || '').replace(/^data:[^,]*,/, '').replace(/\s+/g, '');
    if (!datos || !/^[A-Za-z0-9+/]+=*$/.test(datos)) return { err: 'Un adjunto llegó dañado: probá de nuevo' };
    const tamano = Math.floor(datos.length * 3 / 4) - (datos.endsWith('==') ? 2 : datos.endsWith('=') ? 1 : 0);
    const tope = clase === 'pdf' ? TOPE_PDF : TOPE_IMAGEN;
    const nombre = String((a && a.nombre) || (clase === 'pdf' ? 'documento.pdf' : 'imagen')).replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'archivo';
    if (tamano > tope) return { err: `${nombre} pesa ${(tamano / 1024 / 1024).toFixed(1)} MB: el máximo es ${clase === 'pdf' ? '1 MB por PDF' : '400 KB por imagen'}` };
    const lado = (v) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n > 0 && n < 20000 ? n : null; };
    lista.push({ nombre, mime, tamano, ancho: clase === 'imagen' ? lado(a.ancho) : null, alto: clase === 'imagen' ? lado(a.alto) : null, datos });
  }
  return { lista };
}

// ¿Entran estos bytes más? El chat tiene su propio techo dentro de la base.
export async function hayLugar(env, bytes) {
  if (!bytes) return true;
  const usado = (await env.DB.prepare('SELECT COALESCE(SUM(tamano), 0) AS n FROM chat_archivos').first()).n;
  return usado + bytes <= TOPE_TOTAL;
}
export const guardarArchivos = (env, mensajeId, lista) => (lista.length
  ? env.DB.batch(lista.map((a) => env.DB.prepare('INSERT INTO chat_archivos (mensaje_id, nombre, mime, tamano, ancho, alto, datos) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(mensajeId, a.nombre, a.mime, a.tamano, a.ancho, a.alto, a.datos)))
  : Promise.resolve());

// El archivo en sí. Lo ve quien ve el canal del mensaje.
export async function bajarArchivo(env, rol, persona, id) {
  const a = Number.isInteger(id) ? await env.DB.prepare('SELECT a.*, m.canal_id, m.borrado_en FROM chat_archivos a JOIN chat_mensajes m ON m.id = a.mensaje_id WHERE a.id = ?').bind(id).first() : null;
  if (!a || a.borrado_en || !(await canalSi(env, a.canal_id, rol, persona))) return error('No existe ese archivo', 404);
  const bin = Uint8Array.from(atob(a.datos), (c) => c.charCodeAt(0));
  return new Response(bin, { headers: { 'content-type': a.mime, 'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(a.nombre)}`, 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' } });
}

// Les cuelga a los mensajes sus adjuntos (sin el contenido) y su tarea, con dos consultas para toda la lista.
export async function colgarExtras(env, mensajes) {
  const ids = mensajes.filter((m) => !m.borrado && m.tipo === 'texto').map((m) => m.id);
  if (!ids.length) return mensajes;
  const marcas = ids.map(() => '?').join(',');
  let archivos = [], tareas = [];
  try { archivos = (await env.DB.prepare(`SELECT id, mensaje_id, nombre, mime, tamano, ancho, alto FROM chat_archivos WHERE mensaje_id IN (${marcas}) ORDER BY id`).bind(...ids).all()).results; } catch { /* base sin la migración 077 */ }
  try { tareas = (await env.DB.prepare(`SELECT id, chat_mensaje_id, titulo, para, por, vence, estado, cerrada_en FROM op_tareas WHERE chat_mensaje_id IN (${marcas}) ORDER BY id`).bind(...ids).all()).results; } catch { /* CRM sin Operación */ }
  for (const m of mensajes) {
    const as = archivos.filter((a) => a.mensaje_id === m.id);
    if (as.length) m.archivos = as.map(({ mensaje_id, ...a }) => a);
    const t = tareas.find((x) => x.chat_mensaje_id === m.id);
    if (t) m.tarea = { id: t.id, titulo: t.titulo, para: t.para, por: t.por, vence: t.vence, hecha: t.estado !== 'abierta', cerrada_en: t.cerrada_en };
  }
  return mensajes;
}

// ---------- tareas ----------
const esFecha = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(s + 'T12:00:00Z'));
const puedeTareas = (rol) => rol === 'admin' || rol === 'cliente' || rol === 'cotizador';   // igual que en Operación: los guías solo las cierran

async function subirRevDe(env, mensajeId) {
  await env.DB.batch([env.DB.prepare(SUBIR_REV), env.DB.prepare(`UPDATE chat_mensajes SET rev = ${REV} WHERE id = ?`).bind(mensajeId)]);
}

// "Crear tarea" sobre un mensaje: responsable (de la lista de personas) y fecha.
export async function crearTareaDeMensaje(env, rol, persona, id, b, esperar) {
  if (!puedeTareas(rol)) return error('Las tareas las arma el equipo', 403);
  const m = Number.isInteger(id) ? await env.DB.prepare('SELECT * FROM chat_mensajes WHERE id = ?').bind(id).first() : null;
  if (!m || m.borrado_en || !(await canalSi(env, m.canal_id, rol, persona))) return error('No existe ese mensaje', 404);
  if (m.tipo !== 'texto') return error('De ese mensaje no se puede armar una tarea', 409);
  if (await env.DB.prepare('SELECT 1 AS x FROM op_tareas WHERE chat_mensaje_id = ?').bind(m.id).first()) return error('Ese mensaje ya tiene una tarea', 409);
  const para = await env.DB.prepare('SELECT id, nombre, grupo FROM chat_personas WHERE id = ? AND activo = 1').bind(Number(b.para_id)).first();
  if (!para) return error('Elegí quién la hace');
  const vence = b.vence ? (esFecha(b.vence) ? b.vence : null) : null;
  if (b.vence && !vence) return error('La fecha no es válida');
  const titulo = String(b.titulo ?? m.texto ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!titulo) return error('Falta qué hay que hacer');
  // Si el mensaje es de la conversación de un pedido, lead o viaje, la tarea queda unida a eso.
  const raiz = m.hilo_id ? await env.DB.prepare('SELECT objeto_tipo, objeto_id FROM chat_mensajes WHERE id = ?').bind(m.hilo_id).first() : m;
  const obj = raiz && raiz.objeto_tipo ? raiz : null;
  await env.DB.prepare(`INSERT INTO op_tareas (titulo, nota, venta_id, lead_id, pedido_id, chat_mensaje_id, para, por, vence, prioridad, creado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(titulo, titulo === m.texto.trim() ? null : m.texto.slice(0, 1000), obj && obj.objeto_tipo === 'venta' ? obj.objeto_id : null, obj && obj.objeto_tipo === 'lead' ? Number(obj.objeto_id) : null,
      obj && obj.objeto_tipo === 'pedido' ? Number(obj.objeto_id) : null, m.id, para.nombre, persona.nombre, vence, b.urgente ? 'urgente' : 'media', new Date().toISOString()).run();
  await subirRevDe(env, m.id);
  if (para.id !== persona.id) {
    const tarea = avisar(env, [{ tipo: 'chat', titulo: `${persona.nombre} te dejó una tarea`, texto: titulo + (vence ? ` · vence el ${vence.slice(8, 10)}/${vence.slice(5, 7)}` : ''), url: '/panel-4c1f6a?app=1#/equipo/metoca', tag: 'tarea-' + m.id, usuario: para.nombre, roles: ROLES_DE[para.grupo] }]).catch(() => null);
    if (esperar) esperar(tarea); else await tarea;
  }
  const [hid] = await hidratar(env, [fila(await env.DB.prepare('SELECT * FROM chat_mensajes WHERE id = ?').bind(m.id).first())], rol, persona);
  return json({ ok: true, mensaje: hid }, 201);
}

// Cerrar una tarea desde el chat: quien la tiene a su nombre, quien la pidió o el equipo.
export async function cerrarTareaChat(env, rol, persona, id) {
  const t = Number.isInteger(id) ? await env.DB.prepare('SELECT * FROM op_tareas WHERE id = ?').bind(id).first() : null;
  if (!t) return error('No existe esa tarea', 404);
  const mia = String(t.para || '').toLowerCase() === persona.nombre.toLowerCase() || String(t.por || '').toLowerCase() === persona.nombre.toLowerCase();
  if (!mia && !esEquipo(rol)) return error('Esa tarea es de otra persona', 403);
  if (t.estado === 'abierta') await env.DB.prepare(`UPDATE op_tareas SET estado = 'hecha', cerrada_en = ? WHERE id = ?`).bind(new Date().toISOString(), t.id).run();
  if (t.chat_mensaje_id) await subirRevDe(env, t.chat_mensaje_id);
  return json({ ok: true });
}

// La llama Operación al cerrar una tarea por su lado: si nació de un mensaje, las pantallas del chat se enteran.
export async function tareaCerradaEnOperacion(env, id) {
  try {
    const t = await env.DB.prepare('SELECT chat_mensaje_id FROM op_tareas WHERE id = ?').bind(id).first();
    if (t && t.chat_mensaje_id) { await subirRevDe(env, t.chat_mensaje_id); await (await import('./chat-vivo.js')).repartir(env); }
  } catch { /* sin chat en este CRM */ }
}
