// Entrada privada del resumen de la mañana (crm/resumen-diario/crm.py). Solo con la llave CRM_RESUMEN_TOKEN (esResumenDiario).
//   GET  /api/resumen-diario                              chats, leads, pedidos, propuestas, ventas, pendientes y tareas (sin mensajes)
//   GET  /api/resumen-diario?parte=mensajes&despues=<rid> mensajes de la línea QR, de a tandas: { filas, sigue }  (sigue = null: no hay más)
//   GET  /api/resumen-diario?parte=kapso&despues=<id>     mensajes de la línea del bot, igual
//   POST /api/resumen-diario                              el resumen y las tareas (guardarAnalisis en _lib/tareas.js)
// Lee y escribe solo eso: no manda mensajes ni toca chats, leads, pedidos ni precios.
import { esResumenDiario, json } from '../_lib/auth.js';
import { guardarAnalisis } from '../_lib/tareas.js';

const TANDA = 1000;
const BASE = {
  chats: `SELECT * FROM waweb_chats WHERE es_grupo = 0`,
  leads: `SELECT id, nombre, wa_id, etapa, ia_estado, ia_calificacion, ia_resumen, unido_a FROM leads`,
  pendientes: `SELECT * FROM waweb_pendientes WHERE estado = 'pendiente'`,
  pedidos: `SELECT id, lead_id, nombre, pais, fecha_inicio, fecha_fin, pasajeros, destinos, estado, estado_desde, creado_en, propuesta_en FROM ct_pedidos`,
  propuestas: `SELECT id, pedido_id, lead_id, slug, estado, valid_until, publicada_en, aceptada_en, ia_pendiente, ia_enviada_en FROM ct_propuestas`,
  ventas: `SELECT id, nro, lead_id, producto_nombre, fecha_inicio, fecha_fin, adultos, menores, estado, nombre, whatsapp, creado_en FROM ventas`,
  seguimientos: `SELECT * FROM propuesta_fup WHERE estado = 'pendiente'`,
  kapso_chats: `SELECT * FROM wa_conversaciones`,
  chat_tareas: `SELECT * FROM chat_tareas`,
};
const PARTES = {
  mensajes: `SELECT rowid AS rid, jid, id, de_mi, autor_nombre, ts, tipo, texto, media_nombre, media_seg, cita_texto, borrado, enviado_por FROM waweb_mensajes WHERE rowid > ? AND instr(jid, '@g.us') = 0 ORDER BY rowid LIMIT ${TANDA}`,
  kapso: `SELECT id AS rid, id, conversacion_id, direccion, autor, tipo, texto, transcripcion, estado, creado_en FROM wa_mensajes WHERE id > ? ORDER BY id LIMIT ${TANDA}`,
};
const responder = (d, status) => { const r = json(d, status); r.headers.set('cache-control', 'no-store'); return r; };

export async function onRequest({ request, env }) {
  if (!esResumenDiario(request, env)) return responder({ error: 'unauthorized' }, 401);
  try {
    if (request.method === 'GET') {
      const u = new URL(request.url).searchParams, parte = u.get('parte');
      if (!parte) {
        const hasta = Date.now(), claves = Object.keys(BASE);   // antes de leer: lo que entre mientras tanto queda para mañana
        const r = await env.DB.batch(claves.map((k) => env.DB.prepare(BASE[k])));
        return responder({ exportado_en: hasta, hasta, ...Object.fromEntries(claves.map((k, i) => [k, r[i].results])) });
      }
      if (!Object.hasOwn(PARTES, parte)) return responder({ error: 'esa parte no existe' }, 400);
      const { results } = await env.DB.prepare(PARTES[parte]).bind(Number(u.get('despues')) || 0).all();
      return responder({ filas: results, sigue: results.length === TANDA ? results[TANDA - 1].rid : null });
    }
    if (request.method === 'POST') {
      let d; try { d = await request.json(); } catch { d = null; }
      return responder(await guardarAnalisis(env, d));
    }
    return responder({ error: 'método no permitido' }, 405);
  } catch (e) { if (e.status) return responder({ error: e.message }, e.status); throw e; }
}
