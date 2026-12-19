// "Analizar chat" de la pestaña WhatsApp (QR): el mismo análisis que /api/wa-radar/:id
// del Inbox de Kapso, pero leyendo los mensajes del QR (waweb_mensajes).
//
// GET  /api/waweb/radar?jid=…                → último análisis + si quedó viejo.
// POST /api/waweb/radar?jid=…                → lee el chat con Claude y guarda el reporte
//                                               (en el lead solo completa lo vacío).
//                                               Si la persona todavía no escribió, sale del formulario
//                                               y del reporte de Instagram (_lib/ficha-radar.js).
// POST /api/waweb/radar?jid=…&accion=aplicar → pasa al lead lo que cambió (destinos, días, fecha, personas).
// POST /api/waweb/radar?jid=…&accion=ficha   → la ficha del lead del chat (los mismos campos que la del Inbox).

import { rolDe, rolDeCotizaciones, json } from '../../_lib/auth.js';
import { claudeJson } from '../../_lib/claude.js';
import { enPeru } from '../../_lib/radar.js';
import { ESQUEMA, promptSistema, mensajeUsuario, chatComoTexto, armarReporteWa, camposParaAplicar } from '../../_lib/wa-radar.js';
import { analizarFicha, fichaVieja, hayFicha, radarDe } from '../../_lib/ficha-radar.js';
import { chatPermitido, noDerivado } from '../../_lib/waweb.js';

const MAX_MENSAJES = 250;
const MAX_CHAT = 100000;
const CAMPOS_LEAD = `id, nombre, etapa, calificado, score, setter, closer, fuente, destinos, fecha_viaje, personas,
  presupuesto_pp, residencia, edades_menores, categoria_hotel, ocasion, codigo_web, notas,
  whatsapp, email, pais, dias, pasajes, llegada, salida, itinerario, manychat_id,
  ia_estado, ia_resumen, ia_score_motivo, ia_origen, ia_primera_intencion, ia_calificacion, ia_calificacion_por`;

const escribio = async (db, jid) => !!(await db.prepare('SELECT 1 AS si FROM waweb_mensajes WHERE jid = ? AND de_mi = 0 LIMIT 1').bind(jid).first());

// sin_chat: la persona todavía no escribió (el panel cambia el texto del botón y de dónde sale el análisis).
async function respuesta(db, fila, chat) {
  const leadId = chat.lead_id > 0 ? chat.lead_id : null;
  if (!fila) return { lead_id: leadId, reporte: null, viejo: false, sin_chat: !!leadId && !(await escribio(db, chat.jid)) };
  let datos = null;
  try { datos = JSON.parse(fila.datos_json); } catch { /* reporte roto */ }
  if (datos && datos.origen === 'ficha') {
    const habla = await escribio(db, chat.jid);
    const lead = habla || !leadId ? null : await db.prepare('SELECT id, manychat_id FROM leads WHERE id = ?').bind(leadId).first();
    return {
      lead_id: leadId, sin_chat: !habla,
      reporte: { texto: fila.texto, datos, actualizado_en: fila.actualizado_en, aplicado_en: fila.aplicado_en, mensajes: 0 },
      viejo: fichaVieja(fila, { escribio: habla, radar: await radarDe(db, lead) }),
    };
  }
  return {
    lead_id: leadId,
    reporte: { texto: fila.texto, datos, actualizado_en: fila.actualizado_en, aplicado_en: fila.aplicado_en, mensajes: fila.mensajes_n },
    viejo: !!(chat.ultimo_ts && fila.ultimo_msg_ts && chat.ultimo_ts > fila.ultimo_msg_ts),
  };
}

async function chatDe(env, request) {
  const jid = new URL(request.url).searchParams.get('jid') || '';
  return env.DB.prepare('SELECT jid, nombre, numero, es_grupo, ultimo_ts, lead_id FROM waweb_chats WHERE jid = ?').bind(jid).first();
}

export async function onRequestGet({ request, env }) {
  if (!rolDeCotizaciones(request, env)) return json({ error: 'unauthorized' }, 401);
  const chat = await chatDe(env, request);
  if (!chat) return json({ error: 'no existe el chat' }, 404);
  if (!(await chatPermitido(request, env, chat.jid))) return noDerivado();
  const fila = await env.DB.prepare('SELECT * FROM waweb_reportes WHERE jid = ?').bind(chat.jid).first();
  return json(await respuesta(env.DB, fila, chat));
}

export async function onRequestPost({ request, env }) {
  if (!rolDe(request, env)) return json({ error: 'unauthorized' }, 401);
  const db = env.DB;
  const chat = await chatDe(env, request);
  if (!chat) return json({ error: 'no existe el chat' }, 404);
  const accion = new URL(request.url).searchParams.get('accion') || '';
  const leadId = chat.lead_id > 0 ? chat.lead_id : null;

  if (accion === 'ficha') {
    const lead = leadId ? await db.prepare(`SELECT ${CAMPOS_LEAD} FROM leads WHERE id = ?`).bind(leadId).first() : null;
    return json({ lead });
  }

  if (accion === 'aplicar') {
    const fila = await db.prepare('SELECT lead_id, datos_json FROM waweb_reportes WHERE jid = ?').bind(chat.jid).first();
    if (!fila) return json({ error: 'Todavía no hay análisis de este chat.' }, 404);
    const lid = fila.lead_id || leadId;
    if (!lid) return json({ error: 'Este chat no tiene lead: no hay nada para actualizar.' }, 400);
    let datos;
    try { datos = JSON.parse(fila.datos_json); } catch { return json({ error: 'El análisis está dañado: volvé a analizar el chat.' }, 500); }
    const campos = camposParaAplicar(datos);
    const claves = Object.keys(campos);
    if (!claves.length) return json({ error: 'No hay cambios para pasar al lead.' }, 400);
    const ahora = new Date().toISOString();
    await db.prepare(`UPDATE leads SET ${claves.map((k) => `${k} = ?`).join(', ')}, actualizado_en = ? WHERE id = ?`)
      .bind(...claves.map((k) => campos[k]), ahora, lid).run();
    await db.prepare('UPDATE waweb_reportes SET aplicado_en = ? WHERE jid = ?').bind(ahora, chat.jid).run();
    return json({ ok: true, lead_id: lid, campos });
  }

  if (chat.es_grupo) return json({ error: 'Los grupos no se analizan.' }, 400);
  const filas = (await db.prepare(
    `SELECT * FROM (SELECT de_mi, tipo, texto, ts FROM waweb_mensajes WHERE jid = ? ORDER BY ts DESC LIMIT ?) ORDER BY ts`
  ).bind(chat.jid, MAX_MENSAJES).all()).results;
  const mensajes = filas.map((m) => ({ autor: m.de_mi ? 'asesora_app' : 'lead', tipo: m.tipo, texto: m.texto, transcripcion: null, creado_en: new Date(m.ts * 1000).toISOString() }));
  const sinChat = !mensajes.some((m) => m.autor === 'lead');
  const lead = leadId ? await db.prepare('SELECT * FROM leads WHERE id = ?').bind(leadId).first() : null;
  const radar = await radarDe(db, lead);
  if (sinChat && !hayFicha(lead, radar)) return json({ error: 'La persona todavía no escribió, y no hay formulario ni reporte de Instagram para analizar.' }, 400);

  const hoy = enPeru(new Date().toISOString()).slice(0, 10);
  let d, modelo, r;
  try {
    if (sinChat) ({ modelo, ...r } = await analizarFicha(env, { lead, radar }));
    else
    ({ datos: d, modelo } = await claudeJson(env, {
      system: promptSistema(hoy),
      user: mensajeUsuario({ chat: chatComoTexto(mensajes).slice(-MAX_CHAT), lead, radar, nombrePerfil: chat.nombre }),
      schema: ESQUEMA,
      maxTokens: 4000,
    }));
  } catch (e) {
    return json({ error: e.message }, 502);
  }

  if (!r) r = armarReporteWa({ d, lead, conv: { wa_id: chat.numero, nombre_perfil: chat.nombre }, mensajesN: mensajes.length, modelo });
  const ahora = new Date().toISOString();
  if (lead) {
    await db.prepare(
      `UPDATE leads SET
         destinos = coalesce(nullif(destinos, ''), ?),
         personas = coalesce(personas, ?),
         fecha_viaje = coalesce(nullif(fecha_viaje, ''), ?),
         dias = coalesce(dias, ?),
         actualizado_en = ?
       WHERE id = ?`
    ).bind(r.paraLead.destinos, r.paraLead.personas, r.paraLead.fecha_viaje, r.paraLead.dias, ahora, lead.id).run();
  }
  await db.prepare(
    `INSERT INTO waweb_reportes (jid, lead_id, texto, datos_json, mensajes_n, ultimo_msg_ts, modelo, aplicado_en, creado_en, actualizado_en)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
     ON CONFLICT(jid) DO UPDATE SET lead_id = excluded.lead_id, texto = excluded.texto, datos_json = excluded.datos_json,
       mensajes_n = excluded.mensajes_n, ultimo_msg_ts = excluded.ultimo_msg_ts, modelo = excluded.modelo,
       aplicado_en = NULL, actualizado_en = excluded.actualizado_en`
  ).bind(chat.jid, leadId, r.texto, JSON.stringify(r.datos), sinChat ? 0 : mensajes.length, chat.ultimo_ts || null, modelo, ahora, ahora).run();
  const fila = await db.prepare('SELECT * FROM waweb_reportes WHERE jid = ?').bind(chat.jid).first();
  return json(await respuesta(db, fila, chat));
}
