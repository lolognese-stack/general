// Chat del equipo, fase 2: la conversación de cada pedido, lead o viaje; la tarjeta de aprobación; y "Me toca".
//
// La tarjeta de aprobación NO tiene reglas propias: pedir llama a mandarARevision, aprobar a aprobar y pedir cambios a
// pedirCambios (ct-revision.js), los mismos de siempre. Lo que hoy bloquea, bloquea igual. chat_aprobaciones es solo
// el registro de quién pidió qué a quién; el estado del pedido sigue viviendo en ct_pedidos y ct_cotizaciones.
//
// Los datos de las tarjetas se leen EN VIVO al mostrarlas (hidratar): nunca son una foto vieja guardada en el mensaje.
import { json } from './auth.js';
import { vistaCotizacion, esVigente } from './ct-cotizaciones.js';
import { mandarARevision, aprobar, pedirCambios, mensajePase, linkPedido } from './ct-revision.js';
import { SUBIR_REV, REV, fila, error, esEquipo, puedeVer, avisarChat, enviar } from './chat.js';
import { colgarExtras } from './chat-extras.js';

// Cada tipo de objeto conversa en un canal: así lo ve exactamente la gente que ve ese canal.
export const OBJETOS = { pedido: 'cotizaciones', lead: 'general', venta: 'operacion' };
const SISTEMA = { id: 0, nombre: 'Sistema' };
const NOMBRE_ESTADO = { nuevo: 'Nuevo', borrador_listo: 'Borrador listo', en_revision: 'En revisión', aprobada: 'Aprobada', enviada: 'Enviada al cliente', cerrada: 'Cerrada', perdida: 'Perdida' };
const parse = (s, d) => { try { const v = JSON.parse(s); return v ?? d; } catch { return d; } };

async function canalDe(env, tipo) {
  return OBJETOS[tipo] ? env.DB.prepare('SELECT * FROM chat_canales WHERE slug = ?').bind(OBJETOS[tipo]).first() : null;
}

// Lo mínimo del objeto para la tarjeta de la raíz. Nunca montos: el hilo del viaje lo leen guías y choferes.
async function datosObjeto(env, tipo, id) {
  if (tipo === 'pedido') {
    const p = /^\d+$/.test(String(id)) ? await env.DB.prepare('SELECT id, nombre, estado, pasajeros, fecha_inicio, fecha_fin, destinos, lead_id FROM ct_pedidos WHERE id = ?').bind(Number(id)).first() : null;
    if (!p) return null;
    const destinos = parse(p.destinos, []).map((d) => d && d.ciudad).filter(Boolean);
    return { tipo, id: String(p.id), titulo: p.nombre, estado: NOMBRE_ESTADO[p.estado] || p.estado, url: `#/cotizaciones/pedido/${p.id}`, pasajeros: p.pasajeros, fecha_inicio: p.fecha_inicio, fecha_fin: p.fecha_fin, destinos, lead_id: p.lead_id };
  }
  if (tipo === 'lead') {
    const l = /^\d+$/.test(String(id)) ? await env.DB.prepare('SELECT id, nombre, etapa, destinos, fecha_viaje, personas FROM leads WHERE id = ?').bind(Number(id)).first() : null;
    if (!l) return null;
    return { tipo, id: String(l.id), titulo: l.nombre, estado: String(l.etapa || '').replace(/_/g, ' '), url: null, pasajeros: l.personas, fecha_inicio: l.fecha_viaje, destinos: l.destinos ? [l.destinos] : [] };
  }
  if (tipo === 'venta') {
    const v = await env.DB.prepare('SELECT id, nro, nombre, estado, producto_nombre, fecha_inicio, fecha_fin, lead_id, ct_cotizacion_id FROM ventas WHERE id = ?').bind(String(id)).first();
    if (!v) return null;
    return { tipo, id: v.id, titulo: v.nro ? `#${v.nro} ${v.nombre}` : v.nombre, estado: String(v.estado || '').replace(/_/g, ' '), url: `#/op/venta/${encodeURIComponent(v.id)}`, fecha_inicio: v.fecha_inicio, fecha_fin: v.fecha_fin, destinos: v.producto_nombre ? [v.producto_nombre] : [], lead_id: v.lead_id, ct_cotizacion_id: v.ct_cotizacion_id };
  }
  return null;
}

// La raíz del hilo de un objeto. Con crear: true la da de alta la primera vez (una sola por objeto, índice único).
export async function raizObjeto(env, tipo, id, { crear = false } = {}) {
  const buscar = () => env.DB.prepare('SELECT * FROM chat_mensajes WHERE objeto_tipo = ? AND objeto_id = ? AND hilo_id IS NULL').bind(tipo, String(id)).first();
  let raiz = await buscar();
  if (raiz || !crear) return raiz;
  const canal = await canalDe(env, tipo);
  if (!canal) return null;
  await env.DB.batch([
    env.DB.prepare(SUBIR_REV),
    env.DB.prepare(`INSERT OR IGNORE INTO chat_mensajes (canal_id, autor_id, autor, tipo, texto, objeto_tipo, objeto_id, rev) VALUES (?, ?, ?, 'objeto', '', ?, ?, ${REV})`).bind(canal.id, SISTEMA.id, SISTEMA.nombre, tipo, String(id)),
    env.DB.prepare('UPDATE chat_canales SET ultimo_id = (SELECT MAX(id) FROM chat_mensajes WHERE canal_id = ?) WHERE id = ?').bind(canal.id, canal.id),
  ]);
  return buscar();
}

// Los hilos hermanos: lead ↔ pedido ↔ viaje. Solo los que el rol puede ver.
async function hermanos(env, d, rol, persona) {
  const lista = [];
  const sumar = async (tipo, id, titulo, url) => {
    const canal = await canalDe(env, tipo);
    if (!puedeVer(canal, rol, persona)) return;
    const r = await raizObjeto(env, tipo, id);
    // El lead no tiene dirección propia en el panel: se llega por su conversación, si ya existe.
    const destino = url || (r ? `#/equipo/${r.canal_id}/h/${r.id}` : null);
    if (destino) lista.push({ tipo, id: String(id), titulo, url: destino });
  };
  if (d.tipo === 'pedido') {
    if (d.lead_id) { const l = await env.DB.prepare('SELECT id, nombre FROM leads WHERE id = ?').bind(d.lead_id).first(); if (l) await sumar('lead', l.id, l.nombre, null); }
    const vs = (await env.DB.prepare(`SELECT v.id, v.nombre FROM ventas v JOIN ct_cotizaciones c ON c.id = v.ct_cotizacion_id WHERE c.pedido_id = ? AND v.estado <> 'cancelada' LIMIT 3`).bind(Number(d.id)).all().catch(() => ({ results: [] }))).results;
    for (const v of vs) await sumar('venta', v.id, v.nombre, `#/op/venta/${encodeURIComponent(v.id)}`);
  } else if (d.tipo === 'lead') {
    const ps = (await env.DB.prepare('SELECT id, nombre FROM ct_pedidos WHERE lead_id = ? ORDER BY id DESC LIMIT 3').bind(Number(d.id)).all().catch(() => ({ results: [] }))).results;
    for (const p of ps) await sumar('pedido', p.id, p.nombre, `#/cotizaciones/pedido/${p.id}`);
    const vs = (await env.DB.prepare(`SELECT id, nombre FROM ventas WHERE lead_id = ? AND estado <> 'cancelada' ORDER BY fecha_inicio DESC LIMIT 3`).bind(Number(d.id)).all().catch(() => ({ results: [] }))).results;
    for (const v of vs) await sumar('venta', v.id, v.nombre, `#/op/venta/${encodeURIComponent(v.id)}`);
  } else if (d.tipo === 'venta') {
    if (d.lead_id) { const l = await env.DB.prepare('SELECT id, nombre FROM leads WHERE id = ?').bind(d.lead_id).first(); if (l) await sumar('lead', l.id, l.nombre, null); }
    if (d.ct_cotizacion_id) { const p = await env.DB.prepare('SELECT p.id, p.nombre FROM ct_pedidos p JOIN ct_cotizaciones c ON c.pedido_id = p.id WHERE c.id = ?').bind(d.ct_cotizacion_id).first(); if (p) await sumar('pedido', p.id, p.nombre, `#/cotizaciones/pedido/${p.id}`); }
  }
  return lista;
}

// ---------- la conversación de un objeto, vista desde su ficha ----------
export async function verObjeto(env, rol, persona, tipo, id) {
  const canal = await canalDe(env, tipo);
  if (!puedeVer(canal, rol, persona)) return error('Esta conversación no es de tu acceso', 403);
  const d = await datosObjeto(env, tipo, id);
  if (!d) return error('No existe', 404);
  const raiz = await raizObjeto(env, tipo, id);
  let respuestas = [];
  if (raiz) respuestas = (await env.DB.prepare('SELECT * FROM chat_mensajes WHERE hilo_id = ? ORDER BY id LIMIT 500').bind(raiz.id).all()).results;
  const [r0, ...resto] = await hidratar(env, (raiz ? [raiz, ...respuestas] : []).map(fila), rol, persona);
  return json({ canal_id: canal.id, canal: canal.nombre, raiz: r0 || null, respuestas: resto, hermanos: await hermanos(env, d, rol, persona) });
}

export async function escribirEnObjeto(env, rol, persona, b, esperar) {
  const tipo = String(b.tipo || ''), id = String(b.id ?? '');
  const canal = await canalDe(env, tipo);
  if (!puedeVer(canal, rol, persona)) return error('Esta conversación no es de tu acceso', 403);
  if (!String(b.texto ?? '').trim()) return error('Escribí algo');
  if (!(await datosObjeto(env, tipo, id))) return error('No existe', 404);
  const raiz = await raizObjeto(env, tipo, id, { crear: true });
  return enviar(env, rol, persona, { canal_id: canal.id, hilo_id: raiz.id, texto: b.texto }, esperar);
}

// ---------- tarjeta de aprobación ----------
// Lo que la persona tiene a la vista. Si cambia entre que la abrió y que tocó Aprobar, el servidor rechaza.
const huellaDe = (v) => `${v.cotizacion.version}:${v.totales.venta_cent}:${v.pendientes.total}:${v.lineas.length}`;

async function vistaAprobacion(env, ap, rol) {
  const base = { id: ap.id, estado: ap.estado, pedida_a: ap.pedida_a, pedida_a_id: ap.pedida_a_id, pedida_por: ap.pedida_por, nota: ap.nota, urgente: !!ap.urgente, version: ap.version,
    resuelta_por: ap.resuelta_por, resuelta_en: ap.resuelta_en, motivo: ap.motivo, pedido_id: ap.pedido_id, cotizacion_id: ap.cotizacion_id, url: `#/cotizaciones/pedido/${ap.pedido_id}` };
  const p = await env.DB.prepare('SELECT id, nombre, estado, pasajeros, fecha_inicio, fecha_fin, destinos FROM ct_pedidos WHERE id = ?').bind(ap.pedido_id).first();
  if (!p) return { ...base, estado: ap.estado === 'pendiente' ? 'reemplazada' : ap.estado, pedido: null };
  base.pedido = { id: p.id, nombre: p.nombre, pasajeros: p.pasajeros, fecha_inicio: p.fecha_inicio, fecha_fin: p.fecha_fin, destinos: parse(p.destinos, []).map((d) => d && d.ciudad).filter(Boolean) };
  // Cerrada: se muestra lo que valía al resolverse, sin volver a calcular nada.
  if (ap.estado !== 'pendiente') return { ...base, total_cent: ap.total_cent, pp_cent: ap.pp_cent };
  const cot = await env.DB.prepare('SELECT * FROM ct_cotizaciones WHERE id = ?').bind(ap.cotizacion_id).first();
  const vigente = !!cot && (await esVigente(env, cot));
  if (!cot || !vigente || !['en_revision', 'cambios_pedidos'].includes(cot.estado)) {
    // El pedido siguió por otro lado (versión nueva, aprobada desde el pedido, vuelta a borrador): la tarjeta ya no decide nada.
    const porque = !cot ? 'La cotización ya no existe.' : cot.estado === 'aprobada' ? `Ya fue aprobada${cot.aprobada_por ? ' por ' + cot.aprobada_por : ''}.` : !vigente ? 'Hay una versión más nueva.' : 'Volvió a borrador.';
    return { ...base, caduca: true, porque };
  }
  const v = await vistaCotizacion(env, cot.id);
  const t = v.totales, pe = v.pendientes || { total: 0, items: [] };
  const huella = huellaDe(v);
  const motivo = t.problemas ? `Hay ${t.problemas} línea${t.problemas > 1 ? 's' : ''} sin precio.` : pe.total ? `Falta resolver ${pe.total} cosa${pe.total > 1 ? 's' : ''}.` : '';
  return { ...base, version: cot.version, huella, cambio: !!ap.huella && ap.huella !== huella,
    total_cent: t.venta_cent, pp_cent: t.venta_por_persona_cent, margen_pct: t.margen_efectivo_pct, ganancia_cent: t.ganancia_cent, usa_prueba: !!v.cotizacion.usa_prueba,
    falta: (pe.items || []).filter((x) => x.bloquea).slice(0, 8).map((x) => x.texto), falta_n: pe.total,
    puede_aprobar: !motivo, bloqueo: motivo,
    // Mientras Álvaro no tenga los avisos del celular, el equipo puede copiarle el mensaje por WhatsApp.
    whatsapp: esEquipo(rol) ? mensajePase({ pedido: v.pedido, revisor: ap.pedida_a, nota: ap.nota, urgente: ap.urgente, link: linkPedido(String(env.CRM_PUBLICO_URL || 'https://crm-plantilla.pages.dev').replace(/\/$/, ''), p.id), pendientes: pe.total }) : undefined };
}

// Completa los mensajes especiales con sus datos al día. Los de texto pasan tal cual.
export async function hidratar(env, mensajes, rol, persona) {
  for (const m of mensajes) {
    if (m.borrado) continue;
    if (m.tipo === 'objeto' && m.objeto_tipo) {
      const d = await datosObjeto(env, m.objeto_tipo, m.objeto_id);
      m.vivo = d ? { tipo: d.tipo, id: d.id, titulo: d.titulo, estado: d.estado, url: d.url, pasajeros: d.pasajeros, fecha_inicio: d.fecha_inicio, fecha_fin: d.fecha_fin, destinos: d.destinos } : { tipo: m.objeto_tipo, id: m.objeto_id, borrado: true };
    } else if (m.tipo === 'aprobacion' && m.datos && m.datos.aprobacion_id) {
      const ap = await env.DB.prepare('SELECT * FROM chat_aprobaciones WHERE id = ?').bind(m.datos.aprobacion_id).first();
      if (ap) m.vivo = await vistaAprobacion(env, ap, rol);
    }
  }
  return colgarExtras(env, mensajes);   // adjuntos y tarea de cada mensaje
}

// Cierra las tarjetas pendientes de una cotización y le avisa a quien la pidió. La llaman la tarjeta y también el
// pedido (los botones de siempre), así la tarjeta nunca queda "pendiente" si se resolvió por el otro lado.
export async function cerrarAprobaciones(env, cotId, estado, por, { motivo = null, total_cent = null, pp_cent = null, esperar = null } = {}) {
  let pend;
  try { pend = (await env.DB.prepare(`SELECT * FROM chat_aprobaciones WHERE cotizacion_id = ? AND estado = 'pendiente'`).bind(cotId).all()).results; } catch { return 0; }
  for (const ap of pend) {
    await env.DB.batch([
      env.DB.prepare(SUBIR_REV),
      env.DB.prepare(`UPDATE chat_aprobaciones SET estado = ?, resuelta_por = ?, resuelta_en = datetime('now'), motivo = ?, total_cent = ?, pp_cent = ? WHERE id = ?`).bind(estado, por, motivo, total_cent, pp_cent, ap.id),
      env.DB.prepare(`UPDATE chat_mensajes SET rev = ${REV} WHERE id = ?`).bind(ap.mensaje_id),
    ]);
    if (estado === 'reemplazada') continue;
    const m = await env.DB.prepare('SELECT * FROM chat_mensajes WHERE id = ?').bind(ap.mensaje_id).first();
    const canal = m && await env.DB.prepare('SELECT * FROM chat_canales WHERE id = ?').bind(m.canal_id).first();
    const quien = await env.DB.prepare('SELECT id, nombre, grupo FROM chat_personas WHERE id = ? AND activo = 1').bind(ap.pedida_por_id).first();
    const ped = await env.DB.prepare('SELECT nombre FROM ct_pedidos WHERE id = ?').bind(ap.pedido_id).first();
    if (m && canal && quien && quien.nombre.toLowerCase() !== String(por || '').toLowerCase()) {
      await avisarChat(env, { canal, autor: { nombre: por }, destinatarios: [quien], esperar,
        titulo: estado === 'aprobada' ? `${por} aprobó: ${ped ? ped.nombre : 'cotización'}` : `${por} pidió cambios: ${ped ? ped.nombre : 'cotización'}`,
        mensaje: { hilo_id: m.hilo_id, texto: estado === 'aprobada' ? `Versión ${ap.version} aprobada. Ya se puede armar la propuesta.` : (motivo || '') } });
    }
  }
  return pend.length;
}

// "Pedir aprobación a…": lo mismo que "Pasar a Álvaro" (mandarARevision) más la tarjeta en el hilo del pedido.
export async function pedirAprobacion(env, rol, persona, b, { origen = '', esperar = null } = {}) {
  if (!esEquipo(rol)) return error('Esto lo hace el equipo de Luna Llena', 403);
  const canal = await canalDe(env, 'pedido');
  if (!puedeVer(canal, rol, persona)) return error('No tenés ese canal', 403);
  const cotId = Number(b.cotizacion_id);
  const a = await env.DB.prepare(`SELECT id, nombre, grupo FROM chat_personas WHERE id = ? AND activo = 1 AND grupo IN ('cotizador', 'equipo')`).bind(Number(b.a_id)).first();
  if (!a) return error('Elegí a quién se la pedís');
  if (a.id === persona.id) return error('No te la podés pedir a vos');
  const r = await mandarARevision(env, cotId, { revisor: a.nombre, nota: b.nota, urgente: b.urgente }, persona.nombre, { origen });
  if (r.status >= 400) return r;   // los mismos bloqueos de siempre, con su mismo texto
  const pase = await r.json();
  const v = await vistaCotizacion(env, cotId);
  const pedidoId = v.pedido.id;
  const raiz = await raizObjeto(env, 'pedido', pedidoId, { crear: true });
  // Una sola tarjeta viva por pedido: la anterior queda reemplazada.
  const viejas = (await env.DB.prepare(`SELECT DISTINCT cotizacion_id FROM chat_aprobaciones WHERE pedido_id = ? AND estado = 'pendiente'`).bind(pedidoId).all()).results;
  for (const x of viejas) await cerrarAprobaciones(env, x.cotizacion_id, 'reemplazada', persona.nombre);
  const nota = String(b.nota || '').trim().slice(0, 1000) || null;
  const ins = await env.DB.prepare(`INSERT INTO chat_aprobaciones (pedido_id, cotizacion_id, version, huella, pedida_por_id, pedida_por, pedida_a_id, pedida_a, nota, urgente) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(pedidoId, cotId, v.cotizacion.version, huellaDe(v), persona.id, persona.nombre, a.id, a.nombre, nota, b.urgente ? 1 : 0).run();
  const apId = ins.meta.last_row_id;
  const lote = await env.DB.batch([
    env.DB.prepare(SUBIR_REV),
    env.DB.prepare(`INSERT INTO chat_mensajes (canal_id, hilo_id, autor_id, autor, tipo, texto, datos, en_canal, rev) VALUES (?, ?, ?, ?, 'aprobacion', ?, ?, 1, ${REV})`).bind(canal.id, raiz.id, persona.id, persona.nombre, nota || '', JSON.stringify({ aprobacion_id: apId })),
    env.DB.prepare('UPDATE chat_canales SET ultimo_id = (SELECT MAX(id) FROM chat_mensajes WHERE canal_id = ?) WHERE id = ?').bind(canal.id, canal.id),
    env.DB.prepare(`UPDATE chat_mensajes SET respuestas_n = respuestas_n + 1, ultima_respuesta_id = (SELECT MAX(id) FROM chat_mensajes WHERE hilo_id = ?), ultima_respuesta_en = datetime('now'), rev = ${REV} WHERE id = ?`).bind(raiz.id, raiz.id),
    env.DB.prepare(`INSERT INTO chat_lecturas (persona_id, canal_id, ultimo_id) VALUES (?, ?, (SELECT MAX(id) FROM chat_mensajes WHERE canal_id = ?))
      ON CONFLICT(persona_id, canal_id) DO UPDATE SET ultimo_id = excluded.ultimo_id, actualizado_en = datetime('now')`).bind(persona.id, canal.id, canal.id),
  ]);
  const mensajeId = lote[1].meta.last_row_id;
  await env.DB.prepare('UPDATE chat_aprobaciones SET mensaje_id = ? WHERE id = ?').bind(mensajeId, apId).run();
  await avisarChat(env, { canal, autor: persona, destinatarios: [a], esperar, titulo: `${b.urgente ? 'URGENTE · ' : ''}${persona.nombre} te pide aprobar: ${v.pedido.nombre}`,
    mensaje: { hilo_id: raiz.id, texto: nota || `Versión ${v.cotizacion.version} · ${v.pedido.pasajeros} pasajeros` } });
  return json({ ok: true, aprobacion_id: apId, canal_id: canal.id, hilo_id: raiz.id, mensaje_id: mensajeId, a: a.nombre, whatsapp: pase.mensaje }, 201);
}

// Aprobar o pedir cambios desde la tarjeta. accion: 'aprobar' | 'pedir-cambios'.
export async function resolverAprobacion(env, rol, persona, id, accion, b, { origen = '', esperar = null } = {}) {
  const canal = await canalDe(env, 'pedido');
  if (!puedeVer(canal, rol, persona)) return error('No tenés ese canal', 403);
  const ap = Number.isInteger(id) ? await env.DB.prepare('SELECT * FROM chat_aprobaciones WHERE id = ?').bind(id).first() : null;
  if (!ap) return error('No existe ese pedido de aprobación', 404);
  if (ap.estado !== 'pendiente') return error('Ese pedido de aprobación ya está resuelto', 409, { cambio: true });
  const cot = await env.DB.prepare('SELECT * FROM ct_cotizaciones WHERE id = ?').bind(ap.cotizacion_id).first();
  if (!cot) return error('La cotización ya no existe', 409, { cambio: true });
  if (!(await esVigente(env, cot))) return error('Hay una versión más nueva: mirala antes de decidir', 409, { cambio: true });
  // Nadie decide sobre algo que no vio: lo que tenía en pantalla tiene que ser lo que hay ahora.
  const v = await vistaCotizacion(env, cot.id);
  if (String(b.huella || '') !== huellaDe(v)) return error('La cotización cambió desde que la abriste. Mirala de nuevo antes de decidir.', 409, { cambio: true });
  const quien = { ...cot, revisor: persona.nombre };
  const r = accion === 'aprobar' ? await aprobar(env, quien, { nota: b.nota }, { rol, origen }) : await pedirCambios(env, quien, { texto: b.texto });
  if (r.status >= 400) return r;   // el motivo de siempre, tal cual
  await cerrarAprobaciones(env, cot.id, accion === 'aprobar' ? 'aprobada' : 'cambios', persona.nombre,
    { motivo: accion === 'aprobar' ? (String(b.nota || '').trim().slice(0, 1000) || null) : String(b.texto || '').trim().slice(0, 2000), total_cent: v.totales.venta_cent, pp_cent: v.totales.venta_por_persona_cent, esperar });
  const m = await env.DB.prepare('SELECT * FROM chat_mensajes WHERE id = ?').bind(ap.mensaje_id).first();
  const [hid] = m ? await hidratar(env, [fila(m)], rol, persona) : [null];
  return json({ ok: true, mensaje: hid, pedido_id: ap.pedido_id });
}

// ---------- "Me toca": lo que espera algo de mí ----------
async function tareasDe(env, persona) {
  try {
    return (await env.DB.prepare(`SELECT id, titulo, nota, vence, prioridad, venta_id, por FROM op_tareas WHERE estado = 'abierta' AND para = ? COLLATE NOCASE ORDER BY COALESCE(vence, '9999'), id LIMIT 50`).bind(persona.nombre).all()).results;
  } catch { return []; }   // CRM sin Operación
}

export async function cuantoMeToca(env, rol, persona) {
  try {
    const [canal, ap, me, tareas] = await Promise.all([
      canalDe(env, 'pedido'),
      env.DB.prepare(`SELECT COUNT(*) AS n FROM chat_aprobaciones WHERE pedida_a_id = ? AND estado = 'pendiente'`).bind(persona.id).first(),
      env.DB.prepare('SELECT COUNT(*) AS n FROM chat_menciones WHERE persona_id = ? AND resuelta_en IS NULL').bind(persona.id).first(),
      tareasDe(env, persona),
    ]);
    return (puedeVer(canal, rol, persona) ? ap.n : 0) + me.n + tareas.length;
  } catch { return 0; }   // base sin la migración 076 todavía
}

export async function meToca(env, rol, persona) {
  const canales = new Map((await env.DB.prepare('SELECT * FROM chat_canales').all()).results.map((c) => [c.id, c]));
  const veo = (canalId) => puedeVer(canales.get(canalId), rol, persona);
  let aprobaciones = [];
  if (puedeVer(await canalDe(env, 'pedido'), rol, persona)) {
    const filas = (await env.DB.prepare(`SELECT m.* FROM chat_aprobaciones a JOIN chat_mensajes m ON m.id = a.mensaje_id WHERE a.pedida_a_id = ? AND a.estado = 'pendiente' ORDER BY a.urgente DESC, a.id`).bind(persona.id).all()).results;
    aprobaciones = (await hidratar(env, filas.map(fila), rol, persona)).filter((m) => m.vivo);
    // Las que quedaron sin efecto (versión nueva, resuelta desde el pedido) no esperan nada: se cierran solas.
    for (const m of aprobaciones.filter((x) => x.vivo.caduca)) await cerrarAprobaciones(env, m.vivo.cotizacion_id, 'reemplazada', 'Sistema');
    aprobaciones = aprobaciones.filter((m) => !m.vivo.caduca);
  }
  const menciones = (await env.DB.prepare(`SELECT me.id AS mencion_id, m.* FROM chat_menciones me JOIN chat_mensajes m ON m.id = me.mensaje_id
    WHERE me.persona_id = ? AND me.resuelta_en IS NULL AND m.borrado_en IS NULL ORDER BY me.id DESC LIMIT 50`).bind(persona.id).all()).results
    .filter((m) => veo(m.canal_id)).map((m) => ({ mencion_id: m.mencion_id, ...fila(m), canal: canales.get(m.canal_id).tipo === 'directo' ? null : canales.get(m.canal_id).nombre }));
  return json({ aprobaciones, menciones, tareas: await tareasDe(env, persona) });
}

export async function mencionLista(env, persona, id) {
  const r = await env.DB.prepare(`UPDATE chat_menciones SET resuelta_en = datetime('now') WHERE id = ? AND persona_id = ? AND resuelta_en IS NULL`).bind(id, persona.id).run();
  return json({ ok: true, cambios: r.meta.changes });
}
