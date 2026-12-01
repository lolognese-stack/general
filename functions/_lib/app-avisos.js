// Qué se avisa al celular. Lo corre el Worker app-avisos cada minuto (POST /api/app/tick):
// - Inbox: mensajes nuevos que entraron por WhatsApp (se mira wa_mensajes desde el último id visto,
//   así no hace falta tocar el setter-worker).
// - Propuestas: cada alerta nueva de propuesta_alertas (abrió, reservó, aceptó…).
// - Diario, una vez por día desde las 8:00 de Lima: cobros vencidos (equipo) y servicios del día
//   (resumen al equipo y a cada guía o chofer los suyos).
import { avisar } from './push.js';
import { listaVentas, hoyLima } from './op.js';
import { formatoMonto } from './ventas.js';

const APP = '/panel-4c1f6a?app=1';
const corto = (t, n = 110) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

async function leer(env, clave, def = null) { const r = await env.DB.prepare('SELECT valor FROM app_estado WHERE clave = ?').bind(clave).first(); return r ? r.valor : def; }
const guardar = (env, clave, valor) => env.DB.prepare(`INSERT INTO app_estado (clave, valor, actualizado_en) VALUES (?, ?, datetime('now')) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor, actualizado_en = excluded.actualizado_en`).bind(clave, String(valor)).run();
const horaLima = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Lima', hour: '2-digit', hour12: false }).format(new Date())) % 24;

export async function avisosInbox(env) {
  const crudo = await leer(env, 'ultimo_mensaje', null); const desde = Number(crudo);
  if (crudo === null || !Number.isFinite(desde)) {   // primera vez: arranca desde el último, sin historial
    const m = await env.DB.prepare('SELECT COALESCE(MAX(id), 0) AS n FROM wa_mensajes').first();
    await guardar(env, 'ultimo_mensaje', m.n); return [];
  }
  const { results } = await env.DB.prepare(`SELECT m.id, m.conversacion_id, m.tipo, m.texto, c.alias, c.nombre_perfil, c.wa_id, c.espera_persona, l.nombre AS lead_nombre
    FROM wa_mensajes m JOIN wa_conversaciones c ON c.id = m.conversacion_id LEFT JOIN leads l ON l.id = c.lead_id
    WHERE m.id > ? AND m.direccion = 'in' ORDER BY m.id LIMIT 200`).bind(desde).all();
  const max = await env.DB.prepare('SELECT COALESCE(MAX(id), 0) AS n FROM wa_mensajes WHERE id > ?').bind(desde).first();
  if (max.n > desde) await guardar(env, 'ultimo_mensaje', max.n);
  const porConv = new Map();
  for (const m of results) { if (!porConv.has(m.conversacion_id)) porConv.set(m.conversacion_id, []); porConv.get(m.conversacion_id).push(m); }
  return [...porConv.values()].map((ms) => {
    const u = ms[ms.length - 1];
    const quien = u.lead_nombre || u.alias || u.nombre_perfil || '+' + u.wa_id;
    const texto = u.texto ? corto(u.texto) : ({ image: '📷 Foto', audio: '🎤 Audio', video: '🎬 Video', document: '📎 Archivo', sticker: 'Sticker', location: '📍 Ubicación' }[u.tipo] || 'Mensaje nuevo');
    return { tipo: 'inbox', titulo: `${u.espera_persona ? '🙋 ' : ''}${quien}`, texto: ms.length > 1 ? `${ms.length} mensajes · ${texto}` : texto, url: `${APP}#/inbox?c=${u.conversacion_id}`, tag: 'chat-' + u.conversacion_id };
  });
}

const TITULO_ALERTA = { apertura: 'Abrió la propuesta', reabrio: 'Volvió a abrir la propuesta', reserva: 'Reservó desde la propuesta', aceptada: 'Aceptó la propuesta', cta: 'Tocó un botón de la propuesta', pdf: 'Bajó el PDF de la propuesta', seguimientos: 'Seguimientos de hoy' };
export async function avisosPropuestas(env) {
  const crudo = await leer(env, 'ultima_alerta', null); const desde = Number(crudo);
  if (crudo === null || !Number.isFinite(desde)) { const m = await env.DB.prepare('SELECT COALESCE(MAX(id), 0) AS n FROM propuesta_alertas').first(); await guardar(env, 'ultima_alerta', m.n); return []; }
  const { results } = await env.DB.prepare('SELECT id, slug, tipo, texto FROM propuesta_alertas WHERE id > ? ORDER BY id LIMIT 100').bind(desde).all();
  if (results.length) await guardar(env, 'ultima_alerta', results[results.length - 1].id);
  return results.map((a) => ({
    tipo: 'propuesta', titulo: TITULO_ALERTA[a.tipo] || 'Propuestas', texto: corto(a.texto, 180),
    url: a.tipo === 'aceptada' ? `${APP}#/op/propuestas` : `${APP}#/propuestas`, tag: `prop-${a.slug}-${a.tipo}`,
  }));
}

export async function avisosDiario(env, { forzar = false } = {}) {
  const hoy = hoyLima();
  if (!forzar && (horaLima() < 8 || (await leer(env, 'ultimo_diario')) === hoy)) return [];
  await guardar(env, 'ultimo_diario', hoy);
  const avisos = [];
  // Cobros vencidos: solo el equipo de ventas.
  const ventas = await listaVentas(env, { filtro: 'proximas' });
  const vencidos = ventas.filter((v) => v.plata && v.plata.vencido > 0);
  if (vencidos.length) {
    const total = vencidos.reduce((a, v) => a + v.plata.vencido, 0);
    avisos.push({ tipo: 'cobros', titulo: `${vencidos.length} cobro${vencidos.length === 1 ? '' : 's'} vencido${vencidos.length === 1 ? '' : 's'} · ${formatoMonto(total)}`, texto: vencidos.slice(0, 4).map((v) => `${v.nombre} ${formatoMonto(v.plata.vencido)}`).join(' · '), url: `${APP}#/op/hoy`, tag: 'cobros-' + hoy });
  }
  // Servicios de hoy: resumen al equipo y a cada guía / chofer los suyos.
  const { results: ss } = await env.DB.prepare(`SELECT s.hora, s.descripcion, s.punto_recojo, s.guia, s.chofer, v.nombre, v.adultos + v.menores AS pax
    FROM venta_servicios s JOIN ventas v ON v.id = s.venta_id WHERE s.fecha = ? AND s.estado <> 'cancelado' AND v.estado <> 'cancelada' AND s.del_pasajero = 0
    ORDER BY COALESCE(s.hora, '99'), s.id`).bind(hoy).all();
  const linea = (s) => `${s.hora || '—'} ${corto(s.descripcion, 40)} (${s.nombre}, ${s.pax} pax)${s.punto_recojo ? ' · ' + corto(s.punto_recojo, 30) : ''}`;
  if (ss.length) {
    avisos.push({ tipo: 'servicios', roles: ['admin', 'cliente', 'cotizador'], titulo: `Hoy: ${ss.length} servicio${ss.length === 1 ? '' : 's'}`, texto: ss.slice(0, 4).map(linea).join(' · '), url: `${APP}#/op/hoy`, tag: 'serv-' + hoy });
    const gente = new Set(ss.flatMap((s) => [s.guia, s.chofer]).filter(Boolean));
    for (const p of gente) {
      const mios = ss.filter((s) => s.guia === p || s.chofer === p);
      avisos.push({ tipo: 'servicios', roles: ['operativo'], usuario: p, titulo: `${p}, hoy tienes ${mios.length} servicio${mios.length === 1 ? '' : 's'}`, texto: mios.slice(0, 4).map(linea).join(' · '), url: `${APP}#/op/hoy`, tag: 'serv-' + hoy });
    }
  }
  return avisos;
}

export async function revisar(env, { forzarDiario = false, fetchImpl } = {}) {
  const avisos = [...(await avisosInbox(env)), ...(await avisosPropuestas(env)), ...(await avisosDiario(env, { forzar: forzarDiario }))];
  if (!avisos.length) return { avisos: 0 };
  return avisar(env, avisos, fetchImpl);
}
