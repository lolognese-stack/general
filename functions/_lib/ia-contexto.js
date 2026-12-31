// Contexto de un pedido para que Opus escriba la propuesta (Proyecto Claude "Propuestas Luna Llena"). Lo arma el código, sin IA.
//   contextoPedido(env, id) -> { markdown, json }   ·   GET /api/ia/pedidos/:id/contexto   ·   botón "Exportar #N" del pedido
//
// Qué va: el pedido, la cotización vigente (solo precios de venta), el lead con su formulario, el reporte de Instagram (Radar),
// el análisis de WhatsApp, el chat entero (Kapso + QR, con fecha y autor), los hilos del chat Equipo, las fichas de la web de
// cada servicio, la propuesta actual y las anteriores (lo que dejó la IA y lo que se publicó), los mensajes del cliente
// DESPUÉS de mandarle la propuesta (aparte: son las dudas que la propuesta no resolvió), los lugares y fotos del banco que
// puede usar y lo que se paga en destino.
// Qué NO va nunca: pasaportes, documentos, fechas de nacimiento, netos, ganancias, márgenes, proveedores internos ni tokens.
import { vistaCotizacion, cargarCatalogo, cargarWeb } from './ct-cotizaciones.js';
import { cotizacionDe } from './ct-propuestas.js';
import { armarDatos } from './ct-propuesta-datos.js';
import { hoyLima } from './propuesta-pagina.js';
import { radarDe } from './ficha-radar.js';
import { fotosDe, lugar } from './ct-mapa.js';
import { listarPagos, conPagosDestino, montoTxt } from './pagos-destino.js';
import { lugaresDelViaje, camposDeTexto, cambioDeTexto, TIPOS_ACLARACION } from './propuesta-ia.js';

const parse = (v, d) => { try { return v ? JSON.parse(v) : d; } catch { return d; } };
const PROHIBIDO = /pasaporte|passport|dni|documento|nacimiento|birth|cumple|token|neto|ganancia|margen|costo|proveedor/i;
// Saca de un objeto cualquier clave sensible (a cualquier profundidad).
export function sinSensibles(o) {
  if (Array.isArray(o)) return o.map(sinSensibles);
  if (!o || typeof o !== 'object') return o;
  return Object.fromEntries(Object.entries(o).filter(([k]) => !PROHIBIDO.test(k)).map(([k, v]) => [k, sinSensibles(v)]));
}
// Fecha de Lima legible: "2026-12-15 11:05".
const lima = (iso) => { const t = typeof iso === 'number' ? new Date(iso * 1000) : new Date(String(iso || '').replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(iso)) ? '' : 'Z')); return Number.isNaN(t.getTime()) ? String(iso || '') : new Date(t.getTime() - 5 * 3600e3).toISOString().slice(0, 16).replace('T', ' '); };
const ms = (iso) => (typeof iso === 'number' ? iso * 1000 : Date.parse(String(iso || '').replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(iso)) ? '' : 'Z')));
const usd = (cent, pax = 1) => `USD ${(Math.round((Number(cent) || 0) / Math.max(1, pax)) / 100).toFixed(2)}`;
const LEAD_CAMPOS = ['id', 'nombre', 'pais', 'residencia', 'fuente', 'destinos', 'fecha_viaje', 'dias', 'personas', 'presupuesto_pp', 'categoria_hotel', 'ocupacion',
  'regimen', 'servicio', 'ocasion', 'vuelos_internos', 'pasajes', 'llegada', 'salida', 'edades_menores', 'itinerario', 'notas', 'ia_resumen', 'ia_primera_intencion', 'ig_username', 'tipo_cotizacion'];
const AUTOR = { lead: 'Cliente', ia: 'Setter IA', asesora_app: 'Equipo', asesora_web: 'Equipo', sistema: 'Sistema' };

async function filas(env, sql, ...args) { try { return (await env.DB.prepare(sql).bind(...args).all()).results; } catch { return []; } }
async function fila(env, sql, ...args) { try { return await env.DB.prepare(sql).bind(...args).first(); } catch { return null; } }

// Chat entero del cliente: Kapso (wa_mensajes) + QR (waweb_mensajes), en orden, con fecha y autor.
export async function chatDe(env, pedido, lead) {
  const convs = new Set();
  if (pedido.conversacion_id) convs.add(pedido.conversacion_id);
  if (lead) for (const c of await filas(env, `SELECT id FROM wa_conversaciones WHERE lead_id = ?`, lead.id)) convs.add(c.id);
  const out = [];
  for (const c of convs) {
    for (const m of await filas(env, `SELECT autor, tipo, texto, transcripcion, creado_en FROM wa_mensajes WHERE conversacion_id = ? AND tipo <> 'nota' ORDER BY creado_en, id`, c)) {
      out.push({ en: m.creado_en, t: ms(m.creado_en), de: AUTOR[m.autor] || m.autor, cliente: m.autor === 'lead', canal: 'whatsapp',
        texto: m.tipo === 'audio' ? `[nota de voz] ${m.transcripcion || ''}`.trim() : m.texto || `[${m.tipo}]` });
    }
  }
  // QR: el chat con el número del lead o unido al lead.
  const numeros = [lead && lead.whatsapp, lead && lead.wa_id].map((n) => String(n || '').replace(/\D/g, '')).filter((n) => n.length >= 8);
  const jids = new Set();
  if (lead) for (const j of await filas(env, `SELECT jid FROM waweb_chats WHERE lead_id = ? AND es_grupo = 0`, lead.id)) jids.add(j.jid);
  for (const n of numeros) for (const j of await filas(env, `SELECT jid FROM waweb_chats WHERE numero = ? AND es_grupo = 0`, n)) jids.add(j.jid);
  for (const jid of jids) {
    for (const m of await filas(env, `SELECT de_mi, autor_nombre, ts, tipo, texto, media_seg FROM waweb_mensajes WHERE jid = ? AND tipo NOT IN ('sistema', 'otro') AND coalesce(borrado, 0) = 0 ORDER BY ts`, jid)) {
      out.push({ en: m.ts, t: m.ts * 1000, de: m.de_mi ? 'Equipo' : 'Cliente', cliente: !m.de_mi, canal: 'qr', texto: m.texto || `[${m.tipo}${m.media_seg ? ` ${m.media_seg}s` : ''}]` });
    }
  }
  return out.sort((a, b) => a.t - b.t);
}

// Hilos del chat Equipo del pedido y del lead (la raíz es la tarjeta del objeto; las respuestas cuelgan de ella).
async function equipoDe(env, pedidoId, leadId) {
  const out = [];
  for (const [tipo, id] of [['pedido', pedidoId], ['lead', leadId]]) {
    if (!id) continue;
    const raiz = await fila(env, `SELECT id FROM chat_mensajes WHERE objeto_tipo = ? AND objeto_id = ? AND hilo_id IS NULL ORDER BY id LIMIT 1`, tipo, String(id));
    if (!raiz) continue;
    const ms_ = await filas(env, `SELECT autor, texto, tipo, creado_en FROM chat_mensajes WHERE hilo_id = ? AND borrado_en IS NULL ORDER BY id`, raiz.id);
    if (ms_.length) out.push({ de: `${tipo} ${id}`, mensajes: ms_.filter((m) => m.texto).map((m) => ({ en: m.creado_en, autor: m.autor, texto: m.texto })) });
  }
  return out;
}

// Ficha de la web de cada servicio cotizado: resumen, incluye, no incluye, info (qué llevar, altura…) y el paso a paso.
function fichasDe(lineas, catalogo, web) {
  const porId = new Map(web.map((w) => [String(w.id), w]));
  const vistas = new Set(), out = [];
  for (const l of lineas) {
    const s = catalogo.servicios.find((x) => x.id === l.servicio_id);
    const f = porId.get(String(l.web_producto_id || '')) || porId.get(String((s && s.web_id) || ''));
    if (!f || vistas.has(f.id)) continue;
    vistas.add(f.id);
    out.push({
      id: f.id, nombre: f.nombre, tipo: f.tipo, ciudad: f.ciudad_base, dias: f.dias, noches: f.noches, resumen: f.resumen || '',
      incluye: parse(f.incluye, []), no_incluye: parse(f.no_incluye, []), info: sinSensibles(parse(f.info, {})),
      dias_detalle: (f.dias_detalle || []).map((d) => ({ dia: d.dia, titulo: d.titulo, ciudad: d.ciudad, pasos: parse(d.pasos, []).map((p) => ({ hora: p.hora || '', titulo: p.titulo || '', texto: p.texto || '' })) })),
    });
  }
  return out;
}

// El momento en que se mandó la propuesta por primera vez: lo que el cliente escribe después son dudas que no resolvió.
async function enviadaEn(env, pedidoId) {
  const e = await fila(env, `SELECT min(creado_en) AS en FROM ct_pedido_estados WHERE pedido_id = ? AND estado = 'enviada'`, pedidoId);
  const p = await fila(env, `SELECT min(publicada_en) AS en FROM ct_propuestas WHERE pedido_id = ? AND publicada_en IS NOT NULL`, pedidoId);
  const xs = [e && e.en, p && p.en].filter(Boolean).map((x) => ({ x, t: ms(x) })).filter((y) => Number.isFinite(y.t)).sort((a, b) => a.t - b.t);
  return xs.length ? xs[0] : null;
}
export const esPregunta = (t) => /\?/.test(String(t || ''));

export async function contextoPedido(env, id) {
  const pedido = await fila(env, `SELECT * FROM ct_pedidos WHERE id = ?`, id);
  if (!pedido) return null;
  const lead = pedido.lead_id ? await fila(env, `SELECT * FROM leads WHERE id = ?`, pedido.lead_id) : null;
  const cot = await cotizacionDe(env, id);
  const [catalogo, web, pagos] = await Promise.all([cargarCatalogo(env), cargarWeb(env), listarPagos(env)]);
  const vista = cot ? await vistaCotizacion(env, cot.id, { catalogo }) : null;
  const pax = Math.max(1, Number(pedido.pasajeros) || 1);

  // ----- propuesta actual (o la que se armaría sin IA) -----
  const props = await filas(env, `SELECT * FROM ct_propuestas WHERE pedido_id = ? ORDER BY id`, id);
  const actual = props[props.length - 1] || null;
  let datos = actual ? parse(actual.borrador_json, null) : null;
  if (!datos && vista) datos = armarDatos({ vista, catalogo, web, hoy: hoyLima() });
  if (datos) datos = conPagosDestino(datos, pagos);

  // ----- chat y post-propuesta -----
  const chat = await chatDe(env, pedido, lead);
  const envio = await enviadaEn(env, id);
  const despues = envio ? chat.filter((m) => m.cliente && m.t > envio.t) : [];

  // ----- lead (solo campos permitidos) -----
  let leadOut = null;
  if (lead) {
    leadOut = Object.fromEntries(LEAD_CAMPOS.filter((k) => lead[k] != null && lead[k] !== '').map((k) => [k, k === 'itinerario' ? parse(lead[k], lead[k]) : lead[k]]));
    const meta = parse(lead.meta_json, {});
    if (meta && meta.formulario) leadOut.formulario = sinSensibles(meta.formulario);
  }
  const radar = lead ? await radarDe(env.DB, lead).catch(() => null) : null;
  const convIds = [...new Set([pedido.conversacion_id, ...(lead ? (await filas(env, `SELECT id FROM wa_conversaciones WHERE lead_id = ?`, lead.id)).map((c) => c.id) : [])].filter(Boolean))];
  const analisis = [];
  for (const c of convIds) {
    const r = await fila(env, `SELECT texto, actualizado_en FROM wa_reportes WHERE conversacion_id = ?`, c);
    if (r) analisis.push({ conversacion_id: c, reporte: r.texto, actualizado_en: r.actualizado_en });
    const a = await fila(env, `SELECT * FROM wa_analisis WHERE conversacion_id = ?`, c);
    if (a) analisis.push({ conversacion_id: c, analisis: sinSensibles(Object.fromEntries(Object.entries(a).map(([k, v]) => [k, /_json$/.test(k) ? parse(v, v) : v]))) });
  }

  // ----- cotización (solo venta) -----
  const lineas = vista ? vista.lineas.map((l) => ({
    id: l.id, dia: l.dia, tipo: l.tipo, descripcion: l.descripcion, servicio_id: l.servicio_id || null, hotel_id: l.hotel_id || null,
    cantidad: l.cantidad, habitacion: l.habitacion || null, unidades: l.unidades, horario: l.horario || null, modalidad: l.modalidad || null,
    venta_pp: Number(l.venta_cent) > 0 ? usd(l.venta_cent, pax) : null, a_confirmar: !!l.sin_confirmar && !(Number(l.venta_cent) > 0), estimativa: !!l.sin_confirmar && Number(l.venta_cent) > 0,
    web_producto_id: l.web_producto_id || null, web_dia: l.web_dia || null,
  })) : [];
  const servicios = [...new Set(lineas.map((l) => l.servicio_id).filter(Boolean))].map((sid) => {
    const s = catalogo.servicios.find((x) => x.id === sid) || {};
    return { id: sid, nombre: s.nombre, ciudad: s.ciudad, duracion: s.duracion, incluye: s.incluye || '', no_incluye: s.no_incluye || '' };
  });

  // ----- lugares y fotos que puede usar -----
  const delViaje = datos ? [...lugaresDelViaje(datos)] : [];
  const lugares = delViaje.map((lid) => ({ id: lid, nombre: (lugar(lid) || {}).nombre, tipo: (lugar(lid) || {}).tipo, fotos: fotosDe(lid).map((u) => u.replace(/^.*\//, '').replace('.webp', '')) }));
  const dias = datos ? (datos.flujo || []).filter((x) => x.t === 'dia').map((x) => ({
    dia: x.dia, tipo: x.kind, fecha: x.label, ciudad: x.ciudad, empieza_en: x.empieza_en, duerme_en: x.duerme_en, se_hace: x.se_hace || [], lugares: x.lugares || [],
    titulo: x.titulo, kicker: x.kicker, relato: x.relato, foto: String(x.foto || '').replace(/^.*\//, '').replace('.webp', ''),
    cronograma: (x.momentos || []).map((m) => ({ hora: m.time, titulo: m.title, texto: m.text, foto: m.image ? m.image.replace(/^.*\//, '').replace('.webp', '') : '' })),
    aclaraciones: x.aclaraciones || [], incluye: x.chips || [], no_incluye: x.no_incluye || [], llevar: x.llevar || [], a_confirmar: x.confirmar || [],
    se_paga_alla: (x.pagos || []).map((p) => `${p.concepto}: ${p.monto}${p.nota ? ` (${p.nota})` : ''}`),
  })) : [];
  const previas = props.map((r) => {
    const ia = parse(r.datos_ia_json, null), pub = parse(r.datos_json, null);
    return { id: r.id, slug: r.slug, estado: r.estado, version: r.version, textos: r.textos, modelo: r.ia_modelo || r.modelo, ia_en: r.ia_en, publicada_en: r.publicada_en,
      cambio_pct: r.cambio_pct ?? (ia && pub ? cambioDeTexto(ia, pub).pct : null), cambios: r.cambio_json ? parse(r.cambio_json, []) : ia && pub ? cambioDeTexto(ia, pub).campos.slice(0, 15) : [],
      ia: ia ? camposDeTexto(ia) : null, publicada: pub ? camposDeTexto(pub) : null };
  });

  const json = {
    numero: `#${id}`,
    pedido: sinSensibles({
      id, nombre: pedido.nombre, estado: pedido.estado, pais: pedido.pais, fecha_inicio: pedido.fecha_inicio, fecha_fin: pedido.fecha_fin, fecha_tentativa: !!pedido.fecha_tentativa,
      pasajeros: pedido.pasajeros, adultos: pedido.adultos, menores: parse(pedido.menores, []), dias: pedido.dias, destinos: parse(pedido.destinos, []), excursiones: parse(pedido.excursiones, []),
      traslados: parse(pedido.traslados, []), categoria_hotel: pedido.categoria_hotel, pedidos_especiales: pedido.pedidos_especiales, origen: pedido.origen, plan: parse(pedido.plan, null),
    }),
    cotizacion: vista ? { id: cot.id, version: cot.version, estado: cot.estado, modo: vista.totales && vista.totales.modo, total_pp: usd(vista.totales.venta_cent, pax), lineas, servicios } : null,
    lead: leadOut, radar_instagram: radar ? { texto: radar.texto, actualizado_en: radar.actualizado_en } : null, whatsapp_analisis: analisis,
    chat: chat.map((m) => ({ en: lima(m.en), de: m.de, canal: m.canal, texto: m.texto })),
    propuesta_enviada_en: envio ? lima(envio.x) : null,
    despues_de_la_propuesta: despues.map((m) => ({ en: lima(m.en), texto: m.texto, pregunta: esPregunta(m.texto) })),
    equipo: await equipoDe(env, id, pedido.lead_id),
    fichas_web: vista ? fichasDe(vista.lineas, catalogo, web) : [],
    propuesta: actual ? { id: actual.id, slug: actual.slug, estado: actual.estado, version: actual.version } : null,
    dias, ciudades: datos ? (datos.ciudades || []).map((c, i) => ({ tramo: i + 1, nombre: c.nombre, noches: c.noches, alojamiento: c.hotel, titulo: c.titulo, linea: c.linea })) : [],
    recorrido: datos && datos.recorrido ? datos.recorrido.copy : '',
    lugares_y_fotos: lugares,
    se_paga_en_destino: { cargados: pagos.map((p) => ({ id: p.id, lugar: p.lugar, servicio_id: p.servicio_id, concepto: p.concepto, monto: montoTxt(p), nota: p.nota, en_total: !!p.en_total, fuente: p.fuente, verificado_en: p.verificado_en })),
      en_este_viaje: datos && datos.pagosDestino ? datos.pagosDestino : null },
    previas,
    formato: { aclaraciones: TIPOS_ACLARACION },
  };
  return { json, markdown: comoMarkdown(json) };
}

// ---------- markdown (lo que lee Opus o se pega en otro chat) ----------
const bloque = (t) => '```\n' + t + '\n```';
const lst = (xs) => (xs.length ? xs.map((x) => `- ${x}`).join('\n') : '- (nada)');
export function comoMarkdown(j) {
  const L = [];
  const p = j.pedido;
  L.push(`# Pedido ${j.numero} · ${p.nombre}`, '');
  L.push(`Contexto armado por código (sin IA). Sin pasaportes, nacimientos, netos ni márgenes. Generado ${lima(new Date().toISOString())} (hora de Lima).`, '');
  L.push('## Pedido', bloque(JSON.stringify(p, null, 2)), '');
  if (j.cotizacion) {
    const c = j.cotizacion;
    L.push(`## Cotización vigente (v${c.version}, ${c.estado}) · total ${c.total_pp} p/p`, '');
    L.push('| Día | Tipo | Descripción | Venta p/p | Nota |', '|---|---|---|---|---|');
    for (const l of c.lineas) L.push(`| ${l.dia ?? ''} | ${l.tipo} | ${String(l.descripcion).replace(/\|/g, '/')}${l.horario ? ` (${l.horario})` : ''} | ${l.venta_pp || ''} | ${l.a_confirmar ? 'A confirmar' : l.estimativa ? 'Estimativa' : ''} |`);
    L.push('', '### Servicios (tarifario: lo que se vende)', ...c.servicios.map((s) => `- **${s.nombre}** (id ${s.id}${s.ciudad ? `, ${s.ciudad}` : ''}${s.duracion ? `, ${s.duracion}` : ''})${s.incluye ? ` · incluye: ${s.incluye}` : ''}${s.no_incluye ? ` · no incluye: ${s.no_incluye}` : ''}`), '');
  } else L.push('## Cotización', 'Todavía no hay cotización: no se puede escribir la propuesta.', '');
  L.push('## Propuesta actual: día por día', `Propuesta: ${j.propuesta ? `id ${j.propuesta.id}, ${j.propuesta.estado}, v${j.propuesta.version}` : 'todavía no existe (se crea al hacer PUT)'}. Recorrido: ${j.recorrido || '(vacío)'}`, '');
  for (const c of j.ciudades) L.push(`- Tramo ${c.tramo}: **${c.nombre}** · ${c.noches} noches · ${c.alojamiento} · título "${c.titulo}" · línea "${c.linea}"`);
  L.push('');
  for (const d of j.dias) {
    L.push(`### Día ${d.dia} · ${d.fecha} · ${d.tipo} · ${d.empieza_en}${d.duerme_en && d.duerme_en !== d.empieza_en ? ` → ${d.duerme_en}` : ''}`);
    L.push(`Se hace: ${d.se_hace.join(' + ') || '(nada)'} · lugares: ${d.lugares.join(', ') || '-'} · foto: ${d.foto || '-'}`);
    L.push(`Título: ${d.titulo} · kicker: ${d.kicker}`, `Relato: ${d.relato || '(vacío)'}`);
    if (d.cronograma.length) L.push('Cronograma:', ...d.cronograma.map((m) => `  - ${m.hora || '··'} ${m.titulo}${m.texto ? `: ${m.texto}` : ''}${m.foto ? ` [${m.foto}]` : ''}`));
    if (d.aclaraciones.length) L.push('Aclaraciones:', ...d.aclaraciones.map((a) => `  - (${a.tipo}) ${a.texto}`));
    if (d.incluye.length) L.push(`Incluye: ${d.incluye.join(' · ')}`);
    if (d.no_incluye.length) L.push(`No incluye: ${d.no_incluye.join(' · ')}`);
    if (d.llevar.length) L.push(`Qué llevar (ficha): ${d.llevar.join(' · ')}`);
    if (d.a_confirmar.length) L.push(`A confirmar: ${d.a_confirmar.join(' · ')}`);
    if (d.se_paga_alla.length) L.push(`Se paga allá: ${d.se_paga_alla.join(' · ')}`);
    L.push('');
  }
  L.push('## Se paga en destino (cargado)', lst(j.se_paga_en_destino.cargados.map((x) => `[${x.id}] ${x.lugar || `servicio ${x.servicio_id}`}: ${x.concepto} · ${x.monto}${x.nota ? ` (${x.nota})` : ''}${x.en_total ? '' : ' · alternativa'} · fuente: ${x.fuente}${x.verificado_en ? ` · verificado ${x.verificado_en}` : ' · SIN verificar'}`)), '');
  L.push('## Lugares del viaje y fotos del banco (usar SOLO estos ids)', lst(j.lugares_y_fotos.filter((x) => x.fotos.length).map((x) => `${x.id} (${x.nombre}, ${x.tipo}): ${x.fotos.join(', ')}`)), '');
  L.push('## Mensajes del cliente DESPUÉS de mandar la propuesta', j.propuesta_enviada_en ? `Enviada: ${j.propuesta_enviada_en}` : 'Todavía no se mandó.', lst(j.despues_de_la_propuesta.map((m) => `${m.en}${m.pregunta ? ' **(pregunta)**' : ''}: ${m.texto}`)), '');
  L.push('## Lead', j.lead ? bloque(JSON.stringify(j.lead, null, 2)) : '(sin lead)', '');
  L.push('## Reporte de Instagram (Radar)', j.radar_instagram ? bloque(j.radar_instagram.texto) : '(no hay)', '');
  L.push('## Análisis de WhatsApp', j.whatsapp_analisis.length ? j.whatsapp_analisis.map((a) => (a.reporte ? bloque(a.reporte) : bloque(JSON.stringify(a.analisis, null, 2)))).join('\n') : '(no hay)', '');
  L.push(`## Chat entero con el cliente (${j.chat.length} mensajes)`, j.chat.length ? bloque(j.chat.map((m) => `[${m.en}] ${m.de}${m.canal === 'qr' ? ' (QR)' : ''}: ${m.texto}`).join('\n')) : '(sin chat)', '');
  L.push('## Chat Equipo (interno)', j.equipo.length ? j.equipo.map((h) => `### Hilo del ${h.de}\n${lst(h.mensajes.map((m) => `[${lima(m.en)}] ${m.autor}: ${m.texto}`))}`).join('\n') : '(sin hilos)', '');
  L.push('## Fichas de la web de cada servicio');
  for (const f of j.fichas_web) {
    L.push(`### ${f.nombre} (${f.tipo}, ${f.ciudad || '-'}, id ${f.id})`, f.resumen || '', `Incluye: ${(f.incluye || []).join(' · ') || '-'}`, `No incluye: ${(f.no_incluye || []).join(' · ') || '-'}`);
    if (f.info && Object.keys(f.info).length) L.push(`Info: ${JSON.stringify(f.info)}`);
    for (const d of f.dias_detalle) L.push(`- Día ${d.dia}${d.titulo ? ` · ${d.titulo}` : ''}: ${d.pasos.map((x) => `${x.hora ? x.hora + ' ' : ''}${x.titulo}${x.texto ? ` (${x.texto})` : ''}`).join(' → ')}`);
    L.push('');
  }
  L.push('## Propuestas anteriores (IA vs publicada)');
  for (const x of j.previas) {
    L.push(`### Propuesta ${x.id} · ${x.estado} · v${x.version} · textos ${x.textos || '-'}${x.modelo ? ` (${x.modelo})` : ''}${x.cambio_pct != null ? ` · Lorenzo cambió ${x.cambio_pct}% del texto` : ''}`);
    if (x.cambios.length) L.push('Campos más cambiados:', lst(x.cambios.map((c) => `${c.campo}: ${c.pct}%`)));
    if (x.ia && x.publicada) for (const c of x.cambios.slice(0, 8)) L.push(`- **${c.campo}**\n  - IA: ${x.ia[c.campo] || '(vacío)'}\n  - Publicada: ${x.publicada[c.campo] || '(vacío)'}`);
    L.push('');
  }
  return L.join('\n');
}

// ---------- métricas (Cotizaciones › Propuestas) ----------
// Por cada propuesta escrita por Opus: % de texto que cambió Lorenzo antes de publicar y preguntas del cliente después de
// recibirla (mensajes con "?" posteriores al primer envío). Sin umbral ni aviso: es una tabla para mirar la tendencia.
export async function metricasPropuestas(env, { limite = 60 } = {}) {
  const rows = await filas(env, `SELECT pr.id, pr.pedido_id, pr.slug, pr.estado, pr.version, pr.ia_modelo, pr.ia_en, pr.publicada_en, pr.cambio_pct, pr.cambio_json, pr.datos_ia_json, pr.datos_json,
      p.nombre, p.lead_id, p.conversacion_id FROM ct_propuestas pr JOIN ct_pedidos p ON p.id = pr.pedido_id WHERE pr.datos_ia_json IS NOT NULL ORDER BY pr.id DESC LIMIT ?`, limite);
  const out = [];
  for (const r of rows) {
    let pct = r.cambio_pct, campos = parse(r.cambio_json, null);
    if (pct == null && r.datos_json) { const c = cambioDeTexto(parse(r.datos_ia_json, {}), parse(r.datos_json, {})); pct = c.pct; campos = c.campos; }
    const envio = await enviadaEn(env, r.pedido_id);
    let preguntas = null, mensajes = null;
    if (envio) {
      const lead = r.lead_id ? await fila(env, `SELECT id, whatsapp, wa_id FROM leads WHERE id = ?`, r.lead_id) : null;
      const desp = (await chatDe(env, { conversacion_id: r.conversacion_id }, lead)).filter((m) => m.cliente && m.t > envio.t);
      mensajes = desp.length; preguntas = desp.filter((m) => esPregunta(m.texto)).length;
    }
    out.push({ id: r.id, pedido_id: r.pedido_id, nombre: r.nombre, estado: r.estado, version: r.version, modelo: r.ia_modelo, escrita_en: r.ia_en, publicada_en: r.publicada_en,
      cambio_pct: pct, campos: (campos || []).slice(0, 5), enviada_en: envio ? lima(envio.x) : null, mensajes_despues: mensajes, preguntas_despues: preguntas });
  }
  return out;
}
