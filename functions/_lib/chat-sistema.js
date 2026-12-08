// Chat del equipo, fase 4: los avisos que publica "Sistema" en los canales. Los corre el mismo reloj de siempre
// (POST /api/app/tick, cada minuto): no hay cron nuevo.
//
//   Propuesta vista por el cliente   → conversación del pedido, y también en #cotizaciones
//   Lead nuevo caliente              → conversación del lead, y también en #general
//   Cobros vencidos (8:00 de Lima)   → #administración  (solo admin y equipo: es plata)
//   Servicios del día (8:00 de Lima) → #operación, un solo mensaje y sin montos (lo leen guías y choferes)
//
// Dos reglas contra el ruido: una propuesta vista varias veces en el día actualiza el MISMO mensaje, y estos
// mensajes no mandan un aviso propio al celular (el que ya existía sigue igual).
import { listaVentas, hoyLima } from './op.js';
import { formatoMonto } from './ventas.js';
import { chatActivo, SUBIR_REV, REV } from './chat.js';
import { raizObjeto } from './chat-objetos.js';

const SISTEMA = { id: 0, nombre: 'Sistema' };
const corto = (t, n = 80) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const horaLima = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Lima', hour: '2-digit', hour12: false }).format(new Date())) % 24;
// creado_en viene en UTC ("2026-12-08 21:40:00"); Lima es UTC-5 todo el año.
const enLima = (utc) => { const d = new Date(Date.parse(String(utc || '').replace(' ', 'T') + 'Z') - 5 * 3600e3); return Number.isNaN(d.getTime()) ? { dia: hoyLima(), hora: '' } : { dia: d.toISOString().slice(0, 10), hora: d.toISOString().slice(11, 16) }; };

const leerN = async (env, clave) => { const r = await env.DB.prepare('SELECT n FROM chat_estado WHERE clave = ?').bind(clave).first(); return r ? r.n : null; };
const guardarN = (env, clave, n) => env.DB.prepare('INSERT INTO chat_estado (clave, n) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET n = excluded.n').bind(clave, n).run();
const canalDe = (env, slug) => env.DB.prepare('SELECT * FROM chat_canales WHERE slug = ?').bind(slug).first();

// Publica un mensaje de Sistema. Con raiz va como respuesta de esa conversación y además se muestra en el canal.
async function publicar(env, canal, raiz, datos) {
  const texto = [datos.etiqueta, datos.titulo, datos.sub].filter(Boolean).join(' · ').slice(0, 500);
  const st = [
    env.DB.prepare(SUBIR_REV),
    env.DB.prepare(`INSERT INTO chat_mensajes (canal_id, hilo_id, autor_id, autor, tipo, texto, datos, en_canal, rev) VALUES (?, ?, ?, ?, 'aviso', ?, ?, ?, ${REV})`)
      .bind(canal.id, raiz ? raiz.id : null, SISTEMA.id, SISTEMA.nombre, texto, JSON.stringify(datos), raiz ? 1 : 0),
    env.DB.prepare('UPDATE chat_canales SET ultimo_id = (SELECT MAX(id) FROM chat_mensajes WHERE canal_id = ?) WHERE id = ?').bind(canal.id, canal.id),
  ];
  if (raiz) st.push(env.DB.prepare(`UPDATE chat_mensajes SET respuestas_n = respuestas_n + 1, ultima_respuesta_id = (SELECT MAX(id) FROM chat_mensajes WHERE hilo_id = ?), ultima_respuesta_en = datetime('now'), rev = ${REV} WHERE id = ?`).bind(raiz.id, raiz.id));
  const r = await env.DB.batch(st);
  return r[1].meta.last_row_id;
}
// Cambia un aviso ya publicado sin crear otro (y sin marcarlo como no leído de nuevo).
const actualizar = (env, mensajeId, datos) => env.DB.batch([
  env.DB.prepare(SUBIR_REV),
  env.DB.prepare(`UPDATE chat_mensajes SET datos = ?, texto = ?, rev = ${REV} WHERE id = ?`).bind(JSON.stringify(datos), [datos.etiqueta, datos.titulo, datos.sub].filter(Boolean).join(' · ').slice(0, 500), mensajeId),
]);

// ---------- propuestas ----------
const VISTA = ['apertura', 'reabrio', 'cta', 'pdf'];
const FUERTE = { reserva: 'Reservó desde la propuesta', aceptada: 'Aceptó la propuesta' };
async function propuestas(env) {
  const desde = await leerN(env, 'sis_alerta');
  if (desde === null) {   // primera vez: arranca desde la última alerta, sin publicar el historial
    await guardarN(env, 'sis_alerta', (await env.DB.prepare('SELECT COALESCE(MAX(id), 0) AS n FROM propuesta_alertas').first()).n);
    return 0;
  }
  const { results } = await env.DB.prepare('SELECT id, slug, tipo, texto, creado_en FROM propuesta_alertas WHERE id > ? ORDER BY id LIMIT 100').bind(desde).all();
  if (!results.length) return 0;
  await guardarN(env, 'sis_alerta', results[results.length - 1].id);
  const canal = await canalDe(env, 'cotizaciones');
  if (!canal) return 0;
  let n = 0;
  for (const a of results) {
    if (!VISTA.includes(a.tipo) && !FUERTE[a.tipo]) continue;
    const prop = await env.DB.prepare('SELECT p.pedido_id, d.nombre FROM ct_propuestas p LEFT JOIN ct_pedidos d ON d.id = p.pedido_id WHERE p.slug = ?').bind(a.slug).first().catch(() => null);
    const raiz = prop && prop.pedido_id ? await raizObjeto(env, 'pedido', prop.pedido_id, { crear: true }) : null;
    const quien = (prop && prop.nombre) || a.slug;
    const url = prop && prop.pedido_id ? `#/cotizaciones/pedido/${prop.pedido_id}` : '#/propuestas';
    const url_txt = prop && prop.pedido_id ? 'Abrir pedido' : 'Abrir Propuestas';
    const cuando = enLima(a.creado_en);
    if (FUERTE[a.tipo]) {
      await publicar(env, canal, raiz, { clase: 'propuesta_aceptada', etiqueta: FUERTE[a.tipo], titulo: quien, sub: corto(a.texto, 160), url, url_txt });
      n++; continue;
    }
    const clave = `${a.slug}:${cuando.dia}`;
    const ya = await env.DB.prepare(`SELECT mensaje_id, n FROM chat_avisos WHERE clase = 'propuesta_vista' AND clave = ?`).bind(clave).first();
    if (ya && ya.mensaje_id) {
      const veces = ya.n + 1;
      await actualizar(env, ya.mensaje_id, { clase: 'propuesta_vista', etiqueta: 'Propuesta vista', titulo: quien, sub: `Vista ${veces} veces, la última ${cuando.hora}.`, url, url_txt });
      await env.DB.prepare(`UPDATE chat_avisos SET n = ?, actualizado_en = datetime('now') WHERE clase = 'propuesta_vista' AND clave = ?`).bind(veces, clave).run();
    } else {
      const id = await publicar(env, canal, raiz, { clase: 'propuesta_vista', etiqueta: 'Propuesta vista', titulo: quien, sub: `Vista 1 vez, a las ${cuando.hora}.`, url, url_txt });
      await env.DB.prepare(`INSERT OR REPLACE INTO chat_avisos (clase, clave, mensaje_id, n) VALUES ('propuesta_vista', ?, ?, 1)`).bind(clave, id).run();
      n++;
    }
  }
  return n;
}

// ---------- leads calientes ----------
async function leadsCalientes(env) {
  const consulta = (conScore) => env.DB.prepare(`SELECT id, nombre, destinos, personas, fecha_viaje FROM leads
    WHERE (ia_calificacion = 'caliente'${conScore ? ' OR score >= 7' : ''}) AND CAST(id AS TEXT) NOT IN (SELECT clave FROM chat_avisos WHERE clase = 'lead_caliente') ORDER BY id LIMIT 20`).all();
  let filas;
  try { filas = (await consulta(true)).results; } catch { try { filas = (await consulta(false)).results; } catch { return 0; } }
  if (!filas.length) { if ((await leerN(env, 'sis_leads')) === null) await guardarN(env, 'sis_leads', 1); return 0; }
  const marcar = (l, mensajeId) => env.DB.prepare(`INSERT OR IGNORE INTO chat_avisos (clase, clave, mensaje_id) VALUES ('lead_caliente', ?, ?)`).bind(String(l.id), mensajeId);
  // Primera vez: los que ya eran calientes quedan anotados sin anunciarse (no se publica el historial).
  if ((await leerN(env, 'sis_leads')) === null) {
    let resto = filas;
    while (resto.length) { await env.DB.batch(resto.map((l) => marcar(l, null))); resto = (await consulta(true).catch(() => consulta(false))).results; }
    await guardarN(env, 'sis_leads', 1);
    return 0;
  }
  const canal = await canalDe(env, 'general');
  if (!canal) return 0;
  for (const l of filas) {
    const raiz = await raizObjeto(env, 'lead', l.id, { crear: true });
    const sub = [l.personas ? `${l.personas} ${l.personas === 1 ? 'pasajero' : 'pasajeros'}` : '', corto(l.destinos, 60), corto(l.fecha_viaje, 30)].filter(Boolean).join(' · ');
    const id = await publicar(env, canal, raiz, { clase: 'lead_caliente', etiqueta: 'Lead caliente', titulo: l.nombre, sub, url: raiz ? `#/equipo/${canal.id}/h/${raiz.id}` : null, url_txt: 'Ver la conversación' });
    await marcar(l, id).run();
  }
  return filas.length;
}

// ---------- el diario de las 8:00 de Lima ----------
async function diario(env, forzar) {
  const hoy = hoyLima(), marca = Number(hoy.replace(/-/g, ''));
  if (!forzar && (horaLima() < 8 || (await leerN(env, 'sis_diario')) === marca)) return 0;
  await guardarN(env, 'sis_diario', marca);
  let n = 0;
  // Cobros vencidos: a #administración, que solo ven admin y equipo.
  const adm = await canalDe(env, 'administracion');
  const ventas = await listaVentas(env, { filtro: 'proximas' });
  const vencidos = ventas.filter((v) => v.plata && v.plata.vencido > 0);
  if (adm && vencidos.length) {
    const total = vencidos.reduce((a, v) => a + v.plata.vencido, 0);
    await publicar(env, adm, null, { clase: 'cobro_vencido', etiqueta: vencidos.length === 1 ? 'Cobro vencido' : 'Cobros vencidos', titulo: `${vencidos.length} ${vencidos.length === 1 ? 'cobro vencido' : 'cobros vencidos'} · ${formatoMonto(total)}`,
      lineas: vencidos.slice(0, 15).map((v) => ({ t: `${v.nombre} · ${formatoMonto(v.plata.vencido, v.moneda)}${v.fecha_inicio ? ' · viaja el ' + v.fecha_inicio.slice(8, 10) + '/' + v.fecha_inicio.slice(5, 7) : ''}`, url: `#/op/venta/${encodeURIComponent(v.id)}/cobros` })),
      mas: Math.max(0, vencidos.length - 15), url: '#/op/hoy', url_txt: 'Abrir Operación' });
    n++;
  }
  // Servicios de hoy: un solo mensaje en #operación. Sin montos: lo leen guías y choferes.
  const op = await canalDe(env, 'operacion');
  const { results: ss } = await env.DB.prepare(`SELECT s.hora, s.descripcion, s.punto_recojo, s.guia, s.chofer, v.nombre, v.adultos + v.menores AS pax
    FROM venta_servicios s JOIN ventas v ON v.id = s.venta_id WHERE s.fecha = ? AND s.estado <> 'cancelado' AND v.estado <> 'cancelada' AND s.del_pasajero = 0
    ORDER BY COALESCE(s.hora, '99'), s.id`).bind(hoy).all();
  if (op && ss.length) {
    await publicar(env, op, null, { clase: 'servicios', etiqueta: 'Servicios de hoy', titulo: `${ss.length} ${ss.length === 1 ? 'servicio' : 'servicios'}`,
      lineas: ss.slice(0, 25).map((s) => ({ t: `${s.hora || '—'} ${corto(s.descripcion, 50)} · ${s.nombre}, ${s.pax} pax${[s.guia, s.chofer].filter(Boolean).length ? ' · ' + [s.guia, s.chofer].filter(Boolean).join(' y ') : ''}${s.punto_recojo ? ' · ' + corto(s.punto_recojo, 40) : ''}` })),
      mas: Math.max(0, ss.length - 25), url: '#/op/hoy', url_txt: 'Abrir Operación' });
    n++;
  }
  return n;
}

// Lo llama el reloj. Cada parte va por separado: si una falla (una tabla que este CRM no tiene), las otras siguen.
export async function publicarAvisos(env, { forzarDiario = false } = {}) {
  if (!chatActivo(env)) return { publicados: 0 };
  let publicados = 0; const fallas = [];
  for (const [nombre, fn] of [['propuestas', () => propuestas(env)], ['leads', () => leadsCalientes(env)], ['diario', () => diario(env, forzarDiario)]]) {
    try { publicados += await fn(); } catch (e) { fallas.push(`${nombre}: ${String((e && e.message) || e).slice(0, 120)}`); }
  }
  return { publicados, fallas: fallas.length ? fallas : undefined };
}
