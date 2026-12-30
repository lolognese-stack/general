// Lista de reportes de Instagram por hacer (tabla radar_pendientes, migración 112).
//
// La anota el formulario de la web al completarse; la vacía la extensión Radar
// Luna Llena, que es la única que puede leer el chat (la API de ManyChat no da
// los mensajes). Si no hay ningún Chrome abierto, queda esperando.

export const MAX_INTENTOS = 8;
const MINUTO = 60000;

// Espera hasta el próximo intento: 15 min, 40 min, 1 h 30... (los 8 intentos cubren cerca de un día).
export const esperaMin = (intento) => Math.max(15, 10 * intento * intento);

// Nunca tira: un problema acá no puede hacer fallar el formulario.
export async function anotarReporte(env, leadId, now = new Date().toISOString()) {
  try {
    // El ManyChat ID puede venir en el formulario o estar ya en el lead al que se sumó.
    const lead = await env.DB.prepare('SELECT manychat_id FROM leads WHERE id = ?').bind(leadId).first();
    if (!/^\d{1,20}$/.test(lead?.manychat_id || '')) return false;
    await env.DB.prepare(
      `INSERT INTO radar_pendientes (manychat_id, lead_id, pedido_en, proximo_en) VALUES (?1, ?2, ?3, ?3)
       ON CONFLICT(manychat_id) DO UPDATE SET lead_id = excluded.lead_id, pedido_en = excluded.pedido_en,
         proximo_en = excluded.proximo_en, intentos = 0, error = NULL, hecho_en = NULL`
    ).bind(lead.manychat_id, leadId, now).run();
    return true;
  } catch (e) {
    console.log('radar pendiente', leadId, e.message);
    return false;
  }
}

// Reserva el más viejo. Es un solo UPDATE: con la extensión en dos computadoras, no lo toman las dos.
export async function tomarPendiente(db, ahora = new Date()) {
  const now = ahora.toISOString();
  const p = await db.prepare(
    `SELECT manychat_id, intentos FROM radar_pendientes
      WHERE hecho_en IS NULL AND intentos < ? AND proximo_en <= ? ORDER BY pedido_en LIMIT 1`
  ).bind(MAX_INTENTOS, now).first();
  if (!p) return null;
  const hasta = new Date(ahora.getTime() + esperaMin(p.intentos + 1) * MINUTO).toISOString();
  return db.prepare(
    `UPDATE radar_pendientes SET intentos = intentos + 1, proximo_en = ?
      WHERE manychat_id = ? AND intentos = ? AND hecho_en IS NULL AND proximo_en <= ?
      RETURNING manychat_id, lead_id, intentos`
  ).bind(hasta, p.manychat_id, p.intentos, now).first();
}

export async function anotarFallo(db, manychatId, error) {
  await db.prepare('UPDATE radar_pendientes SET error = ? WHERE manychat_id = ? AND hecho_en IS NULL')
    .bind(String(error || 'error').slice(0, 300), manychatId).run();
}

export async function reintentarTodos(db, now = new Date().toISOString()) {
  await db.prepare('UPDATE radar_pendientes SET intentos = 0, proximo_en = ? WHERE hecho_en IS NULL AND error IS NOT NULL')
    .bind(now).run();
}

// Cualquier reporte guardado (automático o con el botón) lo saca de la lista. Nunca tira.
export async function marcarHecho(db, manychatId, now = new Date().toISOString()) {
  await db.prepare('UPDATE radar_pendientes SET hecho_en = ?, error = NULL WHERE manychat_id = ? AND hecho_en IS NULL')
    .bind(now, manychatId).run().catch(() => {});
}

export async function resumenPendientes(db) {
  const { results } = await db.prepare(
    `SELECT p.manychat_id, p.lead_id, p.pedido_en, p.intentos, p.error, l.nombre
       FROM radar_pendientes p LEFT JOIN leads l ON l.id = p.lead_id
      WHERE p.hecho_en IS NULL ORDER BY p.pedido_en DESC LIMIT 20`
  ).all();
  const ultimo = await db.prepare('SELECT max(hecho_en) AS en FROM radar_pendientes').first();
  return { pendientes: results, ultimo_hecho: ultimo?.en || null };
}
