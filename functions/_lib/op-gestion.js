// Operación, segunda parte: proveedores, gastos, pagos a proveedores, tareas, "Hoy",
// calendario (+ feed ICS), clientes, duplicados, cumpleaños, números del mes y exportar.
import { json } from './auth.js';
import { formatoMonto, SQL_NRO } from './ventas.js';
import { config, listaVentas, txt, esFecha, hoyLima, sumarDias, diasEntre, guardarArchivo } from './op.js';
import { tokenNuevo } from './ventas.js';

const entero = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? n : null; };

// ---------- proveedores ----------
export async function listarProveedores(env) {
  const { results } = await env.DB.prepare(`SELECT p.*,
    (SELECT COALESCE(SUM(g.total_cent - g.pagado_cent), 0) FROM op_gastos g WHERE g.proveedor_id = p.id AND g.moneda = 'USD') AS deuda_usd,
    (SELECT COALESCE(SUM(g.total_cent - g.pagado_cent), 0) FROM op_gastos g WHERE g.proveedor_id = p.id AND g.moneda = 'PEN') AS deuda_pen,
    (SELECT COUNT(*) FROM op_gastos g WHERE g.proveedor_id = p.id AND g.pagado_cent < g.total_cent AND g.vence IS NOT NULL AND g.vence < date('now', '-5 hours')) AS vencidas
    FROM op_proveedores p ORDER BY p.activo DESC, p.nombre`).all();
  return json(results);
}
const CAMPOS_PROV = ['nombre', 'razon_social', 'ruc', 'tipo', 'contacto', 'telefono', 'email', 'modo', 'comision_pct', 'datos_pago', 'notas', 'activo'];
export async function guardarProveedor(env, id, b) {
  const o = {};
  for (const k of CAMPOS_PROV) if (k in b) o[k] = k === 'comision_pct' ? (b[k] === '' || b[k] == null ? null : Number(b[k])) : k === 'activo' ? (b[k] ? 1 : 0) : k === 'modo' ? (b[k] === 'comision' ? 'comision' : 'neto') : txt(b[k], 400);
  if (!id && !o.nombre) return json({ error: 'Falta el nombre del proveedor' }, 400);
  if (o.ruc && !/^\d{8,11}$/.test(o.ruc)) return json({ error: 'El RUC son 11 dígitos (o DNI de 8)' }, 400);
  const ahora = new Date().toISOString();
  if (id) {
    const cols = Object.keys(o);
    if (cols.length) await env.DB.prepare(`UPDATE op_proveedores SET ${cols.map((c) => `${c} = ?`).join(', ')}, actualizado_en = ? WHERE id = ?`).bind(...cols.map((c) => o[c]), ahora, id).run();
    if ('nombre' in o) await env.DB.batch([
      env.DB.prepare('UPDATE venta_servicios SET proveedor_nombre = ? WHERE proveedor_id = ?').bind(o.nombre, id),
      env.DB.prepare('UPDATE op_gastos SET proveedor_nombre = ? WHERE proveedor_id = ?').bind(o.nombre, id),
    ]);
  } else {
    o.creado_en = ahora; o.actualizado_en = ahora;
    const cols = Object.keys(o);
    await env.DB.prepare(`INSERT INTO op_proveedores (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).bind(...cols.map((c) => o[c])).run();
  }
  return listarProveedores(env);
}

// ---------- gastos (facturas de proveedor) ----------
async function aUsd(env, moneda, cent, tc) {
  if (moneda === 'USD') return cent;
  const t = Number(tc) || (await config(env)).tc;
  return Math.round(cent / t);
}
export async function listarGastos(env, { mes = '', venta_id = '', pendientes = '' } = {}) {
  const w = []; const b = [];
  if (mes) { w.push('substr(g.fecha, 1, 7) = ?'); b.push(mes); }
  if (venta_id) { w.push('g.venta_id = ?'); b.push(venta_id); }
  if (pendientes) w.push('g.pagado_cent < g.total_cent');
  const { results } = await env.DB.prepare(`SELECT g.*, v.producto_nombre AS venta_nombre, v.nombre AS venta_cliente, s.descripcion AS servicio_desc
    FROM op_gastos g LEFT JOIN ventas v ON v.id = g.venta_id LEFT JOIN venta_servicios s ON s.id = g.servicio_id
    ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY g.fecha DESC, g.id DESC LIMIT 500`).bind(...b).all();
  const ids = results.map((g) => g.id);
  let pagos = [];
  if (ids.length) pagos = (await env.DB.prepare(`SELECT * FROM op_gasto_pagos WHERE gasto_id IN (${ids.map(() => '?').join(',')}) ORDER BY fecha`).bind(...ids).all()).results;
  const fijos = (await env.DB.prepare('SELECT * FROM op_gastos_fijos WHERE activo = 1 ORDER BY nombre').all()).results;
  const mesActual = hoyLima().slice(0, 7);
  const registrados = (await env.DB.prepare('SELECT fijo_id FROM op_gastos WHERE fijo_id IS NOT NULL AND substr(fecha,1,7) = ?').bind(mesActual).all()).results.map((r) => r.fijo_id);
  return json({ gastos: results.map((g) => ({ ...g, pagos: pagos.filter((p) => p.gasto_id === g.id) })), fijos, fijos_registrados: registrados });
}
const CLASIF = ['costo_venta', 'administrativo', 'venta', 'financiero', 'comisiones'];
export async function guardarGasto(env, id, b, por) {
  const moneda = b.moneda === 'PEN' ? 'PEN' : 'USD';
  const total = entero(b.total_cent);
  if (!(total > 0)) return json({ error: 'El total tiene que ser mayor a 0' }, 400);
  if (!esFecha(b.fecha)) return json({ error: 'Falta la fecha' }, 400);
  let igv = entero(b.igv_cent); let base = entero(b.base_cent);
  if (igv == null && base == null) {
    const doc = b.doc_tipo || 'factura';
    if (doc === 'factura') { const pct = (await config(env)).igv_pct; base = Math.round(total / (1 + pct / 100)); igv = total - base; } else { base = total; igv = 0; }
  } else { igv = igv || 0; base = base ?? total - igv; }
  let provNombre = txt(b.proveedor_nombre, 160);
  const provId = entero(b.proveedor_id) || null;
  if (provId && !provNombre) { const p = await env.DB.prepare('SELECT nombre FROM op_proveedores WHERE id = ?').bind(provId).first(); provNombre = p && p.nombre; }
  // Proveedor nuevo escrito a mano con RUC: se da de alta solo.
  let pid = provId;
  if (!pid && provNombre && b.ruc && /^\d{11}$/.test(b.ruc)) {
    const ex = await env.DB.prepare('SELECT id FROM op_proveedores WHERE ruc = ?').bind(b.ruc).first();
    if (ex) pid = ex.id;
    else { const ahora = new Date().toISOString(); pid = (await env.DB.prepare('INSERT INTO op_proveedores (nombre, razon_social, ruc, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?)').bind(provNombre, provNombre, b.ruc, ahora, ahora).run()).meta.last_row_id; }
  }
  const o = {
    fecha: b.fecha, proveedor_id: pid, proveedor_nombre: provNombre, doc_tipo: txt(b.doc_tipo, 30) || 'factura', serie: txt(b.serie, 10), numero: txt(b.numero, 20),
    moneda, tc: moneda === 'PEN' ? (Number(b.tc) || (await config(env)).tc) : null, base_cent: base, igv_cent: igv, total_cent: total,
    total_usd_cent: await aUsd(env, moneda, total, b.tc), venta_id: txt(b.venta_id, 60), servicio_id: entero(b.servicio_id) || null,
    clasificacion: CLASIF.includes(b.clasificacion) ? b.clasificacion : (b.venta_id ? 'costo_venta' : 'administrativo'),
    vence: esFecha(b.vence) ? b.vence : null, nota: txt(b.nota, 500), actualizado_en: new Date().toISOString(),
    reparto_json: null,
  };
  // Una factura que cubre varios servicios (de una o varias ventas): se reparte en dólares.
  if (Array.isArray(b.reparto) && b.reparto.length) {
    const r = b.reparto.map((x) => ({ venta_id: txt(x.venta_id, 60), servicio_id: entero(x.servicio_id) || null, usd_cent: entero(x.usd_cent) || 0 })).filter((x) => x.venta_id && x.usd_cent > 0).slice(0, 40);
    const suma = r.reduce((a, x) => a + x.usd_cent, 0);
    if (r.length && Math.abs(suma - o.total_usd_cent) > Math.max(100, o.total_usd_cent * 0.01) && !b.forzar_reparto) return json({ error: `El reparto suma ${(suma / 100).toFixed(2)} USD y la factura ${(o.total_usd_cent / 100).toFixed(2)} USD`, reparto_no_cuadra: true }, 409);
    if (r.length) { o.reparto_json = JSON.stringify(r); o.venta_id = o.venta_id || r[0].venta_id; o.servicio_id = null; }
  }
  if (o.serie && o.numero && pid) {
    const rep = await env.DB.prepare('SELECT id FROM op_gastos WHERE proveedor_id = ? AND serie = ? AND numero = ? AND id <> ?').bind(pid, o.serie, o.numero, id || 0).first();
    if (rep && !b.forzar) return json({ error: `Esa factura ${o.serie}-${o.numero} de ese proveedor ya está cargada`, repetida: rep.id }, 409);
  }
  let gid = id;
  if (id) {
    const cols = Object.keys(o);
    await env.DB.prepare(`UPDATE op_gastos SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).bind(...cols.map((c) => o[c]), id).run();
  } else {
    o.creado_por = por; o.creado_en = o.actualizado_en; o.fijo_id = entero(b.fijo_id) || null;
    const cols = Object.keys(o);
    gid = (await env.DB.prepare(`INSERT INTO op_gastos (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).bind(...cols.map((c) => o[c])).run()).meta.last_row_id;
  }
  if (b.archivo && b.archivo.b64) {
    try { const a = await guardarArchivo(env, b.archivo, { gasto_id: gid, venta_id: o.venta_id, categoria: 'factura', tipo: o.doc_tipo }, por); await env.DB.prepare('UPDATE op_gastos SET archivo_id = ? WHERE id = ?').bind(a.id, gid).run(); }
    catch (e) { return json({ error: 'El gasto se guardó pero el archivo no: ' + e.message }, 400); }
  }
  if (b.ya_pagado && !id) await env.DB.prepare('INSERT INTO op_gasto_pagos (gasto_id, fecha, monto_cent, medio, creado_en) VALUES (?, ?, ?, ?, ?)').bind(gid, hoyLima(), total, txt(b.medio_pago, 40) || 'transferencia', new Date().toISOString()).run()
    .then(() => env.DB.prepare('UPDATE op_gastos SET pagado_cent = total_cent WHERE id = ?').bind(gid).run());
  return json({ ok: true, id: gid });
}
export async function borrarGasto(env, id) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM op_gasto_pagos WHERE gasto_id = ?').bind(id),
    env.DB.prepare('DELETE FROM op_archivos WHERE gasto_id = ? AND categoria = \'factura\'').bind(id),
    env.DB.prepare('DELETE FROM op_gastos WHERE id = ?').bind(id),
  ]);
  return json({ ok: true });
}
export async function pagarGasto(env, id, b) {
  const g = await env.DB.prepare('SELECT * FROM op_gastos WHERE id = ?').bind(id).first();
  if (!g) return json({ error: 'No existe' }, 404);
  const monto = entero(b.monto_cent) || (g.total_cent - g.pagado_cent);
  if (!(monto > 0)) return json({ error: 'Monto inválido' }, 400);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO op_gasto_pagos (gasto_id, fecha, monto_cent, medio, operacion, nota, creado_en) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(id, esFecha(b.fecha) ? b.fecha : hoyLima(), monto, txt(b.medio, 40), txt(b.operacion, 60), txt(b.nota, 300), new Date().toISOString()),
    env.DB.prepare('UPDATE op_gastos SET pagado_cent = MIN(total_cent, pagado_cent + ?) WHERE id = ?').bind(monto, id),
  ]);
  return json({ ok: true });
}
export async function guardarFijos(env, b) {
  const lista = Array.isArray(b.fijos) ? b.fijos : [];
  const st = [env.DB.prepare('UPDATE op_gastos_fijos SET activo = 0')];
  for (const f of lista) {
    const nombre = txt(f.nombre, 120); const monto = entero(f.monto_cent);
    if (!nombre || !(monto > 0)) continue;
    if (f.id) st.push(env.DB.prepare('UPDATE op_gastos_fijos SET nombre = ?, proveedor_nombre = ?, clasificacion = ?, moneda = ?, monto_cent = ?, activo = 1 WHERE id = ?').bind(nombre, txt(f.proveedor_nombre, 120), CLASIF.includes(f.clasificacion) ? f.clasificacion : 'administrativo', f.moneda === 'USD' ? 'USD' : 'PEN', monto, f.id));
    else st.push(env.DB.prepare('INSERT INTO op_gastos_fijos (nombre, proveedor_nombre, clasificacion, moneda, monto_cent) VALUES (?, ?, ?, ?, ?)').bind(nombre, txt(f.proveedor_nombre, 120), CLASIF.includes(f.clasificacion) ? f.clasificacion : 'administrativo', f.moneda === 'USD' ? 'USD' : 'PEN', monto));
  }
  await env.DB.batch(st);
  return json({ ok: true });
}
export async function registrarFijos(env, b, por) {
  const items = Array.isArray(b.items) ? b.items : [];
  const mes = hoyLima().slice(0, 7);
  const ya = (await env.DB.prepare('SELECT fijo_id FROM op_gastos WHERE fijo_id IS NOT NULL AND substr(fecha,1,7) = ?').bind(mes).all()).results.map((r) => r.fijo_id);
  let n = 0;
  for (const it of items) {
    if (ya.includes(it.id)) continue;
    const f = await env.DB.prepare('SELECT * FROM op_gastos_fijos WHERE id = ?').bind(it.id).first();
    if (!f) continue;
    const r = await guardarGasto(env, null, { fecha: hoyLima(), proveedor_nombre: f.proveedor_nombre || f.nombre, doc_tipo: 'sin_comprobante', moneda: f.moneda, total_cent: entero(it.monto_cent) || f.monto_cent, igv_cent: 0, clasificacion: f.clasificacion, nota: f.nombre, fijo_id: f.id }, por);
    if (r.status < 300) n++;
  }
  return json({ ok: true, registrados: n });
}

// ---------- tareas ----------
export async function listarTareas(env, usuario, rol) {
  const { results } = await env.DB.prepare(`SELECT t.*, v.nombre AS venta_cliente FROM op_tareas t LEFT JOIN ventas v ON v.id = t.venta_id
    WHERE t.estado = 'abierta' OR t.cerrada_en > datetime('now', '-7 days') ORDER BY t.estado, COALESCE(t.vence, '9999'), t.id DESC`).all();
  const mias = rol === 'operativo' || rol === 'cotizador' ? results.filter((t) => t.para === usuario) : results;
  return json(mias);
}
export async function crearTarea(env, b, por) {
  const titulo = txt(b.titulo, 200); const para = txt(b.para, 40);
  if (!titulo || !para) return json({ error: 'Falta qué hay que hacer y para quién' }, 400);
  const repetir = entero(b.repetir_dias) || 0; const hasta = esFecha(b.repetir_hasta) ? b.repetir_hasta : null;
  const fechas = [esFecha(b.vence) ? b.vence : null];
  if (repetir > 0 && fechas[0] && hasta) { let f = fechas[0]; while ((f = sumarDias(f, repetir)) <= hasta && fechas.length < 60) fechas.push(f); }
  const ahora = new Date().toISOString();
  await env.DB.batch(fechas.map((f) => env.DB.prepare(`INSERT INTO op_tareas (titulo, nota, venta_id, lead_id, para, por, vence, prioridad, creado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(titulo, txt(b.nota, 1000), txt(b.venta_id, 60), entero(b.lead_id) || null, para, por, f, ['urgente', 'alta', 'media'].includes(b.prioridad) ? b.prioridad : 'media', ahora)));
  return json({ ok: true, creadas: fechas.length }, 201);
}
export async function cerrarTarea(env, id, b, por) {
  await env.DB.prepare(`UPDATE op_tareas SET estado = ?, cierre_nota = ?, cerrada_en = ? WHERE id = ?`)
    .bind(b.reabrir ? 'abierta' : 'hecha', txt(b.nota, 500), b.reabrir ? null : new Date().toISOString(), id).run();
  return json({ ok: true });
}

// ---------- Hoy ----------
export async function hoy(env, usuario, rol) {
  const h = hoyLima(); const manana = sumarDias(h, 1);
  const ventas = (await listaVentas(env, { filtro: 'todas' })).filter((v) => v.estado !== 'cancelada');
  const salen = ventas.filter((v) => v.fecha_inicio === h);
  const regresan = ventas.filter((v) => v.fecha_fin === h);
  const enDestino = ventas.filter((v) => v.fecha_inicio < h && (v.fecha_fin || v.fecha_inicio) > h);
  const { results: servicios } = await env.DB.prepare(`SELECT s.*, v.nombre AS cliente, v.whatsapp, v.adultos, v.menores, v.producto_nombre FROM venta_servicios s JOIN ventas v ON v.id = s.venta_id
    WHERE v.estado <> 'cancelada' AND s.estado <> 'cancelado' AND s.fecha IN (?, ?) ORDER BY s.fecha, COALESCE(s.hora, '99'), s.id`).bind(h, manana).all();
  const cobrosVencidos = ventas.filter((v) => v.plata.vencido > 0).map((v) => ({ id: v.id, nombre: v.nombre, producto: v.producto_nombre, monto: v.plata.vencido, fecha_inicio: v.fecha_inicio }));
  const cobrosProximos = ventas.filter((v) => v.plata.vencido === 0 && v.plata.proxima && v.plata.proxima.monto > 0 && diasEntre(h, v.plata.proxima.fecha) <= 14)
    .map((v) => ({ id: v.id, nombre: v.nombre, producto: v.producto_nombre, monto: v.plata.proxima.monto, fecha: v.plata.proxima.fecha }));
  const reservasPorConfirmar = ventas.filter((v) => v.que_sigue.faltan.some((f) => f.tipo === 'reservas') && v.fecha_inicio >= h && diasEntre(h, v.fecha_inicio) <= 15)
    .map((v) => ({ id: v.id, nombre: v.nombre, fecha_inicio: v.fecha_inicio, texto: v.que_sigue.faltan.find((f) => f.tipo === 'reservas').texto }));
  const documentos = ventas.filter((v) => v.que_sigue.faltan.some((f) => f.tipo === 'documentos')).map((v) => ({ id: v.id, nombre: v.nombre, fecha_inicio: v.fecha_inicio }));
  const confirmaron = ventas.filter((v) => v.cliente_confirmo_en && v.cliente_confirmo_en > new Date(Date.now() - 3 * 864e5).toISOString()).map((v) => ({ id: v.id, nombre: v.nombre, en: v.cliente_confirmo_en }));
  const corregir = ventas.filter((v) => v.cliente_corregir && !v.cliente_confirmo_en).map((v) => ({ id: v.id, nombre: v.nombre, texto: v.cliente_corregir }));
  const porLiquidar = ventas.filter((v) => v.que_sigue.faltan.some((f) => f.tipo === 'liquidar')).map((v) => ({ id: v.id, nombre: v.nombre, fecha_fin: v.fecha_fin }));
  const resenas = ventas.filter((v) => v.que_sigue.faltan.some((f) => f.tipo === 'resena')).map((v) => ({ id: v.id, nombre: v.nombre, fecha_fin: v.fecha_fin, whatsapp: v.whatsapp }));
  // Proveedores a pagar (vencido o en 7 días).
  const { results: provPagar } = await env.DB.prepare(`SELECT id, proveedor_nombre, serie, numero, moneda, total_cent - pagado_cent AS saldo, vence FROM op_gastos
    WHERE pagado_cent < total_cent AND vence IS NOT NULL AND vence <= ? ORDER BY vence`).bind(sumarDias(h, 7)).all();
  const { results: servPagar } = await env.DB.prepare(`SELECT s.id, s.venta_id, s.descripcion, s.proveedor_nombre, s.pagar_antes, v.nombre AS cliente FROM venta_servicios s JOIN ventas v ON v.id = s.venta_id
    WHERE s.pagar_antes IS NOT NULL AND s.pagar_antes <= ? AND v.estado <> 'cancelada' AND s.estado <> 'cancelado'
    AND NOT EXISTS (SELECT 1 FROM op_gastos g WHERE g.servicio_id = s.id) ORDER BY s.pagar_antes`).bind(sumarDias(h, 7)).all();
  // Propuestas abiertas sin respuesta y leads quietos.
  const { results: propuestasAbiertas } = await env.DB.prepare(`SELECT p.slug, p.pedido_id, p.lead_id, p.valid_until, pe.nombre,
      (SELECT MAX(e.creado_en) FROM propuesta_eventos e WHERE e.slug = p.slug AND e.evento = 'apertura') AS ultima_apertura,
      (SELECT COUNT(*) FROM propuesta_eventos e WHERE e.slug = p.slug AND e.evento = 'apertura') AS aperturas
    FROM ct_propuestas p JOIN ct_pedidos pe ON pe.id = p.pedido_id
    WHERE p.estado = 'publicada' AND pe.estado NOT IN ('cerrada', 'perdida') AND p.publicada_en < datetime('now', '-3 days')
      AND NOT EXISTS (SELECT 1 FROM ventas v WHERE v.ct_pedido_id = p.pedido_id) ORDER BY ultima_apertura DESC LIMIT 30`).all().catch(() => ({ results: [] }));
  const { results: leadsQuietos } = await env.DB.prepare(`SELECT id, nombre, etapa, actualizado_en, whatsapp FROM leads
    WHERE etapa IN ('lead_nuevo', 'contactado', 'propuesta_pendiente', 'propuesta_enviada', 'seguimiento') AND unido_a IS NULL
      AND actualizado_en < datetime('now', '-7 days') AND actualizado_en > datetime('now', '-60 days') ORDER BY actualizado_en DESC LIMIT 30`).all();
  const cumples = await cumpleanos(env, 7);
  const tareas = (await (await listarTareas(env, usuario, rol)).json()).filter((t) => t.estado === 'abierta');
  const r = {
    hoy: h, salen, regresan, en_destino: enDestino, servicios, cobros_vencidos: cobrosVencidos, cobros_proximos: cobrosProximos,
    reservas_por_confirmar: reservasPorConfirmar, documentos, confirmaron, corregir, por_liquidar: porLiquidar, resenas,
    proveedores_pagar: provPagar, servicios_pagar: servPagar, propuestas_abiertas: propuestasAbiertas, leads_quietos: leadsQuietos, cumples, tareas,
  };
  const corta = (vs) => vs.map((v) => ({ id: v.id, nombre: v.nombre, producto_nombre: v.producto_nombre, fecha_inicio: v.fecha_inicio, fecha_fin: v.fecha_fin, adultos: v.adultos, menores: v.menores, whatsapp: v.whatsapp, operativo: v.operativo }));
  r.salen = corta(salen); r.regresan = corta(regresan); r.en_destino = corta(enDestino);
  if (rol === 'operativo') {
    ['cobros_vencidos', 'cobros_proximos', 'por_liquidar', 'proveedores_pagar', 'servicios_pagar', 'propuestas_abiertas', 'leads_quietos', 'resenas'].forEach((k) => { r[k] = []; });
  }
  return json(r);
}

// ---------- calendario ----------
export async function calendario(env, mes, rol) {
  const desde = mes + '-01'; const hasta = sumarDias(desde, 41);
  const [vs, ss, ts, cs] = await env.DB.batch([
    env.DB.prepare(`SELECT id, nombre, producto_nombre, fecha_inicio, fecha_fin, adultos, menores FROM ventas WHERE estado <> 'cancelada' AND (fecha_inicio BETWEEN ? AND ? OR fecha_fin BETWEEN ? AND ?)`).bind(desde, hasta, desde, hasta),
    env.DB.prepare(`SELECT s.id, s.venta_id, s.fecha, s.hora, s.tipo, s.descripcion, s.estado, s.guia, s.chofer, s.punto_recojo, v.nombre AS cliente FROM venta_servicios s JOIN ventas v ON v.id = s.venta_id
      WHERE v.estado <> 'cancelada' AND s.estado <> 'cancelado' AND s.fecha BETWEEN ? AND ? ORDER BY s.fecha, s.hora`).bind(desde, hasta),
    env.DB.prepare(`SELECT id, titulo, para, vence, prioridad, venta_id FROM op_tareas WHERE estado = 'abierta' AND vence BETWEEN ? AND ?`).bind(desde, hasta),
    env.DB.prepare(`SELECT c.venta_id, c.fecha, c.monto_centavos, v.nombre FROM venta_cuotas c JOIN ventas v ON v.id = c.venta_id WHERE v.estado <> 'cancelada' AND c.fecha BETWEEN ? AND ?`).bind(desde, hasta),
  ]);
  return json({ ventas: vs.results, servicios: ss.results, tareas: ts.results, cuotas: rol === 'operativo' ? [] : cs.results });
}
export async function icsToken(env, renovar = false) {
  let r = await env.DB.prepare("SELECT valor FROM op_config WHERE clave = 'ics_token'").first();
  if (!r || renovar) {
    const t = tokenNuevo().slice(0, 32);
    await env.DB.prepare(`INSERT INTO op_config (clave, valor, actualizado_en) VALUES ('ics_token', ?, datetime('now')) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor, actualizado_en = excluded.actualizado_en`).bind(JSON.stringify(t)).run();
    return t;
  }
  return JSON.parse(r.valor);
}
const icsEsc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
export async function feedIcs(env, k) {
  const t = await env.DB.prepare("SELECT valor FROM op_config WHERE clave = 'ics_token'").first();
  if (!t || !k || JSON.parse(t.valor) !== k) return new Response('No autorizado', { status: 403 });
  const desde = sumarDias(hoyLima(), -30); const hasta = sumarDias(hoyLima(), 365);
  const [vs, ss] = await env.DB.batch([
    env.DB.prepare(`SELECT id, nombre, producto_nombre, fecha_inicio, fecha_fin, adultos, menores FROM ventas WHERE estado <> 'cancelada' AND fecha_inicio BETWEEN ? AND ?`).bind(desde, hasta),
    env.DB.prepare(`SELECT s.id, s.fecha, s.hora, s.descripcion, s.estado, s.guia, s.chofer, s.punto_recojo, v.nombre AS cliente, v.adultos, v.menores FROM venta_servicios s JOIN ventas v ON v.id = s.venta_id
      WHERE v.estado <> 'cancelada' AND s.estado <> 'cancelado' AND s.fecha BETWEEN ? AND ?`).bind(desde, hasta),
  ]);
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Luna Llena Travel//Operacion//ES', 'X-WR-CALNAME:Luna Llena · Operación', 'X-WR-TIMEZONE:America/Lima'];
  const d = (f) => f.replace(/-/g, '');
  vs.results.forEach((v) => {
    L.push('BEGIN:VEVENT', `UID:venta-${v.id}@lunallena`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${d(v.fecha_inicio)}`, `DTEND;VALUE=DATE:${d(sumarDias(v.fecha_fin || v.fecha_inicio, 1))}`,
      `SUMMARY:${icsEsc(`✈ ${v.nombre} (${v.adultos + v.menores} pax) · ${v.producto_nombre}`)}`, 'END:VEVENT');
  });
  ss.results.forEach((s) => {
    const base = `UID:serv-${s.id}@lunallena`;
    const desc = [s.punto_recojo && `Recojo: ${s.punto_recojo}`, s.guia && `Guía: ${s.guia}`, s.chofer && `Chofer: ${s.chofer}`, `Estado: ${s.estado}`].filter(Boolean).join('\n');
    if (s.hora) {
      const ini = `${d(s.fecha)}T${s.hora.replace(':', '')}00`;
      const fin = new Date(Date.parse(`${s.fecha}T${s.hora}:00Z`) + 2 * 3600e3).toISOString().slice(0, 16).replace(/[-:]/g, '') + '00';
      L.push('BEGIN:VEVENT', base, `DTSTAMP:${stamp}`, `DTSTART;TZID=America/Lima:${ini}`, `DTEND;TZID=America/Lima:${fin}`);
    } else L.push('BEGIN:VEVENT', base, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${d(s.fecha)}`, `DTEND;VALUE=DATE:${d(sumarDias(s.fecha, 1))}`);
    L.push(`SUMMARY:${icsEsc(`${s.descripcion} · ${s.cliente} (${s.adultos + s.menores})`)}`, `DESCRIPTION:${icsEsc(desc)}`, 'END:VEVENT');
  });
  L.push('END:VCALENDAR');
  return new Response(L.join('\r\n'), { headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'no-store' } });
}

// ---------- hoja del día (guías y choferes) ----------
export async function hojaDelDia(env, fecha) {
  if (!esFecha(fecha)) return json({ error: 'Fecha inválida' }, 400);
  const { results } = await env.DB.prepare(`SELECT s.*, v.nombre AS cliente, v.whatsapp, v.adultos, v.menores, v.producto_nombre, v.id AS vid,
      (SELECT GROUP_CONCAT(nombre_completo, ' · ') FROM venta_viajeros w WHERE w.venta_id = v.id) AS viajeros,
      (SELECT h.descripcion FROM venta_servicios h WHERE h.venta_id = v.id AND h.tipo = 'hotel' AND h.fecha <= s.fecha AND COALESCE(h.fecha_fin, h.fecha) > s.fecha LIMIT 1) AS hotel
    FROM venta_servicios s JOIN ventas v ON v.id = s.venta_id
    WHERE v.estado <> 'cancelada' AND s.estado <> 'cancelado' AND s.fecha = ? AND s.tipo <> 'hotel' ORDER BY COALESCE(s.hora, '99'), s.id`).bind(fecha).all();
  return json({ fecha, servicios: results });
}

// ---------- clientes ----------
// Solo quien reservó: tiene al menos una venta sin cancelar. `viaje` es el próximo (o el último, si ya viajó) con su propuesta.
// Las ventas que no están unidas a un lead salen igual, con id null.
export async function clientes(env, q = '') {
  const [ls, vs] = await env.DB.batch([
    env.DB.prepare(`SELECT id, nombre, whatsapp, email, pais, etapa, fuente, cumple, creado_en, contacto_de, contacto_relacion FROM leads l
      WHERE l.unido_a IS NULL AND EXISTS (SELECT 1 FROM ventas v WHERE v.lead_id = l.id AND v.estado <> 'cancelada')`),
    env.DB.prepare(`SELECT v.id, ${SQL_NRO}, v.lead_id, v.nombre, v.whatsapp, v.email, v.creado_en, v.producto_nombre, v.fecha_inicio, v.fecha_fin, v.estado, v.total_centavos, v.resena_estrellas,
        COALESCE(v.propuesta_slug, (SELECT p.slug FROM ct_propuestas p WHERE p.pedido_id = v.ct_pedido_id AND p.estado = 'publicada' ORDER BY p.id DESC LIMIT 1)) AS propuesta
      FROM ventas v WHERE v.estado <> 'cancelada' ORDER BY v.fecha_inicio`),
  ]);
  const hoy = hoyLima();
  const con = (c, ventas) => {
    const x = ventas.find((v) => (v.fecha_fin || v.fecha_inicio || '') >= hoy) || ventas[ventas.length - 1];
    return { ...c, ventas: ventas.length, comprado: ventas.reduce((a, v) => a + (v.total_centavos || 0), 0), ultimo_viaje: ventas[ventas.length - 1].fecha_inicio,
      estrellas: Math.max(0, ...ventas.map((v) => v.resena_estrellas || 0)) || null,
      viaje: { id: x.id, nro_ver: x.nro_ver, producto_nombre: x.producto_nombre, fecha_inicio: x.fecha_inicio, fecha_fin: x.fecha_fin, estado: x.estado, propuesta: x.propuesta || null } };
  };
  const ids = new Set(ls.results.map((l) => l.id)); const por = new Map(); const sueltas = [];
  for (const v of vs.results) { if (!ids.has(v.lead_id)) sueltas.push(v); else por.set(v.lead_id, [...(por.get(v.lead_id) || []), v]); }
  const todos = ls.results.map((l) => con(l, por.get(l.id)))
    .concat(sueltas.map((v) => con({ id: null, nombre: v.nombre, whatsapp: v.whatsapp, email: v.email, creado_en: v.creado_en }, [v])));
  const k = q.trim().toLowerCase();
  const fin = (c) => c.viaje.fecha_fin || c.viaje.fecha_inicio || '';
  // Primero los que están por viajar (el más cercano arriba); después los que ya viajaron, del más reciente al más viejo.
  return json(todos.filter((c) => !k || [c.nombre, c.whatsapp, c.email].some((t) => String(t || '').toLowerCase().includes(k))).sort((a, b) => {
    const fa = fin(a) >= hoy, fb = fin(b) >= hoy;
    return fa !== fb ? (fa ? -1 : 1) : (fa ? 1 : -1) * String(a.viaje.fecha_inicio || '').localeCompare(String(b.viaje.fecha_inicio || ''));
  }));
}
const normTel = (t) => String(t || '').replace(/\D/g, '').slice(-9);
const normNom = (n) => String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
export async function duplicados(env) {
  const { results } = await env.DB.prepare(`SELECT id, nombre, whatsapp, email, etapa, creado_en FROM leads WHERE unido_a IS NULL`).all();
  const grupos = new Map();
  const add = (k, l) => { if (!k) return; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(l); };
  results.forEach((l) => {
    const tel = normTel(l.whatsapp); if (tel.length >= 8) add('t:' + tel, l);
    const em = String(l.email || '').trim().toLowerCase(); if (em.includes('@')) add('e:' + em, l);
    const nom = normNom(l.nombre); if (nom.split(' ').length >= 2 && nom.length >= 8) add('n:' + nom, l);
  });
  const vistos = new Set(); const pares = [];
  for (const [k, ls] of grupos) {
    if (ls.length < 2) continue;
    const ids = ls.map((l) => l.id).sort((a, b) => a - b).join(',');
    if (vistos.has(ids)) continue; vistos.add(ids);
    pares.push({ por: k[0] === 't' ? 'teléfono' : k[0] === 'e' ? 'correo' : 'nombre', leads: ls });
  }
  return json(pares.slice(0, 100));
}
// Unir: todo lo del duplicado pasa al que queda. El duplicado no se borra: queda marcado "unido a".
export async function unirLeads(env, de, a, por) {
  de = Number(de); a = Number(a);
  if (!de || !a || de === a) return json({ error: 'Elige dos clientes distintos' }, 400);
  const [x, y] = await Promise.all([env.DB.prepare('SELECT * FROM leads WHERE id = ?').bind(de).first(), env.DB.prepare('SELECT * FROM leads WHERE id = ?').bind(a).first()]);
  if (!x || !y) return json({ error: 'No existe alguno de los dos' }, 404);
  const ahora = new Date().toISOString();
  const st = [
    env.DB.prepare('UPDATE ventas SET lead_id = ? WHERE lead_id = ?').bind(a, de),
    env.DB.prepare('UPDATE ct_pedidos SET lead_id = ? WHERE lead_id = ?').bind(a, de),
    env.DB.prepare('UPDATE ct_propuestas SET lead_id = ? WHERE lead_id = ?').bind(a, de),
    env.DB.prepare('UPDATE wa_conversaciones SET lead_id = ? WHERE lead_id = ?').bind(a, de),
    env.DB.prepare('UPDATE eventos SET lead_id = ? WHERE lead_id = ?').bind(a, de),
    env.DB.prepare('UPDATE op_tareas SET lead_id = ? WHERE lead_id = ?').bind(a, de),
    env.DB.prepare(`UPDATE leads SET whatsapp = COALESCE(NULLIF(whatsapp, ''), ?), email = COALESCE(NULLIF(email, ''), ?), pais = COALESCE(pais, ?), cumple = COALESCE(cumple, ?),
      notas = TRIM(COALESCE(notas, '') || CASE WHEN ? IS NOT NULL AND ? <> '' THEN char(10) || '[Unido de #' || ? || '] ' || ? ELSE '' END), actualizado_en = ? WHERE id = ?`)
      .bind(x.whatsapp, x.email, x.pais, x.cumple, x.notas, x.notas, de, x.notas, ahora, a),
    env.DB.prepare(`UPDATE leads SET unido_a = ?, etapa = 'perdido', notas = TRIM(COALESCE(notas, '') || char(10) || ?), actualizado_en = ? WHERE id = ?`).bind(a, `Unido a #${a} por ${por}`, ahora, de),
  ];
  // Tablas que pueden no existir en todos los deploys: se intentan aparte.
  await env.DB.batch(st);
  for (const t of ['propuesta_seguimientos', 'setter_eventos', 'sesiones_web']) await env.DB.prepare(`UPDATE ${t} SET lead_id = ? WHERE lead_id = ?`).bind(a, de).run().catch(() => {});
  return json({ ok: true });
}
export async function cumpleanos(env, dias = 30) {
  const h = hoyLima();
  const md = []; for (let i = 0; i <= dias; i++) md.push(sumarDias(h, i).slice(5));
  const { results } = await env.DB.prepare(`SELECT id, nombre, whatsapp, cumple, cumple_saludado FROM leads WHERE cumple IN (${md.map(() => '?').join(',')}) AND unido_a IS NULL
    AND EXISTS (SELECT 1 FROM ventas v WHERE v.lead_id = leads.id AND v.estado <> 'cancelada')`).bind(...md).all();
  return results.map((l) => ({ ...l, en_dias: md.indexOf(l.cumple), saludado: l.cumple_saludado === h.slice(0, 4) }))
    .sort((a, b) => a.en_dias - b.en_dias);
}
export async function marcarSaludo(env, id) {
  await env.DB.prepare('UPDATE leads SET cumple_saludado = ? WHERE id = ?').bind(hoyLima().slice(0, 4), id).run();
  return json({ ok: true });
}
export async function guardarCliente(env, id, b) {
  const set = []; const vals = [];
  if ('cumple' in b) { if (b.cumple && !/^\d{2}-\d{2}$/.test(b.cumple)) return json({ error: 'Cumpleaños en formato MM-DD' }, 400); set.push('cumple = ?'); vals.push(b.cumple || null); }
  if ('contacto_de' in b) { set.push('contacto_de = ?'); vals.push(entero(b.contacto_de) || null); }
  if ('contacto_relacion' in b) { set.push('contacto_relacion = ?'); vals.push(txt(b.contacto_relacion, 60)); }
  if (!set.length) return json({ ok: true });
  await env.DB.prepare(`UPDATE leads SET ${set.join(', ')}, actualizado_en = ? WHERE id = ?`).bind(...vals, new Date().toISOString(), id).run();
  return json({ ok: true });
}

// ---------- Cómo voy: los números del mes ----------
// La ganancia es la que escribe el dueño en Finanzas › Mis ganancias; solo se manda si pregunta el admin.
export async function numeros(env, mes, rol) {
  const cfg = await config(env);
  const ventas = await listaVentas(env, { filtro: 'todas' });
  const delMes = ventas.filter((v) => (v.creado_en || '').slice(0, 7) === mes);
  const vivas = delMes.filter((v) => v.estado !== 'cancelada');
  const canceladas = delMes.filter((v) => v.estado === 'cancelada');
  const { results: pagos } = await env.DB.prepare(`SELECT p.*, v.estado AS venta_estado FROM venta_pagos p JOIN ventas v ON v.id = p.venta_id WHERE p.estado = 'aprobado' AND substr(COALESCE(p.fecha_pago, p.creado_en), 1, 7) = ?`).bind(mes).all();
  const cobrado = pagos.reduce((a, p) => a + (p.tipo === 'reembolso' ? -p.monto_centavos : p.monto_centavos), 0);
  const { results: gastos } = await env.DB.prepare(`SELECT * FROM op_gastos WHERE substr(fecha, 1, 7) = ?`).bind(mes).all();
  const gastosAg = gastos.filter((g) => !g.venta_id).reduce((a, g) => a + g.total_usd_cent, 0);
  const costoVentas = gastos.filter((g) => g.venta_id).reduce((a, g) => a + g.total_usd_cent, 0);
  const igvCompras = gastos.reduce((a, g) => a + (g.moneda === 'USD' ? g.igv_cent : Math.round(g.igv_cent / (g.tc || cfg.tc))), 0);
  const vendido = vivas.reduce((a, v) => a + v.plata.total, 0);
  const esAdmin = rol === 'admin';
  const escritas = new Map(esAdmin ? (await env.DB.prepare('SELECT venta_id, monto_cent FROM venta_ganancias').all()).results.map((x) => [x.venta_id, x.monto_cent]) : []);
  const ganancia = esAdmin ? vivas.reduce((a, v) => a + (escritas.get(v.id) || 0), 0) : undefined;
  const igvVentas = vivas.filter((v) => v.factura_json).reduce((a, v) => a + Math.round(v.plata.total - v.plata.total / (1 + cfg.igv_pct / 100)), 0);
  const porCobrar = ventas.filter((v) => v.estado !== 'cancelada').reduce((a, v) => a + Math.max(0, v.plata.saldo), 0);
  // Conversión por canal: leads creados en el mes contra ventas de esos leads.
  const { results: leadsMes } = await env.DB.prepare(`SELECT l.id, COALESCE(NULLIF(l.fuente, ''), 'Sin fuente') AS fuente,
      (SELECT COUNT(*) FROM ventas v WHERE v.lead_id = l.id AND v.estado <> 'cancelada') AS compro
    FROM leads l WHERE substr(l.creado_en, 1, 7) = ? AND l.unido_a IS NULL`).bind(mes).all();
  const canales = {};
  leadsMes.forEach((l) => { const c = canales[l.fuente] = canales[l.fuente] || { fuente: l.fuente, leads: 0, ventas: 0 }; c.leads++; if (l.compro) c.ventas++; });
  const porDestino = {};
  vivas.forEach((v) => { const k = v.producto_nombre; porDestino[k] = porDestino[k] || { producto: k, n: 0, total: 0 }; porDestino[k].n++; porDestino[k].total += v.plata.total; });
  const resenas = ventas.filter((v) => v.resena_en && v.resena_en.slice(0, 7) === mes).map((v) => ({ id: v.id, nombre: v.nombre, estrellas: v.resena_estrellas, texto: v.resena_texto }));
  return json({
    mes, ventas_n: vivas.length, vendido, cobrado, por_cobrar: porCobrar, ganancia, sin_ganancia: esAdmin ? vivas.filter((v) => !escritas.has(v.id)).length : undefined, ticket: vivas.length ? Math.round(vendido / vivas.length) : 0,
    canceladas_n: canceladas.length, retenido: canceladas.reduce((a, v) => a + (v.retenido_centavos || 0), 0),
    gastos_agencia: gastosAg, costo_ventas_facturado: costoVentas, utilidad_estimada: esAdmin ? ganancia - gastosAg : undefined,
    igv_ventas: igvVentas, igv_compras: igvCompras, igv_diferencia: igvVentas - igvCompras,
    canales: Object.values(canales).sort((a, b) => b.leads - a.leads), por_destino: Object.values(porDestino).sort((a, b) => b.total - a.total),
    resenas, metodos: Object.values(pagos.reduce((m, p) => { const k = p.proveedor; m[k] = m[k] || { medio: k, total: 0, n: 0 }; m[k].total += p.tipo === 'reembolso' ? -p.monto_centavos : p.monto_centavos; m[k].n++; return m; }, {})),
  });
}

// ---------- revisar pagos ----------
export async function pagosPorRevisar(env) {
  const { results } = await env.DB.prepare(`SELECT p.*, v.nombre, v.producto_nombre FROM venta_pagos p JOIN ventas v ON v.id = p.venta_id
    WHERE p.estado = 'aprobado' AND p.registrado_por = 'panel' AND p.conforme_en IS NULL ORDER BY COALESCE(p.fecha_pago, p.creado_en) DESC LIMIT 300`).all();
  // Sospechosos: mismo monto y misma fecha en ventas distintas, o motivo de duplicado.
  const clave = (p) => `${p.monto_centavos}|${(p.fecha_pago || p.creado_en).slice(0, 10)}`;
  const cuenta = {}; results.forEach((p) => { cuenta[clave(p)] = (cuenta[clave(p)] || 0) + 1; });
  return json(results.map((p) => ({ ...p, sospechoso: cuenta[clave(p)] > 1 || !!p.motivo_duplicado })));
}

// ---------- exportar (CSV para Excel) ----------
const csvCelda = (v) => { const s = v == null ? '' : String(v); return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const csv = (filas, cols) => '\ufeff' + [cols.join(';'), ...filas.map((f) => cols.map((c) => csvCelda(f[c])).join(';'))].join('\r\n');
export async function exportar(env, tipo) {
  let filas = []; let cols = [];
  const plano = (r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, /_cent(avos)?$/.test(k) && typeof v === 'number' ? (v / 100).toFixed(2) : v]));
  if (tipo === 'ventas') {
    filas = (await listaVentas(env, { filtro: 'todas' })).map((v) => plano({ codigo: v.id.slice(0, 8), cliente: v.nombre, whatsapp: v.whatsapp, producto: v.producto_nombre, salida: v.fecha_inicio, regreso: v.fecha_fin, pax: v.adultos + v.menores, estado: v.estado, total_cent: v.plata.total, pagado_cent: v.plata.pagado, saldo_cent: v.plata.saldo, costo_cent: v.plata.costo_cotizado, que_sigue: v.que_sigue.principal.texto, creada: v.creado_en.slice(0, 10) }));
  } else if (tipo === 'pagos') {
    filas = (await env.DB.prepare(`SELECT p.recibo_num, COALESCE(p.fecha_pago, substr(p.creado_en,1,10)) AS fecha, v.nombre AS cliente, p.tipo, p.proveedor AS medio, p.referencia, p.cuenta, p.monto_centavos, p.moneda, p.estado FROM venta_pagos p JOIN ventas v ON v.id = p.venta_id ORDER BY fecha`).all()).results.map(plano);
  } else if (tipo === 'gastos') {
    filas = (await env.DB.prepare(`SELECT fecha, proveedor_nombre, doc_tipo, serie, numero, moneda, base_cent, igv_cent, total_cent, total_usd_cent, pagado_cent, clasificacion, venta_id, vence, nota FROM op_gastos ORDER BY fecha`).all()).results.map(plano);
  } else if (tipo === 'clientes') {
    filas = (await (await clientes(env)).json()).map((c) => plano({ ...c, viaje: c.viaje.producto_nombre, propuesta: c.viaje.propuesta, comprado_cent: c.comprado, comprado: undefined }));
  } else if (tipo === 'proveedores') {
    filas = (await env.DB.prepare('SELECT nombre, razon_social, ruc, tipo, contacto, telefono, email, modo, comision_pct, datos_pago FROM op_proveedores ORDER BY nombre').all()).results;
  } else if (tipo === 'servicios') {
    filas = (await env.DB.prepare(`SELECT s.fecha, s.hora, s.tipo, s.descripcion, s.estado, s.codigo, s.proveedor_nombre, s.guia, s.chofer, s.punto_recojo, v.nombre AS cliente, s.costo_cent, s.venta_cent FROM venta_servicios s JOIN ventas v ON v.id = s.venta_id ORDER BY s.fecha`).all()).results.map(plano);
  } else return new Response('Tipo desconocido', { status: 400 });
  cols = filas.length ? Object.keys(filas[0]).filter((c) => filas.some((f) => f[c] !== undefined)) : ['sin_datos'];
  return new Response(csv(filas, cols), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="luna-llena-${tipo}-${hoyLima()}.csv"` } });
}
