// Operación: todo lo que pasa después de vender (ideas del manual de Hub de Viajes, código propio).
// Venta desde la cotización, servicios con estado, cobros con voucher, cuotas, cargos,
// "Qué sigue", link único del cliente y archivos. Montos en centavos enteros (USD salvo que diga).
import { json } from './auth.js';
import { cargar, evento, leadGanado, sentenciasEstado, formatoMonto, tokenNuevo, venceDe, slug, recargoMarcado, pagoInicial, SQL_NRO } from './ventas.js';
import { cifrar, descifrarViajeros, hayClave } from './cifrado.js';
import { correrViaje } from './operacion.js';
import { serviciosDeEleccion, siguienteNumero, asegurarNumero, moverSaldo, saldoDe } from './op-mas.js';

export const leerJson = async (request) => { try { return await request.json(); } catch { return {}; } };
export const txt = (v, max = 2000) => { const s = String(v ?? '').trim(); return s ? s.slice(0, max) : null; };
export const hoyLima = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
export const sumarDias = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const diasEntre = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
export const esFecha = (s) => typeof s === 'string' && FECHA.test(s);
const entero = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? n : null; };

export const ESTADOS_SERVICIO = ['pendiente', 'reservado', 'confirmado', 'cancelado'];
export const TIPOS_SERVICIO = ['tour', 'hotel', 'tren', 'entrada', 'traslado', 'vuelo', 'paquete', 'otro'];
export const CATEGORIAS_ARCHIVO = ['viaje', 'identidad', 'pagos', 'factura', 'otros'];
const MAX_ARCHIVO = 1_400_000;   // bytes reales; en base64 entra en la fila de la D1

// ---------- configuración ----------
export async function config(env) {
  const { results } = await env.DB.prepare('SELECT clave, valor FROM op_config').all();
  const c = {};
  results.forEach((r) => { try { c[r.clave] = JSON.parse(r.valor); } catch { c[r.clave] = r.valor; } });
  c.sena_pct = Number(c.sena_pct ?? 50);
  c.recargo_tarjeta_pct = Number(c.recargo_tarjeta_pct ?? 6);
  c.igv_pct = Number(c.igv_pct ?? 18);
  c.tc = Number(c.tc ?? 3.75);
  if (!Array.isArray(c.cuentas)) c.cuentas = [];
  if (!Array.isArray(c.pasarelas)) c.pasarelas = ['Transferencia', 'Yape', 'Efectivo', 'Link de pago'];
  if (!Array.isArray(c.equipo)) c.equipo = [];
  if (!c.asistencia || typeof c.asistencia !== 'object') c.asistencia = {};
  if (!c.mensajes || typeof c.mensajes !== 'object') c.mensajes = {};
  if (!c.factura || typeof c.factura !== 'object') c.factura = {};
  c.descuento_nino_pct = Number(c.descuento_nino_pct || 0);
  return c;
}
const CLAVES_CONFIG = ['sena_pct', 'recargo_tarjeta_pct', 'igv_pct', 'tc', 'cuentas', 'pasarelas', 'equipo', 'asistencia', 'condiciones', 'guias', 'choferes', 'mensajes', 'descuento_nino_pct', 'factura', 'etiquetas', 'operacion'];
export async function guardarConfig(env, b) {
  const st = [];
  for (const k of CLAVES_CONFIG) {
    if (!(k in b)) continue;
    let v = b[k];
    if (['mensajes', 'factura'].includes(k) && (typeof v !== 'object' || v === null || Array.isArray(v))) return json({ error: `${k} tiene que ser un objeto` }, 400);
    if (['sena_pct', 'recargo_tarjeta_pct', 'igv_pct', 'descuento_nino_pct'].includes(k)) { v = Number(v); if (!(v >= 0 && v <= 100)) return json({ error: `${k} va de 0 a 100` }, 400); }
    if (k === 'operacion') {
      const dia = (x) => (x === null || x === undefined || x === '' ? null : Number(x)), o = v || {};
      v = { dias_entradas: dia(o.dias_entradas), dias_hotel: dia(o.dias_hotel) ?? 30, dias_llegada: dia(o.dias_llegada) ?? 15, desde: ((await config(env)).operacion || {}).desde };
      if ([v.dias_entradas ?? 0, v.dias_hotel, v.dias_llegada].some((n) => !(Number.isInteger(n) && n >= 0 && n <= 365))) return json({ error: 'Los días de Operación van de 0 a 365' }, 400);
    }
    if (k === 'tc') { v = Number(v); if (!(v > 0.5 && v < 20)) return json({ error: 'Tipo de cambio inválido' }, 400); }
    if (['cuentas', 'pasarelas', 'equipo', 'guias', 'choferes', 'etiquetas'].includes(k) && !Array.isArray(v)) return json({ error: `${k} tiene que ser una lista` }, 400);
    st.push(env.DB.prepare(`INSERT INTO op_config (clave, valor, actualizado_en) VALUES (?, ?, datetime('now'))
      ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor, actualizado_en = excluded.actualizado_en`).bind(k, JSON.stringify(v)));
  }
  if (st.length) await env.DB.batch(st);
  return json(await config(env));
}

// ---------- lectura de una venta completa ----------
async function todoDe(env, id) {
  const [s, p, c, g, a, w, e, gs, hijos] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM venta_servicios WHERE venta_id = ? ORDER BY COALESCE(fecha, \'9999\'), COALESCE(hora, \'99\'), orden, id').bind(id),
    env.DB.prepare('SELECT * FROM venta_pagos WHERE venta_id = ? ORDER BY COALESCE(fecha_pago, substr(creado_en,1,10)), id').bind(id),
    env.DB.prepare('SELECT * FROM venta_cuotas WHERE venta_id = ? ORDER BY n').bind(id),
    env.DB.prepare('SELECT * FROM venta_cargos WHERE venta_id = ? ORDER BY fecha, id').bind(id),
    env.DB.prepare('SELECT id, viajero_orden, categoria, tipo, nombre, mime, tamano, vence, subido_por, creado_en FROM op_archivos WHERE venta_id = ? ORDER BY id').bind(id),
    env.DB.prepare('SELECT * FROM venta_viajeros WHERE venta_id = ? ORDER BY orden').bind(id),
    env.DB.prepare('SELECT * FROM venta_eventos WHERE venta_id = ? ORDER BY id DESC LIMIT 80').bind(id),
    env.DB.prepare('SELECT * FROM op_gastos WHERE venta_id = ? ORDER BY fecha').bind(id),
    env.DB.prepare('SELECT id, producto_nombre, total_centavos, estado FROM ventas WHERE venta_padre_id = ? ORDER BY creado_en').bind(id),
  ]);
  // Facturas repartidas entre varios servicios (de esta y otras ventas): entra solo la parte de esta venta.
  const { results: rep } = await env.DB.prepare(`SELECT * FROM op_gastos WHERE reparto_json LIKE ? AND COALESCE(venta_id, '') <> ?`).bind(`%${id}%`, id).all();
  const partes = (gx) => { let r = []; try { r = JSON.parse(gx.reparto_json || '[]'); } catch {} return r.filter((x) => x.venta_id === id).map((x) => ({ ...gx, servicio_id: x.servicio_id || null, total_usd_cent: x.usd_cent || 0, parte_de_reparto: 1 })); };
  const propias = gs.results.flatMap((gx) => { const m = partes(gx); return m.length ? m : [gx]; });
  return {
    servicios: s.results, pagos: p.results, cuotas: c.results, cargos: g.results, archivos: a.results,
    viajeros: w.results, eventos: e.results, gastos: propias.concat(rep.flatMap(partes)), complementarias: hijos.results,
  };
}

// Plata de la venta: total con cargos, cobrado neto, saldo y lo que ya debería haber entrado.
export function plata(v, t, hoy = hoyLima()) {
  const cargos = (t.cargos || []).reduce((a, x) => a + x.monto_centavos, 0);
  const total = (v.total_centavos || 0) + cargos;
  const pagado = (t.pagos || []).filter((p) => p.estado === 'aprobado')
    .reduce((a, p) => a + (p.tipo === 'reembolso' ? -p.monto_centavos : p.monto_centavos), 0);
  // Lo que tenía que estar pagado a hoy según la modalidad.
  let esperado = 0; let proxima = null;
  if (v.modalidad === 'cuotas' && (t.cuotas || []).length) {
    for (const c of t.cuotas) { if (c.fecha <= hoy) esperado += c.monto_centavos; else if (!proxima) proxima = { fecha: c.fecha, monto: c.monto_centavos }; }
  } else if (v.modalidad === 'total') {
    esperado = total; proxima = null;
  } else {
    const sena = v.sena_centavos || Math.round(total * (v.sena_pct || 0) / 100);
    esperado = sena;
    const lim = v.saldo_limite || (v.fecha_inicio ? sumarDias(v.fecha_inicio, -20) : null);
    if (lim && lim <= hoy) esperado = total; else if (lim) proxima = { fecha: lim, monto: total - Math.max(pagado, sena) };
  }
  const vencido = v.estado === 'cancelada' ? 0 : Math.max(0, Math.min(esperado, total) - pagado);
  const costo = (t.servicios || []).filter((s) => s.estado !== 'cancelado' && !s.del_pasajero).reduce((a, s) => a + (s.costo_cent || 0), 0);
  const costoReal = (t.gastos || []).filter((g) => g.clasificacion === 'costo_venta' || g.clasificacion === 'comisiones').reduce((a, g) => a + (g.total_usd_cent || 0), 0);
  return {
    total, cargos, pagado, saldo: total - pagado, vencido, proxima,
    costo_cotizado: costo, ganancia_cotizada: total - costo,
    costo_real: costoReal, ganancia_real: costoReal ? total - costoReal - (v.estado === 'cancelada' ? 0 : 0) : null,
  };
}

// "Qué sigue": lo siguiente que toca, en el orden de Hub (cobrar → corregir → reservas → documentos → reseña).
export function queSigue(v, t, p, hoy = hoyLima()) {
  if (v.estado === 'cancelada') return { principal: { tipo: 'cancelada', texto: 'Cancelada' }, faltan: [] };
  const faltan = [];
  const dias = v.fecha_inicio ? diasEntre(hoy, v.fecha_inicio) : null;
  if (p.saldo > 0) faltan.push({ tipo: 'cobrar', texto: `Cobrar ${formatoMonto(p.saldo, v.moneda)}`, urgente: p.vencido > 0 || (dias !== null && dias <= 30), vencido: p.vencido });
  const sinConf = (t.servicios || []).filter((s) => !s.del_pasajero && (s.estado === 'pendiente' || s.estado === 'reservado')).length;
  if (sinConf) faltan.push({ tipo: 'reservas', texto: `Confirmar ${sinConf} reserva${sinConf === 1 ? '' : 's'}`, urgente: dias !== null && dias <= 7 });
  const total = (v.adultos || 0) + (v.menores || 0);
  const completos = (t.viajeros || []).filter((w) => w.nombre_completo && w.doc_numero && w.fecha_nacimiento && w.nacionalidad).length;
  if (completos < total) faltan.push({ tipo: 'viajeros', texto: `Faltan datos de ${total - completos} viajero${total - completos === 1 ? '' : 's'}`, urgente: dias !== null && dias <= 15 });
  if (v.cliente_corregir && !v.cliente_confirmo_en) faltan.push({ tipo: 'confirmacion', texto: 'El cliente pidió corregir algo', urgente: true });
  else if (!v.cliente_confirmo_en && v.link_etapa === 'confirmacion') faltan.push({ tipo: 'confirmacion', texto: 'El cliente no confirmó sus datos', urgente: false });
  if (dias !== null && dias <= 10 && dias >= 0 && !v.travel_enviado_en) faltan.push({ tipo: 'documentos', texto: 'Enviar el Travel Book', urgente: true });
  const fin = v.fecha_fin || v.fecha_inicio;
  if (fin && fin < hoy && !v.resena_en && !v.resena_pedida_en) faltan.push({ tipo: 'resena', texto: 'Pedir la reseña', urgente: false });
  const orden = ['cobrar', 'reservas', 'viajeros', 'confirmacion', 'documentos', 'resena'];
  faltan.sort((a, b) => orden.indexOf(a.tipo) - orden.indexOf(b.tipo));
  return { principal: faltan[0] || { tipo: 'ok', texto: 'Todo al día' }, faltan };
}

// Lo que el rol operativo no puede ver: montos, ganancias, pagos y gastos.
export function sinMontos(f) {
  const v = { ...f.venta };
  ['total_centavos', 'sena_centavos', 'pagado_centavos', 'saldo_centavos', 'sena_pct', 'notas_internas', 'factura_json', 'retenido_centavos', 'comision_pct', 'comprobante_json', 'eleccion_json', 'intermediario', 'recargo_tarjeta_pct'].forEach((k) => delete v[k]);
  return {
    ...f, venta: v, plata: null, pagos: [], cuotas: [], cargos: [], gastos: [], saldo_cliente: 0,
    servicios: (f.servicios || []).map(({ costo_cent, venta_cent, pagar_antes, ...s }) => s),
    archivos: (f.archivos || []).filter((a) => a.categoria === 'viaje' || a.categoria === 'identidad'),
    que_sigue: { ...f.que_sigue, faltan: (f.que_sigue.faltan || []).filter((x) => x.tipo !== 'cobrar' && x.tipo !== 'liquidar'), principal: f.que_sigue.principal.tipo === 'cobrar' ? (f.que_sigue.faltan.find((x) => x.tipo !== 'cobrar' && x.tipo !== 'liquidar') || { tipo: 'ok', texto: 'Todo al día' }) : f.que_sigue.principal },
    eventos: (f.eventos || []).filter((e) => e.tipo !== 'pago'),
  };
}

// Álvaro (cotizador) ve lo que se cobra, nunca lo que cuesta ni lo que se gana.
const DE_COSTO = ['costo_cent', 'costo_cotizado', 'costo_real', 'ganancia_cotizada', 'ganancia_real', 'pagar_antes'];
const LISTAS_DE_COSTO = ['gastos', 'proveedores_pagar', 'servicios_pagar'];
export function sinCostos(x) {
  if (Array.isArray(x)) return x.map(sinCostos);
  if (!x || typeof x !== 'object') return x;
  return Object.fromEntries(Object.entries(x).filter(([k]) => !DE_COSTO.includes(k)).map(([k, v]) => [k, LISTAS_DE_COSTO.includes(k) ? [] : sinCostos(v)]));
}

export function linkDe(env, v) {
  const base = (env.PROPUESTAS_URL || 'https://luna-llena-propuestas.vercel.app').replace(/\/$/, '');
  if (v.propuesta_slug) return `${base}/${v.propuesta_slug}/`;
  if (v.link_token) return `${env.CRM_PUBLICO_URL || 'https://crm-plantilla.pages.dev'}/viaje/${v.link_token}`;
  return null;
}

export async function ficha(env, id, hoy = hoyLima()) {
  const v = await cargar(env, id);
  if (!v) return null;
  if (!v.numero) v.numero = await asegurarNumero(env, v);
  const t = await todoDe(env, id);
  t.viajeros = await descifrarViajeros(env, t.viajeros);
  const p = plata(v, t, hoy);
  const { token_viajeros, ...venta } = v;
  let padre = null;
  if (v.venta_padre_id) padre = await env.DB.prepare('SELECT id, producto_nombre FROM ventas WHERE id = ?').bind(v.venta_padre_id).first();
  const saldo_cliente = v.lead_id ? (await saldoDe(env, v.lead_id)).saldo : 0;
  return { venta, ...t, plata: p, que_sigue: queSigue(v, t, p, hoy), link: linkDe(env, v), padre, saldo_cliente };
}

// ---------- lista de ventas con "Qué sigue" ----------
export async function listaVentas(env, { filtro = '', q = '' } = {}) {
  const hoy = hoyLima();
  const binds = [];
  let where = '1=1';
  const nro = /^#(\d+)$/.exec(q.trim());   // "#2" busca la venta número 2 (y sus agregados)
  if (nro) { where += ' AND (v.nro = ? OR v.venta_padre_id IN (SELECT id FROM ventas WHERE nro = ?))'; binds.push(Number(nro[1]), Number(nro[1])); }
  else if (q) { where += ' AND (v.nombre LIKE ? OR v.producto_nombre LIKE ? OR v.whatsapp LIKE ? OR v.id LIKE ?)'; const k = `%${q}%`; binds.push(k, k, k, k); }
  if (filtro === 'proximas') { where += ' AND v.estado <> \'cancelada\' AND COALESCE(v.fecha_fin, v.fecha_inicio) >= ?'; binds.push(hoy); }
  if (filtro === 'pasadas') { where += ' AND COALESCE(v.fecha_fin, v.fecha_inicio) < ?'; binds.push(hoy); }
  if (filtro === 'canceladas') where += ' AND v.estado = \'cancelada\'';
  else if (filtro !== 'todas' && filtro !== 'pasadas') where += ' AND v.estado <> \'cancelada\'';
  const [vs, ss, ps, cs, gs, ws] = await env.DB.batch([
    env.DB.prepare(`SELECT v.*, ${SQL_NRO}, l.nombre AS lead_nombre FROM ventas v LEFT JOIN leads l ON l.id = v.lead_id WHERE ${where} ORDER BY v.fecha_inicio`).bind(...binds),
    env.DB.prepare('SELECT venta_id, estado, del_pasajero, costo_cent FROM venta_servicios'),
    env.DB.prepare('SELECT venta_id, tipo, monto_centavos, estado FROM venta_pagos'),
    env.DB.prepare('SELECT venta_id, fecha, monto_centavos FROM venta_cuotas ORDER BY n'),
    env.DB.prepare('SELECT venta_id, monto_centavos FROM venta_cargos'),
    env.DB.prepare('SELECT venta_id, nombre_completo, doc_numero, fecha_nacimiento, nacionalidad FROM venta_viajeros'),
  ]);
  const por = (rows) => { const m = {}; rows.forEach((r) => { (m[r.venta_id] = m[r.venta_id] || []).push(r); }); return m; };
  const S = por(ss.results), P = por(ps.results), C = por(cs.results), G = por(gs.results), W = por(ws.results);
  return vs.results.map((v) => {
    const t = { servicios: S[v.id] || [], pagos: P[v.id] || [], cuotas: C[v.id] || [], cargos: G[v.id] || [], viajeros: W[v.id] || [] };
    const p = plata(v, t, hoy);
    const { token_viajeros, link_token, ...resto } = v;
    return { ...resto, plata: p, que_sigue: queSigue(v, t, p, hoy), servicios_n: t.servicios.length,
      servicios_conf: t.servicios.filter((s) => s.estado === 'confirmado').length };
  });
}

// ---------- venta desde una cotización aprobada ----------
export async function ventaDesdeCotizacion(env, b, por) {
  const cid = Number(b.cotizacion_id);
  const cot = await env.DB.prepare('SELECT * FROM ct_cotizaciones WHERE id = ?').bind(cid).first();
  if (!cot) return json({ error: 'No existe esa cotización' }, 404);
  if (cot.estado !== 'aprobada' && !b.forzar) return json({ error: 'La cotización no está aprobada. Apruébala (o confírmala igual con "forzar").', no_aprobada: true }, 409);
  const ped = await env.DB.prepare('SELECT * FROM ct_pedidos WHERE id = ?').bind(cot.pedido_id).first();
  if (!ped) return json({ error: 'La cotización no tiene pedido' }, 404);
  const ya = await env.DB.prepare('SELECT id FROM ventas WHERE ct_cotizacion_id = ? AND estado <> \'cancelada\'').bind(cid).first();
  if (ya) return json({ error: 'Esa cotización ya es una venta', venta_id: ya.id }, 409);
  const fechaInicio = esFecha(b.fecha_inicio) ? b.fecha_inicio : ped.fecha_inicio;
  if (!esFecha(fechaInicio)) return json({ error: 'Falta la fecha de salida del viaje' }, 400);
  const { results: lineas } = await env.DB.prepare('SELECT * FROM ct_lineas WHERE cotizacion_id = ? ORDER BY COALESCE(dia, 999), orden, id').bind(cid).all();
  const lead = ped.lead_id ? await env.DB.prepare('SELECT * FROM leads WHERE id = ?').bind(ped.lead_id).first() : null;
  const prop = await env.DB.prepare('SELECT slug, estado, extras_json, eleccion_json FROM ct_propuestas WHERE cotizacion_id = ? OR pedido_id = ? ORDER BY (cotizacion_id = ?) DESC, id DESC LIMIT 1').bind(cid, ped.id, cid).first();
  let eleccion = null, extrasProp = null;
  try { eleccion = prop && prop.eleccion_json ? JSON.parse(prop.eleccion_json) : null; extrasProp = prop && prop.extras_json ? JSON.parse(prop.extras_json) : null; } catch {}
  const cfg = await config(env);
  const fechaIni0 = esFecha(b.fecha_inicio) ? b.fecha_inicio : ped.fecha_inicio;
  const conEleccion = b.usar_eleccion !== false && eleccion ? serviciosDeEleccion(extrasProp, eleccion, Number(ped.pasajeros) || 1, fechaIni0) : { extra: 0, servicios: [] };
  const totalCot = cot.total_venta_cent + conEleccion.extra;
  // Precio cambiado a mano al crear la venta: manda sobre el de la cotización (que no se toca).
  const aMano = b.total_centavos !== undefined && b.total_centavos !== null && b.total_centavos !== '';
  const total = aMano ? entero(b.total_centavos) : totalCot;
  if (aMano && !(total > 0)) return json({ error: 'El precio tiene que ser mayor a 0' }, 400);
  const recargoPct = recargoMarcado(b.con_tarjeta, cfg.recargo_tarjeta_pct);
  if (!(total > 0)) return json({ error: 'La cotización tiene total 0' }, 400);
  const pct = b.sena_pct === undefined || b.sena_pct === '' ? cfg.sena_pct : Number(b.sena_pct);
  if (!(pct >= 0 && pct <= 100)) return json({ error: 'El % de seña va de 0 a 100' }, 400);
  const modalidad = ['total', 'sena_saldo', 'cuotas'].includes(b.modalidad) ? b.modalidad : 'sena_saldo';
  let destinos = []; try { destinos = JSON.parse(ped.destinos || '[]').map((d) => d.ciudad).filter(Boolean); } catch {}
  const fin = esFecha(b.fecha_fin) ? b.fecha_fin : (ped.fecha_fin || (ped.dias ? sumarDias(fechaInicio, ped.dias - 1) : null));
  const id = crypto.randomUUID();
  const ahora = new Date().toISOString();
  const pax = Number(ped.pasajeros) || 1;
  const menores = Math.max(0, Math.min(pax - 1, entero(b.menores) || 0));
  const producto = txt(b.producto_nombre, 160) || (destinos.length ? `Viaje a ${destinos.join(', ')}` : `Viaje de ${ped.nombre}`);
  const venta = {
    id, lead_id: ped.lead_id || null, origen: 'manual',
    producto_slug: slug(producto) || 'viaje', producto_nombre: producto, producto_categoria: 'a-medida', opcion: cot.variante ? `Opción ${cot.variante}` : null,
    fecha_inicio: fechaInicio, fecha_fin: fin, adultos: pax - menores, menores, moneda: 'USD',
    total_centavos: total, sena_pct: pct, sena_centavos: Math.round(total * pct / 100), estado: 'pendiente_pago',
    nombre: (lead && lead.nombre) || ped.nombre, email: (lead && lead.email) || '', whatsapp: (lead && lead.whatsapp) || null, pais: ped.pais || (lead && lead.pais) || null,
    notas_cliente: null, notas_internas: txt(b.notas_internas), token_viajeros: tokenNuevo(), token_vence: venceDe(fechaInicio),
    ct_pedido_id: ped.id, ct_cotizacion_id: cid, propuesta_slug: prop && prop.estado === 'publicada' ? prop.slug : null,
    modalidad, saldo_limite: esFecha(b.saldo_limite) ? b.saldo_limite : sumarDias(fechaInicio, -20),
    link_token: tokenNuevo().slice(0, 24), link_etapa: 'propuesta', creado_en: ahora, actualizado_en: ahora,
    numero: await siguienteNumero(env), asesor: txt(b.asesor, 60) || por, eleccion_json: conEleccion.servicios.length ? JSON.stringify(eleccion) : null,
    intermediario: txt(b.intermediario, 80), comision_pct: Number(b.comision_pct) > 0 ? Number(b.comision_pct) : null,
    recargo_tarjeta_pct: recargoPct,
  };
  const inicial = pagoInicial(env, venta, b, `panel:${por}`, ahora);
  if (inicial.error) return json({ error: inicial.error }, 400);
  const cols = Object.keys(venta);
  const st = [
    env.DB.prepare(`INSERT INTO ventas (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).bind(...cols.map((c) => venta[c])),
    evento(env, id, 'creada', `Venta desde la cotización #${cid}${cot.variante ? ' (opción ' + cot.variante + ')' : ''} · ${formatoMonto(total)}${total !== totalCot ? ` (precio cambiado: la cotización daba ${formatoMonto(totalCot)})` : ''}${recargoPct ? ` · el total ya incluye el ${recargoPct}% por tarjeta` : ''}`, `panel:${por}`, ahora),
    env.DB.prepare(`UPDATE ct_pedidos SET estado = 'cerrada', estado_desde = datetime('now'), actualizado_en = datetime('now') WHERE id = ?`).bind(ped.id),
    ...(await leadGanado(env, venta, ahora)),
  ];
  lineas.forEach((l, i) => {
    const fechaL = l.fecha || (l.dia ? sumarDias(fechaInicio, l.dia - 1) : null);
    const finL = l.tipo === 'hotel' && fechaL ? sumarDias(fechaL, l.cantidad || 1) : null;
    const tipo = TIPOS_SERVICIO.includes(l.tipo) ? l.tipo : 'otro';
    const detalle = l.tipo === 'hotel' ? [l.habitacion, l.unidades > 1 ? `${l.unidades} hab.` : '', `${l.cantidad} noche${l.cantidad === 1 ? '' : 's'}`].filter(Boolean).join(' · ') : null;
    st.push(env.DB.prepare(`INSERT INTO venta_servicios (venta_id, orden, dia, fecha, hora, fecha_fin, tipo, descripcion, detalle, pasajeros, modalidad,
      costo_cent, venta_cent, ct_linea_id, nota, creado_en, actualizado_en, aerolinea, numero_vuelo, hora_llegada, circuito_mp, vuelo_estimado) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(id, i, l.dia || null, fechaL, l.hora_salida || (l.horario || '').match(/\d{1,2}:\d{2}/)?.[0]?.padStart(5, '0') || null, finL, tipo, l.descripcion, detalle, l.pasajeros || pax,
        l.modalidad || null, l.neto_cent || 0, l.venta_cent || 0, l.id, l.es_ilustrativa ? 'Era ilustrativa en la cotización: confirmar proveedor y precio' : null, ahora, ahora,
        l.aerolinea || null, l.numero_vuelo || null, l.hora_llegada || null, l.circuito_mp || null, l.vuelo_estimado ? 1 : null));
  });
  // Lo que el cliente eligió en la propuesta (hotel y opcionales) entra como servicios aparte.
  conEleccion.servicios.forEach((x, k) => {
    st.push(env.DB.prepare(`INSERT INTO venta_servicios (venta_id, orden, dia, fecha, tipo, descripcion, detalle, pasajeros, venta_cent, nota, creado_en, actualizado_en)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id, lineas.length + k, x.dia, x.fecha, TIPOS_SERVICIO.includes(x.tipo) ? x.tipo : 'otro', x.descripcion, x.detalle, x.pasajeros || pax, x.venta_cent, 'Elegido por el cliente: cargar proveedor y costo', ahora, ahora));
  });
  if (conEleccion.servicios.length) st.push(evento(env, id, 'nota', `Suma lo elegido en la propuesta: ${conEleccion.servicios.map((x) => x.descripcion).join(', ')} (${formatoMonto(conEleccion.extra)})${eleccion.nota ? ' · Nota del cliente: ' + eleccion.nota : ''}`, `panel:${por}`, ahora));
  // Modalidad cuotas: arma el cronograma automático (seña hoy + resto en N cuotas mensuales).
  if (modalidad === 'cuotas') {
    const n = Math.max(1, Math.min(24, entero(b.cuotas_n) || 3));
    st.push(...cuotasAuto(env, id, total, venta.sena_centavos, n, esFecha(b.primera_cuota) ? b.primera_cuota : sumarDias(hoyLima(), 30)));
  }
  st.push(...inicial.st);
  await env.DB.batch(st);
  return json(await ficha(env, id), 201);
}

function cuotasAuto(env, ventaId, total, sena, n, primera) {
  const st = [env.DB.prepare('DELETE FROM venta_cuotas WHERE venta_id = ?').bind(ventaId)];
  st.push(env.DB.prepare('INSERT INTO venta_cuotas (venta_id, n, fecha, monto_centavos) VALUES (?, 0, ?, ?)').bind(ventaId, hoyLima(), sena));
  const resto = total - sena; const base = Math.floor(resto / n);
  for (let i = 1; i <= n; i++) {
    const d = new Date(primera + 'T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + i - 1);
    st.push(env.DB.prepare('INSERT INTO venta_cuotas (venta_id, n, fecha, monto_centavos) VALUES (?, ?, ?, ?)')
      .bind(ventaId, i, d.toISOString().slice(0, 10), i === n ? resto - base * (n - 1) : base));
  }
  return st;
}

// ---------- editar datos de la venta ----------
export async function editarVenta(env, id, b, por) {
  const v = await cargar(env, id);
  if (!v) return json({ error: 'No existe esa venta' }, 404);
  const set = []; const vals = []; const notas = []; let correr = [];
  const pon = (col, val, nota) => { set.push(`${col} = ?`); vals.push(val); if (nota) notas.push(nota); };
  if ('modalidad' in b) { if (!['total', 'sena_saldo', 'cuotas'].includes(b.modalidad)) return json({ error: 'Modalidad inválida' }, 400); pon('modalidad', b.modalidad, `Modalidad: ${b.modalidad}`); }
  if ('sena_pct' in b) { const pct = Number(b.sena_pct); if (!(pct >= 0 && pct <= 100)) return json({ error: 'Seña de 0 a 100' }, 400); pon('sena_pct', pct); pon('sena_centavos', Math.round(v.total_centavos * pct / 100), `Seña ${pct}%`); }
  if ('total_centavos' in b) { const t = entero(b.total_centavos); if (!(t > 0)) return json({ error: 'Total inválido' }, 400); pon('total_centavos', t, `Total ${formatoMonto(v.total_centavos)} → ${formatoMonto(t)}`); pon('sena_centavos', Math.round(t * ('sena_pct' in b ? Number(b.sena_pct) : v.sena_pct) / 100)); }
  if ('con_tarjeta' in b) {
    const pct = recargoMarcado(b.con_tarjeta, (await config(env)).recargo_tarjeta_pct);
    // Si ya estaba marcada con recargo, conserva el % con el que se vendió.
    if (!(pct > 0 && v.recargo_tarjeta_pct > 0) && pct !== v.recargo_tarjeta_pct) pon('recargo_tarjeta_pct', pct, `El total incluye recargo por tarjeta: ${pct === null ? 'sin marcar' : pct ? pct + '%' : 'no'}`);
  }
  if ('saldo_limite' in b) { if (b.saldo_limite && !esFecha(b.saldo_limite)) return json({ error: 'Fecha límite inválida' }, 400); pon('saldo_limite', b.saldo_limite || null, `Saldo hasta ${b.saldo_limite || '—'}`); }
  if ('operativo' in b) pon('operativo', txt(b.operativo, 60), `Encargado operativo: ${b.operativo || '—'}`);
  if ('asesor' in b) pon('asesor', txt(b.asesor, 60), `Asesor: ${b.asesor || '—'}`);
  const listaTxt = (x) => JSON.stringify((Array.isArray(x) ? x : String(x || '').split(',')).map((y) => txt(y, 40)).filter(Boolean).slice(0, 12));
  if ('colaboradores' in b) pon('colaboradores', listaTxt(b.colaboradores));
  if ('etiquetas' in b) pon('etiquetas', listaTxt(b.etiquetas));
  if ('grupo_nombre' in b) pon('grupo_nombre', txt(b.grupo_nombre, 100));
  if ('grupo_encargado' in b) pon('grupo_encargado', txt(b.grupo_encargado, 100));
  if ('intermediario' in b) pon('intermediario', txt(b.intermediario, 80), b.intermediario ? `Intermediario: ${b.intermediario}` : null);
  if ('comision_pct' in b) { const c = b.comision_pct === '' || b.comision_pct === null ? null : Number(b.comision_pct); if (c !== null && !(c >= 0 && c <= 50)) return json({ error: 'Comisión de 0 a 50 %' }, 400); pon('comision_pct', c); }
  if ('comision_pagada' in b) pon('comision_pagada_en', b.comision_pagada ? new Date().toISOString() : null, b.comision_pagada ? 'Comisión del intermediario pagada' : null);
  if ('infantes' in b) { const n = entero(b.infantes); if (!(n >= 0)) return json({ error: 'Infantes inválido' }, 400); pon('infantes', n); }
  // Corregir el cliente de la venta: se une a otro lead y toma sus datos de contacto.
  if ('lead_id' in b && (Number(b.lead_id) || null) !== (v.lead_id || null)) {
    const l = b.lead_id ? await env.DB.prepare('SELECT id, nombre, whatsapp, email FROM leads WHERE id = ?').bind(Number(b.lead_id)).first() : null;
    if (b.lead_id && !l) return json({ error: 'No existe ese cliente' }, 400);
    pon('lead_id', l ? l.id : null, l ? `Cliente de la venta: #${v.lead_id || '—'} → #${l.id} ${l.nombre}` : 'Se desvinculó del cliente');
    if (l && b.copiar_contacto) { pon('nombre', l.nombre); if (l.whatsapp) pon('whatsapp', l.whatsapp); if (l.email) pon('email', l.email); }
  }
  if ('ocultar_montos' in b) pon('ocultar_montos', b.ocultar_montos ? 1 : 0);
  if ('notas_internas' in b) pon('notas_internas', txt(b.notas_internas, 4000));
  if ('producto_nombre' in b && txt(b.producto_nombre)) pon('producto_nombre', txt(b.producto_nombre, 160));
  if ('nombre' in b && txt(b.nombre)) pon('nombre', txt(b.nombre, 120), `Cliente: ${v.nombre} → ${b.nombre}`);
  if ('email' in b) pon('email', txt(b.email, 160) || '');
  if ('whatsapp' in b) pon('whatsapp', txt(b.whatsapp, 40));
  if ('adultos' in b || 'menores' in b) {
    const a = entero(b.adultos ?? v.adultos), m = entero(b.menores ?? v.menores);
    if (!(a >= 1 && m >= 0)) return json({ error: 'Pasajeros inválidos' }, 400);
    pon('adultos', a); pon('menores', m, `Pasajeros: ${a} adultos, ${m} menores`);
  }
  if ('factura' in b) pon('factura_json', b.factura ? JSON.stringify({ tipo: txt(b.factura.tipo, 20) || 'factura', serie: txt(b.factura.serie, 10), numero: txt(b.factura.numero, 20), fecha: esFecha(b.factura.fecha) ? b.factura.fecha : hoyLima(), ruc: txt(b.factura.ruc, 15), razon_social: txt(b.factura.razon_social, 160), por }) : null, b.factura ? `Factura anotada: ${b.factura.serie || ''}-${b.factura.numero || ''}` : 'Se quitó la factura anotada');
  if ('venta_padre_id' in b) {
    if (b.venta_padre_id) { const pd = await env.DB.prepare('SELECT id FROM ventas WHERE id = ?').bind(b.venta_padre_id).first(); if (!pd || pd.id === id) return json({ error: 'Venta principal inválida' }, 400); }
    pon('venta_padre_id', b.venta_padre_id || null, b.venta_padre_id ? 'Vinculada como complementaria' : 'Se quitó el vínculo');
  }
  // Reprogramar: cambian las fechas del viaje; queda el antes en el historial.
  if (esFecha(b.fecha_inicio) && (b.fecha_inicio !== v.fecha_inicio || (b.fecha_fin || null) !== (v.fecha_fin || null))) {
    let hist = []; try { hist = JSON.parse(v.reprogramada_json || '[]'); } catch {}
    hist.push({ antes_inicio: v.fecha_inicio, antes_fin: v.fecha_fin, ahora_inicio: b.fecha_inicio, ahora_fin: b.fecha_fin || null, fecha: hoyLima(), por });
    pon('fecha_inicio', b.fecha_inicio); pon('fecha_fin', esFecha(b.fecha_fin) ? b.fecha_fin : null);
    pon('reprogramada_json', JSON.stringify(hist), `Fechas: ${v.fecha_inicio} → ${b.fecha_inicio}`);
    if (b.fecha_inicio !== v.fecha_inicio) correr = correrViaje(env, id, diasEntre(v.fecha_inicio, b.fecha_inicio));
    // Los servicios con fecha se corren los mismos días.
    if (b.correr_servicios) {
      const delta = diasEntre(v.fecha_inicio, b.fecha_inicio);
      await env.DB.prepare(`UPDATE venta_servicios SET fecha = date(fecha, ? || ' days'), fecha_fin = CASE WHEN fecha_fin IS NULL THEN NULL ELSE date(fecha_fin, ? || ' days') END WHERE venta_id = ? AND fecha IS NOT NULL`)
        .bind(String(delta), String(delta), id).run();
    }
  }
  if (!set.length) return json(await ficha(env, id));
  const ahora = new Date().toISOString();
  pon('actualizado_en', ahora);
  const st = [env.DB.prepare(`UPDATE ventas SET ${set.join(', ')} WHERE id = ?`).bind(...vals, id), ...correr];
  if (notas.length) st.push(evento(env, id, 'nota', notas.join(' · '), `panel:${por}`, ahora));
  if (b.modalidad === 'cuotas' && (b.cuotas_n || b.primera_cuota)) {
    const total = entero(b.total_centavos) || v.total_centavos; const pct = 'sena_pct' in b ? Number(b.sena_pct) : v.sena_pct;
    st.push(...cuotasAuto(env, id, total, Math.round(total * pct / 100), Math.max(1, Math.min(24, entero(b.cuotas_n) || 3)), esFecha(b.primera_cuota) ? b.primera_cuota : sumarDias(hoyLima(), 30)));
  }
  await env.DB.batch(st);
  return json(await ficha(env, id));
}

export async function guardarCuotas(env, id, b, por) {
  const v = await cargar(env, id);
  if (!v) return json({ error: 'No existe esa venta' }, 404);
  if (b.auto) {
    await env.DB.batch(cuotasAuto(env, id, v.total_centavos, v.sena_centavos, Math.max(1, Math.min(24, entero(b.auto.n) || 3)), esFecha(b.auto.primera) ? b.auto.primera : sumarDias(hoyLima(), 30)));
  } else {
    const cs = Array.isArray(b.cuotas) ? b.cuotas : [];
    if (cs.some((c) => !esFecha(c.fecha) || !(entero(c.monto_centavos) > 0))) return json({ error: 'Cada cuota necesita fecha y monto' }, 400);
    const st = [env.DB.prepare('DELETE FROM venta_cuotas WHERE venta_id = ?').bind(id)];
    cs.forEach((c, i) => st.push(env.DB.prepare('INSERT INTO venta_cuotas (venta_id, n, fecha, monto_centavos) VALUES (?, ?, ?, ?)').bind(id, i, c.fecha, entero(c.monto_centavos))));
    await env.DB.batch(st);
  }
  await env.DB.batch([
    env.DB.prepare('UPDATE ventas SET modalidad = \'cuotas\', actualizado_en = ? WHERE id = ?').bind(new Date().toISOString(), id),
    evento(env, id, 'nota', 'Cronograma de cuotas actualizado', `panel:${por}`, new Date().toISOString()),
  ]);
  return json(await ficha(env, id));
}

// ---------- servicios ----------
const CAMPOS_SERVICIO = ['orden', 'dia', 'fecha', 'hora', 'fecha_fin', 'tipo', 'descripcion', 'detalle', 'pasajeros', 'proveedor_id', 'proveedor_nombre', 'estado', 'codigo', 'punto_recojo', 'guia', 'chofer', 'modalidad', 'costo_cent', 'venta_cent', 'pagar_antes', 'del_pasajero', 'nota'];
const CAMPOS_OPERATIVO = ['estado', 'codigo', 'hora', 'punto_recojo', 'guia', 'chofer', 'nota', 'detalle'];
function limpiarServicio(b, soloOperativo = false) {
  const o = {};
  for (const k of (soloOperativo ? CAMPOS_OPERATIVO : CAMPOS_SERVICIO)) {
    if (!(k in b)) continue;
    let v = b[k];
    if (['fecha', 'fecha_fin', 'pagar_antes'].includes(k)) v = esFecha(v) ? v : null;
    else if (k === 'hora') v = /^\d{1,2}:\d{2}$/.test(v || '') ? v.padStart(5, '0') : null;
    else if (['orden', 'dia', 'pasajeros', 'proveedor_id', 'costo_cent', 'venta_cent'].includes(k)) v = v === '' || v === null ? null : entero(v);
    else if (k === 'del_pasajero') v = v ? 1 : 0;
    else if (k === 'estado') { if (!ESTADOS_SERVICIO.includes(v)) throw new Error('Estado inválido'); }
    else if (k === 'tipo') { if (!TIPOS_SERVICIO.includes(v)) v = 'otro'; }
    else v = txt(v, k === 'nota' || k === 'detalle' ? 1000 : 200);
    o[k] = v;
  }
  return o;
}
export async function agregarServicio(env, ventaId, b, por) {
  const v = await env.DB.prepare('SELECT id FROM ventas WHERE id = ?').bind(ventaId).first();
  if (!v) return json({ error: 'No existe esa venta' }, 404);
  let o; try { o = limpiarServicio(b); } catch (e) { return json({ error: e.message }, 400); }
  if (!o.descripcion) return json({ error: 'Falta qué es el servicio' }, 400);
  if (o.proveedor_id && !o.proveedor_nombre) { const pr = await env.DB.prepare('SELECT nombre FROM op_proveedores WHERE id = ?').bind(o.proveedor_id).first(); if (pr) o.proveedor_nombre = pr.nombre; }
  const ahora = new Date().toISOString();
  o.creado_en = ahora; o.actualizado_en = ahora; o.venta_id = ventaId;
  const cols = Object.keys(o);
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO venta_servicios (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).bind(...cols.map((c) => o[c])),
    evento(env, ventaId, 'nota', `Servicio agregado: ${o.descripcion}`, `panel:${por}`, ahora),
  ]);
  return json(await ficha(env, ventaId), 201);
}
export async function editarServicio(env, sid, b, por, rol) {
  const s = await env.DB.prepare('SELECT * FROM venta_servicios WHERE id = ?').bind(sid).first();
  if (!s) return json({ error: 'No existe ese servicio' }, 404);
  let o; try { o = limpiarServicio(b, rol === 'operativo'); } catch (e) { return json({ error: e.message }, 400); }
  if (o.proveedor_id && !('proveedor_nombre' in b)) { const pr = await env.DB.prepare('SELECT nombre FROM op_proveedores WHERE id = ?').bind(o.proveedor_id).first(); if (pr) o.proveedor_nombre = pr.nombre; }
  const cols = Object.keys(o);
  if (!cols.length) return json(await ficha(env, s.venta_id));
  const ahora = new Date().toISOString();
  const st = [env.DB.prepare(`UPDATE venta_servicios SET ${cols.map((c) => `${c} = ?`).join(', ')}, actualizado_en = ? WHERE id = ?`).bind(...cols.map((c) => o[c]), ahora, sid)];
  if (o.estado && o.estado !== s.estado) st.push(evento(env, s.venta_id, 'nota', `${s.descripcion}: ${s.estado} → ${o.estado}${o.codigo ? ' (' + o.codigo + ')' : ''}`, `panel:${por}`, ahora));
  await env.DB.batch(st);
  return json(await ficha(env, s.venta_id));
}
export async function borrarServicio(env, sid, por) {
  const s = await env.DB.prepare('SELECT * FROM venta_servicios WHERE id = ?').bind(sid).first();
  if (!s) return json({ error: 'No existe ese servicio' }, 404);
  const ahora = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM venta_servicios WHERE id = ?').bind(sid),
    evento(env, s.venta_id, 'nota', `Servicio quitado: ${s.descripcion}`, `panel:${por}`, ahora),
  ]);
  return json(await ficha(env, s.venta_id));
}

// ---------- archivos ----------
async function sha256(b64) {
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const h = await crypto.subtle.digest('SHA-256', bin);
  return { hash: [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, '0')).join(''), tamano: bin.length };
}
export async function guardarArchivo(env, a, extra, por) {
  const b64 = String(a.b64 || '').replace(/^data:[^,]+,/, '');
  if (!b64) throw new Error('Falta el archivo');
  const { hash, tamano } = await sha256(b64);
  if (tamano > MAX_ARCHIVO) throw new Error('El archivo pesa más de 1,4 MB: achícalo (una foto de celular sirve)');
  const mime = txt(a.mime, 80) || 'application/octet-stream';
  if (!/^(image\/(jpeg|png|webp|gif)|application\/pdf)$/.test(mime)) throw new Error('Solo fotos (JPG, PNG, WEBP) o PDF');
  const r = await env.DB.prepare(`INSERT INTO op_archivos (venta_id, viajero_orden, gasto_id, categoria, tipo, nombre, mime, tamano, hash, vence, datos_b64, subido_por, creado_en)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(extra.venta_id || null, extra.viajero_orden ?? null, extra.gasto_id || null,
    CATEGORIAS_ARCHIVO.includes(extra.categoria) ? extra.categoria : 'otros', txt(extra.tipo, 60), txt(a.nombre, 120) || 'archivo', mime, tamano, hash,
    esFecha(extra.vence) ? extra.vence : null, b64, por, new Date().toISOString()).run();
  return { id: r.meta.last_row_id, hash };
}
export async function subirArchivo(env, ventaId, b, por) {
  try {
    await guardarArchivo(env, b, { venta_id: ventaId, viajero_orden: b.viajero_orden === '' || b.viajero_orden == null ? null : entero(b.viajero_orden), categoria: b.categoria, tipo: b.tipo, vence: b.vence }, por);
  } catch (e) { return json({ error: e.message }, 400); }
  await evento(env, ventaId, 'nota', `Archivo subido: ${b.tipo || b.categoria || ''} ${b.nombre || ''}`.trim(), `panel:${por}`, new Date().toISOString()).run();
  return json(await ficha(env, ventaId), 201);
}
export async function bajarArchivo(env, aid, rol) {
  const a = await env.DB.prepare('SELECT * FROM op_archivos WHERE id = ?').bind(aid).first();
  if (!a) return new Response('No existe', { status: 404 });
  if (rol === 'operativo' && !['viaje', 'identidad'].includes(a.categoria)) return new Response('No autorizado', { status: 403 });
  return respuestaArchivo(a);
}
export function respuestaArchivo(a) {
  const bin = Uint8Array.from(atob(a.datos_b64), (c) => c.charCodeAt(0));
  return new Response(bin, { headers: { 'content-type': a.mime, 'content-disposition': `inline; filename="${encodeURIComponent(a.nombre)}"`, 'cache-control': 'private, no-store' } });
}

// ---------- cobros ----------
export async function registrarPago(env, ventaId, b, por) {
  const v = await cargar(env, ventaId);
  if (!v) return json({ error: 'No existe esa venta' }, 404);
  const tipo = ['sena', 'saldo', 'cuota', 'reembolso', 'ajuste'].includes(b.tipo) ? b.tipo : 'saldo';
  const tipoDb = tipo === 'cuota' ? 'saldo' : tipo;
  const monto = entero(b.monto_centavos);
  if (!(monto > 0)) return json({ error: 'El monto tiene que ser mayor a 0' }, 400);
  const pasarela = tipo === 'reembolso' ? null : b.comision_pasarela_cent ?? null;
  if (!pasarelaOk(pasarela, monto)) return json({ error: 'Lo que cobró la pasarela va de 0 al monto del pago' }, 400);
  const medio = txt(b.medio, 40);
  if (!medio) return json({ error: 'Elige el medio de pago' }, 400);
  const referencia = txt(b.referencia, 80);
  if (v.estado === 'cancelada' && tipo !== 'reembolso') return json({ error: 'La venta está cancelada: solo se registra un reembolso' }, 409);
  const fechaPago = esFecha(b.fecha_pago) ? b.fecha_pago : hoyLima();
  const usaSaldo = /saldo a favor/i.test(medio);
  if (usaSaldo) {
    if (tipo === 'reembolso') return json({ error: 'Un reembolso no sale del saldo a favor' }, 400);
    const sd = await saldoDe(env, v.lead_id);
    if (sd.saldo < monto) return json({ error: `El cliente tiene ${formatoMonto(sd.saldo)} a favor` }, 409);
  }
  // Voucher: se guarda y se busca si la misma foto ya se usó.
  let hash = null; let archivoId = null;
  if (b.voucher && b.voucher.b64) {
    const h = await sha256(String(b.voucher.b64).replace(/^data:[^,]+,/, ''));
    hash = h.hash;
  }
  if (!b.motivo_duplicado && !usaSaldo) {
    const dups = [];
    if (hash) {
      const d = await env.DB.prepare(`SELECT p.id, p.venta_id, p.monto_centavos, v.nombre FROM venta_pagos p JOIN ventas v ON v.id = p.venta_id WHERE p.voucher_hash = ? AND p.estado = 'aprobado' AND v.estado <> 'cancelada'`).bind(hash).first();
      if (d) dups.push({ por: 'voucher', ...d, misma: d.venta_id === ventaId });
    }
    if (referencia) {
      const d = await env.DB.prepare(`SELECT p.id, p.venta_id, p.monto_centavos, v.nombre FROM venta_pagos p JOIN ventas v ON v.id = p.venta_id WHERE p.referencia = ? AND p.estado = 'aprobado' AND v.estado <> 'cancelada'`).bind(referencia).first();
      if (d) dups.push({ por: 'operación', ...d, misma: d.venta_id === ventaId });
    }
    if (dups.length) return json({ error: 'Ese pago parece repetido', duplicados: dups }, 409);
  }
  if (b.voucher && b.voucher.b64) {
    try { archivoId = (await guardarArchivo(env, b.voucher, { venta_id: ventaId, categoria: 'pagos', tipo: 'voucher' }, por)).id; }
    catch (e) { return json({ error: e.message }, 400); }
  }
  const sig = await env.DB.prepare('SELECT COALESCE(MAX(recibo_num), 0) + 1 AS n FROM venta_pagos').first();
  const ahora = new Date().toISOString();
  const recargo = entero(b.recargo_centavos) || 0;
  // La referencia única vieja es (proveedor, referencia): con motivo de duplicado se le suma un sufijo.
  const refDb = referencia && b.motivo_duplicado ? `${referencia} #${Date.now().toString(36)}` : referencia;
  const st = [
    env.DB.prepare(`INSERT INTO venta_pagos (venta_id, tipo, monto_centavos, moneda, proveedor, referencia, estado, registrado_por, nota, creado_en,
      voucher_hash, voucher_archivo_id, cuenta, fecha_pago, recibo_num, motivo_duplicado, recargo_centavos, viajero_orden, comision_pasarela_cent)
      VALUES (?, ?, ?, ?, ?, ?, 'aprobado', 'panel', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(ventaId, tipoDb, monto, v.moneda, medio, refDb, txt(b.nota, 500), ahora, hash, archivoId, txt(b.cuenta, 120), fechaPago, tipo === 'reembolso' ? null : sig.n, txt(b.motivo_duplicado, 300), recargo, entero(b.viajero_orden) || null, pasarela),
    evento(env, ventaId, 'pago', `${tipo === 'reembolso' ? 'Reembolso' : 'Pago'} ${formatoMonto(monto, v.moneda)} por ${medio}${referencia ? ` (op. ${referencia})` : ''}${b.motivo_duplicado ? ' · parecía repetido: ' + b.motivo_duplicado : ''}`, `panel:${por}`, ahora),
    env.DB.prepare('UPDATE ventas SET actualizado_en = ? WHERE id = ?').bind(ahora, ventaId),
  ];
  if (usaSaldo) st.push(await moverSaldo(env, { lead_id: v.lead_id, nombre: v.nombre, venta_uso_id: ventaId, monto_cent: -monto, motivo: `Usado en ${v.producto_nombre}`, por }));
  const pagado = v.pagado_centavos + (tipo === 'reembolso' ? -monto : monto);
  if (tipo !== 'reembolso' && v.estado === 'pendiente_pago') {
    st.push(...sentenciasEstado(env, v, 'sena_pagada', `panel:${por}`, ahora, { auto: true }));
    st.push(...(await leadGanado(env, v, ahora)));
  }
  const cargos = (await env.DB.prepare('SELECT COALESCE(SUM(monto_centavos),0) AS c FROM venta_cargos WHERE venta_id = ?').bind(ventaId).first()).c;
  if (v.estado === 'confirmada' && pagado >= v.total_centavos + cargos) st.push(...sentenciasEstado(env, v, 'pagada', `panel:${por}`, ahora, { auto: true }));
  await env.DB.batch(st);
  return json(await ficha(env, ventaId), 201);
}
// Lo que se quedó la pasarela en ese cobro. null = todavía no se sabe; 0 = no cobró nada.
const pasarelaOk = (cent, monto) => cent === null || (Number.isInteger(cent) && cent >= 0 && cent <= monto);
export async function anotarPasarela(env, pid, cent) {
  const p = await env.DB.prepare('SELECT venta_id, tipo, monto_centavos FROM venta_pagos WHERE id = ?').bind(pid).first();
  if (!p) return json({ error: 'No existe ese pago' }, 404);
  if (p.tipo === 'reembolso' || cent === undefined || !pasarelaOk(cent, p.monto_centavos)) return json({ error: 'Lo que cobró la pasarela va de 0 al monto del pago' }, 400);
  await env.DB.prepare('UPDATE venta_pagos SET comision_pasarela_cent = ? WHERE id = ?').bind(cent, pid).run();
  return json(await ficha(env, p.venta_id));
}
export async function anularPago(env, pid, por) {
  const p = await env.DB.prepare('SELECT * FROM venta_pagos WHERE id = ?').bind(pid).first();
  if (!p) return json({ error: 'No existe ese pago' }, 404);
  const ahora = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare(`UPDATE venta_pagos SET estado = 'anulado', referencia = CASE WHEN referencia IS NULL THEN NULL ELSE referencia || ' (anulado ' || id || ')' END WHERE id = ?`).bind(pid),
    evento(env, p.venta_id, 'pago', `Pago anulado: ${formatoMonto(p.monto_centavos, p.moneda)} (recibo ${p.recibo_num || '—'})`, `panel:${por}`, ahora),
  ]);
  return json(await ficha(env, p.venta_id));
}
export async function pagoConforme(env, pid, por, valor = true) {
  const p = await env.DB.prepare('SELECT venta_id FROM venta_pagos WHERE id = ?').bind(pid).first();
  if (!p) return json({ error: 'No existe ese pago' }, 404);
  await env.DB.prepare('UPDATE venta_pagos SET conforme_por = ?, conforme_en = ? WHERE id = ?').bind(valor ? por : null, valor ? new Date().toISOString() : null, pid).run();
  return json({ ok: true });
}
export async function agregarCargo(env, ventaId, b, por) {
  const monto = entero(b.monto_centavos);
  if (!(monto > 0)) return json({ error: 'El monto del cargo tiene que ser mayor a 0' }, 400);
  const concepto = txt(b.concepto, 200);
  if (!concepto) return json({ error: 'Escribe el concepto: es lo que lee el cliente' }, 400);
  const ahora = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO venta_cargos (venta_id, fecha, concepto, monto_centavos, creado_por, creado_en) VALUES (?, ?, ?, ?, ?, ?)').bind(ventaId, esFecha(b.fecha) ? b.fecha : hoyLima(), concepto, monto, por, ahora),
    evento(env, ventaId, 'nota', `Cargo adicional: ${concepto} ${formatoMonto(monto)}`, `panel:${por}`, ahora),
  ]);
  return json(await ficha(env, ventaId), 201);
}
export async function borrarCargo(env, cid, por) {
  const c = await env.DB.prepare('SELECT * FROM venta_cargos WHERE id = ?').bind(cid).first();
  if (!c) return json({ error: 'No existe' }, 404);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM venta_cargos WHERE id = ?').bind(cid),
    evento(env, c.venta_id, 'nota', `Cargo quitado: ${c.concepto}`, `panel:${por}`, new Date().toISOString()),
  ]);
  return json(await ficha(env, c.venta_id));
}

// Cancelación: estado cancelada + lo retenido. El reembolso se registra como pago tipo reembolso.
export async function cancelarVenta(env, id, b, por) {
  const v = await cargar(env, id);
  if (!v) return json({ error: 'No existe esa venta' }, 404);
  if (v.estado === 'cancelada') return json({ error: 'Ya está cancelada' }, 409);
  const motivo = txt(b.motivo, 300);
  if (!motivo) return json({ error: 'Escribe el motivo' }, 400);
  const retenido = Math.min(Math.max(0, entero(b.retenido_centavos) || 0), Math.max(0, v.pagado_centavos));
  const aFavor = Math.min(Math.max(0, entero(b.a_saldo_centavos) || 0), Math.max(0, v.pagado_centavos - retenido));
  if (aFavor && !v.lead_id) return json({ error: 'Para dejar saldo a favor la venta tiene que estar unida a un cliente' }, 409);
  const ahora = new Date().toISOString();
  await env.DB.batch([
    ...(aFavor ? [await moverSaldo(env, { lead_id: v.lead_id, nombre: v.nombre, venta_origen_id: id, monto_cent: aFavor, motivo: `Cancelación de ${v.producto_nombre}`, por }),
      evento(env, id, 'nota', `Quedan ${formatoMonto(aFavor)} a favor del cliente para otro viaje`, `panel:${por}`, ahora)] : []),
    ...sentenciasEstado(env, v, 'cancelada', `panel:${por}`, ahora, { motivo }),
    env.DB.prepare('UPDATE ventas SET retenido_centavos = ? WHERE id = ?').bind(retenido, id),
    env.DB.prepare(`UPDATE venta_servicios SET estado = 'cancelado', actualizado_en = ? WHERE venta_id = ? AND estado <> 'cancelado'`).bind(ahora, id),
    evento(env, id, 'nota', `Cancelación: abonado ${formatoMonto(v.pagado_centavos)}, retenido ${formatoMonto(retenido)}, a devolver ${formatoMonto(Math.max(0, v.pagado_centavos - retenido))}`, `panel:${por}`, ahora),
  ]);
  return json(await ficha(env, id));
}

// Cambiar el estado comercial (confirmada / finalizada) sin pasar por el panel viejo.
export async function estadoVenta(env, id, hasta, por) {
  const v = await cargar(env, id);
  if (!v) return json({ error: 'No existe esa venta' }, 404);
  if (!['confirmada', 'pagada', 'finalizada'].includes(hasta)) return json({ error: 'Estado inválido' }, 400);
  if (v.estado === hasta) return json(await ficha(env, id));
  const ahora = new Date().toISOString();
  await env.DB.batch(sentenciasEstado(env, v, hasta, `panel:${por}`, ahora));
  return json(await ficha(env, id));
}

// ---------- link único del cliente ----------
export async function accionLink(env, id, accion, por) {
  const v = await cargar(env, id);
  if (!v) return json({ error: 'No existe esa venta' }, 404);
  const ahora = new Date().toISOString();
  const st = [];
  const sets = ['actualizado_en = ?']; const vals = [ahora];
  if (!v.link_token) { sets.push('link_token = ?'); vals.push(tokenNuevo().slice(0, 24)); }
  if (accion === 'confirmacion') {
    sets.push("link_etapa = 'confirmacion'");
    // Si el cliente ya había confirmado y se reenvía, nace una versión nueva que tiene que volver a confirmar.
    if (v.cliente_confirmo_en) { sets.push('link_version = link_version + 1', 'cliente_confirmo_en = NULL'); }
    st.push(evento(env, id, 'nota', `Link en Confirmación${v.cliente_confirmo_en ? ' (versión ' + ((v.link_version || 1) + 1) + ')' : ''}`, `panel:${por}`, ahora));
  } else if (accion === 'viaje') {
    const pend = await env.DB.prepare(`SELECT COUNT(*) AS n FROM venta_servicios WHERE venta_id = ? AND del_pasajero = 0 AND estado IN ('pendiente', 'reservado')`).bind(id).first();
    sets.push("link_etapa = 'viaje'", 'travel_activo_en = ?'); vals.push(ahora);
    st.push(evento(env, id, 'nota', `Travel Book activo${pend.n ? ` (con ${pend.n} reservas en proceso)` : ''}`, `panel:${por}`, ahora));
  } else if (accion === 'propuesta') {
    sets.push("link_etapa = 'propuesta'");
    st.push(evento(env, id, 'nota', 'El link vuelve a mostrar la propuesta', `panel:${por}`, ahora));
  } else if (accion === 'enviado') {
    sets.push('travel_enviado_en = ?'); vals.push(ahora);
    st.push(evento(env, id, 'nota', 'Travel Book enviado al cliente', `panel:${por}`, ahora));
  } else if (accion === 'resena_pedida') {
    sets.push('resena_pedida_en = ?'); vals.push(ahora);
  } else if (accion === 'liquidar') {
    sets.push('liquidada_en = ?'); vals.push(ahora);
    st.push(evento(env, id, 'nota', 'Venta liquidada', `panel:${por}`, ahora));
  } else if (accion === 'desliquidar') {
    sets.push('liquidada_en = NULL');
  } else return json({ error: 'Acción desconocida' }, 400);
  st.unshift(env.DB.prepare(`UPDATE ventas SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, id));
  await env.DB.batch(st);
  return json(await ficha(env, id));
}

// ---------- viajeros (cifrados como ya hace Ventas) ----------
export async function guardarViajeros(env, id, b, por) {
  const v = await cargar(env, id);
  if (!v) return json({ error: 'No existe esa venta' }, 404);
  const lista = Array.isArray(b.viajeros) ? b.viajeros : [];
  if (!hayClave(env) && lista.some((w) => w.doc_numero || w.fecha_nacimiento)) return json({ error: 'Falta la clave de cifrado de pasaportes en el CRM' }, 500);
  const ahora = new Date().toISOString();
  const st = [];
  for (const w of lista) {
    const orden = entero(w.orden);
    if (!(orden >= 1 && orden <= 60)) continue;
    const doc = txt(w.doc_numero, 40); const nac = esFecha(w.fecha_nacimiento) ? w.fecha_nacimiento : null;
    const tipoPax = ['adulto', 'nino', 'infante', 'liberado'].includes(w.tipo_pax) ? w.tipo_pax : (w.es_menor ? 'nino' : 'adulto');
    st.push(env.DB.prepare(`INSERT INTO venta_viajeros (venta_id, orden, nombre_completo, nacionalidad, doc_tipo, doc_numero, fecha_nacimiento, sexo, es_menor, tipo_pax, telefono, email, notas, creado_en, actualizado_en)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(venta_id, orden) DO UPDATE SET nombre_completo = excluded.nombre_completo, nacionalidad = excluded.nacionalidad, doc_tipo = excluded.doc_tipo,
        doc_numero = excluded.doc_numero, fecha_nacimiento = excluded.fecha_nacimiento, sexo = excluded.sexo, es_menor = excluded.es_menor, tipo_pax = excluded.tipo_pax,
        telefono = excluded.telefono, email = excluded.email, notas = excluded.notas, actualizado_en = excluded.actualizado_en`)
      .bind(id, orden, txt(w.nombre_completo, 120), txt(w.nacionalidad, 60), txt(w.doc_tipo, 20), doc ? await cifrar(env, doc) : null, nac ? await cifrar(env, nac) : null,
        ['F', 'M', 'X'].includes(w.sexo) ? w.sexo : null, tipoPax === 'nino' || tipoPax === 'infante' ? 1 : 0, tipoPax, txt(w.telefono, 40), txt(w.email, 160), txt(w.notas, 500), ahora, ahora));
    // Cumpleaños del titular en el lead (solo mes y día).
    if (orden === 1 && nac && v.lead_id) st.push(env.DB.prepare('UPDATE leads SET cumple = ? WHERE id = ?').bind(nac.slice(5), v.lead_id));
  }
  if (!st.length) return json({ error: 'No hay viajeros para guardar' }, 400);
  st.push(evento(env, id, 'viajeros', `Datos de ${lista.length} viajero${lista.length === 1 ? '' : 's'} actualizados`, `panel:${por}`, ahora));
  await env.DB.batch(st);
  return json(await ficha(env, id));
}

// ---------- complementaria ----------
export async function crearComplementaria(env, padreId, b, por) {
  const v = await cargar(env, padreId);
  if (!v) return json({ error: 'No existe esa venta' }, 404);
  if (v.estado === 'cancelada') return json({ error: 'Una venta cancelada no se complementa' }, 409);
  const total = entero(b.total_centavos);
  if (!(total > 0)) return json({ error: 'Pon el total de lo agregado' }, 400);
  const nombre = txt(b.producto_nombre, 160) || 'Servicios agregados';
  const n = (await env.DB.prepare('SELECT COUNT(*) AS n FROM ventas WHERE venta_padre_id = ?').bind(padreId).first()).n + 1;
  const id = crypto.randomUUID(); const ahora = new Date().toISOString();
  const nueva = {
    id, lead_id: v.lead_id, origen: 'manual', producto_slug: slug(nombre) || 'agregado', producto_nombre: `${nombre} (agregado ${n})`, producto_categoria: v.producto_categoria,
    opcion: null, fecha_inicio: v.fecha_inicio, fecha_fin: v.fecha_fin, adultos: v.adultos, menores: v.menores, moneda: v.moneda,
    total_centavos: total, sena_pct: 100, sena_centavos: total, estado: 'pendiente_pago', nombre: v.nombre, email: v.email || '', whatsapp: v.whatsapp, pais: v.pais,
    token_viajeros: tokenNuevo(), token_vence: v.token_vence, modalidad: 'total', venta_padre_id: padreId, link_etapa: 'viaje', creado_en: ahora, actualizado_en: ahora,
    numero: await siguienteNumero(env), asesor: v.asesor || null,
  };
  const cols = Object.keys(nueva);
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO ventas (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).bind(...cols.map((c) => nueva[c])),
    evento(env, id, 'creada', `Complementaria de ${v.producto_nombre}`, `panel:${por}`, ahora),
    evento(env, padreId, 'nota', `Se agregó una venta complementaria: ${nombre} ${formatoMonto(total)}`, `panel:${por}`, ahora),
    env.DB.prepare(`INSERT INTO venta_viajeros (venta_id, orden, nombre_completo, nacionalidad, doc_tipo, doc_numero, fecha_nacimiento, sexo, es_menor, creado_en, actualizado_en)
      SELECT ?, orden, nombre_completo, nacionalidad, doc_tipo, doc_numero, fecha_nacimiento, sexo, es_menor, ?, ? FROM venta_viajeros WHERE venta_id = ?`).bind(id, ahora, ahora, padreId),
  ]);
  return json(await ficha(env, id), 201);
}

// ---------- IA: leer pasaporte / factura ----------
export async function leerConIA(env, b, que) {
  const { claudeJson } = await import('./claude.js');
  const b64 = String(b.b64 || '').replace(/^data:[^,]+,/, '');
  const mime = String(b.mime || '');
  if (!b64) return json({ error: 'Falta el archivo' }, 400);
  const bloque = mime === 'application/pdf'
    ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: b64 } }
    : { type: 'image', source: { type: 'base64', media_type: /^image\/(jpeg|png|webp|gif)$/.test(mime) ? mime : 'image/jpeg', data: b64 } };
  const s = (props) => ({ type: 'object', additionalProperties: false, required: Object.keys(props), properties: props });
  const str = { anyOf: [{ type: 'string' }, { type: 'null' }] };
  const num = { anyOf: [{ type: 'number' }, { type: 'null' }] };
  const esquemas = {
    pasaporte: s({ nombre_completo: str, nacionalidad: str, doc_tipo: str, doc_numero: str, fecha_nacimiento: str, sexo: str, vence: str, legible: { type: 'boolean' } }),
    factura: s({ proveedor: str, ruc: str, doc_tipo: str, serie: str, numero: str, fecha: str, moneda: str, base: num, igv: num, total: num, vence: str, detalle: str, legible: { type: 'boolean' } }),
  };
  const sistema = {
    pasaporte: 'Lees documentos de identidad (pasaporte, DNI, cédula) de viajeros para una agencia de viajes. Devuelve SOLO lo que se lee en la imagen; si un dato no se ve, null. Nombre completo en el orden NOMBRES APELLIDOS. Fechas en YYYY-MM-DD. doc_tipo: pasaporte | dni | ce | otro. sexo: F | M | X. nacionalidad en español (Peruana, Argentina…). legible=false si no es un documento de identidad o no se lee.',
    factura: 'Lees comprobantes de proveedores (facturas, boletas, recibos) de una agencia de viajes en Perú. Devuelve SOLO lo que se lee; si no se ve, null. Fechas YYYY-MM-DD. moneda PEN o USD. doc_tipo: factura | boleta | recibo_honorarios | ticket. base = monto sin IGV, igv = IGV, total = importe total, en números con punto decimal. detalle: qué se compró en una línea. legible=false si no es un comprobante.',
  };
  try {
    const { datos } = await claudeJson(env, { system: sistema[que], user: [bloque, { type: 'text', text: 'Extrae los datos.' }], schema: esquemas[que], maxTokens: 1200 });
    return json(datos);
  } catch (e) { return json({ error: 'La IA no pudo leerlo: ' + e.message }, 502); }
}
