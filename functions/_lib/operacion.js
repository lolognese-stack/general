// Operación de Álvaro (#/operacion): cada venta es un viaje con su llegada, su día de Machu Picchu y sus reservas.
// Nada se copia: el viaje se arma en el momento con la venta, sus servicios y la cotización, y encima va lo escrito a mano
// (op_viajes) y el estado de cada reserva (op_reservas). Por eso una venta nueva aparece sola y un cambio de fecha se ve solo.
// Lo usan solo el dueño (admin) y Álvaro (cotizador). Acá nunca salen costos ni ganancias; el saldo se lee de listaVentas().
import { json } from './auth.js';
import { cargar, evento, tokenNuevo } from './ventas.js';
import { config, listaVentas, guardarArchivo, hoyLima, sumarDias, diasEntre, esFecha, txt } from './op.js';
import { estadiasPaquete } from './cotizar.js';
import { avisar } from './push.js';

const APP = '/panel-4c1f6a?app=1';
const RE_MACHU = /machu\s*picchu(?!\s*pueblo)|huayna|wayna|huchuy\s*picchu/i;   // igual que en el cotizador
const RE_AGUAS = /aguas\s*calientes|machu\s*picchu\s*pueblo/i;
const RE_SIN_TREN = /hidroel[eé]ctrica|by\s*car/i;
const HORA = /^([01]?\d|2[0-3]):[0-5]\d$/;
const RUTAS_MP = ['1-A', '1-B', '1-C', '1-D', '2-A', '2-B', '3-A', '3-B', '3-C', '3-D'];
const ESTADOS = ['falta', 'pedido', 'listo', 'no_va'];
const DE_SERVICIO = { pendiente: 'falta', reservado: 'pedido', confirmado: 'listo' };
const A_SERVICIO = { falta: 'pendiente', pedido: 'reservado', listo: 'confirmado' };
export const ESTADOS_IDEA = ['nueva', 'en_marcha', 'hecha', 'descartada'];

const esVuelo = (s) => s.tipo === 'vuelo' || (s.tipo !== 'hotel' && /^(avi[oó]n|vuelo)\b/i.test(s.descripcion));
const esTraslado = (s) => s.tipo === 'traslado' || (!['hotel', 'vuelo', 'tren'].includes(s.tipo) && /^(traslado|recojo)\b/i.test(s.descripcion));
const esTren = (s) => s.tipo === 'tren' || (s.tipo !== 'hotel' && /^tren\b/i.test(s.descripcion));
const finDe = (v) => (v.fecha_fin && v.fecha_fin >= v.fecha_inicio ? v.fecha_fin : v.fecha_inicio);
const masDias = (f, n) => (f ? sumarDias(f, n) : null);

// Ajustes › Operación. dias_entradas vacío = en rojo desde que se paga la seña.
export function reglas(cfg) {
  const o = cfg.operacion || {}; const n = (v, d) => (v === null || v === undefined || v === '' ? d : Number(v));
  return { entradas: n(o.dias_entradas, null), hotel: n(o.dias_hotel, 30), llegada: n(o.dias_llegada, 15), desde: esFecha(o.desde) ? o.desde : '2026-12-27' };
}

// ---------- armar un viaje (sin base: recibe todo) ----------
// Días en que entra a Machu Picchu, por servicio. La ficha de la web dice qué día es; sin ficha, un programa de varios días
// entra el último (Camino Inka, Valle Sagrado + Machu Picchu 2D/1N).
export function machuDe(servicios) {
  const m = new Map();
  for (const s of servicios) {
    if (s.tipo === 'hotel' || esTraslado(s) || esTren(s) || esVuelo(s) || /^bus\b/i.test(s.descripcion)) continue;
    const fichas = s.ficha || [];
    let k = fichas.findIndex((d) => RE_MACHU.test(d.titulo || '')) + 1 || fichas.findIndex((d) => RE_MACHU.test(d.pasos || '')) + 1;
    if (!k && RE_MACHU.test(s.descripcion)) k = Number((/(\d+)\s*D\b/i.exec(`${s.duracion || ''} ${s.descripcion}`) || [])[1]) || 1;
    if (!k) continue;
    const fecha = masDias(s.fecha, k - 1), ya = m.get(fecha);
    if (!ya) m.set(fecha, { fecha, hora: k === 1 ? s.hora : null, circuito: s.circuito_mp || null, dia: k, servicios: [s] });
    else { ya.servicios.push(s); ya.circuito = ya.circuito || s.circuito_mp || null; ya.dia = Math.max(ya.dia, k); if (s.tipo === 'entrada') ya.hora = s.hora || ya.hora; }
  }
  return [...m.values()].sort((a, b) => String(a.fecha || '9').localeCompare(String(b.fecha || '9')));
}

export function armarViaje({ v, servicios, viajeros = [], mano = {}, reservas = [], plata, agregados = [], problemas = [], regla, hoy }) {
  const ini = v.fecha_inicio, fin = finDe(v), variosDias = fin > ini;
  const ss = servicios.filter((s) => s.estado !== 'cancelado').sort((a, b) => String(a.fecha || '9').localeCompare(String(b.fecha || '9')) || String(a.hora || '99').localeCompare(String(b.hora || '99')) || a.id - b.id);
  const propios = ss.filter((s) => !s.del_pasajero);
  const paquetes = propios.filter((s) => s.tipo === 'paquete');
  const abierto = !propios.length || paquetes.length > 0;   // no hay detalle de qué se vendió: se propone lo de siempre
  const guardada = new Map(reservas.map((r) => [r.clave, r]));
  const sena = v.estado !== 'pendiente_pago' || plata.pagado > 0;

  // Llegada y salida: lo escrito a mano; si no, el vuelo del primer y del último día.
  const vuelos = ss.filter(esVuelo), aeropuerto = (f) => ss.find((s) => esTraslado(s) && s.fecha === f && s.numero_vuelo);
  const punta = (cual, f) => {
    const s = cual === 'llegada' ? vuelos.find((x) => x.fecha === f) : vuelos.filter((x) => x.fecha === f && (variosDias || vuelos.length > 1)).pop();
    const t = s ? null : aeropuerto(f), h = cual === 'llegada' ? s && s.hora_llegada : s && s.hora;
    return { fecha: mano[cual + '_fecha'] || f, hora: mano[cual + '_hora'] || h || null,
      vuelo: mano[cual + '_vuelo'] || (s ? [s.aerolinea, s.numero_vuelo].filter(Boolean).join(' ') : t ? t.numero_vuelo : '') || null,
      estimado: !mano[cual + '_hora'] && !!(s && s.vuelo_estimado), revisar: !!mano.vuelos_revisar };
  };
  const llegada = punta('llegada', ini), salida = punta('salida', fin);
  llegada.falta = variosDias && (!llegada.hora || llegada.estimado || llegada.revisar);

  // Machu Picchu.
  let mps = machuDe(propios);
  if (mano.mp_fecha) mps = [{ ...(mps.find((m) => m.fecha === mano.mp_fecha) || { dia: 1, servicios: mps[0] ? mps[0].servicios : [], circuito: mps[0] ? mps[0].circuito : null }), fecha: mano.mp_fecha }];
  if (!mps.length && !propios.length && RE_MACHU.test(v.producto_nombre)) mps = [{ fecha: variosDias ? null : ini, circuito: null, dia: 1, servicios: [] }];
  if (mps[0]) mps[0] = { ...mps[0], hora: mano.mp_hora || mps[0].hora || null, circuito: mano.mp_circuito || mps[0].circuito || null };

  const items = [];
  const poner = (clave, tipo, titulo, fecha, mas = {}) => {
    const g = guardada.get(clave) || {}, s = mas.servicio;
    let estado = s ? DE_SERVICIO[s.estado] || 'falta' : g.estado || 'falta';
    // Se pidió para otro día y el viaje se movió: hay que hacerlo de nuevo.
    const antes = ['pedido', 'listo'].includes(estado) && g.fecha_ok && fecha && g.fecha_ok !== fecha ? g.fecha_ok : null;
    if (antes) estado = 'falta';
    items.push({ clave, tipo, titulo, fecha: fecha || null, hasta: mas.hasta || null, detalle: mas.detalle || null, estado, era_para: antes, codigo: (s && s.codigo) || g.codigo || null, nota: g.nota || null,
      responsable: g.responsable || 'alvaro', archivo_id: g.archivo_id || null, servicio_id: s ? s.id : null, puede_no_va: !s, auto: !!mas.auto });
  };
  const usados = new Set();
  const conServicio = (s, mas = {}) => { usados.add(s.id); return { ...mas, servicio: s }; };

  mps.forEach((m, i) => {
    const n = i ? String(i + 1) : '', entrada = m.servicios.find((s) => s.tipo === 'entrada');
    poner('entrada_mp' + n, 'entrada', 'Entradas a Machu Picchu', m.fecha, entrada ? conServicio(entrada, { detalle: m.circuito }) : { detalle: m.circuito });
  });
  const trenes = propios.filter(esTren);
  if (trenes.length > 1 || (trenes.length && !mps.length)) trenes.forEach((s) => poner('serv:' + s.id, 'tren', s.descripcion, s.fecha, conServicio(s, { detalle: s.hora })));
  else if (mps.length && !mps[0].servicios.some((s) => RE_SIN_TREN.test(s.descripcion))) {
    const m = mps[0], vispera = masDias(m.fecha, -1);
    const duerme = m.dia > 1 || propios.some((s) => s.tipo === 'hotel' && RE_AGUAS.test(`${s.descripcion} ${s.ciudad_hotel || ''}`) && s.fecha <= vispera && (s.fecha_fin || masDias(s.fecha, 1)) > vispera);
    trenes.forEach((s) => usados.add(s.id));
    poner('tren_ida', 'tren', 'Tren de ida', duerme ? vispera : m.fecha, { detalle: trenes[0] ? trenes[0].hora : null });
    poner('tren_vuelta', 'tren', 'Tren de vuelta', m.fecha);
  }
  if (mps.length) {
    const bus = propios.find((s) => /^bus\b/i.test(s.descripcion) && /machu|consettur/i.test(s.descripcion));
    poner('bus_mp', 'bus', 'Bus a Machu Picchu', mps[0].fecha, bus ? conServicio(bus) : {});
  }
  vuelos.filter((s) => !s.del_pasajero).forEach((s) => poner('serv:' + s.id, 'vuelo', s.descripcion, s.fecha, conServicio(s, { detalle: [s.aerolinea, s.numero_vuelo, s.hora].filter(Boolean).join(' · ') })));

  // Hoteles: los vendidos aparte, los que trae un paquete y las noches que no tienen ninguno.
  const noches = new Set();
  if (variosDias) for (let f = ini; f < fin; f = sumarDias(f, 1)) noches.add(f);
  const cubrir = (f, hasta) => { for (let x = f; x && x < hasta; x = sumarDias(x, 1)) noches.delete(x); };
  for (const s of propios.filter((x) => x.tipo === 'hotel')) {
    const hasta = s.fecha_fin || masDias(s.fecha, 1); cubrir(s.fecha, hasta);
    poner('serv:' + s.id, 'hotel', s.descripcion, s.fecha, conServicio(s, { hasta, detalle: s.detalle }));
  }
  for (const s of propios.filter((x) => x.tipo !== 'hotel' && x.fecha)) {
    if ((s.estadias || []).length) for (const e of s.estadias) {
      const f = sumarDias(s.fecha, e.desde), hasta = sumarDias(f, e.noches); if (!e.noches) continue;
      cubrir(f, hasta); poner(`paq:${s.id}:${e.orden}`, 'hotel', e.nombre || 'Hotel del paquete', f, { hasta, detalle: s.descripcion });
    } else if (s.noches_incluidas > 0) {
      const hasta = sumarDias(s.fecha, s.noches_incluidas); cubrir(s.fecha, hasta);
      poner(`paq:${s.id}:0`, 'hotel', 'Hotel del paquete', s.fecha, { hasta, detalle: s.descripcion });
    }
  }
  if (v.categoria_hotel !== 'sin_hotel') {
    let desde = null;
    const cerrar = (hasta) => { if (desde) { poner('noches:' + (diasEntre(ini, desde) + 1), 'hotel', 'Noches sin hotel cargado', desde, { hasta }); desde = null; } };
    for (let f = ini; f < fin; f = sumarDias(f, 1)) { if (noches.has(f)) desde = desde || f; else cerrar(f); }
    cerrar(fin);
  }

  // Traslados: los vendidos; si la venta no detalla nada (o es un paquete), los de llegada y salida.
  const tras = propios.filter((s) => esTraslado(s) && !usados.has(s.id));
  const tl = tras.find((s) => s.fecha === ini), ts = tras.filter((s) => s.fecha === fin && s !== tl).pop();
  if (tl || (abierto && variosDias)) poner('traslado_llegada', 'traslado', tl ? tl.descripcion : 'Traslado de llegada', tl ? tl.fecha : llegada.fecha, tl ? conServicio(tl, { detalle: tl.hora }) : {});
  tras.filter((s) => s !== tl && s !== ts).forEach((s) => poner('serv:' + s.id, 'traslado', s.descripcion, s.fecha, conServicio(s, { detalle: s.hora })));
  if (ts || (abierto && variosDias)) poner('traslado_salida', 'traslado', ts ? ts.descripcion : 'Traslado de salida', ts ? ts.fecha : salida.fecha, ts ? conServicio(ts, { detalle: ts.hora }) : {});

  // Los tours y paquetes también se reservan.
  propios.filter((s) => !usados.has(s.id) && s.tipo !== 'hotel').forEach((s) => poner('serv:' + s.id, 'servicio', s.descripcion, s.fecha, conServicio(s, { detalle: s.hora })));
  reservas.filter((r) => r.clave.startsWith('extra:')).forEach((r) => poner(r.clave, 'otro', r.titulo, r.fecha));

  const pax = (v.adultos || 0) + (v.menores || 0);
  const completos = viajeros.filter((w) => w.nombre_completo && w.doc_numero && w.fecha_nacimiento && w.nacionalidad).length;
  if (completos < pax) items.push({ clave: 'pasaportes', tipo: 'pasaporte', titulo: 'Datos de pasaporte', detalle: `${completos} de ${pax} completos`, estado: 'falta', responsable: 'alvaro', auto: true, fecha: null });
  if (llegada.falta) items.push({ clave: 'llegada', tipo: 'llegada', titulo: llegada.revisar ? 'Confirmar los vuelos: cambió la fecha' : llegada.estimado ? 'Confirmar el vuelo de llegada' : 'Horario de llegada', estado: 'falta', responsable: 'alvaro', auto: true, fecha: llegada.fecha });
  if (mps[0] && !mps[0].fecha) items.push({ clave: 'dia_mp', tipo: 'dia_mp', titulo: 'Qué día va a Machu Picchu', estado: 'falta', responsable: 'alvaro', auto: true, fecha: null });

  // Semáforo. Sin seña no hay nada en rojo: todavía no se compra. Lo que ya pasó tampoco.
  const faltan = diasEntre(hoy, ini);
  for (const x of items) {
    const limite = ['entrada', 'tren', 'vuelo', 'dia_mp'].includes(x.tipo) ? regla.entradas : x.tipo === 'hotel' ? regla.hotel : regla.llegada;
    x.rojo = sena && x.estado === 'falta' && (x.hasta || x.fecha || fin) >= hoy && (limite === null || faltan <= limite);
  }
  const fueraDeFecha = ss.some((s) => s.fecha && (s.fecha < ini || s.fecha > fin));
  return {
    id: v.id, nro: v.nro_ver || null, nombre: v.nombre, viaje: v.producto_nombre, whatsapp: v.whatsapp || null, pax, adultos: v.adultos, menores: v.menores,
    fecha_inicio: ini, fecha_fin: fin, sena, llegada, salida, varios_dias: variosDias,
    mp: mps[0] ? { fecha: mps[0].fecha, hora: mps[0].hora, circuito: mps[0].circuito } : null, mp_fechas: mps.map((m) => m.fecha).filter(Boolean),
    reservas: items, rojos: items.filter((x) => x.rojo).length, fuera_de_fecha: fueraDeFecha,
    saldo: { total: plata.total, pagado: plata.pagado, falta: plata.saldo, vencido: plata.vencido, proxima: plata.proxima, moneda: v.moneda },
    notas: mano.notas || null, notas_pasajeros: viajeros.filter((w) => w.notas).map((w) => ({ nombre: w.nombre_completo || `Pasajero ${w.orden}`, nota: w.notas })), nota_cliente: v.notas_cliente || null,
    servicios: ss.map((s) => ({ id: s.id, fecha: s.fecha, fecha_fin: s.fecha_fin, hora: s.hora, tipo: s.tipo, descripcion: s.descripcion, guia: s.guia, chofer: s.chofer, punto_recojo: s.punto_recojo, del_pasajero: !!s.del_pasajero })),
    agregados, problemas,
  };
}

// ---------- leer los viajes de la base ----------
const enTandas = (xs, n = 80) => { const r = []; for (let i = 0; i < xs.length; i += n) r.push(xs.slice(i, i + n)); return r; };
const leerLote = (env, corte) => {
  const suma = `SELECT id FROM ventas WHERE estado <> 'cancelada' AND COALESCE(fecha_fin, fecha_inicio) >= ?`;
  return env.DB.batch([
    env.DB.prepare(`SELECT s.id, s.venta_id, s.fecha, s.hora, s.fecha_fin, s.tipo, s.descripcion, s.detalle, s.estado, s.codigo, s.punto_recojo, s.guia, s.chofer, s.del_pasajero,
        s.aerolinea, s.numero_vuelo, s.hora_llegada, s.circuito_mp, s.vuelo_estimado, l.servicio_id, l.hoteles_paquete, COALESCE(l.web_producto_id, c.web_id) AS web, COALESCE(l.web_dia, c.web_dia, 1) AS web_dia, c.duracion, c.noches_incluidas, h.ciudad AS ciudad_hotel
      FROM venta_servicios s LEFT JOIN ct_lineas l ON l.id = s.ct_linea_id LEFT JOIN ct_servicios c ON c.id = l.servicio_id LEFT JOIN ct_hoteles h ON h.id = l.hotel_id WHERE s.venta_id IN (${suma})`).bind(corte),
    env.DB.prepare(`SELECT venta_id, orden, nombre_completo, doc_numero, fecha_nacimiento, nacionalidad, notas FROM venta_viajeros WHERE venta_id IN (${suma}) ORDER BY orden`).bind(corte),
    env.DB.prepare('SELECT * FROM op_viajes'),
    env.DB.prepare(`SELECT * FROM op_reservas WHERE venta_id IN (${suma}) ORDER BY id`).bind(corte),
    env.DB.prepare(`SELECT v.id, p.categoria_hotel FROM ventas v JOIN ct_pedidos p ON p.id = v.ct_pedido_id WHERE v.id IN (${suma})`).bind(corte),
    env.DB.prepare('SELECT sh.servicio_id, sh.hotel_id, sh.noches, sh.orden FROM ct_servicio_hoteles sh'),
    env.DB.prepare('SELECT * FROM op_problemas WHERE resuelto_en IS NULL OR venta_id IN (' + suma + ') ORDER BY id DESC').bind(corte),
  ]);
};
export async function viajes(env, { todos = false } = {}) {
  // La fecha de corte sale de la config solo con `todos`; si no, todo se pide a la vez.
  const hoy = hoyLima(), pideCfg = config(env), corte = todos ? reglas(await pideCfg).desde : hoy;
  // Una reserva de la web sin pagar todavía no es una venta (puede quedar abandonada).
  const [cfg, lista, [ss, ws, ms, rs, ps, cat, prob]] = await Promise.all([pideCfg, listaVentas(env, { filtro: todos ? 'todas' : 'proximas' }), leerLote(env, corte)]);
  const regla = reglas(cfg);
  const ventas = lista.filter((v) => v.estado !== 'cancelada' && finDe(v) >= corte && !(v.origen === 'web' && v.estado === 'pendiente_pago' && !v.plata.pagado));
  const porId = new Map(ventas.map((v) => [v.id, v]));
  // Lo que se sumó después (venta complementaria) es parte del mismo viaje.
  const raiz = (v, n = 0) => (v.venta_padre_id && v.venta_padre_id !== v.id && n < 5 && porId.has(v.venta_padre_id) ? raiz(porId.get(v.venta_padre_id), n + 1) : v.id);
  const webs = [...new Set(ss.results.map((s) => s.web).filter(Boolean))], fichas = new Map(), hoteles = new Map();
  const pideHoteles = cat.results.length ? env.DB.prepare('SELECT id, nombre FROM ct_hoteles').all() : null;
  const tandas = await Promise.all(enTandas(webs).map((t) => env.DB.prepare(`SELECT producto_id, dia, titulo, pasos FROM ct_web_dias WHERE producto_id IN (${t.map(() => '?').join(',')}) ORDER BY dia`).bind(...t).all()));
  for (const { results } of tandas) {
    results.forEach((d) => { if (!fichas.has(d.producto_id)) fichas.set(d.producto_id, []); fichas.get(d.producto_id).push(d); });
  }
  if (pideHoteles) (await pideHoteles).results.forEach((h) => hoteles.set(h.id, h.nombre));
  const grupo = (rows, clave = (r) => r.venta_id) => { const m = new Map(); rows.forEach((r) => { const k = clave(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); }); return m; };
  ss.results.forEach((s) => {
    // La ficha de la web solo vale para programas: un traslado o una entrada suelta no la usa.
    s.ficha = s.web && ['tour', 'paquete', 'otro'].includes(s.tipo) ? (fichas.get(s.web) || []).filter((d) => d.dia >= s.web_dia).slice(0, s.tipo === 'paquete' ? 60 : Math.max(1, Number((/(\d+)\s*D\b/i.exec(s.duracion || '') || [])[1]) || 1)) : [];
    const hs = s.servicio_id ? cat.results.filter((h) => h.servicio_id === s.servicio_id) : [];
    s.estadias = hs.length ? estadiasPaquete({ hoteles: hs }, s.hoteles_paquete).map((e) => ({ ...e, nombre: hoteles.get(e.hotel_id) })) : [];
  });
  const deRaiz = (r) => (porId.has(r.venta_id) ? raiz(porId.get(r.venta_id)) : r.venta_id);
  const S = grupo(ss.results, deRaiz), W = grupo(ws.results), R = grupo(rs.results), P = grupo(prob.results), M = new Map(ms.results.map((m) => [m.venta_id, m])), H = new Map(ps.results.map((p) => [p.id, p.categoria_hotel]));
  const hijas = grupo(ventas.filter((v) => raiz(v) !== v.id), (v) => raiz(v));
  return ventas.filter((v) => raiz(v) === v.id).map((v) => {
    const hs = hijas.get(v.id) || [], plata = [v, ...hs].reduce((a, x) => ({ total: a.total + x.plata.total, pagado: a.pagado + x.plata.pagado, saldo: a.saldo + x.plata.saldo, vencido: a.vencido + x.plata.vencido, proxima: a.proxima || x.plata.proxima }), { total: 0, pagado: 0, saldo: 0, vencido: 0, proxima: null });
    // Con un agregado que dura más, el viaje termina con el agregado.
    const fin = [v, ...hs].map(finDe).sort().pop();
    return armarViaje({ v: { ...v, fecha_fin: fin, categoria_hotel: H.get(v.id) }, servicios: S.get(v.id) || [], viajeros: W.get(v.id) || [], mano: M.get(v.id) || {}, reservas: R.get(v.id) || [], plata,
      agregados: hs.map((h) => ({ id: h.id, nombre: h.producto_nombre, falta: h.plata.saldo })), problemas: P.get(v.id) || [], regla, hoy });
  }).sort((a, b) => a.fecha_inicio.localeCompare(b.fecha_inicio) || a.nombre.localeCompare(b.nombre));
}
const corto = (v) => ({ id: v.id, nro: v.nro, nombre: v.nombre, viaje: v.viaje, pax: v.pax, fecha_inicio: v.fecha_inicio, fecha_fin: v.fecha_fin, sena: v.sena, rojos: v.rojos, llegada: v.llegada, salida: v.salida, mp: v.mp, falta_cobrar: v.saldo.falta, moneda: v.saldo.moneda });
const estadoDe = (v, tipo) => { const xs = v.reservas.filter((x) => x.tipo === tipo && x.estado !== 'no_va'); return !xs.length ? null : xs.some((x) => x.estado === 'falta') ? 'falta' : xs.some((x) => x.estado === 'pedido') ? 'pedido' : 'listo'; };
const deClave = (v, clave) => (v.reservas.find((x) => x.clave === clave) || {}).estado || null;

// ---------- Hoy ----------
export async function hoyOperacion(env) {
  const hoy = hoyLima(), manana = sumarDias(hoy, 1), dias = [hoy, manana];
  // Ventas canceladas que quedaron con algo comprado o pedido.
  const pideAnular = env.DB.prepare(`SELECT v.id, v.nombre, v.fecha_inicio, COUNT(*) AS n FROM op_reservas r JOIN ventas v ON v.id = r.venta_id
    WHERE v.estado = 'cancelada' AND r.estado IN ('pedido', 'listo') AND v.fecha_inicio >= ? GROUP BY v.id ORDER BY v.fecha_inicio`).bind(hoy).all();
  const [vs, { results: anular }] = await Promise.all([viajes(env), pideAnular]);
  const llegan = vs.filter((v) => v.varios_dias && dias.includes(v.llegada.fecha)).map((v) => ({ ...corto(v), traslado: deClave(v, 'traslado_llegada') })).sort((a, b) => (a.llegada.fecha + (a.llegada.hora || '99')).localeCompare(b.llegada.fecha + (b.llegada.hora || '99')));
  const machu = vs.flatMap((v) => v.mp_fechas.filter((f) => dias.includes(f)).map((f) => ({ ...corto(v), fecha: f, entradas: estadoDe(v, 'entrada'), trenes: estadoDe(v, 'tren') }))).sort((a, b) => a.fecha.localeCompare(b.fecha));
  const salen = vs.filter((v) => v.varios_dias && dias.includes(v.salida.fecha)).map((v) => ({ ...corto(v), traslado: deClave(v, 'traslado_salida') })).sort((a, b) => a.salida.fecha.localeCompare(b.salida.fecha));
  const falta = vs.filter((v) => v.rojos).map((v) => ({ id: v.id, nombre: v.nombre, dias: diasEntre(hoy, v.fecha_inicio), cosas: v.reservas.filter((x) => x.rojo).map((x) => ({ titulo: x.titulo, responsable: x.responsable, fecha: x.fecha, era_para: x.era_para })) }));
  const problemas = vs.flatMap((v) => v.problemas.filter((p) => !p.resuelto_en).map((p) => ({ id: p.id, venta_id: v.id, nombre: v.nombre, texto: p.texto, autor: p.autor, creado_en: p.creado_en })));
  return { hoy, llegan, machu, salen, falta, problemas, anular, en_viaje: vs.filter((v) => v.fecha_inicio <= hoy && v.fecha_fin >= hoy).length, proximos: vs.length, sin_sena: vs.filter((v) => !v.sena).length };
}

// ---------- calendario ----------
function eventosDe(v) {
  const e = [], base = { venta_id: v.id, nombre: v.nombre, pax: v.pax, sena: v.sena };
  if (v.varios_dias) e.push({ ...base, tipo: 'llegada', fecha: v.llegada.fecha, hora: v.llegada.hora, texto: v.llegada.vuelo, estado: v.llegada.falta ? 'falta' : 'listo' });
  v.mp_fechas.forEach((f, i) => e.push({ ...base, tipo: 'machu', fecha: f, hora: i ? null : v.mp.hora, texto: i ? null : v.mp.circuito, estado: estadoDe(v, 'entrada') }));
  if (v.varios_dias) e.push({ ...base, tipo: 'salida', fecha: v.salida.fecha, hora: v.salida.hora, texto: v.salida.vuelo, estado: null });
  v.servicios.filter((s) => s.fecha && !['hotel', 'entrada'].includes(s.tipo) && !esTraslado(s) && !esVuelo(s) && !esTren(s) && !(v.mp_fechas.includes(s.fecha) && RE_MACHU.test(s.descripcion))).forEach((s) => e.push({ ...base, tipo: 'servicio', fecha: s.fecha, hora: s.hora, texto: s.descripcion, estado: null }));
  return e;
}
export async function calendarioOperacion(env, mes) {
  const desde = mes + '-01', hasta = sumarDias(desde, 41);
  const vs = await viajes(env, { todos: true });
  return { mes, hoy: hoyLima(), eventos: vs.flatMap(eventosDe).filter((e) => e.fecha >= desde && e.fecha <= hasta).sort((a, b) => a.fecha.localeCompare(b.fecha) || String(a.hora || '99').localeCompare(String(b.hora || '99'))),
    viajes: vs.filter((v) => v.fecha_inicio <= hasta && v.fecha_fin >= desde).map(corto) };
}
// Lo que se copia a Google Calendar (feedIcs, en op-gestion.js). Sin montos.
const TXT = { falta: (q) => `faltan ${q}`, pedido: (q) => `${q}: pedido`, listo: (q) => `${q}: listo` };
export async function eventosIcs(env) {
  return (await viajes(env, { todos: true })).flatMap((v) => {
    const sena = v.sena ? '' : ' · SIN SEÑA', quien = `${v.nombre} (${v.pax})${sena}`, r = v.reservas, ent = estadoDe(v, 'entrada'), tren = estadoDe(v, 'tren');
    const falta = r.filter((x) => x.estado === 'falta').map((x) => x.titulo);
    return eventosDe(v).map((e, i) => ({
      uid: `${e.tipo}-${i}-${v.id}`, fecha: e.fecha, hora: e.hora,
      titulo: { llegada: `🛬 Llega ${quien}${e.texto ? ' · ' + e.texto : ''}${v.llegada.falta ? ' · horario sin confirmar' : ''}`, machu: `⛰️ Machu Picchu ${quien}${e.texto ? ' · ' + e.texto : ''}${ent ? ` · ${TXT[ent]('entradas')}` : ''}`, salida: `🛫 Sale ${quien}${e.texto ? ' · ' + e.texto : ''}`, servicio: `${e.texto} · ${quien}` }[e.tipo],
      detalle: [v.viaje, e.tipo === 'machu' && tren && TXT[tren]('trenes'), falta.length ? 'Falta: ' + falta.join(', ') : 'Todo listo'].filter(Boolean).join('\n'),
    }));
  });
}

// ---------- un viaje ----------
export async function unViaje(env, id) {
  const v = (await viajes(env, { todos: true })).find((x) => x.id === id || x.agregados.some((h) => h.id === id));
  if (!v) return null;
  const [as, cs, ev] = await env.DB.batch([
    env.DB.prepare(`SELECT id, tipo, nombre, mime FROM op_archivos WHERE venta_id = ? AND categoria = 'viaje' ORDER BY id`).bind(v.id),
    env.DB.prepare('SELECT rol, nombre, telefono FROM op_contactos ORDER BY nombre'),
    env.DB.prepare(`SELECT detalle, autor, creado_en FROM venta_eventos WHERE venta_id = ? AND tipo = 'nota' AND detalle LIKE 'Operación:%' ORDER BY id DESC LIMIT 20`).bind(v.id),
  ]);
  const cfg = await config(env);
  return { ...v, archivos: as.results, contactos: cs.results, guias: cfg.guias || [], choferes: cfg.choferes || [], pasarelas: cfg.pasarelas, historial: ev.results };
}
const noExiste = () => json({ error: 'No existe ese viaje' }, 404);
const responder = async (env, id, status = 200) => { const v = await unViaje(env, id); return v ? json(v, status) : noExiste(); };

const CAMPOS_VIAJE = ['llegada_fecha', 'llegada_hora', 'llegada_vuelo', 'salida_fecha', 'salida_hora', 'salida_vuelo', 'mp_fecha', 'mp_hora', 'mp_circuito', 'notas'];
export async function editarViaje(env, id, b, por) {
  if (!(await cargar(env, id))) return noExiste();
  const o = {};
  for (const k of CAMPOS_VIAJE) {
    if (!(k in b)) continue;
    const val = txt(b[k], k === 'notas' ? 2000 : 60);
    if (val && k.endsWith('_fecha') && !esFecha(val)) return json({ error: 'La fecha no es válida' }, 400);
    if (val && k.endsWith('_hora') && !HORA.test(val)) return json({ error: 'La hora va como 14:30' }, 400);
    if (val && k === 'mp_circuito' && !RUTAS_MP.includes(val)) return json({ error: 'Ese circuito no existe' }, 400);
    o[k] = val && k.endsWith('_hora') ? val.padStart(5, '0') : val;
  }
  const cols = Object.keys(o);
  if (!cols.length) return json({ error: 'No hay nada para guardar' }, 400);
  if (cols.some((c) => /^(llegada|salida)_/.test(c))) { o.vuelos_revisar = 0; cols.push('vuelos_revisar'); }
  const ahora = new Date().toISOString();
  o.actualizado_por = por; o.actualizado_en = ahora; cols.push('actualizado_por', 'actualizado_en');
  const que = [cols.some((c) => c.startsWith('llegada')) && `llegada ${[o.llegada_fecha, o.llegada_hora, o.llegada_vuelo].filter(Boolean).join(' ') || 'sin dato'}`, cols.some((c) => c.startsWith('salida')) && `salida ${[o.salida_fecha, o.salida_hora, o.salida_vuelo].filter(Boolean).join(' ') || 'sin dato'}`,
    cols.some((c) => c.startsWith('mp_')) && `Machu Picchu ${[o.mp_fecha, o.mp_hora, o.mp_circuito].filter(Boolean).join(' ') || 'sin dato'}`, 'notas' in o && 'notas del viaje'].filter(Boolean).join(' · ');
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO op_viajes (venta_id, ${cols.join(', ')}) VALUES (?, ${cols.map(() => '?').join(', ')}) ON CONFLICT(venta_id) DO UPDATE SET ${cols.map((c) => `${c} = excluded.${c}`).join(', ')}`).bind(id, ...cols.map((c) => o[c])),
    evento(env, id, 'nota', `Operación: ${que}`, `panel:${por}`, ahora),
  ]);
  return responder(env, id);
}
// La venta cambió de fecha (editarVenta): lo escrito a mano se corre igual y los vuelos quedan para confirmar.
export function correrViaje(env, id, delta) {
  const d = `${delta} days`, mover = ['llegada_fecha', 'salida_fecha', 'mp_fecha'].map((c) => `${c} = CASE WHEN ${c} IS NULL THEN NULL ELSE date(${c}, ?) END`).join(', ');
  return [env.DB.prepare(`INSERT INTO op_viajes (venta_id, vuelos_revisar) VALUES (?, 1) ON CONFLICT(venta_id) DO UPDATE SET vuelos_revisar = 1, ${mover}`).bind(id, d, d, d),
    env.DB.prepare(`UPDATE op_reservas SET fecha = date(fecha, ?) WHERE venta_id = ? AND fecha IS NOT NULL`).bind(d, id)];
}

const NOMBRE_ESTADO = { falta: 'falta', pedido: 'pedido', listo: 'listo', no_va: 'no hace falta' };
const TIPO_ARCHIVO = { entrada: 'Entrada Machu Picchu', tren: 'Ticket de tren', hotel: 'Voucher de hotel', vuelo: 'E-ticket / boarding pass', servicio: 'Voucher de tour' };
export async function guardarReserva(env, id, b, por) {
  const v = await unViaje(env, id);
  if (!v) return noExiste();
  const x = v.reservas.find((r) => r.clave === b.clave);
  if (!x || x.auto) return json({ error: 'Esa reserva no existe en este viaje' }, 404);
  const estado = 'estado' in b ? b.estado : x.estado;
  if (!ESTADOS.includes(estado) || (estado === 'no_va' && !x.puede_no_va)) return json({ error: 'Ese estado no va para esta reserva' }, 400);
  if ('responsable' in b && !['alvaro', 'goat'].includes(b.responsable)) return json({ error: 'Elige quién se ocupa' }, 400);
  let archivo = x.archivo_id;
  if (b.archivo && b.archivo.b64) {
    try { archivo = (await guardarArchivo(env, b.archivo, { venta_id: v.id, categoria: 'viaje', tipo: TIPO_ARCHIVO[x.tipo] || x.titulo }, por)).id; } catch (e) { return json({ error: e.message }, 400); }
  }
  const ahora = new Date().toISOString(), codigo = 'codigo' in b ? txt(b.codigo, 80) : x.codigo, nota = 'nota' in b ? txt(b.nota, 500) : x.nota, resp = b.responsable || x.responsable;
  // Para qué día vale lo pedido. Si solo se cambia el código, queda el día que tenía.
  const fechaOk = ['pedido', 'listo'].includes(estado) ? x.fecha : null;
  const st = [env.DB.prepare(`INSERT INTO op_reservas (venta_id, clave, estado, fecha_ok, codigo, nota, responsable, archivo_id, actualizado_por, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(venta_id, clave) DO UPDATE SET estado = excluded.estado, fecha_ok = excluded.fecha_ok, codigo = excluded.codigo, nota = excluded.nota, responsable = excluded.responsable, archivo_id = excluded.archivo_id, actualizado_por = excluded.actualizado_por, actualizado_en = excluded.actualizado_en`)
    .bind(v.id, x.clave, estado, fechaOk, codigo, nota, resp, archivo, por, ahora)];
  if (x.servicio_id) st.push(env.DB.prepare('UPDATE venta_servicios SET estado = ?, codigo = ?, actualizado_en = ? WHERE id = ?').bind(A_SERVICIO[estado], codigo, ahora, x.servicio_id));
  const cambios = [estado !== x.estado && NOMBRE_ESTADO[estado], codigo !== x.codigo && `código ${codigo || 'borrado'}`, resp !== x.responsable && `se ocupa ${resp === 'goat' ? 'Goat' : 'Álvaro'}`, archivo !== x.archivo_id && 'archivo subido'].filter(Boolean);
  if (cambios.length) st.push(evento(env, v.id, 'nota', `Operación: ${x.titulo}: ${cambios.join(', ')}`, `panel:${por}`, ahora));
  await env.DB.batch(st);
  return responder(env, v.id);
}
export async function agregarReserva(env, id, b, por) {
  const titulo = txt(b.titulo, 160);
  if (!(await cargar(env, id))) return noExiste();
  if (!titulo) return json({ error: 'Escribe qué hay que reservar' }, 400);
  await env.DB.prepare('INSERT INTO op_reservas (venta_id, clave, titulo, fecha, actualizado_por, actualizado_en) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, 'extra:' + tokenNuevo().slice(0, 10), titulo, esFecha(b.fecha) ? b.fecha : null, por, new Date().toISOString()).run();
  return responder(env, id, 201);
}

// Guía y chofer de un servicio. El teléfono queda guardado con el nombre.
export async function editarServicioOperacion(env, sid, b, por) {
  const s = await env.DB.prepare('SELECT id, venta_id, descripcion FROM venta_servicios WHERE id = ?').bind(sid).first();
  if (!s) return json({ error: 'No existe ese servicio' }, 404);
  const o = {}, st = [];
  if ('hora' in b) { const h = txt(b.hora, 5); if (h && !HORA.test(h)) return json({ error: 'La hora va como 14:30' }, 400); o.hora = h ? h.padStart(5, '0') : null; }
  if ('punto_recojo' in b) o.punto_recojo = txt(b.punto_recojo, 200);
  for (const rol of ['guia', 'chofer']) {
    if (!(rol in b)) continue;
    o[rol] = txt(b[rol], 80);
    if (o[rol] && rol + '_tel' in b) st.push(env.DB.prepare('INSERT INTO op_contactos (rol, nombre, telefono) VALUES (?, ?, ?) ON CONFLICT(rol, nombre) DO UPDATE SET telefono = excluded.telefono').bind(rol, o[rol], txt(b[rol + '_tel'], 40)));
  }
  const cols = Object.keys(o), ahora = new Date().toISOString();
  if (!cols.length) return json({ error: 'No hay nada para guardar' }, 400);
  st.push(env.DB.prepare(`UPDATE venta_servicios SET ${cols.map((c) => `${c} = ?`).join(', ')}, actualizado_en = ? WHERE id = ?`).bind(...cols.map((c) => o[c]), ahora, sid),
    evento(env, s.venta_id, 'nota', `Operación: ${s.descripcion}: ${[o.hora && `a las ${o.hora}`, o.guia && `guía ${o.guia}`, o.chofer && `chofer ${o.chofer}`, o.punto_recojo && `recojo en ${o.punto_recojo}`].filter(Boolean).join(', ') || 'datos quitados'}`, `panel:${por}`, ahora));
  await env.DB.batch(st);
  return responder(env, s.venta_id);
}

// ---------- problemas en viaje ----------
export async function avisarProblema(env, id, b, por, fetchImpl) {
  const v = await unViaje(env, id), texto = txt(b.texto, 1000);
  if (!v) return noExiste();
  if (!texto) return json({ error: 'Escribe qué pasó' }, 400);
  const ahora = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO op_problemas (venta_id, texto, autor, creado_en) VALUES (?, ?, ?, ?)').bind(v.id, texto, por, ahora),
    evento(env, v.id, 'nota', `Operación: problema en el viaje: ${texto}`, `panel:${por}`, ahora),
  ]);
  // Quedó anotado aunque el aviso falle: la pantalla dice si le llegó a alguien.
  let r = { tocados: 0 };
  try { r = await avisar(env, [{ tipo: 'operacion', roles: ['admin'], titulo: `Problema en viaje: ${v.nombre}`, texto, url: `${APP}#/operacion/viaje/${v.id}`, tag: 'problema-' + v.id }], fetchImpl); } catch (e) { console.log('aviso de problema:', e.message); }
  return json({ ...(await unViaje(env, v.id)), celulares: r.tocados || 0 }, 201);
}
export async function resolverProblema(env, pid, por) {
  const p = await env.DB.prepare('SELECT * FROM op_problemas WHERE id = ?').bind(pid).first();
  if (!p) return json({ error: 'No existe' }, 404);
  const ahora = new Date().toISOString();
  await env.DB.batch([env.DB.prepare('UPDATE op_problemas SET resuelto_en = ?, resuelto_por = ? WHERE id = ? AND resuelto_en IS NULL').bind(ahora, por, pid), evento(env, p.venta_id, 'nota', `Operación: problema resuelto: ${p.texto}`, `panel:${por}`, ahora)]);
  return responder(env, p.venta_id);
}

// ---------- ideas de Álvaro ----------
export async function listarIdeas(env) {
  return json((await env.DB.prepare(`SELECT id, texto, pantalla, captura_mime IS NOT NULL AS captura, estado, autor, creado_en FROM op_ideas ORDER BY CASE estado WHEN 'nueva' THEN 0 WHEN 'en_marcha' THEN 1 ELSE 2 END, id DESC`).all()).results);
}
export async function crearIdea(env, b, por) {
  const texto = txt(b.texto, 2000), c = b.captura && b.captura.b64 ? b.captura : null, b64 = c ? String(c.b64).replace(/^data:[^,]+,/, '') : null;
  if (!texto) return json({ error: 'Escribe la idea' }, 400);
  if (c && (!/^image\/(jpeg|png|webp)$/.test(c.mime) || b64.length > 1_900_000)) return json({ error: 'La captura tiene que ser una foto de hasta 1,4 MB' }, 400);
  const ahora = new Date().toISOString();
  await env.DB.prepare('INSERT INTO op_ideas (texto, pantalla, captura_mime, captura_b64, autor, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(texto, txt(b.pantalla, 80), c ? c.mime : null, b64, por, ahora, ahora).run();
  return listarIdeas(env);
}
export async function estadoIdea(env, id, estado) {
  if (!ESTADOS_IDEA.includes(estado)) return json({ error: 'Estado inválido' }, 400);
  await env.DB.prepare('UPDATE op_ideas SET estado = ?, actualizado_en = ? WHERE id = ?').bind(estado, new Date().toISOString(), id).run();
  return listarIdeas(env);
}
async function capturaIdea(env, id) {
  const i = await env.DB.prepare('SELECT captura_mime, captura_b64 FROM op_ideas WHERE id = ? AND captura_b64 IS NOT NULL').bind(id).first();
  if (!i) return json({ error: 'No tiene captura' }, 404);
  return new Response(Uint8Array.from(atob(i.captura_b64), (c) => c.charCodeAt(0)), { headers: { 'content-type': i.captura_mime, 'cache-control': 'private, no-store' } });
}

// ---------- avisos al celular (los corre app-avisos.js) ----------
// Venta nueva: una vez por venta. La primera vuelta marca las que ya estaban, sin avisar.
export async function avisosVentaNueva(env) {
  // Corre cada minuto: sin ventas por avisar no se arma nada.
  const hay = await env.DB.prepare(`SELECT 1 FROM ventas v WHERE v.estado <> 'cancelada' AND NOT (v.origen = 'web' AND v.estado = 'pendiente_pago') AND COALESCE(v.fecha_fin, v.fecha_inicio) >= ?
    AND NOT EXISTS (SELECT 1 FROM op_viajes o WHERE o.venta_id = v.id AND o.avisada_en IS NOT NULL) LIMIT 1`).bind(hoyLima()).first();
  if (!hay && (await env.DB.prepare(`SELECT 1 FROM app_estado WHERE clave = 'op_ventas_avisadas'`).first())) return [];
  const vs = await viajes(env), { results: ya } = await env.DB.prepare('SELECT venta_id FROM op_viajes WHERE avisada_en IS NOT NULL').all(), vistas = new Set(ya.map((x) => x.venta_id));
  const nuevas = vs.flatMap((v) => [{ id: v.id, v }, ...v.agregados.map((a) => ({ id: a.id, v, agregado: a.nombre }))]).filter((x) => !vistas.has(x.id));
  const primera = !(await env.DB.prepare(`SELECT 1 FROM app_estado WHERE clave = 'op_ventas_avisadas'`).first());
  const st = nuevas.map((x) => env.DB.prepare('INSERT INTO op_viajes (venta_id, avisada_en) VALUES (?, ?) ON CONFLICT(venta_id) DO UPDATE SET avisada_en = excluded.avisada_en').bind(x.id, new Date().toISOString()));
  if (primera) st.push(env.DB.prepare(`INSERT OR IGNORE INTO app_estado (clave, valor) VALUES ('op_ventas_avisadas', '1')`));
  if (st.length) await env.DB.batch(st);
  if (primera) return [];
  const f = (x) => x.split('-').reverse().slice(0, 2).join('/');
  return nuevas.map(({ id, v, agregado }) => ({ tipo: 'operacion', roles: ['admin', 'cotizador'], titulo: agregado ? `${v.nombre} sumó algo al viaje` : `Venta nueva: ${v.nombre}`,
    texto: agregado || [`${v.pax} ${v.pax === 1 ? 'pasajero' : 'pasajeros'}`, `viaja el ${f(v.fecha_inicio)}`, v.mp && v.mp.fecha && `Machu Picchu el ${f(v.mp.fecha)}`, v.sena ? 'seña pagada' : 'sin seña todavía'].filter(Boolean).join(' · '), url: `${APP}#/operacion/viaje/${v.id}`, tag: 'venta-' + id }));
}
export async function avisoManana(env) {
  const h = await hoyOperacion(env), n = (xs) => xs.map((x) => x.nombre + (x.llegada && x.llegada.hora ? ` ${x.llegada.hora}` : '')).join(', ');
  const llegan = h.llegan.filter((v) => v.llegada.fecha === h.hoy), hoyMp = h.machu.filter((v) => v.fecha === h.hoy), manMp = h.machu.filter((v) => v.fecha !== h.hoy), solo = (xs) => xs.map((x) => x.nombre).join(', ');
  const cosas = h.falta.reduce((a, v) => a + v.cosas.length, 0);
  const partes = [llegan.length && `Llegan: ${n(llegan)}`, hoyMp.length && `Machu Picchu hoy: ${solo(hoyMp)}`, manMp.length && `Machu Picchu mañana: ${solo(manMp)}`, cosas && `Falta resolver ${cosas === 1 ? 'una cosa' : `${cosas} cosas`}: ${h.falta.slice(0, 3).map((v) => v.nombre).join(', ')}`].filter(Boolean);
  return partes.length ? [{ tipo: 'operacion', roles: ['admin', 'cotizador'], titulo: 'Operación de hoy', texto: partes.join('. '), url: `${APP}#/operacion/hoy`, tag: 'operacion-' + h.hoy }] : [];
}

// ---------- rutas: /api/op/operacion/… ----------
export async function operacion(env, metodo, partes, b, q, por, rol, icsToken) {
  const [, a, id, sub] = partes;
  if (metodo === 'GET') {
    if (a === 'hoy') return json(await hoyOperacion(env));
    if (a === 'calendario') return json(await calendarioOperacion(env, /^\d{4}-(0[1-9]|1[0-2])$/.test(q('mes')) ? q('mes') : hoyLima().slice(0, 7)));
    if (a === 'viajes' && !id) return json((await viajes(env)).map(corto));
    if (a === 'viajes' && !sub) return responder(env, id);
    if (a === 'ics') return json({ token: await icsToken(env) });
    if (a === 'ideas' && !id) return listarIdeas(env);
    if (a === 'ideas' && sub === 'captura') return capturaIdea(env, Number(id));
  }
  if (a === 'viajes' && id && !sub && metodo === 'PATCH') return editarViaje(env, id, b, por);
  if (a === 'viajes' && sub === 'reservas' && metodo === 'PUT') return guardarReserva(env, id, b, por);
  if (a === 'viajes' && sub === 'reservas' && metodo === 'POST') return agregarReserva(env, id, b, por);
  if (a === 'viajes' && sub === 'problemas' && metodo === 'POST') return avisarProblema(env, id, b, por);
  if (a === 'viajes' && sub === 'anulado' && metodo === 'POST') { await env.DB.prepare(`UPDATE op_reservas SET estado = 'no_va' WHERE venta_id = ? AND EXISTS (SELECT 1 FROM ventas WHERE id = ? AND estado = 'cancelada')`).bind(id, id).run(); return json({ ok: true }); }
  if (a === 'servicios' && id && metodo === 'PATCH') return editarServicioOperacion(env, Number(id), b, por);
  if (a === 'problemas' && id && sub === 'resolver' && metodo === 'POST') return resolverProblema(env, Number(id), por);
  if (a === 'ideas' && !id && metodo === 'POST') return crearIdea(env, b, por);
  if (a === 'ideas' && id && metodo === 'PATCH') return rol === 'admin' ? estadoIdea(env, Number(id), b.estado) : json({ error: 'El estado lo cambia Goat' }, 403);
  return json({ error: 'Ruta desconocida' }, 404);
}
