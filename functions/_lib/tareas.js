// Resumen y tareas de los chats (migración 111). Las escribe el análisis de la mañana, que se hace fuera del CRM
// (crm/resumen-diario/, entra por /api/resumen-diario). Acá se guardan, se leen, se tildan y se le pasan a la guía del setter (guia.js).
const DIA = 864e5;
const mal = (m, status = 400) => Object.assign(new Error(m), { status });
const sinTabla = (e) => /no such table: chat_/.test(String(e.message));
export const suf = (n) => { const d = String(n || '').replace(/\D/g, ''); return d.length >= 8 ? d.slice(-9) : null; };

// escrito_en: cuándo le escribió una persona del equipo después del análisis (el bot no cuenta). cliente_en: lo último que mandó el cliente.
const COLS = `t.*, c.asignado_a,
  (SELECT MAX(m.ts) * 1000 FROM waweb_mensajes m WHERE m.jid = t.jid AND m.de_mi = 1 AND m.borrado = 0 AND m.tipo <> 'sistema' AND COALESCE(m.enviado_por, '') <> 'IA' AND m.ts * 1000 > t.visto_hasta) AS escrito_en,
  (SELECT MAX(m.ts) * 1000 FROM waweb_mensajes m WHERE m.jid = t.jid AND m.de_mi = 0 AND m.borrado = 0 AND m.tipo <> 'sistema' AND m.ts * 1000 > t.visto_hasta) AS cliente_en`;

// Las abiertas y las tildadas en las últimas 24 h.
export async function listaTareas(env, { ahora = Date.now() } = {}) {
  try {
    const [t, r] = await env.DB.batch([
      env.DB.prepare(`SELECT ${COLS} FROM chat_tareas t LEFT JOIN waweb_chats c ON c.jid = t.jid
        WHERE t.cerrada_en IS NULL AND (t.hecha_en IS NULL OR t.hecha_en > ?) ORDER BY t.orden, t.creada_en LIMIT 500`).bind(ahora - DIA),
      env.DB.prepare(`SELECT fecha, texto, visto_hasta, creado_en FROM chat_resumenes ORDER BY fecha DESC LIMIT 1`),
    ]);
    return { resumen: r.results[0] || null, tareas: t.results };
  } catch (e) { if (sinTabla(e)) return { resumen: null, tareas: [] }; throw e; }
}

export async function marcarTarea(env, { clave, hecha, por, ahora = Date.now() }) {
  if (typeof clave !== 'string' || !clave || clave.length > 120) throw mal('falta qué tarea es');
  let r;
  try {
    r = await env.DB.prepare(`UPDATE chat_tareas SET hecha_en = ?, hecha_por = ? WHERE clave = ? AND cerrada_en IS NULL`)
      .bind(hecha ? ahora : null, hecha ? por || null : null, clave).run();
  } catch (e) { if (sinTabla(e)) throw mal('Falta aplicar la migración 111', 503); throw e; }
  if (!r.meta || !r.meta.changes) throw mal('Esa tarea ya no está', 404);
  return { ok: true };
}

// ---------- lo que deja el análisis de la mañana ----------
//   { visto_hasta: <ms>, resumen: { fecha: 'AAAA-MM-DD', texto }, cerrar: ['<clave>'],
//     tareas: [{ clave, tipo, jid, numero, lead_id, nombre, viaje, que_hacer, borrador, orden }] }   solo las nuevas o cambiadas
// Va todo junto o no va nada.
const TIPOS = ['contestar', 'cotizar', 'dato', 'seguimiento'];
const texto = (v, max) => String(v ?? '').replace(/\0/g, '').trim().slice(0, max) || null;
const entero = (v, que) => { if (!Number.isSafeInteger(v) || v < 0) throw mal('número inválido en ' + que); return v; };

export async function guardarAnalisis(env, d, ahora = Date.now()) {
  if (!d || typeof d !== 'object') throw mal('no llegó nada');
  const visto = entero(d.visto_hasta, 'visto_hasta'), tareas = d.tareas || [], cerrar = d.cerrar || [], q = [];
  if (visto < 1.6e12 || visto > ahora + 60e3) throw mal('visto_hasta tiene que ser ms y no puede ser del futuro');
  if (!Array.isArray(tareas) || !Array.isArray(cerrar) || tareas.length + cerrar.length > 500) throw mal('tareas y cerrar tienen que ser listas de hasta 500');
  for (const t of tareas) {
    const clave = texto(t.clave, 120), nombre = texto(t.nombre, 120), que = texto(t.que_hacer, 600);
    if (!clave || !nombre || !que || !TIPOS.includes(t.tipo)) throw mal('tarea incompleta: ' + (clave || nombre || '?'));
    // Si la tildaron después de leer los chats, sigue tildada; si la tildaron antes y vuelve a venir, hay algo nuevo y se reabre.
    q.push(env.DB.prepare(`INSERT INTO chat_tareas (clave, tipo, jid, numero, lead_id, nombre, viaje, que_hacer, borrador, orden, visto_hasta, creada_en, actualizada_en)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (clave) DO UPDATE SET tipo = excluded.tipo, jid = excluded.jid, numero = excluded.numero, lead_id = excluded.lead_id, nombre = excluded.nombre, viaje = excluded.viaje,
        que_hacer = excluded.que_hacer, borrador = excluded.borrador, orden = excluded.orden, visto_hasta = excluded.visto_hasta, actualizada_en = excluded.actualizada_en, cerrada_en = NULL,
        hecha_por = CASE WHEN hecha_en > excluded.visto_hasta THEN hecha_por END, hecha_en = CASE WHEN hecha_en > excluded.visto_hasta THEN hecha_en END
      WHERE excluded.visto_hasta >= chat_tareas.visto_hasta`)
      .bind(clave, t.tipo, texto(t.jid, 120), texto(t.numero, 20), t.lead_id ? entero(t.lead_id, 'lead_id') : null, nombre, texto(t.viaje, 160), que, texto(t.borrador, 3000), entero(t.orden ?? 0, 'orden'), visto, ahora, ahora));
  }
  for (const c of cerrar) q.push(env.DB.prepare(`UPDATE chat_tareas SET cerrada_en = ? WHERE clave = ? AND cerrada_en IS NULL AND visto_hasta <= ?`).bind(ahora, String(c), visto));
  if (d.resumen) {
    const tx = texto(d.resumen.texto, 3000);
    if (!/^\d{4}-\d\d-\d\d$/.test(d.resumen.fecha) || !tx) throw mal('resumen incompleto');
    q.push(env.DB.prepare(`INSERT INTO chat_resumenes (fecha, texto, visto_hasta, creado_en) VALUES (?, ?, ?, ?)
      ON CONFLICT (fecha) DO UPDATE SET texto = excluded.texto, visto_hasta = excluded.visto_hasta, creado_en = excluded.creado_en`).bind(d.resumen.fecha, tx, visto, ahora));
  }
  if (!q.length) throw mal('no trae nada para guardar');
  await env.DB.batch(q);
  return { ok: true, tareas: tareas.length, cerradas: cerrar.length };
}

// ---------- para la guía del setter ----------
const PASO = { contestar: 3, cotizar: 4, dato: 4, seguimiento: 6 };
export const llaves = (i) => [i.jid && 'j' + i.jid, i.lead_id > 0 && 'l' + i.lead_id, suf(i.numero) && 'n' + suf(i.numero)].filter(Boolean);

// A quien ya está en la fila le suma qué hacer. A quien la guía no detecta lo agrega en el paso que le toca:
// partes = qué pasos entran en esta lista. Lo que está derivado a Álvaro no entra.
export async function sumarTareas(env, items, partes, ahora) {
  const { tareas } = await listaTareas(env, { ahora });
  const de = new Map();
  for (const i of items) for (const k of llaves(i)) if (!de.has(k)) de.set(k, i);
  for (const t of tareas) {
    if (t.hecha_en || t.asignado_a) continue;
    const ks = llaves(t), i = ks.map((k) => de.get(k)).find(Boolean);
    if (i) { i.tarea = { clave: t.clave, que_hacer: t.que_hacer }; continue; }
    // Contestar y seguir se dan por hechos al escribirle; una cotización, recién cuando la tildan.
    if (!partes.includes(PASO[t.tipo]) || (t.escrito_en && t.tipo !== 'cotizar')) continue;
    items.push({ paso: PASO[t.tipo], tipo: 'tarea', que: t.tipo, clave: 'tar:' + t.clave, tarea: { clave: t.clave, que_hacer: t.que_hacer }, jid: t.jid, numero: t.numero, lead_id: t.lead_id || null,
      nombre: t.nombre, texto: t.borrador, desde: null, escribio_ms: t.cliente_en || 0 });
  }
  return items.sort((a, b) => a.paso - b.paso);   // estable: dentro de cada paso, primero lo que ya estaba
}
