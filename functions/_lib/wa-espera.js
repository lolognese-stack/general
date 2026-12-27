// Chats de WhatsApp (QR) que esperan a una persona (Plan B, 17/12/2026).
//
// Qué decidió el dueño:
// - Un chat queda en rojo cuando el cliente escribió y todavía no le contestó una PERSONA del equipo.
//   La respuesta del bot no cuenta: el bot contesta por Kapso y en el WhatsApp del QR aparece como
//   "mío" (de_mi), igual que lo que escribe alguien desde el celular. Por eso cada mensaje "mío" se cruza
//   con lo que guardó el bot (wa_mensajes, autor 'ia'): si coincide, se marca enviado_por = 'IA'.
// - Rojo entero (necesita = 'humano') si pide cotización o una persona; solo la barra (necesita = 'info')
//   si pidió información.
// - Se apaga cuando contesta una persona o con el botón "Ya no hace falta que responda una persona"
//   (atendido_ts).
// - Aviso al celular si pasa 30 minutos así, solo en horario del equipo (lo de la noche, a las 8).
//
// Columnas (migración 089): waweb_chats.espera_desde (seg del primer mensaje del cliente sin respuesta de
// una persona), necesita, atendido_ts (seg del botón) y avisado_de (el espera_desde que ya se avisó).

import { avisar } from './push.js';

export const BOT = 'IA';
// Números del equipo (los mismos que IB_EQUIPO en el panel): sus chats no se pintan ni se avisan.
const EQUIPO = ['5491125755180', '51996989580', '51930299443'].map((n) => n.slice(-9));
export const esNumeroEquipo = (numero) => !!numero && EQUIPO.includes(String(numero).replace(/\D/g, '').slice(-9));
const ROLES_EQUIPO = ['admin', 'cliente'];   // quién recibe los avisos de chats no derivados a Álvaro

// Pide cotización o una persona. A propósito amplio: un falso rojo entero cuesta menos que un cliente sin atender.
export const RE_HUMANO = new RegExp([
  'precio', 'cu[aá]nto (cuesta|sale|vale|ser[ií]a|cobran|es)', 'costo', 'cotiza', 'presupuesto', 'tarifa',
  'reserv', 'pagar', '\\bpago', 'transferenc', 'se[ñn]a\\b', 'dep[oó]sito',
  'll[aá]m(a|en|ame|enme|ar)', 'asesor', 'una persona', 'humano', 'hablar con', 'agente', 'alguien',
  'disponibilidad', 'propuesta', 'itinerario', 'paquete', 'somos \\d', '\\d+ (personas|adultos|pax)',
  'price', 'how much', 'quote', 'book',
].join('|'), 'i');
// Lo único que escribió el cliente es el mensaje de la web ("... (ref LL-######)"): ahí la respuesta del bot alcanza.
const RE_REF_WEB = /\(ref LL-/i;

const iso = (s) => new Date(s * 1000).toISOString();

// Marca como del bot los mensajes "míos" que coinciden con uno que guardó el bot (mismo texto, ±10 min).
// soloPositivos: en la ingesta en vivo el bot puede guardar su mensaje un instante después de que llega el
// eco, así que ahí solo se marcan los que coinciden; el repaso periódico marca '' los que ya no van a coincidir.
export async function marcarBot(env, msjs, { soloPositivos = true } = {}) {
  const pend = msjs.filter((m) => m.de_mi && !m.enviado_por && m.tipo !== 'sistema').slice(0, 80);
  if (!pend.length) return 0;
  // Un solo batch para todas las búsquedas (en el plan gratis cada invocación tiene 50 consultas; un batch cuenta como una).
  const res = await env.DB.batch(pend.map((m) => {
    const t = Number(m.ts);
    const texto = m.texto ? String(m.texto).trim() : null;
    return texto
      ? env.DB.prepare(`SELECT 1 AS si FROM wa_mensajes WHERE autor = 'ia' AND direccion = 'out' AND trim(texto) = ? AND creado_en BETWEEN ? AND ? LIMIT 1`)
        .bind(texto, iso(t - 600), iso(t + 600))
      : env.DB.prepare(`SELECT 1 AS si FROM wa_mensajes WHERE autor = 'ia' AND direccion = 'out' AND texto IS NULL AND creado_en BETWEEN ? AND ? LIMIT 1`)
        .bind(iso(t - 120), iso(t + 120));
  }));
  let n = 0;
  const stmts = [];
  pend.forEach((m, i) => {
    if (res[i] && res[i].results && res[i].results.length) { n++; stmts.push(env.DB.prepare(`UPDATE waweb_mensajes SET enviado_por = ? WHERE jid = ? AND id = ?`).bind(BOT, m.jid, m.id)); }
    else if (!soloPositivos) stmts.push(env.DB.prepare(`UPDATE waweb_mensajes SET enviado_por = '' WHERE jid = ? AND id = ? AND enviado_por IS NULL`).bind(m.jid, m.id));
  });
  if (stmts.length) await env.DB.batch(stmts);
  return n;
}

// Qué necesita el cliente, mirando lo que escribió desde la última respuesta de una persona y lo que ya sabe el CRM.
export function clasificar({ textos = [], esperaKapso = false, iaEstado = null, botContesto = false }) {
  const limpios = textos.filter(Boolean);
  if (limpios.length && limpios.every((t) => RE_REF_WEB.test(t)) && botContesto) return null;
  if (esperaKapso) return 'humano';                       // el bot derivó o consultó al equipo
  if (['calificado', 'derivado', 'cotizador_enviado'].includes(iaEstado)) return 'humano';
  if (limpios.some((t) => RE_HUMANO.test(t))) return 'humano';
  return 'info';
}

const SEP = String.fromCharCode(30);
// Todo en una consulta: la última respuesta de una persona (o el botón), lo que escribió el cliente después,
// si el bot contestó, y lo que dicen el chat de Kapso y el lead.
const SQL_ESPERA = (filtro) => `
WITH ch AS (SELECT jid, numero, lead_id, atendido_ts, espera_desde, necesita FROM waweb_chats WHERE es_grupo = 0 AND ${filtro} LIMIT 300),
b AS (SELECT ch.jid, MAX(COALESCE(ch.atendido_ts, 0), COALESCE((SELECT MAX(p.ts) FROM waweb_mensajes p WHERE p.jid = ch.jid AND p.de_mi = 1
        AND p.tipo <> 'sistema' AND p.borrado = 0 AND COALESCE(p.enviado_por, '') <> '${BOT}'), 0)) AS base FROM ch)
SELECT ch.jid, ch.numero, ch.espera_desde, ch.necesita,
  (SELECT MIN(m.ts) FROM waweb_mensajes m WHERE m.jid = ch.jid AND m.de_mi = 0 AND m.tipo <> 'sistema' AND m.borrado = 0 AND m.ts > b.base) AS primero,
  (SELECT group_concat(substr(COALESCE(m.texto, ''), 1, 300), char(30)) FROM waweb_mensajes m WHERE m.jid = ch.jid AND m.de_mi = 0 AND m.tipo <> 'sistema' AND m.borrado = 0 AND m.ts > b.base) AS textos,
  EXISTS (SELECT 1 FROM waweb_mensajes m WHERE m.jid = ch.jid AND m.de_mi = 1 AND m.enviado_por = '${BOT}' AND m.ts > b.base) AS bot,
  (SELECT k.espera_persona FROM wa_conversaciones k WHERE ch.numero IS NOT NULL AND substr(k.wa_id, -9) = substr(ch.numero, -9) ORDER BY k.ultimo_en DESC LIMIT 1) AS espera_kapso,
  COALESCE((SELECT l.ia_estado FROM wa_conversaciones k JOIN leads l ON l.id = k.lead_id WHERE ch.numero IS NOT NULL AND substr(k.wa_id, -9) = substr(ch.numero, -9) ORDER BY k.ultimo_en DESC LIMIT 1),
           (SELECT l.ia_estado FROM leads l WHERE l.id = ch.lead_id)) AS ia_estado
FROM ch JOIN b ON b.jid = ch.jid`;

// Recalcula la espera de unos chats (o de todos los que se movieron en las últimas 48 h). Dos llamadas a D1 en total.
export async function recalcularEspera(env, jids = null, { ahora = Date.now() } = {}) {
  const desde = Math.floor(ahora / 1000) - 48 * 3600;
  const q = jids && jids.length
    ? env.DB.prepare(SQL_ESPERA(`jid IN (${jids.slice(0, 90).map(() => '?').join(',')})`)).bind(...jids.slice(0, 90))
    : env.DB.prepare(SQL_ESPERA(`(ultimo_ts >= ? OR espera_desde IS NOT NULL)`)).bind(desde);
  const lista = (await q.all()).results || [];
  if (!lista.length) return { chats: 0, cambios: 0 };
  const stmts = [];
  for (const c of lista) {
    let espera = null, necesita = null;
    if (!esNumeroEquipo(c.numero) && c.primero != null) {
      necesita = clasificar({ textos: String(c.textos || '').split(SEP), esperaKapso: !!c.espera_kapso, iaEstado: c.ia_estado || null, botContesto: !!c.bot });
      espera = necesita ? Number(c.primero) : null;
    }
    if (espera !== (c.espera_desde == null ? null : Number(c.espera_desde)) || necesita !== (c.necesita || null)) {
      stmts.push(env.DB.prepare(`UPDATE waweb_chats SET espera_desde = ?, necesita = ?, actualizado_en = ? WHERE jid = ?`).bind(espera, necesita, ahora, c.jid));
    }
  }
  if (stmts.length) await env.DB.batch(stmts);
  return { chats: lista.length, cambios: stmts.length };
}

// Repaso periódico (cada 5 min desde el reloj de la app): marca los mensajes del bot que llegaron antes
// que su registro y recalcula todos los chats recientes. Así también se pintan los que ya esperaban.
export async function repasoEspera(env, { ahora = Date.now() } = {}) {
  const hace = Math.floor(ahora / 1000);
  const { results } = await env.DB.prepare(`SELECT m.jid, m.id, m.de_mi, m.ts, m.tipo, m.texto, m.enviado_por FROM waweb_mensajes m JOIN waweb_chats c ON c.jid = m.jid
      WHERE c.es_grupo = 0 AND m.de_mi = 1 AND m.enviado_por IS NULL AND m.ts BETWEEN ? AND ? ORDER BY m.ts DESC LIMIT 60`).bind(hace - 48 * 3600, hace - 120).all();
  const bot = await marcarBot(env, results || [], { soloPositivos: false });
  return { bot, ...(await recalcularEspera(env, null, { ahora })) };
}

// Horario del equipo en Lima: lunes a viernes de 8 a 21, sábado de 8 a 20 (lo mismo que usa el bot).
export function enHorario(ahora = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Lima', weekday: 'short', hour: '2-digit', hour12: false })
    .formatToParts(ahora).map((x) => [x.type, x.value]));
  const h = Number(p.hour) % 24, d = p.weekday;
  if (d === 'Sun') return false;
  if (d === 'Sat') return h >= 8 && h < 20;
  return h >= 8 && h < 21;
}

export const ESPERA_AVISO_MIN = 30;
const APP = '/panel-4c1f6a?app=1';
const min = (s, ahora) => Math.max(1, Math.round((ahora / 1000 - s) / 60));
const espera = (m) => (m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} día${Math.round(m / 1440) === 1 ? '' : 's'}`);

// Los avisos al celular de los chats en rojo con más de 30 min. Uno por chat y por espera.
export async function avisosEspera(env, { ahora = Date.now() } = {}) {
  if (!enHorario(new Date(ahora))) return [];
  const limite = Math.floor(ahora / 1000) - ESPERA_AVISO_MIN * 60;
  const { results } = await env.DB.prepare(`SELECT c.jid, c.nombre, c.numero, c.espera_desde, c.necesita, c.asignado_a, l.nombre AS lead_nombre
      FROM waweb_chats c LEFT JOIN leads l ON l.id = c.lead_id
      WHERE c.espera_desde IS NOT NULL AND c.necesita IS NOT NULL AND c.espera_desde <= ? AND c.espera_desde >= ?
        AND (c.avisado_de IS NULL OR c.avisado_de <> c.espera_desde)
      ORDER BY c.espera_desde LIMIT 40`).bind(limite, limite - 3 * 86400).all();
  if (!results.length) return [];
  await env.DB.batch(results.map((c) => env.DB.prepare(`UPDATE waweb_chats SET avisado_de = espera_desde WHERE jid = ?`).bind(c.jid)));
  const quien = (c) => c.lead_nombre || c.nombre || (c.numero ? '+' + c.numero : 'Cliente');
  const motivo = (c) => (c.necesita === 'humano' ? 'Necesita cotización o una persona.' : 'Pidió información.');
  // Muchos juntos (lo que entró de noche, a las 8): un solo aviso con la lista.
  // Los chats derivados a Álvaro le avisan también a él (migración 092); el resto, solo al equipo.
  const uno = (c, roles) => ({
    tipo: 'inbox', titulo: `${quien(c)} espera hace ${espera(min(c.espera_desde, ahora))}`,
    texto: `${motivo(c)} ${c.necesita === 'humano' ? 'Contestó el bot, falta una persona.' : 'Falta que conteste una persona.'}`,
    url: `${APP}#/whatsapp?c=${encodeURIComponent(c.jid)}`, tag: 'espera-' + c.jid.split('@')[0].slice(-20), ...(roles ? { roles } : {}),
  });
  const derivados = results.filter((c) => c.asignado_a);
  if (results.length > 3) {
    return [{ tipo: 'inbox', titulo: `${results.length} chats esperan a una persona`, texto: results.slice(0, 6).map(quien).join(', ') + (results.length > 6 ? '…' : ''),
      url: `${APP}#/whatsapp`, tag: 'espera-persona', roles: ROLES_EQUIPO }, ...derivados.map((c) => uno(c, ['cotizador']))];
  }
  return results.map((c) => uno(c, c.asignado_a ? null : ROLES_EQUIPO));
}

export async function avisarEspera(env, fetchImpl) {
  const avisos = await avisosEspera(env);
  return avisos.length ? avisar(env, avisos, fetchImpl) : { avisos: 0 };
}
