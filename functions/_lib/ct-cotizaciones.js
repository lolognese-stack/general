// Pedidos y cotizaciones del cotizador interno (la parte con base). El cálculo está en cotizar.js.
import { json } from './auth.js';
import { aCentavos, aFecha, CATEGORIAS, HABITACIONES, habPax, habTxt } from './tarifario.js';
import { armarBorrador, precioLinea, recargoMontana, totales, usaPrueba, sumarDias, tipoPaxDe, nochesIncluidasDe, quitarNochesHotel, devolverNochesHotel, cambioHotelPaquete, cambiosHotelDe, estadiasPaquete } from './cotizar.js';
import { armarItinerario, indexarReglas, lineasTraslados, trasladosDeVuelos, vueloDeTexto, incluyePorDia } from './ct-armado.js';
import { elegirConIA } from './ct-armado-ia.js';
import { guardarTarifa } from './ct-tarifas.js';
import { mejorFicha, diasDeDuracion } from './ct-vincular.js';
import { puenteActivo } from './puente.js';
import { leerEdades, viajerosDe } from './edades.js';
import { asegurarEsquemaEdad } from './ct-esquema-edad.js';
import { leerPlan, revisarPlan, destinosDePlan, excursionesDePlan, armarDesdePlan, sugerirParaLibres, leerTrasladosMano, paqueteDeServicio } from './ct-plan.js';
import { cambiarDias, diasDelViaje, paqueteEnItinerario } from './ct-dias.js';

export const ESTADOS_PEDIDO = ['nuevo', 'borrador_listo', 'en_revision', 'aprobada', 'enviada', 'cerrada', 'perdida'];
const EDITABLES = ['borrador', 'cambios_pedidos', 'en_revision'];
const ahora = "datetime('now')";
const texto = (v, max = 2000) => { const s = String(v ?? '').replace(/[ \t]+/g, ' ').trim(); return s ? s.slice(0, max) : null; };
// Hoy en Perú (UTC-5), AAAA-MM-DD.
export const hoyPeru = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
const dma = (iso) => iso.split('-').reverse().join('/');
// Un viaje que empieza antes de hoy es casi siempre el año mal puesto. Con esa fecha no aplica ninguna tarifa real.
export function avisoFechaPasada(fecha, hoy = hoyPeru()) {
  if (!fecha || fecha >= hoy) return null;
  let anio = Number(hoy.slice(0, 4));
  if (`${anio}${fecha.slice(4)}` < hoy) anio++;
  return `La fecha de llegada (${dma(fecha)}) ya pasó. Revisá el año: ¿es ${dma(`${anio}${fecha.slice(4)}`)}?`;
}
const usd = (c) => c === null || c === undefined ? null : `USD ${(c / 100).toFixed(2)}`;
const parse = (s, def) => { try { return s ? JSON.parse(s) : def; } catch { return def; } };

// ---------- lectura ----------
export async function cargarCatalogo(env) {
  await asegurarEsquemaEdad(env);
  // Hotel de cada paquete en base doble (migración 091), para cobrar la triple. Sin la tabla, ningún paquete se ajusta.
  const pideSh = env.DB.prepare(`SELECT servicio_id, hotel_id, noches, orden FROM ct_servicio_hoteles`).all().then((r) => r.results).catch(() => []);
  const [s, t, h, ht] = await env.DB.batch([
    env.DB.prepare(`SELECT id, nombre, ciudad, tipo, duracion, incluye, no_incluye, pax_min, noches_incluidas, precio_es_venta, activo, web_id, web_dia, termina_en FROM ct_servicios`),
    env.DB.prepare(`SELECT * FROM ct_tarifas`),
    env.DB.prepare(`SELECT id, nombre, ciudad, categoria, precio_es_venta, es_ilustrativo, activo, estrellas, descripcion, servicios FROM ct_hoteles`),
    env.DB.prepare(`SELECT * FROM ct_hotel_tarifas`),
  ]);
  const agrupar = (lista, campo) => { const m = new Map(); for (const x of lista) (m.get(x[campo]) || m.set(x[campo], []).get(x[campo])).push(x); return m; };
  const ts = agrupar(t.results, 'servicio_id'), hts = agrupar(ht.results, 'hotel_id');
  const sh = await pideSh;
  const shs = agrupar(sh, 'servicio_id');
  return {
    servicios: s.results.map((x) => ({ ...x, tarifas: ts.get(x.id) || [], hoteles: shs.get(x.id) || [] })),
    hoteles: h.results.map((x) => ({ ...x, tarifas: hts.get(x.id) || [] })),
  };
}

export async function configActual(env) {
  const [c, t] = await env.DB.batch([env.DB.prepare(`SELECT * FROM ct_config`), env.DB.prepare(`SELECT temporada, desde_md, hasta_md, es_prueba FROM ct_temporadas`)]);
  const cfg = { temporadas: t.results.map(({ temporada, desde_md, hasta_md }) => ({ temporada, desde_md, hasta_md })), es_prueba: {} };
  for (const k of ['margen_pct', 'tc_pen_por_usd', 'recargo_tarjeta_pct', 'igv_pct']) {
    const f = c.results.find((x) => x.clave === k);
    cfg[k] = f ? Number(f.valor) : null;
    if (!f || f.es_prueba) cfg.es_prueba[k] = 1;
  }
  if (t.results.some((x) => x.es_prueba)) cfg.es_prueba.temporadas = 1;
  return cfg;
}

// adultos + menores (la edad de cada uno). Un pedido anterior a las edades no tiene `adultos`: todos son adultos.
const pedidoDe = (p) => {
  if (!p) return p;
  const menores = parse(p.menores, []);
  return { ...p, menores, adultos: p.adultos ?? Math.max(0, (p.pasajeros || 0) - menores.length), destinos: parse(p.destinos, []), servicios: parse(p.servicios, []), excursiones: parse(p.excursiones, []), traslados: parse(p.traslados, []), plan: parse(p.plan, null) };
};

// ---------- validación del pedido ----------
function leerPedido(b) {
  const errores = [];
  const nombre = texto(b.nombre, 120);
  if (!nombre) errores.push('falta el nombre');
  // Viajeros: adultos + la edad de cada menor (0 a 17). Sin `adultos` (formularios viejos) los adultos son pasajeros - menores.
  const { edades: menores, malas } = leerEdades(b.menores ?? []);
  if (malas.length) errores.push(`edad de los menores no válida: ${malas.join(', ')} (de 0 a 17)`);
  const adultosDado = b.adultos === undefined || b.adultos === null || b.adultos === '' ? null : Number(b.adultos);
  const adultos = adultosDado !== null ? adultosDado : Number(b.pasajeros) - menores.length;
  const pasajeros = adultos + menores.length;
  if (!Number.isInteger(adultos) || !Number.isInteger(pasajeros) || pasajeros < 1 || pasajeros > 60) errores.push('pasajeros: un número entero de 1 a 60');
  else if (adultos < 1) errores.push('tiene que viajar al menos un adulto con los menores');
  const fi = b.fecha_inicio ? aFecha(b.fecha_inicio) : null, ff = b.fecha_fin ? aFecha(b.fecha_fin) : null;
  if (b.fecha_inicio && !fi) errores.push('fecha de inicio no válida');
  if (b.fecha_fin && !ff) errores.push('fecha de fin no válida');
  if (fi && ff && ff < fi) errores.push('la fecha de fin es anterior a la de inicio');
  const destinos = [];
  for (const d of Array.isArray(b.destinos) ? b.destinos.slice(0, 15) : []) {
    const ciudad = texto(d && d.ciudad, 60);
    const noches = Number(d && d.noches);
    if (!ciudad) continue;
    if (!Number.isInteger(noches) || noches < 0 || noches > 60) { errores.push(`noches en ${ciudad}: entero de 0 a 60`); continue; }
    destinos.push({ ciudad, noches });
  }
  if (!destinos.length) errores.push('falta al menos un destino');
  const cat = b.categoria_hotel || null;
  if (cat && ![...CATEGORIAS, 'sin_hotel'].includes(cat)) errores.push('categoría de hotel no válida');
  const servicios = (Array.isArray(b.servicios) ? b.servicios : []).map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 40);
  const excursiones = (Array.isArray(b.excursiones) ? b.excursiones : String(b.excursiones || '').split(/[,\n;]+/)).map((x) => texto(x, 80)).filter(Boolean).slice(0, 20);
  // Traslados y trenes pedidos: [{ que, dia|null, modalidad PRI|GRU }]
  const traslados = (Array.isArray(b.traslados) ? b.traslados : []).slice(0, 15).map((t) => {
    const dia = Number(t && t.dia);
    return { que: texto(t && t.que, 120), dia: Number.isInteger(dia) && dia >= 1 && dia <= 90 ? dia : null, modalidad: String(t && t.modalidad || '').toUpperCase() === 'GRU' ? 'GRU' : 'PRI' };
  }).filter((t) => t.que);
  const lead = b.lead_id === undefined || b.lead_id === null || b.lead_id === '' ? null : Number(b.lead_id);
  if (lead !== null && !Number.isInteger(lead)) errores.push('lead no válido');
  const entero = (v) => (v === undefined || v === null || v === '' ? null : Number(v));
  const dias = entero(b.dias);
  if (dias !== null && (!Number.isInteger(dias) || dias < 1 || dias > 90)) errores.push('días: un entero de 1 a 90');
  const conversacion = entero(b.conversacion_id);
  if (conversacion !== null && !Number.isInteger(conversacion)) errores.push('conversación no válida');
  const origen = ['inbox', 'manual', 'chat', 'excel', 'web'].includes(b.origen) ? b.origen : 'manual';
  const tentativa = b.fecha_tentativa ? 1 : 0;
  // Los cuatro datos sin los que no hay itinerario ni tarifa (pedido desde el inbox): destinos, días, personas, fecha.
  if (origen === 'inbox') {
    if (!dias) errores.push('falta la cantidad de días');
    if (!fi) errores.push('falta la fecha (o una fecha tentativa)');
  }
  if (tentativa && !fi) errores.push('la fecha tentativa necesita un día elegido');
  // Sin fecha de fin, sale de la de inicio y los días.
  const fin = ff || (fi && dias ? new Date(Date.parse(fi + 'T12:00:00Z') + (dias - 1) * 86400e3).toISOString().slice(0, 10) : null);
  return { errores, d: { nombre, pais: texto(b.pais, 60), fecha_inicio: fi, fecha_fin: fin, pasajeros, adultos, menores, destinos, categoria_hotel: cat, servicios, excursiones, traslados, pedidos_especiales: texto(b.pedidos_especiales, 2000), lead_id: lead, dias, fecha_tentativa: tentativa, conversacion_id: conversacion, origen, paquete_web_id: texto(b.paquete_web_id, 80) || null } };
}

// Lo que impide aprobar ("Te falta"): líneas sin precio, ilustraciones (destino que la web no tiene), hoteles y servicios
// de ejemplo (tarifa de prueba), precios web sin confirmar y el precio del paquete sin confirmar.
// Los avisos del armado van en la lista para revisar, pero no bloquean (no hay nada que "resolver" en ellos).
// items: [{ tipo, linea_id, dia, texto, bloquea }] para el bloque "Te falta" del panel (cada ítem salta a su línea).
// fechaPasada = texto de avisoFechaPasada, si el viaje empieza antes de hoy: va primero, porque de ahí salen casi todos los "sin tarifa".
export function pendientesDe(cot, lineas, tot, fechaPasada = null) {
  const items = [];
  const it = (tipo, l, txt, bloquea = true) => items.push({ tipo, linea_id: l ? l.id : null, dia: l ? l.dia ?? null : null, texto: txt, bloquea });
  if (fechaPasada) it('fecha', null, `${fechaPasada} Con esa fecha no se aplican las tarifas: corregila en el pedido y los precios se cargan solos.`);
  for (const l of lineas) {
    const nombre = l.descripcion || 'Línea';
    if (l.problema) it('sin_precio', l, `${nombre}: ${l.problema}`);
    else if (l.es_ilustrativa && l.origen_precio === 'ilustrativa') it('ilustrativa', l, `${nombre}: ilustración, la web no tiene este destino. Armalo y ponele precio.`);
    else if (l.es_ilustrativa && !l.pisado_neto && !l.pisado_venta) it('ejemplo', l, `${nombre}: ${l.tipo === 'hotel' ? 'hotel' : 'tarifa'} de ejemplo. Elegí uno real o poné el precio.`);
    if (l.sin_confirmar) it('sin_confirmar', l, l.origen_precio === 'pedido' ? `${nombre}: lo pidió el cliente y no está en el tarifario. Poné el precio.` : `${nombre}: precio de la web sin confirmar.`);
  }
  for (const l of lineas) if (l.aviso_edad) it('aviso', l, `${l.descripcion || 'Línea'}: ${l.aviso_edad}`, false);
  if (tot.modo === 'paquete_web' && !cot.paquete_web_confirmado) it('paquete_web', null, 'El precio del paquete de la web, sin confirmar.');
  for (const a of (Array.isArray(cot.avisos) ? cot.avisos : parse(cot.avisos, []))) it('aviso', null, String(a), false);
  const n = (t) => items.filter((x) => x.tipo === t).length;
  const total = items.filter((x) => x.bloquea).length;
  return { ilustrativas: n('ilustrativa'), ejemplo: n('ejemplo'), sin_confirmar: n('sin_confirmar'), paquete_web: n('paquete_web'), sin_precio: n('sin_precio'), fecha: n('fecha'), avisos: n('aviso'), total, items };
}

const firmaLinea = (l) => [l.tipo, l.servicio_id ?? '', l.hotel_id ?? '', l.descripcion ?? '', l.habitacion ?? '', l.venta_cent].join('|');
// Lo que el setter no decide solo (27/12/2026): 6 personas o más, precios puestos a mano (descuento, o algo que no está
// en el cotizador ni en el catálogo) y un margen más bajo que el de la configuración. Con algo de esto aprueba Goat o Álvaro.
// - Lo que ya estaba igual en una versión aprobada no se vuelve a pedir. El grupo grande sí: pudo crecer después.
// - Un vuelo con su número no es excepción por tener el neto cargado: las tarifas aéreas nunca están en el cotizador.
export const PAX_CON_OK = 6;
export function excepcionesDe(lineas, pedido, config, aprobadas = []) {
  const ya = new Set((aprobadas || []).map(firmaLinea)), motivos = [];
  if (Number(pedido.pasajeros) >= PAX_CON_OK) motivos.push(`son ${pedido.pasajeros} personas`);
  for (const l of lineas) {
    if (ya.has(firmaLinea(l))) continue;
    const n = l.descripcion || 'Línea', plata = l.neto_cent || l.venta_cent || l.pisado_venta;
    const vuelo = !!String(l.numero_vuelo || '').trim() && !l.pisado_venta;
    if (!vuelo && plata && (l.tipo === 'manual' || l.pisado_neto || l.pisado_venta)) motivos.push(`${n}: precio puesto a mano`);
    else if (l.margen_fijo != null && Number(l.margen_fijo) < Number(config.margen_pct)) motivos.push(`${n}: margen más bajo (${l.margen_fijo} %)`);
  }
  return motivos;
}

// ---------- cotización: recalcular y ver ----------
const CAMPOS_CALCULADOS = ['tarifa_id', 'neto_unit_cent', 'moneda', 'neto_cent', 'venta_cent', 'margen_pct', 'precio_es_venta', 'es_ilustrativa', 'problema', 'desglose', 'aviso_edad', 'ajuste_hab', 'recargo_mp_cent'];

// Recalcula todas las líneas (menos lo pisado), guarda lo que cambió y devuelve la vista completa.
export async function vistaCotizacion(env, cotId, { catalogo = null } = {}) {
  await asegurarEsquemaEdad(env);
  const [c, p, ls] = await env.DB.batch([
    env.DB.prepare(`SELECT * FROM ct_cotizaciones WHERE id = ?`).bind(cotId),
    env.DB.prepare(`SELECT * FROM ct_pedidos WHERE id = (SELECT pedido_id FROM ct_cotizaciones WHERE id = ?)`).bind(cotId),
    env.DB.prepare(`SELECT * FROM ct_lineas WHERE cotizacion_id = ? ORDER BY dia, orden, id`).bind(cotId),
  ]);
  const cot = c.results[0];
  if (!cot) return null;
  const pedido = pedidoDe(p.results[0]);
  const viajeros = viajerosDe(pedido);
  const config = parse(cot.config_json, {});
  const editable = EDITABLES.includes(cot.estado);
  let lineas = ls.results;
  const stmts = [];
  if (editable) {
    catalogo = catalogo || await cargarCatalogo(env);
    lineas = lineas.map((l) => {
      const n = precioLinea(l, { catalogo, config: { ...config, tipo_pax: pedido.tipo_pax || tipoPaxDe(pedido.pais) }, pax: pedido.pasajeros, viajeros });
      if (CAMPOS_CALCULADOS.some((k) => (n[k] ?? null) !== (l[k] ?? null))) {
        stmts.push(env.DB.prepare(`UPDATE ct_lineas SET ${CAMPOS_CALCULADOS.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...CAMPOS_CALCULADOS.map((k) => n[k] ?? null), l.id));
      }
      return n;
    });
  }
  const tot = totales(lineas, { pax: pedido.pasajeros, config, modo: cot.precio_modo, paquete_web_cent: cot.paquete_web_cent, viajeros });
  const prueba = editable ? (usaPrueba(lineas, config) ? 1 : 0) : cot.usa_prueba;
  if (editable && (cot.total_neto_cent !== tot.neto_cent || cot.total_venta_cent !== tot.venta_cent || cot.usa_prueba !== prueba || cot.problemas !== tot.problemas)) {
    stmts.push(env.DB.prepare(`UPDATE ct_cotizaciones SET total_neto_cent = ?, total_venta_cent = ?, usa_prueba = ?, problemas = ?, actualizado_en = ${ahora} WHERE id = ?`)
      .bind(tot.neto_cent, tot.venta_cent, prueba, tot.problemas, cotId));
  }
  if (stmts.length) await env.DB.batch(stmts);
  const { token_hash, ...publica } = cot;
  const pendientes = pendientesDe(cot, lineas, tot, editable ? avisoFechaPasada(pedido.fecha_inicio) : null);
  // Las líneas de la última versión aprobada (para las excepciones) y las fotos no dependen entre sí.
  const [{ results: aprobadas }, conFoto] = await Promise.all([
    editable ? env.DB.prepare(`SELECT * FROM ct_lineas WHERE cotizacion_id = (SELECT id FROM ct_cotizaciones WHERE pedido_id = ? AND id != ? AND aprobada_en IS NOT NULL ORDER BY version DESC LIMIT 1)`).bind(cot.pedido_id, cotId).all() : { results: [] },
    conFotos(env, lineas),
  ]);
  lineas = conFoto;
  return {
    cotizacion: { ...publica, total_neto_cent: tot.neto_cent, total_venta_cent: tot.venta_cent, usa_prueba: prueba, problemas: tot.problemas, config: config, avisos: parse(cot.avisos, []), editable, tiene_link: !!token_hash },
    pedido, lineas, totales: tot,
    pendientes, excepciones: editable ? excepcionesDe(lineas, pedido, config, aprobadas) : [],
  };
}

// Foto interna de cada línea (solo para el equipo, en Itinerario y Precios): hotel y traslado, siempre la misma;
// actividades, la del día de la web o la primera de la ficha del tour (vía la línea o su servicio). Sin foto: null.
export const FOTO_HOTEL = '/p-assets/ct-hotel.jpg', FOTO_TRASLADO = '/p-assets/ct-traslado.jpg';
export const FOTO_AVION = 'https://images.unsplash.com/photo-1436491865332-7a61a109cc05?w=1600&q=80&auto=format&fit=crop';
// Vuelo escrito a mano ("Avión Lima → Cusco") o traslado manual con flecha: van con su foto fija, no con la de una ficha.
const esVueloLinea = (l) => /^(avi[oó]n|vuelo)\b/i.test(String(l.descripcion || '').trim());
const esTrasladoManual = (l) => l.tipo === 'manual' && !l.web_producto_id && /(→|->)/.test(l.descripcion || '');
// Actividades de un día de la ficha: los títulos de sus pasos, sin horarios ni repetidos.
export function actividadesDePasos(pasos) {
  const xs = parse(pasos, []);
  if (!Array.isArray(xs)) return [];
  const out = [];
  for (const p of xs) { const t = String((p && p.titulo) || '').replace(/\s+/g, ' ').trim(); if (t && !out.includes(t)) out.push(t); }
  return out;
}
async function conFotos(env, lineas) {
  const fija = (l) => l.tipo === 'hotel' ? FOTO_HOTEL : esVueloLinea(l) ? FOTO_AVION : (l.tipo === 'traslado' || esTrasladoManual(l)) ? FOTO_TRASLADO : null;
  const otras = lineas.filter((l) => !fija(l));
  if (!otras.length) return lineas.map((l) => ({ ...l, foto: fija(l) }));
  const sIds = [...new Set(otras.map((l) => l.servicio_id).filter(Boolean))];
  const webDe = new Map(), datosServ = new Map();
  if (sIds.length) {
    const r = await env.DB.prepare(`SELECT id, web_id, web_dia, duracion FROM ct_servicios WHERE id IN (${sIds.map(() => '?').join(',')})`).bind(...sIds).all();
    for (const x of r.results) { datosServ.set(x.id, x); if (x.web_id) webDe.set(x.id, x.web_id); }
  }
  // Sin ficha unida (servicio sin web_id o línea a mano): se busca la ficha de la web por el nombre.
  const sinFicha = otras.filter((l) => !l.web_producto_id && !webDe.get(l.servicio_id));
  const adivinada = new Map();
  if (sinFicha.length) {
    const prods = (await env.DB.prepare(`SELECT id, nombre, dias, activo FROM ct_web_productos WHERE activo = 1`).all()).results;
    for (const l of sinFicha) {
      const s = datosServ.get(l.servicio_id);
      const p = mejorFicha(l.descripcion, diasDeDuracion((s && s.duracion) || l.descripcion), prods);
      if (p) adivinada.set(l.id, p.id);
    }
  }
  const wId = (l) => l.web_producto_id || webDe.get(l.servicio_id) || adivinada.get(l.id) || null;
  const wIds = [...new Set(otras.map(wId).filter(Boolean))];
  const fichas = new Map(), dias = new Map(), ciudades = new Map(), fichaDias = new Map();
  if (wIds.length) {
    const q = wIds.map(() => '?').join(',');
    const [f, d] = await env.DB.batch([
      env.DB.prepare(`SELECT id, fotos FROM ct_web_productos WHERE id IN (${q})`).bind(...wIds),
      env.DB.prepare(`SELECT producto_id, dia, foto, ciudad, titulo, pasos FROM ct_web_dias WHERE producto_id IN (${q})`).bind(...wIds),
    ]);
    for (const x of f.results) { const fs = parse(x.fotos, []).filter((u) => /^https:\/\//.test(u)); if (fs.length) fichas.set(x.id, fs[0]); }
    for (const x of d.results) {
      if (/^https:\/\//.test(x.foto || '')) dias.set(`${x.producto_id}|${x.dia}`, x.foto);
      if (x.ciudad) ciudades.set(`${x.producto_id}|${x.dia}`, x.ciudad);
      fichaDias.set(`${x.producto_id}|${x.dia}`, { titulo: String(x.titulo || '').trim(), actividades: actividadesDePasos(x.pasos) });
    }
  }
  return lineas.map((l) => {
    const f = fija(l);
    if (f) return { ...l, foto: f };
    const w = wId(l);
    // fotos_dias: la foto de cada día de la ficha desde este (una actividad de 2D/1N muestra la del día 2 en el día siguiente).
    const serv = datosServ.get(l.servicio_id), d0 = l.web_dia || (serv && serv.web_dia && serv.web_id === w ? serv.web_dia : 1), fotosDias = [];
    // dias_ficha: el título y las actividades (títulos de los pasos, sin horarios) de cada día de la ficha desde este,
    // para que el Itinerario muestre qué se hace cada día de un paquete y no solo "día 3 de 8".
    const diasFicha = [];
    if (w) for (let k = 0; k < 15; k++) { const key = `${w}|${d0 + k}`; if (!dias.has(key) && !ciudades.has(key) && !fichaDias.has(key)) break; if (k < 8) fotosDias.push(dias.get(key) || null); diasFicha.push(fichaDias.get(key) || null); }
    // ciudad_web: la ciudad de ese día en la ficha de la web (paquetes): dice dónde está el viaje cada día.
    return { ...l, foto: (w && (dias.get(`${w}|${d0}`) || dias.get(`${w}|1`) || fichas.get(w))) || null, fotos_dias: fotosDias, dias_ficha: diasFicha,
      ciudad_web: (w && l.web_dia && ciudades.get(`${w}|${l.web_dia}`)) || null };
  });
}

async function crearCotizacion(env, pedido, por, { version = 1, lineas = null, catalogo = null, extra = {} } = {}) {
  catalogo = catalogo || await cargarCatalogo(env);
  await asegurarEsquemaEdad(env);
  const config = await configActual(env);
  let avisos = extra.avisos || [];
  if (!lineas) {
    const a = armarBorrador(pedido, catalogo); lineas = a.lineas; avisos = [...avisos, ...a.avisos];
    const t = lineasTraslados({ pedido, catalogo, orden: lineas.length });
    lineas = [...lineas, ...t.lineas].sort((x, y) => (x.dia - y.dia) || (x.orden - y.orden)); avisos = [...avisos, ...t.avisos];
  }
  const r = await env.DB.prepare(`INSERT INTO ct_cotizaciones (pedido_id, version, estado, config_json, avisos, creado_por, variante, precio_modo, paquete_web_cent, paquete_web_confirmado) VALUES (?, ?, 'borrador', ?, ?, ?, ?, ?, ?, 0)`)
    .bind(pedido.id, version, JSON.stringify(config), JSON.stringify(avisos), por, extra.variante || null, extra.precio_modo || 'componentes', extra.paquete_web_cent ?? null).run();
  const cotId = r.meta.last_row_id;
  if (lineas.length) await env.DB.batch(lineas.map((l) => insertarLinea(env, cotId, l)));
  return cotId;
}

const COLS_LINEA = ['dia', 'orden', 'fecha', 'tipo', 'servicio_id', 'hotel_id', 'descripcion', 'pasajeros', 'cantidad', 'habitacion', 'unidades',
  'neto_cent', 'venta_cent', 'margen_fijo', 'pisado_neto', 'pisado_venta', 'nota',
  'precio_es_venta', 'es_ilustrativa', 'origen_precio', 'sin_confirmar', 'web_producto_id', 'web_dia', 'horario', 'modalidad',
  'aerolinea', 'hora_salida', 'hora_llegada', 'numero_vuelo', 'circuito_mp', 'hoteles_paquete', 'recargo_mp_cent', 'vuelo_estimado'];
// Noches de alojamiento que trae una actividad (2D/1N = 1), con su servicio del catálogo.
async function nochesDeLinea(env, l) {
  if (!l || l.tipo === 'hotel' || !l.dia) return 0;
  const s = l.servicio_id ? await env.DB.prepare(`SELECT noches_incluidas, duracion FROM ct_servicios WHERE id = ?`).bind(l.servicio_id).first() : null;
  return nochesIncluidasDe(s, l);
}
// Corta el hotel en las noches que ya trae la actividad ('quitar') o lo vuelve a unir cuando la actividad se va ('devolver').
async function ajustarHotel(env, cotId, accion, desde, n) {
  if (!n || !desde) return;
  const hoteles = (await env.DB.prepare(`SELECT * FROM ct_lineas WHERE cotizacion_id = ? AND tipo = 'hotel' ORDER BY dia, id`).bind(cotId).all()).results;
  const r = (accion === 'quitar' ? quitarNochesHotel : devolverNochesHotel)(hoteles, desde, n);
  const st = [
    ...r.cambiadas.map((h) => env.DB.prepare(`UPDATE ct_lineas SET dia = ?, fecha = ?, cantidad = ?, descripcion = ?, neto_cent = ?, venta_cent = ? WHERE id = ?`).bind(h.dia, h.fecha, h.cantidad, h.descripcion, h.neto_cent, h.venta_cent, h.id)),
    ...r.borradas.map((h) => env.DB.prepare(`DELETE FROM ct_lineas WHERE id = ?`).bind(h.id)),
    ...r.nuevas.map((h) => insertarLinea(env, cotId, h)),
  ];
  if (st.length) await env.DB.batch(st);
}

const insertarLinea = (env, cotId, l) => env.DB.prepare(`INSERT INTO ct_lineas (cotizacion_id, ${COLS_LINEA.join(', ')}) VALUES (?, ${COLS_LINEA.map(() => '?').join(', ')})`)
  .bind(cotId, ...COLS_LINEA.map((k) => l[k] ?? (['pisado_neto', 'pisado_venta', 'neto_cent', 'venta_cent', 'precio_es_venta', 'es_ilustrativa', 'sin_confirmar'].includes(k) ? 0 : k === 'origen_precio' ? 'tarifario' : ['cantidad', 'unidades', 'pasajeros'].includes(k) ? 1 : k === 'orden' ? 0 : null)));

export async function cambiarEstado(env, pedidoId, estado, por, nota = null) {
  return env.DB.batch([
    // propuesta_en = la PRIMERA vez que pasa a 'enviada' (calificado en Objetivos, migración 098); no se pisa después.
    env.DB.prepare(`UPDATE ct_pedidos SET estado = ?, estado_desde = ${ahora}, actualizado_en = ${ahora},
      propuesta_en = CASE WHEN ? = 'enviada' THEN coalesce(propuesta_en, ${ahora}) ELSE propuesta_en END WHERE id = ?`).bind(estado, estado, pedidoId),
    env.DB.prepare(`INSERT INTO ct_pedido_estados (pedido_id, estado, por, nota) VALUES (?, ?, ?, ?)`).bind(pedidoId, estado, por, nota),
  ]);
}

// Probabilidad de reservar (migración 098). La pone SOLO una persona, nunca la IA, y solo con la propuesta ya enviada.
export const PROBABILIDADES = ['muy', 'probable', 'poco', 'no'];
export async function probabilidadPedido(env, id, valor, por) {
  const v = valor || null;
  if (v !== null && !PROBABILIDADES.includes(v)) return json({ error: 'probabilidad inválida' }, 400);
  const p = await env.DB.prepare(`SELECT id, lead_id, propuesta_en FROM ct_pedidos WHERE id = ?`).bind(id).first();
  if (!p) return json({ error: 'No existe' }, 404);
  if (!p.propuesta_en) return json({ error: 'La probabilidad se marca después de enviar la primera propuesta' }, 409);
  await env.DB.prepare(`UPDATE ct_pedidos SET probabilidad = ?, probabilidad_por = ?, probabilidad_en = ${ahora} WHERE id = ?`).bind(v, v ? (por || 'equipo') : null, id).run();
  // Los chats del lead muestran el chip: que el panel los vuelva a pedir.
  if (p.lead_id) await env.DB.prepare(`UPDATE waweb_chats SET actualizado_en = ? WHERE lead_id = ?`).bind(Date.now(), p.lead_id).run().catch(() => {});
  return json({ ok: true, id: p.id, lead_id: p.lead_id, probabilidad: v });
}

const ultimaCotizacion = (env, pedidoId) => env.DB.prepare(`SELECT * FROM ct_cotizaciones WHERE pedido_id = ? ORDER BY version DESC LIMIT 1`).bind(pedidoId).first();

// ---------- armado automático (Fase 3) ----------
export async function cargarWeb(env) {
  const [p, d] = await env.DB.batch([
    env.DB.prepare(`SELECT * FROM ct_web_productos WHERE activo = 1`),
    env.DB.prepare(`SELECT w.* FROM ct_web_dias w JOIN ct_web_productos p ON p.id = w.producto_id WHERE p.activo = 1 ORDER BY w.producto_id, w.dia`),
  ]);
  const dias = new Map();
  for (const x of d.results) (dias.get(x.producto_id) || dias.set(x.producto_id, []).get(x.producto_id)).push(x);
  return p.results.map((x) => ({ ...x, ciudades: parse(x.ciudades, []), dias_detalle: dias.get(x.id) || [] }));
}

// Arma el itinerario del pedido y deja las cotizaciones (una, o dos si los días no alcanzan: A y B).
// Sin lectura de la web cargada, o con servicios elegidos a mano, queda el borrador de siempre.
async function generarCotizaciones(env, pedido, por, version0 = 1) {
  const catalogo = await cargarCatalogo(env);
  const web = await cargarWeb(env);
  let variantes = null, falla = null;
  if (web.length && !(pedido.servicios || []).length) {
    try {
      const reglas = indexarReglas((await env.DB.prepare(`SELECT * FROM ct_reglas`).all()).results);
      const r = await armarItinerario({ pedido, catalogo, web, reglas, elegir: elegirConIA(env) });
      variantes = r.variantes;
      // Había tours escritos como destino: el pedido queda con las ciudades y las excursiones que corresponden.
      if (r.corregido) {
        pedido = { ...pedido, ...r.corregido };
        await env.DB.prepare(`UPDATE ct_pedidos SET destinos = ?, excursiones = ? WHERE id = ?`).bind(JSON.stringify(pedido.destinos), JSON.stringify(pedido.excursiones), pedido.id).run();
      }
    } catch (e) { falla = `El armado automático falló (${String(e.message || e).slice(0, 80)}): quedó el borrador básico.`; }
  }
  if (!variantes || !variantes.length) return [await crearCotizacion(env, pedido, por, { version: version0, catalogo, extra: { avisos: falla ? [falla] : [] } })];
  const ids = [];
  let v = version0;
  for (const vr of variantes) {
    ids.push(await crearCotizacion(env, pedido, por, { version: v++, lineas: vr.lineas, catalogo, extra: { variante: vr.variante, precio_modo: vr.precio_modo, paquete_web_cent: vr.paquete_web_cent, avisos: vr.avisos } }));
  }
  await env.DB.prepare(`UPDATE ct_pedidos SET paquete_web_id = ? WHERE id = ?`).bind(variantes[0].paquete_web_id || null, pedido.id).run();
  return ids;
}

// ¿Esta versión es de la ronda vigente? (la última, o la A de un par A/B todavía abierto)
export async function esVigente(env, cot) {
  const ult = await ultimaCotizacion(env, cot.pedido_id);
  if (!ult) return false;
  if (ult.id === cot.id) return true;
  return ult.variante === 'B' && cot.variante === 'A' && cot.version === ult.version - 1;
}
// La otra variante del par, si sigue abierta.
export async function hermana(env, cot) {
  if (!cot.variante) return null;
  const v = cot.variante === 'A' ? cot.version + 1 : cot.version - 1;
  const h = await env.DB.prepare(`SELECT * FROM ct_cotizaciones WHERE pedido_id = ? AND version = ? AND variante = ? AND estado != 'reemplazada'`).bind(cot.pedido_id, v, cot.variante === 'A' ? 'B' : 'A').first();
  return h || null;
}

// ---------- endpoints ----------
// De quién es la pelota: en revisión la tiene el cotizador (Álvaro); en cualquier otro estado, el equipo.
export const duenoDe = (estado) => (estado === 'en_revision' ? 'cotizador' : 'equipo');

export async function listarPedidos(env) {
  const r = await env.DB.prepare(`SELECT p.id, p.nombre, p.pais, p.fecha_inicio, p.fecha_fin, p.fecha_tentativa, p.dias, p.origen, p.pasajeros, p.destinos, p.estado, p.estado_desde, p.creado_en, p.creado_por,
      p.urgente, p.nota_pase, p.pasado_en,
      p.propuesta_en, p.probabilidad,
      c.id AS cotizacion_id, c.version, c.estado AS cot_estado, c.total_venta_cent, c.usa_prueba, c.problemas, c.revisor, c.notas_alvaro,
      (SELECT COUNT(*) FROM ct_lineas l WHERE l.cotizacion_id = c.id AND (l.problema IS NOT NULL OR l.sin_confirmar = 1 OR (l.es_ilustrativa = 1 AND l.pisado_neto = 0 AND l.pisado_venta = 0)))
        + CASE WHEN c.precio_modo = 'paquete_web' AND c.paquete_web_confirmado = 0 THEN 1 ELSE 0 END
        + CASE WHEN p.fecha_inicio < date('now', '-5 hours') THEN 1 ELSE 0 END AS pendientes
    FROM ct_pedidos p
    LEFT JOIN ct_cotizaciones c ON c.id = (SELECT id FROM ct_cotizaciones WHERE pedido_id = p.id ORDER BY version DESC LIMIT 1)
    ORDER BY p.estado_desde DESC LIMIT 300`).all();
  return json({ pedidos: r.results.map((p) => ({ ...p, destinos: parse(p.destinos, []), dueno: duenoDe(p.estado) })), ahora: new Date().toISOString() });
}

// Chat del cliente para el pedido (solo lectura; también lo ve el cotizador). Sin notas internas.
export async function chatDePedido(env, id) {
  const p = await env.DB.prepare(`SELECT conversacion_id, lead_id FROM ct_pedidos WHERE id = ?`).bind(id).first();
  if (!p) return json({ error: 'No existe' }, 404);
  // numero + qr: a dónde sale la propuesta por el WhatsApp del QR (ct-propuestas.js › enviarPropuesta).
  const soloNumero = (v) => { const d = String(v || '').replace(/[\s()+.-]/g, ''); return /^\d{8,15}$/.test(d) ? d : ''; };
  const lead = p.lead_id ? await env.DB.prepare(`SELECT whatsapp FROM leads WHERE id = ?`).bind(p.lead_id).first() : null;
  const qr = await puenteActivo(env).catch(() => false);
  // El chat del QR (pestaña WhatsApp del CRM): "Ir al chat del cliente" abre ese, no el Inbox de Kapso.
  const jid = p.lead_id ? (await env.DB.prepare(`SELECT jid FROM waweb_chats WHERE lead_id = ? AND es_grupo = 0 ORDER BY ultimo_ts DESC LIMIT 1`).bind(p.lead_id).first().catch(() => null))?.jid || null : null;
  let convId = p.conversacion_id;
  if (!convId && p.lead_id) convId = (await env.DB.prepare(`SELECT id FROM wa_conversaciones WHERE lead_id = ? ORDER BY actualizado_en DESC LIMIT 1`).bind(p.lead_id).first())?.id || null;
  if (!convId) return json({ mensajes: [], conversacion_id: null, jid, numero: soloNumero(lead && lead.whatsapp), qr });
  const r = await env.DB.prepare(`SELECT * FROM (SELECT id, direccion, autor, tipo, texto, transcripcion, creado_en FROM wa_mensajes
      WHERE conversacion_id = ? AND tipo <> 'nota' ORDER BY creado_en DESC, id DESC LIMIT 80) ORDER BY creado_en, id`).bind(convId).all();
  const conv = await env.DB.prepare(`SELECT wa_id, ventana_hasta FROM wa_conversaciones WHERE id = ?`).bind(convId).first();
  return json({ mensajes: r.results, conversacion_id: convId, jid, wa_id: conv?.wa_id || null, ventana_abierta: !!(conv && conv.ventana_hasta && conv.ventana_hasta > new Date().toISOString()),
    numero: soloNumero(conv && conv.wa_id) || soloNumero(lead && lead.whatsapp), qr });
}

// Pedidos de un lead o de un chat del inbox (el chip de estado y el link del pase).
export async function pedidosDe(env, leadId, convId) {
  const r = await env.DB.prepare(`SELECT p.id, p.nombre, p.estado, p.estado_desde, p.fecha_inicio, p.fecha_tentativa, p.origen, p.propuesta_en, p.probabilidad,
      c.id AS cotizacion_id, c.version, c.estado AS cot_estado, c.total_venta_cent, c.usa_prueba
    FROM ct_pedidos p
    LEFT JOIN ct_cotizaciones c ON c.id = (SELECT id FROM ct_cotizaciones WHERE pedido_id = p.id ORDER BY version DESC LIMIT 1)
    WHERE (? IS NOT NULL AND p.lead_id = ?) OR (? IS NOT NULL AND p.conversacion_id = ?)
    ORDER BY p.id DESC LIMIT 20`).bind(leadId, leadId, convId, convId).all();
  return json({ pedidos: r.results });
}

async function insertarPedido(env, d, por) {
  await asegurarEsquemaEdad(env);
  const r = await env.DB.prepare(`INSERT INTO ct_pedidos (lead_id, nombre, pais, fecha_inicio, fecha_fin, pasajeros, adultos, menores, destinos, servicios, categoria_hotel, pedidos_especiales, creado_por, dias, fecha_tentativa, conversacion_id, origen, excursiones, traslados, paquete_web_id, plan)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(d.lead_id, d.nombre, d.pais, d.fecha_inicio, d.fecha_fin, d.pasajeros, d.adultos, JSON.stringify(d.menores), JSON.stringify(d.destinos), JSON.stringify(d.servicios), d.categoria_hotel, d.pedidos_especiales, por, d.dias, d.fecha_tentativa, d.conversacion_id, d.origen, JSON.stringify(d.excursiones), JSON.stringify(d.traslados), d.paquete_web_id || null, d.plan ? JSON.stringify(d.plan) : null).run();
  const id = r.meta.last_row_id;
  await env.DB.prepare(`INSERT INTO ct_pedido_estados (pedido_id, estado, por) VALUES (?, 'nuevo', ?)`).bind(id, por).run();
  return id;
}

// ---------- Pre-pedido (día por día) ----------
// El plan manda: de él salen destinos, días, excursiones, hotel y paquete. Devuelve { errores, d } como leerPedido.
export async function pedidoConPlan(env, body, base = {}) {
  await asegurarEsquemaEdad(env);
  const { errores: ep, plan } = leerPlan(body.plan || {});
  if (ep.length) return { errores: ep, d: null };
  const [catalogo, web, rutas] = [await cargarCatalogo(env), await cargarWeb(env), await cargarRutas(env)];
  const er = revisarPlan(plan, { catalogo, web, rutas });
  if (er.length) return { errores: er, d: null };
  const { errores, d } = leerPedido({ ...base, ...body, destinos: destinosDePlan(plan), dias: plan.dias.length, excursiones: excursionesDePlan(plan, { catalogo, web }),
    traslados: [], servicios: [], categoria_hotel: plan.hoteles ? plan.nivel : 'sin_hotel', paquete_web_id: plan.paquete_web_id });
  return { errores, d: errores.length ? null : { ...d, plan }, catalogo, web };
}
export async function cargarRutas(env) {
  try { return (await env.DB.prepare(`SELECT * FROM ct_rutas ORDER BY desde, hasta`).all()).results; } catch { return []; }
}
// Arma la cotización (una sola) desde el plan del pedido.
async function cotizacionDesdePlan(env, pedido, por, { version = 1, catalogo = null, web = null } = {}) {
  catalogo = catalogo || await cargarCatalogo(env);
  web = web || await cargarWeb(env);
  const reglas = indexarReglas((await env.DB.prepare(`SELECT * FROM ct_reglas`).all()).results);
  const r = armarDesdePlan({ pedido, plan: pedido.plan, catalogo, web, rutas: await cargarRutas(env), reglas });
  const id = await crearCotizacion(env, pedido, por, { version, lineas: r.lineas, catalogo, extra: { precio_modo: r.precio_modo, paquete_web_cent: r.paquete_web_cent, avisos: r.avisos } });
  await env.DB.prepare(`UPDATE ct_pedidos SET paquete_web_id = ? WHERE id = ?`).bind(r.precio_modo === 'paquete_web' ? r.paquete_web_id : (pedido.plan.paquete_web_id || null), pedido.id).run();
  return id;
}

export async function crearPedido(env, body, por) {
  if (body && body.plan) {
    const { errores, d, catalogo, web } = await pedidoConPlan(env, body);
    if (errores.length) return json({ error: errores.join('; '), errores }, 400);
    const pasada = avisoFechaPasada(d.fecha_inicio);
    if (pasada) return json({ error: pasada }, 400);
    const id = await insertarPedido(env, d, por);
    const cid = await cotizacionDesdePlan(env, { ...d, id }, 'sistema', { catalogo, web });
    await cambiarEstado(env, id, 'borrador_listo', 'sistema', 'Versión 1 armada desde el Pre-pedido');
    await vistaCotizacion(env, cid, { catalogo });
    return json({ ok: true, id, cotizacion_id: cid, cotizaciones: [cid] });
  }
  const { errores, d } = leerPedido(body);
  if (errores.length) return json({ error: errores.join('; ') }, 400);
  const pasada = avisoFechaPasada(d.fecha_inicio);
  if (pasada) return json({ error: pasada }, 400);
  const id = await insertarPedido(env, d, por);
  // El sistema arma el borrador solo.
  const ids = await generarCotizaciones(env, { ...d, id }, 'sistema');
  await cambiarEstado(env, id, 'borrador_listo', 'sistema', ids.length > 1 ? 'Dos borradores armados (A y B): los días no alcanzan' : 'Borrador armado automáticamente');
  for (const cid of ids) await vistaCotizacion(env, cid);
  return json({ ok: true, id, cotizacion_id: ids[0], cotizaciones: ids });
}

// Fase 5: cotización desde un Excel. Los precios son los del Excel (de venta, sin margen); no se arma itinerario ni se mira el tarifario.
// body = { pedido, lineas: [{ dia, descripcion, total_grupo_cent }] } (lo que devolvió /api/ct/leer-texto, ya revisado en el panel).
export async function crearPedidoExcel(env, body, por) {
  const { errores, d } = leerPedido({ ...(body.pedido || {}), origen: 'excel' });
  const filas = (Array.isArray(body.lineas) ? body.lineas : []).slice(0, 120).map((l) => ({
    dia: Number.isInteger(Number(l && l.dia)) && Number(l.dia) >= 1 && Number(l.dia) <= 90 ? Number(l.dia) : 1,
    descripcion: texto(l && l.descripcion, 200), cent: Math.round(Number(l && l.total_grupo_cent)),
    horario: texto(l && l.horario, 60), modalidad: l && ['PRI', 'GRU'].includes(String(l.modalidad || '').toUpperCase()) ? String(l.modalidad).toUpperCase() : null,
  })).filter((l) => l.descripcion && Number.isFinite(l.cent) && l.cent >= 0);
  if (!filas.length) errores.push('el Excel no trajo líneas con precio');
  if (errores.length) return json({ error: errores.join('; ') }, 400);
  const id = await insertarPedido(env, d, por);
  const lineas = filas.map((l, i) => ({
    dia: l.dia, orden: i, fecha: d.fecha_inicio ? new Date(Date.parse(d.fecha_inicio + 'T12:00:00Z') + (l.dia - 1) * 86400e3).toISOString().slice(0, 10) : null,
    tipo: 'manual', descripcion: l.descripcion, pasajeros: d.pasajeros, cantidad: 1, neto_cent: l.cent, precio_es_venta: 1,
    origen_precio: 'excel', horario: l.horario, modalidad: l.modalidad,
  }));
  const cid = await crearCotizacion(env, { ...d, id }, por, { lineas, extra: { avisos: ['Cotización importada de un Excel: los precios son los del Excel, sin margen. No se armó itinerario ni se miró el tarifario.'] } });
  await cambiarEstado(env, id, 'borrador_listo', por, 'Importado de un Excel');
  const v = await vistaCotizacion(env, cid);
  return json({ ok: true, id, cotizacion_id: cid, total_venta_cent: v.totales.venta_cent });
}

export async function verPedido(env, id) {
  const p = await env.DB.prepare(`SELECT * FROM ct_pedidos WHERE id = ?`).bind(id).first();
  if (!p) return json({ error: 'No existe' }, 404);
  const [est, cots] = await env.DB.batch([
    env.DB.prepare(`SELECT * FROM ct_pedido_estados WHERE pedido_id = ? ORDER BY id`).bind(id),
    env.DB.prepare(`SELECT id, version, estado, variante, precio_modo, paquete_web_cent, total_venta_cent, usa_prueba, problemas, avisos, aprobada_por, aprobada_en, creado_en FROM ct_cotizaciones WHERE pedido_id = ? ORDER BY version DESC`).bind(id),
  ]);
  const cotizaciones = cots.results.map((c, i, todas) => ({ ...c, avisos: parse(c.avisos, []), vigente: i === 0 || (todas[0].variante === 'B' && c.variante === 'A' && c.version === todas[0].version - 1) }));
  return json({ pedido: pedidoDe(p), estados: est.results, cotizaciones });
}

export async function editarPedido(env, id, body, por) {
  await asegurarEsquemaEdad(env);
  const actual = await env.DB.prepare(`SELECT * FROM ct_pedidos WHERE id = ?`).bind(id).first();
  if (!actual) return json({ error: 'No existe' }, 404);
  // Lo que el formulario no manda (conversación, origen, días, fecha tentativa) se conserva.
  const base = { menores: parse(actual.menores, []), conversacion_id: actual.conversacion_id, origen: actual.origen, dias: actual.dias, fecha_tentativa: actual.fecha_tentativa, traslados: parse(actual.traslados, []) };
  // Con plan (Pre-pedido) se guarda el plan y lo que sale de él. Sin plan, el plan guardado queda como estaba.
  // Los traslados cambiados a mano en el Itinerario viajan con el plan guardado: Rearmar los respeta aunque el Pre-pedido no los mande.
  const planGuardado = parse(actual.plan, null);
  const planBody = body && body.plan && !Array.isArray(body.plan.traslados_mano) && planGuardado && planGuardado.traslados_mano
    ? { ...body.plan, traslados_mano: planGuardado.traslados_mano } : body && body.plan;
  const conPlan = body && body.plan ? await pedidoConPlan(env, { ...body, plan: planBody }, base) : null;
  // Sin plan (formulario "Datos del pedido"): los días, la salida y las noches por destino no se editan acá,
  // salen del Itinerario (POST cotizaciones/:id/dias). La salida se recalcula con la fecha de llegada.
  let fijos = {};
  if (!conPlan) {
    const destinos = parse(actual.destinos, []);
    const ult = await ultimaCotizacion(env, id);
    const ls = ult ? (await env.DB.prepare(`SELECT dia FROM ct_lineas WHERE cotizacion_id = ?`).bind(ult.id).all()).results : [];
    const dias = diasDelViaje(destinos, ls);
    const fi = body && body.fecha_inicio ? aFecha(body.fecha_inicio) : null;
    fijos = { destinos, dias, fecha_fin: fi ? sumarDias(fi, dias - 1) : null };
  }
  const { errores, d } = conPlan || leerPedido({ ...base, ...body, ...fijos });
  if (errores.length) return json({ error: errores.join('; '), errores }, 400);
  // Un pedido viejo se puede seguir editando; lo que no se puede es ponerle una fecha que ya pasó.
  const pasada = d.fecha_inicio !== actual.fecha_inicio ? avisoFechaPasada(d.fecha_inicio) : null;
  if (pasada) return json({ error: pasada }, 400);
  await env.DB.prepare(`UPDATE ct_pedidos SET lead_id = ?, nombre = ?, pais = ?, fecha_inicio = ?, fecha_fin = ?, pasajeros = ?, adultos = ?, menores = ?, destinos = ?, servicios = ?, categoria_hotel = ?, pedidos_especiales = ?, dias = ?, fecha_tentativa = ?, conversacion_id = ?, origen = ?, excursiones = ?, traslados = ?, paquete_web_id = ?, actualizado_en = ${ahora} WHERE id = ?`)
    .bind(d.lead_id, d.nombre, d.pais, d.fecha_inicio, d.fecha_fin, d.pasajeros, d.adultos, JSON.stringify(d.menores), JSON.stringify(d.destinos), JSON.stringify(d.servicios), d.categoria_hotel, d.pedidos_especiales, d.dias, d.fecha_tentativa, d.conversacion_id, d.origen, JSON.stringify(d.excursiones), JSON.stringify(d.traslados),
      // El paquete de la web elegido solo cambia si el formulario lo manda (el del Inbox no lo trae).
      'paquete_web_id' in (body || {}) || conPlan ? d.paquete_web_id : actual.paquete_web_id, id).run();
  if (conPlan) await env.DB.prepare(`UPDATE ct_pedidos SET plan = ? WHERE id = ?`).bind(JSON.stringify(d.plan), id).run();
  // Si cambió la fecha de inicio, las fechas de las líneas de la cotización editable se corren con ella.
  const cot = await ultimaCotizacion(env, id);
  if (cot && EDITABLES.includes(cot.estado) && d.fecha_inicio && d.fecha_inicio !== actual.fecha_inicio) {
    await env.DB.prepare(`UPDATE ct_lineas SET fecha = date(?, '+' || (dia - 1) || ' days') WHERE cotizacion_id = ? AND dia IS NOT NULL`).bind(d.fecha_inicio, cot.id).run();
  }
  return json({ ok: true });
}

// Borra el pedido entero: propuestas, líneas, cotizaciones e historial de estados
// (las claves foráneas no tienen CASCADE), todo en un batch atómico.
export async function borrarPedido(env, id) {
  const p = await env.DB.prepare(`SELECT id FROM ct_pedidos WHERE id = ?`).bind(id).first();
  if (!p) return json({ error: 'No existe' }, 404);
  const cots = `SELECT id FROM ct_cotizaciones WHERE pedido_id = ?`;
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM ct_propuestas WHERE pedido_id = ?`).bind(id),
    env.DB.prepare(`DELETE FROM ct_cambios_precio WHERE entidad = 'linea' AND entidad_id IN (SELECT CAST(id AS TEXT) FROM ct_lineas WHERE cotizacion_id IN (${cots}))`).bind(id),
    env.DB.prepare(`DELETE FROM ct_lineas WHERE cotizacion_id IN (${cots})`).bind(id),
    env.DB.prepare(`DELETE FROM ct_cotizaciones WHERE pedido_id = ?`).bind(id),
    env.DB.prepare(`DELETE FROM ct_pedido_estados WHERE pedido_id = ?`).bind(id),
    env.DB.prepare(`DELETE FROM ct_pedidos WHERE id = ?`).bind(id),
  ]);
  return json({ ok: true });
}

export async function estadoPedido(env, id, body, por) {
  const estado = String(body.estado || '');
  if (!ESTADOS_PEDIDO.includes(estado)) return json({ error: 'estado no válido' }, 400);
  const p = await env.DB.prepare(`SELECT estado FROM ct_pedidos WHERE id = ?`).bind(id).first();
  if (!p) return json({ error: 'No existe' }, 404);
  if (p.estado === estado) return json({ ok: true });
  if (estado === 'enviada') {
    const cot = await ultimaCotizacion(env, id);
    if (!cot || cot.estado !== 'aprobada') return json({ error: 'Solo se puede marcar como enviada una cotización aprobada' }, 409);
  }
  await cambiarEstado(env, id, estado, por, texto(body.nota, 300));
  return json({ ok: true });
}

// Vuelve a armar el borrador desde el pedido (borra las líneas de la versión editable).
export async function rearmar(env, id, por, body = {}) {
  if (body && body.plan) return rearmarDesdePlan(env, id, body, por);
  const p = pedidoDe(await env.DB.prepare(`SELECT * FROM ct_pedidos WHERE id = ?`).bind(id).first());
  if (!p) return json({ error: 'No existe' }, 404);
  if (p.origen === 'excel') return json({ error: 'Este pedido viene de un Excel: se corrige editando sus líneas, no se vuelve a armar' }, 409);
  const cot = await ultimaCotizacion(env, id);
  if (cot && !EDITABLES.includes(cot.estado)) return json({ error: 'La última versión está aprobada: creá una versión nueva' }, 409);
  if (!cot) { const ids = await generarCotizaciones(env, p, por); return json({ ok: true, cotizacion_id: ids[0], cotizaciones: ids }); }
  // Ronda nueva: las versiones abiertas de la ronda vigente quedan reemplazadas y se arman las de ahora (una o A y B).
  const vigentes = (await env.DB.prepare(`SELECT id, version, estado, variante FROM ct_cotizaciones WHERE pedido_id = ? ORDER BY version DESC LIMIT 2`).bind(id).all()).results
    .filter((c, i) => i === 0 || (c.variante === 'A' && cot.variante === 'B' && c.version === cot.version - 1));
  const ids = await generarCotizaciones(env, p, por, cot.version + 1);
  await env.DB.batch([
    ...vigentes.filter((c) => EDITABLES.includes(c.estado)).map((c) => env.DB.prepare(`UPDATE ct_cotizaciones SET estado = 'reemplazada', actualizado_en = ${ahora} WHERE id = ?`).bind(c.id)),
    env.DB.prepare(`INSERT INTO ct_cambios_precio (entidad, entidad_id, campo, antes, despues, por) VALUES ('cotizacion', ?, 'rearmada', ?, NULL, ?)`).bind(String(cot.id), usd(cot.total_venta_cent), por),
  ]);
  for (const cid of ids) await vistaCotizacion(env, cid);
  await cambiarEstado(env, id, 'borrador_listo', por, `Rearmado: versión ${cot.version + 1}${ids.length > 1 ? ' y siguiente (A y B)' : ''}`);
  return json({ ok: true, cotizacion_id: ids[0], cotizaciones: ids });
}

// "Rearmar desde el Pre-pedido": guarda el plan editado y arma una versión nueva. La anterior queda en el historial
// (reemplazada si todavía se editaba; una aprobada queda aprobada).
async function rearmarDesdePlan(env, id, body, por) {
  const actual = await env.DB.prepare(`SELECT * FROM ct_pedidos WHERE id = ?`).bind(id).first();
  if (!actual) return json({ error: 'No existe' }, 404);
  if (actual.origen === 'excel') return json({ error: 'Este pedido viene de un Excel: se corrige editando sus líneas' }, 409);
  const ed = await editarPedido(env, id, { ...body, nombre: body.nombre || actual.nombre }, por);
  if (ed.status >= 400) return ed;
  const p = pedidoDe(await env.DB.prepare(`SELECT * FROM ct_pedidos WHERE id = ?`).bind(id).first());
  const ult = await ultimaCotizacion(env, id);
  const vigentes = ult ? (await env.DB.prepare(`SELECT id, version, estado, variante FROM ct_cotizaciones WHERE pedido_id = ? ORDER BY version DESC LIMIT 2`).bind(id).all()).results
    .filter((c, i) => i === 0 || (c.variante === 'A' && ult.variante === 'B' && c.version === ult.version - 1)) : [];
  const version = ult ? ult.version + 1 : 1;
  const cid = await cotizacionDesdePlan(env, p, por, { version });
  const st = vigentes.filter((c) => EDITABLES.includes(c.estado)).map((c) => env.DB.prepare(`UPDATE ct_cotizaciones SET estado = 'reemplazada', actualizado_en = ${ahora} WHERE id = ?`).bind(c.id));
  if (ult) st.push(env.DB.prepare(`INSERT INTO ct_cambios_precio (entidad, entidad_id, campo, antes, despues, por) VALUES ('cotizacion', ?, 'rearmada desde el Pre-pedido', ?, NULL, ?)`).bind(String(ult.id), usd(ult.total_venta_cent), por));
  if (st.length) await env.DB.batch(st);
  await vistaCotizacion(env, cid);
  await cambiarEstado(env, id, 'borrador_listo', por, `Rearmado desde el Pre-pedido: versión ${version}`);
  return json({ ok: true, cotizacion_id: cid, cotizaciones: [cid] });
}

// "Sugerir tours para los días libres": la IA (o el orden base) elige tours para los días del Pre-pedido sin nada.
export async function sugerirLibres(env, cotId, por) {
  const { cot, err } = await cotEditable(env, cotId);
  if (err) return err;
  const p = pedidoDe(await env.DB.prepare(`SELECT * FROM ct_pedidos WHERE id = ?`).bind(cot.pedido_id).first());
  if (!p.plan) return json({ error: 'Este pedido no tiene Pre-pedido: armalo con "Rearmar desde el Pre-pedido"' }, 409);
  const [catalogo, web] = [await cargarCatalogo(env), await cargarWeb(env)];
  const actuales = (await env.DB.prepare(`SELECT * FROM ct_lineas WHERE cotizacion_id = ?`).bind(cotId).all()).results;
  const { plan } = leerPlan(p.plan);
  const r = await sugerirParaLibres({ plan, lineasActuales: actuales, pedido: p, catalogo, web, elegir: elegirConIA(env) });
  if (!r.lineas.length) return json({ ...(await vistaCotizacion(env, cotId, { catalogo })), sugeridas: 0, avisos_sugerir: r.avisos });
  const max = await env.DB.prepare(`SELECT COALESCE(MAX(orden), -1) + 1 AS o FROM ct_lineas WHERE cotizacion_id = ?`).bind(cotId).first();
  await env.DB.batch(r.lineas.map((l, i) => insertarLinea(env, cotId, { ...l, orden: max.o + i, nota: l.nota || 'Sugerido para un día libre.' })));
  for (const l of r.lineas) await ajustarHotel(env, cotId, 'quitar', l.dia, await nochesDeLinea(env, l));
  await dejarPaquete(env, cot, por, 'sugirió tours para los días libres');
  await env.DB.prepare(`INSERT INTO ct_cambios_precio (entidad, entidad_id, campo, antes, despues, por) VALUES ('cotizacion', ?, 'tours sugeridos para días libres', NULL, ?, ?)`).bind(String(cotId), r.lineas.map((l) => `día ${l.dia}: ${l.descripcion}`).join(' · ').slice(0, 500), por).run();
  return json({ ...(await vistaCotizacion(env, cotId, { catalogo })), sugeridas: r.lineas.length, avisos_sugerir: r.avisos });
}

export async function nuevaVersion(env, cotId, por) {
  const cot = await env.DB.prepare(`SELECT * FROM ct_cotizaciones WHERE id = ?`).bind(cotId).first();
  if (!cot) return json({ error: 'No existe' }, 404);
  if (!(await esVigente(env, cot))) return json({ error: 'Ya hay una versión más nueva' }, 409);
  const ult = await ultimaCotizacion(env, cot.pedido_id);
  const sib = await hermana(env, cot);
  if (sib && EDITABLES.includes(sib.estado)) return json({ error: 'Elegí primero entre la variante A y la B' }, 409);
  const ls = (await env.DB.prepare(`SELECT * FROM ct_lineas WHERE cotizacion_id = ? ORDER BY dia, orden, id`).bind(cotId).all()).results;
  const nuevoId = await crearCotizacion(env, { id: cot.pedido_id }, por, { version: ult.version + 1, lineas: ls, extra: { variante: cot.variante, precio_modo: cot.precio_modo, paquete_web_cent: cot.paquete_web_cent } });
  await env.DB.batch([
    env.DB.prepare(`UPDATE ct_cotizaciones SET paquete_web_confirmado = ? WHERE id = ?`).bind(cot.paquete_web_confirmado, nuevoId),
    env.DB.prepare(`UPDATE ct_cotizaciones SET estado = 'reemplazada', actualizado_en = ${ahora} WHERE id = ?`).bind(cotId),
    env.DB.prepare(`UPDATE ct_cotizaciones SET notas_alvaro = ?, avisos = ?, revisor = ? WHERE id = ?`).bind(cot.notas_alvaro, cot.avisos, cot.revisor, nuevoId),
  ]);
  await cambiarEstado(env, cot.pedido_id, 'borrador_listo', por, `Versión ${ult.version + 1}`);
  return json({ ok: true, cotizacion_id: nuevoId });
}

const cambiaPrecioA = (b) => ['neto', 'venta'].some((k) => b[k] !== undefined && b[k] !== '');
async function cotEditable(env, cotId) {
  const cot = await env.DB.prepare(`SELECT c.*, p.fecha_inicio, p.pasajeros FROM ct_cotizaciones c JOIN ct_pedidos p ON p.id = c.pedido_id WHERE c.id = ?`).bind(cotId).first();
  if (!cot) return { err: json({ error: 'No existe' }, 404) };
  if (!EDITABLES.includes(cot.estado)) return { err: json({ error: cot.estado === 'aprobada' ? 'Está aprobada: no se edita. Creá una versión nueva.' : 'Esta versión ya no se edita' }, 409) };
  return { cot };
}

export async function editarCotizacion(env, cotId, body, por) {
  const { cot, err } = await cotEditable(env, cotId);
  if (err) return err;
  const stmts = [];
  if (body.usar_config_actual) {
    const config = await configActual(env);
    stmts.push(env.DB.prepare(`UPDATE ct_cotizaciones SET config_json = ? WHERE id = ?`).bind(JSON.stringify(config), cotId));
    stmts.push(env.DB.prepare(`INSERT INTO ct_cambios_precio (entidad, entidad_id, campo, antes, despues, por) VALUES ('cotizacion', ?, 'configuración', ?, ?, ?)`)
      .bind(String(cotId), `margen ${parse(cot.config_json, {}).margen_pct}%`, `margen ${config.margen_pct}%`, por));
  }
  if (body.precio_modo !== undefined) {
    if (!['componentes', 'paquete_web'].includes(body.precio_modo)) return json({ error: 'modo de precio no válido' }, 400);
    if (body.precio_modo === 'paquete_web' && cot.paquete_web_cent == null) return json({ error: 'Esta cotización no tiene un paquete publicado con precio' }, 400);
    if (body.precio_modo !== cot.precio_modo) {
      stmts.push(env.DB.prepare(`UPDATE ct_cotizaciones SET precio_modo = ?, paquete_web_confirmado = 0 WHERE id = ?`).bind(body.precio_modo, cotId));
      stmts.push(env.DB.prepare(`INSERT INTO ct_cambios_precio (entidad, entidad_id, campo, antes, despues, por, motivo) VALUES ('cotizacion', ?, 'precio vale', ?, ?, ?, ?)`)
        .bind(String(cotId), cot.precio_modo, body.precio_modo, por, texto(body.motivo, 200)));
    }
  }
  if (body.confirmar_paquete_web) {
    if ((body.precio_modo || cot.precio_modo) !== 'paquete_web') return json({ error: 'El precio vigente es por componentes' }, 400);
    stmts.push(env.DB.prepare(`UPDATE ct_cotizaciones SET paquete_web_confirmado = 1 WHERE id = ?`).bind(cotId));
    stmts.push(env.DB.prepare(`INSERT INTO ct_cambios_precio (entidad, entidad_id, campo, antes, despues, por) VALUES ('cotizacion', ?, 'precio del paquete web confirmado', ?, ?, ?)`)
      .bind(String(cotId), 'sin confirmar', usd(cot.paquete_web_cent), por));
  }
  if (body.notas_alvaro !== undefined) stmts.push(env.DB.prepare(`UPDATE ct_cotizaciones SET notas_alvaro = ? WHERE id = ?`).bind(texto(body.notas_alvaro, 4000), cotId));
  if (stmts.length) await env.DB.batch(stmts);
  return json(await vistaCotizacion(env, cotId));
}

const fechaDia = (inicio, dia) => inicio && Number.isInteger(dia) ? sumarDias(inicio, dia - 1) : null;
const entero = (v, min, max) => { const n = Number(v); return Number.isInteger(n) && n >= min && n <= max ? n : null; };

// Si la cotización salió de un paquete de la web y se le agrega, saca o mueve una actividad, ya no es ese paquete:
// pasa a cobrarse por componentes (tarifario). Los días del paquete que quedan sin precio se marcan para que se los
// reemplace o se les ponga precio antes de aprobar. Se puede volver a "Vale el precio del paquete" a mano.
async function dejarPaquete(env, cot, por, motivo) {
  if (cot.precio_modo !== 'paquete_web') return;
  await env.DB.batch([
    env.DB.prepare(`UPDATE ct_cotizaciones SET precio_modo = 'componentes', paquete_web_confirmado = 0 WHERE id = ?`).bind(cot.id),
    env.DB.prepare(`UPDATE ct_lineas SET sin_confirmar = 1, nota = 'Día del paquete sin precio propio: reemplazalo por un servicio del tarifario o ponele precio.' WHERE cotizacion_id = ? AND origen_precio = 'web' AND venta_cent = COALESCE(recargo_mp_cent, 0) AND neto_cent = COALESCE(recargo_mp_cent, 0)`).bind(cot.id),
    env.DB.prepare(`INSERT INTO ct_cambios_precio (entidad, entidad_id, campo, antes, despues, por) VALUES ('cotizacion', ?, ?, 'precio del paquete', 'por componentes', ?)`).bind(String(cot.id), `modo de precio · ${motivo}`.slice(0, 200), por),
  ]);
}

export async function agregarLinea(env, cotId, body, por) {
  const { cot, err } = await cotEditable(env, cotId);
  if (err) return err;
  const dia = entero(body.dia, 1, 120);
  if (dia === null) return json({ error: 'día no válido' }, 400);
  const max = await env.DB.prepare(`SELECT COALESCE(MAX(orden), -1) + 1 AS o FROM ct_lineas WHERE cotizacion_id = ?`).bind(cotId).first();
  const base = { dia, orden: max.o, fecha: fechaDia(cot.fecha_inicio, dia) };
  let l;
  if (body.tipo === 'traslado') {
    // Traslado o tren desde "+ Agregar": si el nombre es el de un servicio del tarifario, sale con su tarifa;
    // si no, línea manual. Sin precio queda "falta el precio" y bloquea la aprobación hasta que se lo pongan.
    const que = texto(body.que, 120);
    if (!que) return json({ error: 'falta qué traslado o tren' }, 400);
    const mod = String(body.modalidad || '').toUpperCase() === 'GRU' ? 'GRU' : 'PRI';
    const pax = entero(body.pasajeros, 1, 60) || cot.pasajeros;
    const norm = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const servs = (await env.DB.prepare(`SELECT id, nombre, tipo FROM ct_servicios WHERE activo = 1 AND tipo IN ('traslado', 'tren')`).all()).results;
    const s = servs.find((x) => norm(x.nombre) === norm(que));
    const hayNeto = body.neto !== undefined && body.neto !== '';
    const hayVenta = body.venta !== undefined && body.venta !== '';
    const neto = hayNeto ? aCentavos(body.neto) : 0;
    const venta = hayVenta ? aCentavos(body.venta) : null;
    if (neto === null) return json({ error: 'el neto tiene que ser un número (USD)' }, 400);
    if (hayVenta && venta === null) return json({ error: 'la venta tiene que ser un número (USD)' }, 400);
    const hayPrecio = hayNeto || hayVenta;
    if (s && !hayPrecio) l = { ...base, tipo: s.tipo, servicio_id: s.id, descripcion: s.nombre, pasajeros: pax, modalidad: mod };
    else l = { ...base, tipo: 'manual', descripcion: `${que} (${mod === 'PRI' ? 'privado' : 'compartido'})`.slice(0, 200), pasajeros: pax, modalidad: mod,
      neto_cent: neto, venta_cent: venta ?? 0, pisado_venta: venta === null ? 0 : 1, origen_precio: hayPrecio ? 'manual' : 'pedido', sin_confirmar: hayPrecio ? 0 : 1,
      nota: hayPrecio ? null : 'Falta el precio: ponelo con Editar para que se pueda aprobar.' };
  } else if (body.tipo === 'manual') {
    // El neto puede ir vacío: se carga primero la venta (lo que paga el cliente) y el neto se completa después.
    const hayNeto = body.neto !== undefined && body.neto !== '';
    const neto = hayNeto ? aCentavos(body.neto) : 0;
    const desc = texto(body.descripcion, 200);
    if (!desc) return json({ error: 'falta la descripción' }, 400);
    if (neto === null) return json({ error: 'el neto tiene que ser un número (USD)' }, 400);
    const venta = body.venta === undefined || body.venta === '' ? null : aCentavos(body.venta);
    if (body.venta !== undefined && body.venta !== '' && venta === null) return json({ error: 'la venta tiene que ser un número (USD)' }, 400);
    l = { ...base, tipo: 'manual', descripcion: desc, pasajeros: entero(body.pasajeros, 1, 60) || cot.pasajeros, neto_cent: neto, venta_cent: venta ?? 0, pisado_venta: venta === null ? 0 : 1 };
    // Día de una ficha de la web: la línea muestra los pasos, textos y fotos de ese día (p. ej. la subida a Machu Picchu,
    // que es igual venga el cliente de donde venga) sin traer el resto del tour ni su precio.
    if (body.web_producto_id) {
      const wid = String(body.web_producto_id);
      const wd = entero(body.web_dia, 1, 60);
      if (wd === null) return json({ error: 'falta el día de la ficha (web_dia)' }, 400);
      if (!(await env.DB.prepare(`SELECT id FROM ct_web_productos WHERE id = ? AND activo = 1`).bind(wid).first())) return json({ error: 'Ese tour no está en la web leída' }, 400);
      if (!(await env.DB.prepare(`SELECT dia FROM ct_web_dias WHERE producto_id = ? AND dia = ?`).bind(wid, wd).first())) return json({ error: `La ficha no tiene el día ${wd}` }, 400);
      l.web_producto_id = wid; l.web_dia = wd;
    }
  } else if (body.tipo === 'hotel') {
    const h = await env.DB.prepare(`SELECT id, nombre FROM ct_hoteles WHERE id = ?`).bind(Number(body.hotel_id)).first();
    if (!h) return json({ error: 'El hotel no existe' }, 400);
    const hab = HABITACIONES.includes(body.habitacion) ? body.habitacion : null;
    const noches = entero(body.noches, 1, 60), unidades = entero(body.unidades, 1, 30);
    if (!hab || !noches || !unidades) return json({ error: 'habitación, noches y cantidad de habitaciones' }, 400);
    l = { ...base, tipo: 'hotel', hotel_id: h.id, habitacion: hab, cantidad: noches, unidades, pasajeros: unidades * habPax(hab),
      descripcion: `${h.nombre} · ${unidades} hab. ${habTxt(hab)} × ${noches} noche${noches > 1 ? 's' : ''}` };
  } else {
    const s = await env.DB.prepare(`SELECT id, nombre, tipo FROM ct_servicios WHERE id = ?`).bind(Number(body.servicio_id)).first();
    if (!s) return json({ error: 'El servicio no existe' }, 400);
    l = { ...base, tipo: s.tipo, servicio_id: s.id, descripcion: s.nombre, pasajeros: entero(body.pasajeros, 1, 60) || cot.pasajeros };
  }
  const ins = await insertarLinea(env, cotId, l).run();
  l.id = ins.meta && ins.meta.last_row_id;
  if (l.tipo !== 'hotel') await ajustarHotel(env, cotId, 'quitar', l.dia, await nochesDeLinea(env, l));
  // Un vuelo cargado a mano ("Avión Lima → Cusco") suma solo sus traslados aeropuerto ↔ hotel (misma regla que el armado).
  const sumados = body.tipo === 'traslado' ? await trasladosDeVueloAMano(env, cot, l) : [];
  await dejarPaquete(env, cot, por, `agregó ${l.descripcion}`);
  return json({ ...(await vistaCotizacion(env, cotId)), traslados_sumados: sumados });
}

// Traslados del vuelo que se acaba de agregar: llegada en la ciudad a la que llega (salvo el último día, que no se duerme)
// y salida en la de donde sale. No duplica lo que ya está ni lo que trae el paquete de ese día. -> descripciones sumadas.
async function trasladosDeVueloAMano(env, cot, l) {
  const v = vueloDeTexto(l.descripcion);
  if (!v) return [];
  const lineas = (await env.DB.prepare(`SELECT * FROM ct_lineas WHERE cotizacion_id = ?`).bind(cot.id).all()).results;
  const ped = await env.DB.prepare(`SELECT dias FROM ct_pedidos WHERE id = ?`).bind(cot.pedido_id).first();
  const ultimo = Math.max(Number(ped && ped.dias) || 0, ...lineas.map((x) => (x.tipo === 'hotel' ? x.dia + (x.cantidad || 1) : x.dia) || 0));
  const catalogo = await cargarCatalogo(env), web = await cargarWeb(env);
  const max = await env.DB.prepare(`SELECT COALESCE(MAX(orden), -1) + 1 AS o FROM ct_lineas WHERE cotizacion_id = ?`).bind(cot.id).first();
  const m = incluyePorDia(lineas, { catalogo, web });
  // Sin el vuelo nuevo en la lista: los traslados quedan al final del día y después se acomodan alrededor del vuelo.
  const r = trasladosDeVuelos({ vuelos: [{ dia: l.dia, desde: v.desde, hasta: l.dia >= ultimo ? null : v.hasta }], lineas: lineas.filter((x) => x.id !== l.id), catalogo, pax: l.pasajeros || cot.pasajeros,
    fechaDia: (d) => fechaDia(cot.fecha_inicio, d), orden: max.o, incluyeDia: (d) => m.get(d) || [] });
  if (!r.lineas.length) return [];
  // Orden del día: hotel → aeropuerto, el vuelo, aeropuerto → hotel.
  const sale = r.lineas.filter((x) => !/^(recojo|recogida)\b|(→|->)\s*hotel/i.test(x.descripcion)), llega = r.lineas.filter((x) => !sale.includes(x));
  let o = max.o;
  for (const x of sale) x.orden = o++;
  const ordenVuelo = o++;
  for (const x of llega) x.orden = o++;
  await env.DB.batch([...r.lineas.map((x) => insertarLinea(env, cot.id, x)), ...(l.id ? [env.DB.prepare(`UPDATE ct_lineas SET orden = ? WHERE id = ?`).bind(ordenVuelo, l.id)] : [])]);
  return r.lineas.map((x) => x.descripcion);
}

// Guarda el precio de una línea como tarifa del servicio u hotel (en USD, por persona o por habitación y noche).
// Si la línea venía de una tarifa real, la actualiza; si no (sin tarifa, de ejemplo o de la web), crea una vigente desde hoy.
// precio_es_venta del servicio u hotel decide si se guarda el neto o el precio final; si no tiene tarifas reales y solo se
// cargó el precio final, pasa a ser "precio final".
async function tarifaDesdeLinea(env, l, { neto, venta }, por, motivo) {
  const hotel = l.tipo === 'hotel';
  const padre = await env.DB.prepare(`SELECT * FROM ${hotel ? 'ct_hoteles' : 'ct_servicios'} WHERE id = ?`).bind(hotel ? l.hotel_id : l.servicio_id).first();
  if (!padre) return { error: hotel ? 'Falta elegir el hotel' : 'El servicio ya no está en el catálogo' };
  if (hotel && padre.es_ilustrativo) return { error: `${padre.nombre} es un hotel de ejemplo: elegí un hotel real en la línea (o cargalo en Configuración › Hoteles) y guardá su tarifa` };
  const tabla = hotel ? 'ct_hotel_tarifas' : 'ct_tarifas', col = hotel ? 'hotel_id' : 'servicio_id';
  const reales = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${tabla} WHERE ${col} = ? AND es_ilustrativa = 0`).bind(padre.id).first()).n;
  let esVenta = !!padre.precio_es_venta;
  if (!esVenta && neto === null && venta !== null) {
    if (reales) return { error: `${padre.nombre} tiene tarifas de costo (neto): para guardarlo en el tarifario cambiá el neto, no el precio final` };
    esVenta = true;
    await env.DB.prepare(`UPDATE ${hotel ? 'ct_hoteles' : 'ct_servicios'} SET precio_es_venta = 1, actualizado_en = ${ahora} WHERE id = ?`).bind(padre.id).run();
  }
  const bruto = esVenta ? (venta ?? neto) : neto;
  // La tarifa se guarda sin el recargo por montaña: si no, se sumaría dos veces.
  const total = bruto === null || bruto === undefined ? bruto : Math.max(0, bruto - recargoMontana(l));
  if (total === null || total === undefined) return { error: 'Cambiá el precio para guardarlo en el tarifario' };
  const divisor = hotel ? Math.max(1, (l.cantidad || 1) * (l.unidades || 1)) : Math.max(1, l.pasajeros || 1);
  const unit = Math.round(total / divisor);
  const actual = l.tarifa_id ? await env.DB.prepare(`SELECT * FROM ${tabla} WHERE id = ? AND ${col} = ?`).bind(l.tarifa_id, padre.id).first() : null;
  const hoy = new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
  const hasta = `${Number(hoy.slice(0, 4)) + 2}-12-31`;
  const cuerpo = actual && !actual.es_ilustrativa
    ? { ...actual, precio_neto: (unit / 100).toFixed(2), moneda: 'USD', es_ilustrativa: 0, motivo }
    : { [col]: padre.id, habitacion: l.habitacion, pax_desde: 1, pax_hasta: null, temporada: 'todas', vigente_desde: hoy, vigente_hasta: hasta, precio_neto: (unit / 100).toFixed(2), moneda: 'USD', es_ilustrativa: 0, motivo };
  const res = await guardarTarifa(env, hotel ? 'hotel' : 'servicio', actual && !actual.es_ilustrativa ? actual.id : null, cuerpo, por);
  const j = await res.json();
  if (!res.ok) return { error: `No se guardó en el tarifario: ${j.error}` };
  const unidad = hotel ? `${l.habitacion} por noche` : 'por persona';
  return { id: j.id, es_venta: esVenta, texto: `${padre.nombre} · ${esVenta ? 'precio final' : 'neto'} ${unidad}`, antes: actual ? `${actual.moneda} ${(actual.neto_cent / 100).toFixed(2)}` : null, precio: `USD ${(unit / 100).toFixed(2)}` };
}

// Orden de las actividades dentro de un día (lo que se arrastra en el itinerario). body = { dia, ids: [lineas en orden] }.
// Solo cambia `orden`; el hotel del día queda al final. La propuesta y la vista leen por (dia, orden).
export async function ordenarLineas(env, cotId, body) {
  const { err } = await cotEditable(env, cotId);
  if (err) return err;
  const dia = entero(body.dia, 1, 120);
  const ids = (Array.isArray(body.ids) ? body.ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 60);
  if (!dia || !ids.length) return json({ error: 'falta el día o el orden' }, 400);
  const del = (await env.DB.prepare(`SELECT id, tipo FROM ct_lineas WHERE cotizacion_id = ? AND dia = ?`).bind(cotId, dia).all()).results;
  const delDia = new Set(del.map((l) => l.id));
  if (ids.some((id) => !delDia.has(id))) return json({ error: 'Alguna actividad ya no está en ese día: recargá' }, 409);
  const resto = del.filter((l) => !ids.includes(l.id)).sort((a, b) => (a.tipo === 'hotel') - (b.tipo === 'hotel')).map((l) => l.id);
  await env.DB.batch([...ids, ...resto].map((id, i) => env.DB.prepare(`UPDATE ct_lineas SET orden = ? WHERE id = ? AND cotizacion_id = ?`).bind(i, id, cotId)));
  return json(await vistaCotizacion(env, cotId));
}

export async function editarLinea(env, cotId, lid, body, por) {
  await asegurarEsquemaEdad(env);
  const { cot, err } = await cotEditable(env, cotId);
  if (err) return err;
  const l = await env.DB.prepare(`SELECT * FROM ct_lineas WHERE id = ? AND cotizacion_id = ?`).bind(lid, cotId).first();
  if (!l) return json({ error: 'No existe la línea' }, 404);
  const sets = [], vals = [], log = [];
  const motivo = texto(body.motivo, 200);
  const set = (k, v) => { sets.push(`${k} = ?`); vals.push(v); };
  if (body.dia !== undefined) {
    const d = entero(body.dia, 1, 120); if (d === null) return json({ error: 'día no válido' }, 400);
    set('dia', d); set('fecha', fechaDia(cot.fecha_inicio, d));
  }
  if (body.descripcion !== undefined) { const t = texto(body.descripcion, 200); if (!t) return json({ error: 'falta la descripción' }, 400); set('descripcion', t); }
  if (body.horario !== undefined) set('horario', texto(body.horario, 60));
  // Vuelos: aerolínea y horas (HH:MM). El horario de texto se arma con las dos horas para lo que sigue leyéndolo.
  if (body.aerolinea !== undefined) set('aerolinea', texto(body.aerolinea, 60));
  // Circuito de Machu Picchu (opcional): ruta oficial 1-A … 3-D; vacío = sin aclarar.
  if (body.circuito_mp !== undefined) {
    const c = String(body.circuito_mp || '').trim().toUpperCase();
    if (c && !/^(1-[A-D]|2-[AB]|3-[A-D])$/.test(c)) return json({ error: 'circuito no válido: usá una ruta como 2-A' }, 400);
    set('circuito_mp', c || null);
    // Rutas con montaña (1-A y 3-A): USD 10 por persona, los suma o los saca el recálculo (precioLinea).
    if ((c || null) !== (l.circuito_mp || null)) {
      if (l.recargo_mp_cent == null) set('recargo_mp_cent', 0);
      const antes = recargoMontana(l), despues = recargoMontana({ ...l, circuito_mp: c });
      if (antes !== despues) log.push(['recargo por montaña', usd(antes), usd(despues)]);
    }
  }
  // Número de vuelo (LA2047): en mayúsculas y sin espacios.
  if (body.numero_vuelo !== undefined) {
    const nv = texto(String(body.numero_vuelo || '').toUpperCase().replace(/\s+/g, ''), 12) || null;
    set('numero_vuelo', nv);
    // Otro número escrito a mano: es el vuelo reservado, ya no el que se eligió en el buscador.
    if (l.vuelo_estimado && nv !== l.numero_vuelo && body.vuelo_estimado === undefined) set('vuelo_estimado', 0);
  }
  // 1 = elegido en el buscador de vuelos, sin reservar (la propuesta lo muestra como tarifa estimativa).
  if (body.vuelo_estimado !== undefined) set('vuelo_estimado', body.vuelo_estimado ? 1 : 0);
  if (body.hora_salida !== undefined || body.hora_llegada !== undefined) {
    const hora = (v) => (v === '' || v === null || v === undefined ? null : /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v)) ? String(v) : false);
    const sal = body.hora_salida !== undefined ? hora(body.hora_salida) : l.hora_salida || null;
    const lleg = body.hora_llegada !== undefined ? hora(body.hora_llegada) : l.hora_llegada || null;
    if (sal === false || lleg === false) return json({ error: 'hora no válida: usá HH:MM (por ejemplo 08:30)' }, 400);
    set('hora_salida', sal); set('hora_llegada', lleg);
    if (body.horario === undefined) set('horario', sal && lleg ? `${sal} a ${lleg}` : sal ? `Sale ${sal}` : lleg ? `Llega ${lleg}` : null);
  }
  if (body.modalidad !== undefined) {
    const m = body.modalidad === '' || body.modalidad === null ? null : String(body.modalidad).toUpperCase();
    if (m !== null && m !== 'PRI' && m !== 'GRU') return json({ error: 'modalidad: PRI (privado) o GRU (grupal)' }, 400);
    set('modalidad', m);
  }
  if (body.pasajeros !== undefined) { const n = entero(body.pasajeros, 1, 60); if (!n) return json({ error: 'pasajeros no válido' }, 400); set('pasajeros', n); }
  if (l.tipo === 'hotel') {
    if (body.noches !== undefined) { const n = entero(body.noches, 1, 60); if (!n) return json({ error: 'noches no válido' }, 400); set('cantidad', n); }
    if (body.unidades !== undefined) { const n = entero(body.unidades, 1, 30); if (!n) return json({ error: 'habitaciones no válido' }, 400); set('unidades', n); }
    if (body.habitacion !== undefined) { if (!HABITACIONES.includes(body.habitacion)) return json({ error: 'habitación no válida' }, 400); set('habitacion', body.habitacion); }
    if (body.hotel_id !== undefined) {
      const h = await env.DB.prepare(`SELECT id FROM ct_hoteles WHERE id = ?`).bind(Number(body.hotel_id)).first();
      if (!h) return json({ error: 'El hotel no existe' }, 400);
      set('hotel_id', h.id);
    }
    // La descripción sigue al hotel, la habitación y las noches (la propuesta nombra el hotel por la descripción): antes quedaba
    // la del hotel viejo, p. ej. "Hotel Ejemplo Ñusta Lima (prueba)" en una línea ya pasada a otro hotel (pedido 42).
    if (body.descripcion === undefined && ['hotel_id', 'habitacion', 'cantidad', 'unidades'].some((k) => sets.some((x) => x.startsWith(k + ' ')))) {
      const v = (k, def) => { const i = sets.findIndex((x) => x.startsWith(k + ' ')); return i === -1 ? def : vals[i]; };
      const hid = v('hotel_id', l.hotel_id), hab = v('habitacion', l.habitacion), n = Number(v('cantidad', l.cantidad)) || 1, u = Number(v('unidades', l.unidades)) || 1;
      const h = hid ? await env.DB.prepare(`SELECT nombre FROM ct_hoteles WHERE id = ?`).bind(hid).first() : null;
      if (h) set('descripcion', `${h.nombre} · ${u} hab. ${habTxt(hab)} × ${n} noche${n > 1 ? 's' : ''}`);
    }
  }
  // Hotel del paquete (2D/1N con noche en Aguas Calientes, Cusco Tradicional…): [{orden, hotel_id}] por estadía del paquete.
  // Volver al hotel del paquete = mandar su id o sacarlo de la lista. Con la venta puesta a mano, la diferencia de tarifa se
  // suma a esa venta (si no, el recálculo la mete sola).
  if (body.hoteles_paquete !== undefined && l.tipo !== 'hotel') {
    const catalogo = await cargarCatalogo(env);
    const s = l.servicio_id ? catalogo.servicios.find((x) => x.id === l.servicio_id) : null;
    const est = estadiasPaquete(s);
    if (!est.length) return json({ error: 'Este servicio no tiene hotel cargado: se carga en Tarifario › Servicio › Hoteles del paquete' }, 400);
    const pedidos = Array.isArray(body.hoteles_paquete) ? body.hoteles_paquete : [];
    const nuevos = [];
    for (const c of pedidos) {
      const e = est.find((x) => x.orden === Number(c && c.orden));
      const h = catalogo.hoteles.find((x) => x.id === Number(c && c.hotel_id));
      if (!e || !h) return json({ error: 'Hotel o estadía del paquete no válidos' }, 400);
      if (h.id !== e.original_id) nuevos.push({ orden: e.orden, hotel_id: h.id });
    }
    const antes = cambiosHotelDe(l);
    const txt = (cs) => est.map((e) => { const c = cs.find((x) => x.orden === e.orden), h = catalogo.hoteles.find((x) => x.id === (c ? c.hotel_id : e.original_id)); return h ? h.nombre : '?'; }).join(' + ');
    if (JSON.stringify(antes) !== JSON.stringify(nuevos)) {
      set('hoteles_paquete', nuevos.length ? JSON.stringify(nuevos) : null);
      log.push(['hotel del paquete', txt(antes), txt(nuevos)]);
      if (l.pisado_venta || l.pisado_neto) {
        const cfg = parse(cot.config_json, {});
        const dif = (cs) => cambioHotelPaquete({ s, catalogo, pasajeros: l.pasajeros, fecha: l.fecha, temps: cfg.temporadas || [], tc: Number(cfg.tc_pen_por_usd), margenPct: Number(cfg.margen_pct) || 0, cambios: cs }).cent;
        const d = dif(nuevos) - dif(antes);
        if (d && l.pisado_venta && body.venta === undefined) { set('venta_cent', Math.max(0, l.venta_cent + d)); log.push(['venta (cambio de hotel)', usd(l.venta_cent), usd(Math.max(0, l.venta_cent + d))]); }
        if (d && l.pisado_neto && body.neto === undefined) set('neto_cent', Math.max(0, l.neto_cent + d));
      }
    }
  }
  if (body.margen !== undefined) {
    const m = body.margen === '' || body.margen === null ? null : Number(String(body.margen).replace(',', '.'));
    if (m !== null && (!Number.isFinite(m) || m < 0 || m > 300)) return json({ error: 'margen entre 0 y 300' }, 400);
    if ((m ?? null) !== (l.margen_fijo ?? null)) { set('margen_fijo', m); log.push(['margen', l.margen_fijo == null ? 'config' : `${l.margen_fijo}%`, m == null ? 'config' : `${m}%`]); }
  }
  if (body.neto !== undefined && body.neto !== '') {
    const c = aCentavos(body.neto); if (c === null) return json({ error: 'el neto tiene que ser un número (USD)' }, 400);
    if (c !== l.neto_cent || !l.pisado_neto) { set('neto_cent', c); if (l.tipo !== 'manual') set('pisado_neto', 1); log.push(['neto', usd(l.neto_cent), usd(c)]); }
  }
  if (body.venta !== undefined && body.venta !== '') {
    const c = aCentavos(body.venta); if (c === null) return json({ error: 'la venta tiene que ser un número (USD)' }, 400);
    if (c !== l.venta_cent || !l.pisado_venta) { set('venta_cent', c); set('pisado_venta', 1); log.push(['venta', usd(l.venta_cent), usd(c)]); }
  }
  // Vuelo elegido en el buscador: la venta vuelve a salir del neto más el margen, aunque antes estuviera a mano.
  if (body.venta_auto && body.venta === undefined && l.pisado_venta) { set('pisado_venta', 0); log.push(['venta a mano', usd(l.venta_cent), 'neto + margen']); }
  // Un precio escrito a mano es el final: ya incluye el recargo por montaña.
  if (cambiaPrecioA(body)) {
    const v = (k) => { const i = sets.findIndex((s) => s.startsWith(k + ' ')); return i === -1 ? l[k] : vals[i]; };
    const rec = recargoMontana({ ...l, circuito_mp: v('circuito_mp'), pasajeros: v('pasajeros') }), previo = v('recargo_mp_cent') || 0;
    const i = sets.findIndex((s) => s.startsWith('recargo_mp_cent '));
    if (i === -1) set('recargo_mp_cent', rec); else vals[i] = rec;
    // El precio que no se escribió (neto o venta) sigue guardado con el recargo de antes: se lo pasa al de ahora.
    for (const [k, escrito, fijo] of [['neto_cent', body.neto, l.pisado_neto || l.tipo === 'manual'], ['venta_cent', body.venta, l.pisado_venta]])
      if (fijo && rec !== previo && (escrito === undefined || escrito === '')) set(k, Math.max(0, v(k) + rec - previo));
  }
  const cambiaPrecio = sets.some((s) => s.startsWith('neto_cent') || s.startsWith('venta_cent'));
  // "Guardar también en el tarifario": el precio nuevo pasa a ser la tarifa del servicio u hotel y la línea vuelve a seguirla.
  if (body.guardar_tarifario && cambiaPrecio) {
    if (l.tipo === 'manual') return json({ error: 'Una línea manual no tiene servicio ni hotel: para el tarifario, cargala como servicio del catálogo' }, 400);
    const valor = (k) => { const i = sets.findIndex((s) => s.startsWith(k + ' ')); return i === -1 ? null : vals[i]; };
    const nueva = { ...l };
    sets.forEach((s, i) => { nueva[s.split(' ')[0]] = vals[i]; });
    const r = await tarifaDesdeLinea(env, nueva, { neto: valor('neto_cent'), venta: valor('venta_cent') }, por, motivo);
    if (r.error) return json({ error: r.error }, 409);
    const quitar = (k) => { let i; while ((i = sets.findIndex((s) => s.startsWith(k + ' '))) !== -1) { sets.splice(i, 1); vals.splice(i, 1); } };
    const ventaAMano = !r.es_venta && valor('venta_cent') !== null ? valor('venta_cent') : null;
    for (const k of ['neto_cent', 'venta_cent', 'pisado_neto', 'pisado_venta', 'sin_confirmar', 'es_ilustrativa', 'origen_precio']) quitar(k);
    set('pisado_neto', 0); set('sin_confirmar', 0); set('origen_precio', 'tarifario');
    if (ventaAMano !== null) { set('venta_cent', ventaAMano); set('pisado_venta', 1); } else set('pisado_venta', 0);
    log.push([`tarifario: ${r.texto}`, r.antes, r.precio]);
  }
  if (l.sin_confirmar && (body.confirmar || cambiaPrecio) && !body.guardar_tarifario) {
    set('sin_confirmar', 0);
    log.push(['precio web confirmado', 'sin confirmar', usd(sets.some((s) => s.startsWith('venta_cent')) ? vals[sets.findIndex((s) => s.startsWith('venta_cent'))] : l.venta_cent)]);
  }
  if (l.es_ilustrativa && !body.guardar_tarifario && (cambiaPrecio || body.ilustrativa === false)) {
    set('es_ilustrativa', 0); set('origen_precio', 'manual'); log.push(['ilustración corregida', 'ilustrativa', 'con precio']);
  }
  if (body.restaurar) { set('pisado_neto', 0); set('pisado_venta', 0); set('margen_fijo', null); log.push(['restaurado', `${usd(l.neto_cent)} / ${usd(l.venta_cent)}`, 'según tarifario']); }
  if (body.nota !== undefined) set('nota', texto(body.nota, 500));
  if (!sets.length) return json(await vistaCotizacion(env, cotId));
  await env.DB.batch([
    env.DB.prepare(`UPDATE ct_lineas SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, lid),
    ...log.map(([campo, antes, despues]) => env.DB.prepare(`INSERT INTO ct_cambios_precio (entidad, entidad_id, campo, antes, despues, por, motivo) VALUES ('linea', ?, ?, ?, ?, ?, ?)`)
      .bind(`${cotId}:${lid}`, `${campo} · ${l.descripcion}`.slice(0, 200), antes, despues, por, motivo)),
  ]);
  // Actividad con noches incluidas que cambió de día: el hotel vuelve a dormir donde estaba y se corta en el día nuevo.
  const diaNuevo = body.dia !== undefined ? entero(body.dia, 1, 120) : null;
  if (l.tipo !== 'hotel' && diaNuevo && diaNuevo !== l.dia) {
    const n = await nochesDeLinea(env, l);
    await ajustarHotel(env, cotId, 'devolver', l.dia, n);
    await ajustarHotel(env, cotId, 'quitar', diaNuevo, n);
    const c = await env.DB.prepare(`SELECT id, precio_modo FROM ct_cotizaciones WHERE id = ?`).bind(cotId).first();
    if (c) await dejarPaquete(env, c, por, `movió ${l.descripcion}`);
  }
  return json(await vistaCotizacion(env, cotId));
}

// Se queda con una de las dos variantes (A o B): la otra pasa a "reemplazada".
export async function elegirVariante(env, cotId, por) {
  const cot = await env.DB.prepare(`SELECT * FROM ct_cotizaciones WHERE id = ?`).bind(cotId).first();
  if (!cot) return json({ error: 'No existe' }, 404);
  if (!cot.variante) return json({ error: 'Esta cotización no es una variante' }, 400);
  const sib = await hermana(env, cot);
  if (!sib) return json({ ok: true, cotizacion_id: cotId });
  if (!EDITABLES.includes(cot.estado) || !EDITABLES.includes(sib.estado)) return json({ error: 'Alguna de las dos ya no se edita' }, 409);
  await env.DB.batch([
    env.DB.prepare(`UPDATE ct_cotizaciones SET estado = 'reemplazada', actualizado_en = ${ahora} WHERE id = ?`).bind(sib.id),
    env.DB.prepare(`INSERT INTO ct_cambios_precio (entidad, entidad_id, campo, antes, despues, por) VALUES ('cotizacion', ?, 'variante elegida', ?, ?, ?)`).bind(String(cot.pedido_id), sib.variante, cot.variante, por),
  ]);
  return json({ ok: true, cotizacion_id: cotId });
}

// Itinerario: agregar un día vacío después del día `dia` o sacar el día `dia` (body = { accion: 'insertar'|'quitar', dia }).
// Corre las líneas, ajusta el hotel y las noches del destino, y deja el Pre-pedido igual para que "Rearmar" no lo deshaga.
// Los días y la fecha de salida del pedido salen de acá (en Datos del pedido no se editan).
export async function cambiarDiasCotizacion(env, cotId, body, por) {
  const { cot, err } = await cotEditable(env, cotId);
  if (err) return err;
  // Con las variantes A y B abiertas, los días del pedido son de las dos: primero se elige una.
  const sib = await hermana(env, cot);
  if (sib && EDITABLES.includes(sib.estado)) return json({ error: 'Elegí primero entre la variante A y la B' }, 409);
  const p = pedidoDe(await env.DB.prepare(`SELECT * FROM ct_pedidos WHERE id = ?`).bind(cot.pedido_id).first());
  const lineas = (await env.DB.prepare(`SELECT * FROM ct_lineas WHERE cotizacion_id = ?`).bind(cotId).all()).results;
  const ids = [...new Set(lineas.map((l) => l.servicio_id).filter(Boolean))];
  const servs = ids.length ? (await env.DB.prepare(`SELECT id, duracion FROM ct_servicios WHERE id IN (${ids.map(() => '?').join(', ')})`).bind(...ids).all()).results : [];
  const accion = body && body.accion;
  const r = cambiarDias({ accion, dia: body && body.dia, lineas, destinos: p.destinos, plan: p.plan, servicioDe: (id) => servs.find((s) => s.id === id) });
  if (r.error) return json({ error: r.error }, 409);
  const fin = p.fecha_inicio ? sumarDias(p.fecha_inicio, r.dias - 1) : p.fecha_fin;
  const borradas = lineas.filter((l) => r.borradas.includes(l.id));
  const st = [
    ...r.borradas.map((id) => env.DB.prepare(`DELETE FROM ct_lineas WHERE id = ? AND cotizacion_id = ?`).bind(id, cotId)),
    ...r.cambiadas.map((l) => env.DB.prepare(`UPDATE ct_lineas SET dia = ?, cantidad = ?, descripcion = ?, neto_cent = ?, venta_cent = ? WHERE id = ? AND cotizacion_id = ?`)
      .bind(l.dia, l.cantidad, l.descripcion, l.neto_cent, l.venta_cent, l.id, cotId)),
    env.DB.prepare(`UPDATE ct_pedidos SET destinos = ?, dias = ?, fecha_fin = ?, actualizado_en = ${ahora} WHERE id = ?`).bind(JSON.stringify(r.destinos), r.dias, fin, p.id),
  ];
  if (r.plan) st.push(env.DB.prepare(`UPDATE ct_pedidos SET plan = ? WHERE id = ?`).bind(JSON.stringify(r.plan), p.id));
  if (p.fecha_inicio) st.push(env.DB.prepare(`UPDATE ct_lineas SET fecha = date(?, '+' || (dia - 1) || ' days') WHERE cotizacion_id = ? AND dia IS NOT NULL`).bind(p.fecha_inicio, cotId));
  const que = accion === 'insertar' ? `día agregado después del día ${body.dia}` : `día ${body.dia} sacado`;
  st.push(env.DB.prepare(`INSERT INTO ct_cambios_precio (entidad, entidad_id, campo, antes, despues, por) VALUES ('cotizacion', ?, ?, ?, ?, ?)`)
    .bind(String(cotId), `itinerario · ${que}`.slice(0, 200), borradas.length ? `se borró: ${borradas.map((l) => l.descripcion).join(' · ')}`.slice(0, 500) : null, `${r.dias} días`, por));
  await env.DB.batch(st);
  if (borradas.some((l) => l.tipo !== 'hotel') || accion === 'insertar') await dejarPaquete(env, cot, por, que);
  return json({ ...(await vistaCotizacion(env, cotId)), aviso_dias: r.aviso });
}

// Itinerario › "+ Paquete desde este día": el paquete del tarifario ocupa ese día y los siguientes en la versión que se
// edita (sin versión nueva). body = { dia, servicio_id, reemplazar }. Si los días que pisa tienen algo cargado y no vino
// `reemplazar`, devuelve 409 con { confirmar: [descripciones] } para que la pantalla pregunte.
export async function paqueteEnCotizacion(env, cotId, body, por) {
  const { cot, err } = await cotEditable(env, cotId);
  if (err) return err;
  const sib = await hermana(env, cot);
  if (sib && EDITABLES.includes(sib.estado)) return json({ error: 'Elegí primero entre la variante A y la B' }, 409);
  const catalogo = await cargarCatalogo(env);
  const s = catalogo.servicios.find((x) => x.id === Number(body && body.servicio_id) && x.activo && x.tipo === 'paquete');
  if (!s) return json({ error: 'Ese paquete no está en el tarifario' }, 400);
  const paq = paqueteDeServicio(s, { catalogo, web: await cargarWeb(env) });
  const p = pedidoDe(await env.DB.prepare(`SELECT * FROM ct_pedidos WHERE id = ?`).bind(cot.pedido_id).first());
  const lineas = (await env.DB.prepare(`SELECT * FROM ct_lineas WHERE cotizacion_id = ?`).bind(cotId).all()).results;
  const r = paqueteEnItinerario({ dia: body && body.dia, paq, lineas, destinos: p.destinos, plan: p.plan, servicioDe: (id) => catalogo.servicios.find((x) => x.id === id) });
  if (r.error) return json({ error: r.error }, 409);
  if (r.ocupadas.length && !(body && body.reemplazar)) return json({ confirmar: r.ocupadas.map((l) => `Día ${l.dia}: ${l.descripcion}`) }, 409);
  const fin = p.fecha_inicio ? sumarDias(p.fecha_inicio, r.dias - 1) : p.fecha_fin;
  const dia = Number(body.dia);
  const max = await env.DB.prepare(`SELECT COALESCE(MAX(orden), -1) + 1 AS o FROM ct_lineas WHERE cotizacion_id = ?`).bind(cotId).first();
  const linea = { dia, orden: max.o, fecha: fechaDia(p.fecha_inicio, dia), tipo: s.tipo, servicio_id: s.id, descripcion: s.nombre, pasajeros: cot.pasajeros };
  const st = [
    ...r.borradas.map((id) => env.DB.prepare(`DELETE FROM ct_lineas WHERE id = ? AND cotizacion_id = ?`).bind(id, cotId)),
    ...r.cambiadas.map((l) => env.DB.prepare(`UPDATE ct_lineas SET dia = ?, cantidad = ?, descripcion = ?, neto_cent = ?, venta_cent = ? WHERE id = ? AND cotizacion_id = ?`)
      .bind(l.dia, l.cantidad, l.descripcion, l.neto_cent, l.venta_cent, l.id, cotId)),
    insertarLinea(env, cotId, linea),
    env.DB.prepare(`UPDATE ct_pedidos SET destinos = ?, dias = ?, fecha_fin = ?, actualizado_en = ${ahora} WHERE id = ?`).bind(JSON.stringify(r.destinos), r.dias, fin, p.id),
  ];
  if (r.plan) st.push(env.DB.prepare(`UPDATE ct_pedidos SET plan = ? WHERE id = ?`).bind(JSON.stringify(r.plan), p.id));
  if (p.fecha_inicio) st.push(env.DB.prepare(`UPDATE ct_lineas SET fecha = date(?, '+' || (dia - 1) || ' days') WHERE cotizacion_id = ? AND dia IS NOT NULL`).bind(p.fecha_inicio, cotId));
  st.push(env.DB.prepare(`INSERT INTO ct_cambios_precio (entidad, entidad_id, campo, antes, despues, por) VALUES ('cotizacion', ?, ?, ?, ?, ?)`)
    .bind(String(cotId), `itinerario · paquete desde el día ${dia}`.slice(0, 200), r.ocupadas.length ? `se borró: ${r.ocupadas.map((l) => l.descripcion).join(' · ')}`.slice(0, 500) : null, `${s.nombre} · ${r.dias} días`.slice(0, 500), por));
  await env.DB.batch(st);
  await ajustarHotel(env, cotId, 'quitar', dia, await nochesDeLinea(env, linea));
  await dejarPaquete(env, cot, por, `puso ${s.nombre}`);
  const avisos = [...(r.a > r.de ? [`El viaje pasó de ${r.de} a ${r.a} días.`] : []), ...r.avisos];
  return json({ ...(await vistaCotizacion(env, cotId)), aviso_dias: avisos.join(' ') || null });
}

// Itinerario › "Cambiar traslado" (se habilita manteniendo apretado): otro servicio del tarifario, otro lugar de
// recojo o destino, o sacarlo. body = { sacar } | { servicio_id, desde, hasta }. Queda anotado en el plan del pedido
// (traslados_mano) para que "Rearmar desde el Pre-pedido" lo respete.
export const esLineaTraslado = (l) => !!l && l.tipo !== 'hotel' && (l.tipo === 'traslado' || /^(traslado|recojo)\b/i.test(String(l.descripcion || '').trim()));
export async function cambiarTraslado(env, cotId, lid, body, por) {
  const { cot, err } = await cotEditable(env, cotId);
  if (err) return err;
  const l = await env.DB.prepare(`SELECT * FROM ct_lineas WHERE id = ? AND cotizacion_id = ?`).bind(lid, cotId).first();
  if (!l) return json({ error: 'No existe la línea' }, 404);
  if (!esLineaTraslado(l)) return json({ error: 'Esta línea no es un traslado' }, 400);
  if (!l.dia) return json({ error: 'El traslado no tiene día' }, 400);
  const ped = await env.DB.prepare(`SELECT id, plan FROM ct_pedidos WHERE id = ?`).bind(cot.pedido_id).first();
  const plan = parse(ped && ped.plan, null);
  const mano = leerTrasladosMano(plan && plan.traslados_mano);
  // Si ya se había cambiado, se sigue atando a lo que puso el armado (original), no a la versión cambiada.
  const previo = mano.find((o) => o.dia === l.dia && !o.sacar && o.descripcion && o.descripcion.toLowerCase() === String(l.descripcion).toLowerCase());
  const original = previo ? previo.original : l.descripcion;
  const resto = mano.filter((o) => o !== previo && !(o.dia === l.dia && o.original === original));
  let nuevo, st = [], log;
  if (body && body.sacar) {
    nuevo = { dia: l.dia, original, sacar: true };
    st.push(env.DB.prepare(`DELETE FROM ct_lineas WHERE id = ?`).bind(lid));
    log = ['traslado sacado a mano', l.descripcion, null];
  } else {
    const sid = body && body.servicio_id ? Number(body.servicio_id) : null;
    const s = sid ? await env.DB.prepare(`SELECT id, nombre, tipo FROM ct_servicios WHERE id = ? AND activo = 1`).bind(sid).first() : null;
    if (sid && !s) return json({ error: 'Ese servicio no está en el tarifario' }, 400);
    const desde = texto(body && body.desde, 80), hasta = texto(body && body.hasta, 80);
    const desc = desde && hasta ? `${/^recojo/i.test(l.descripcion) && !s ? 'Recojo' : 'Traslado'} ${desde} → ${hasta}` : s ? s.nombre : null;
    if (!desc) return json({ error: 'Elegí otro servicio, o de dónde sale y a dónde va' }, 400);
    nuevo = { dia: l.dia, original, sacar: false, servicio_id: s ? s.id : (l.servicio_id || null), descripcion: desc };
    if (s) st.push(env.DB.prepare(`UPDATE ct_lineas SET tipo = ?, servicio_id = ?, descripcion = ?, origen_precio = 'tarifario', sin_confirmar = 0, pisado_neto = 0, pisado_venta = 0, nota = 'Traslado cambiado a mano.' WHERE id = ?`).bind(s.tipo, s.id, desc, lid));
    else st.push(env.DB.prepare(`UPDATE ct_lineas SET descripcion = ?, nota = 'Traslado cambiado a mano.' WHERE id = ?`).bind(desc, lid));
    log = ['traslado cambiado a mano', l.descripcion, desc];
  }
  const lista = [...resto, nuevo];
  if (plan) st.push(env.DB.prepare(`UPDATE ct_pedidos SET plan = ?, actualizado_en = ${ahora} WHERE id = ?`).bind(JSON.stringify({ ...plan, traslados_mano: lista }), ped.id));
  st.push(env.DB.prepare(`INSERT INTO ct_cambios_precio (entidad, entidad_id, campo, antes, despues, por) VALUES ('linea', ?, ?, ?, ?, ?)`).bind(`${cotId}:${lid}`, log[0], log[1], log[2], por));
  await env.DB.batch(st);
  return json({ ...(await vistaCotizacion(env, cotId)), traslados_mano: lista, sin_plan: !plan });
}

export async function borrarLinea(env, cotId, lid, por) {
  const { cot, err } = await cotEditable(env, cotId);
  if (err) return err;
  const l = await env.DB.prepare(`SELECT * FROM ct_lineas WHERE id = ? AND cotizacion_id = ?`).bind(lid, cotId).first();
  if (!l) return json({ error: 'No existe la línea' }, 404);
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM ct_lineas WHERE id = ?`).bind(lid),
    env.DB.prepare(`INSERT INTO ct_cambios_precio (entidad, entidad_id, campo, antes, despues, por) VALUES ('linea', ?, ?, ?, NULL, ?)`).bind(`${cotId}:${lid}`, `borrada · ${l.descripcion}`.slice(0, 200), usd(l.venta_cent), por),
  ]);
  if (l.tipo !== 'hotel') await ajustarHotel(env, cotId, 'devolver', l.dia, await nochesDeLinea(env, l));
  if (l.tipo !== 'hotel') await dejarPaquete(env, cot, por, `sacó ${l.descripcion}`);
  return json(await vistaCotizacion(env, cotId));
}

// Historial de cambios de precio de una cotización (todas sus líneas).
export async function cambiosCotizacion(env, cotId) {
  const r = await env.DB.prepare(`SELECT * FROM ct_cambios_precio WHERE (entidad = 'cotizacion' AND entidad_id = ?)
    OR (entidad = 'linea' AND entidad_id LIKE ?) ORDER BY id DESC LIMIT 200`).bind(String(cotId), `${cotId}:%`).all();
  return json({ cambios: r.results });
}
