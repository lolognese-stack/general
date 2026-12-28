// Resumen y tareas de los chats (migración 111). Las escribe el análisis de la mañana, que se hace fuera del CRM
// (crm/resumen-diario/). Acá se leen, se tildan y se le pasan a la guía del setter (guia.js).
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
