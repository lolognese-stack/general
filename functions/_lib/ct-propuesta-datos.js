// Cotización -> datos_json de la propuesta (lo que dibuja propuesta-pagina.js). Funciones puras, salvo escribirTextos (IA).
//
// REGLA: solo precios de venta. Nada de netos, márgenes, proveedores ni notas internas: lo que se arma acá es lo que ve el
// cliente. Los textos los redacta la IA UNA vez a partir de la ficha publicada en la web (no inventa servicios, horarios ni
// precios; el código descarta lo que se pase) y quedan guardados y editables en la vista previa.

import { normalizar } from './tarifario.js';
import { sumarDias } from './cotizar.js';
import { claudeJson } from './claude.js';
import { mejorFicha, diasDeDuracion } from './ct-vincular.js';

export const DIAS_VALIDEZ = 15;
export const FOTO_RESPALDO = 'https://lunallenatravel.vercel.app/assets/wp/2023/11/puno1-1024x445.jpg';
// Bloque de vuelo: ala de avión sobre las nubes (Unsplash, licencia libre).
// Hoteles: el catálogo no tiene fotos propias; una habitación genérica antes que un paisaje de otro lugar.
export const FOTO_HOTEL = 'https://images.unsplash.com/photo-1611892440504-42a792e24d32?w=1600&q=80&auto=format&fit=crop';
export const FOTO_AVION = 'https://images.unsplash.com/photo-1436491865332-7a61a109cc05?w=1600&q=80&auto=format&fit=crop';
const MODELO_TEXTOS = 'claude-sonnet-5-5';
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const HAB = { SGL: 'simple', DBL: 'doble', TPL: 'triple' };
const pad2 = (n) => String(n).padStart(2, '0');
const parse = (v, d) => { try { return v ? JSON.parse(v) : d; } catch { return d; } };
const fecha = (iso) => new Date(iso + 'T12:00:00Z');
const corta = (iso) => `${fecha(iso).getUTCDate()} ${MESES[fecha(iso).getUTCMonth()]}`;
const rango = (a, b) => (a === b ? corta(a) : `${corta(a)} — ${corta(b)}`);
const labelDia = (n, iso) => `DÍA ${pad2(n)}` + (iso ? ` · ${DIAS[fecha(iso).getUTCDay()].toUpperCase()} ${fecha(iso).getUTCDate()} ${MESES[fecha(iso).getUTCMonth()].toUpperCase()}` : '');
const recorta = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length <= n ? t : t.slice(0, n - 1).replace(/\s+\S*$/, '') + '…'; };
const listaY = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`);
const aAzar = () => [...crypto.getRandomValues(new Uint8Array(3))].map((b) => b.toString(16).padStart(2, '0')).join('');
export const slugDe = (nombre, azar = aAzar()) => `${normalizar(String(nombre || 'cliente').split(/\s+/)[0]).slice(0, 30).replace(/\s+/g, '') || 'cliente'}-${azar}`;

// Tags que usa la plantilla: testimonios por tag y cancelación de 30 días con "trekking".
const PALABRAS = [
  [/machu\s*picchu/i, 'machu-picchu'], [/valle\s*sagrado/i, 'valle-sagrado'], [/humantay/i, 'humantay'],
  [/monta[ñn]a.*colores|7\s*colores|vinicunca/i, 'montaña-colores'], [/cuatrimoto/i, 'cuatrimotos'],
  [/nazca/i, 'nazca'], [/huacachina|paracas|\bica\b/i, 'ica'], [/titicaca|uros|amantan[ií]|taquile/i, 'puno'],
  [/trek|camino inca|salkantay|huayhuash|choquequirao/i, 'trekking'],
];

// Por qué esta cotización NO se puede publicar (la vista previa interna sí se ve, con banda roja).
// Precios de prueba, hoteles/tarifas de ejemplo, precios de la web sin confirmar o cotización sin aprobar NO bloquean:
// la propuesta sale igual y esos precios se muestran como "Tarifa estimativa" (ver avisosDe y deEstimativo).
export function bloqueosDe(vista, { vigente = true } = {}) {
  const p = vista.pendientes || {}, out = [];
  if (!vigente) out.push('Hay una versión más nueva de la cotización');
  if (vista.totales.problemas) out.push('Hay líneas sin precio');
  if (p.ilustrativas) out.push(`Hay ${p.ilustrativas} línea(s) ilustrativa(s) sin precio real`);
  return out;
}

// Lo que no bloquea pero conviene saber antes de mandarla (se ve en la banda de la vista previa).
export function avisosDe(vista) {
  const c = vista.cotizacion, p = vista.pendientes || {}, out = [];
  if (c.estado !== 'aprobada') out.push('la cotización no está aprobada');
  if (p.fecha) out.push('la fecha del viaje ya pasó: revisá el año');
  if (c.usa_prueba) out.push('usa precios de prueba (salen como tarifa estimativa)');
  if (p.ejemplo) out.push(`${p.ejemplo} hotel(es)/tarifa(s) de ejemplo (salen como tarifa estimativa)`);
  if (p.sin_confirmar) out.push(`${p.sin_confirmar} precio(s) de la web sin confirmar (salen como tarifa estimativa)`);
  if (p.paquete_web) out.push('el precio del paquete no está confirmado');
  return out;
}

// ¿El precio de esta línea es de prueba? (tarifa/hotel de ejemplo, precio web sin confirmar, margen o tipo de cambio de prueba)
export function deEstimativo(l, config = {}) {
  const pr = (config && config.es_prueba) || {};
  if (l.es_ilustrativa || l.sin_confirmar) return true;
  if (pr.margen_pct && !l.precio_es_venta && !l.pisado_venta && l.margen_fijo == null) return true;
  if (pr.tc_pen_por_usd && l.moneda === 'PEN' && !l.pisado_neto) return true;
  if (pr.temporadas && l.temporada_usada && l.temporada_usada !== 'todas') return true;
  return false;
}

// Texto de la banda roja de la vista previa (null = no hace falta: se puede publicar).
export function bandaDe(bloqueos, avisos = []) {
  if (!bloqueos.length) return avisos.length ? `Se puede publicar · ojo: ${avisos.join('; ')}` : null;
  const prueba = bloqueos.some((b) => /PRUEBA/.test(b));
  return `${prueba ? 'PRECIOS DE PRUEBA' : 'BORRADOR'} · solo vista interna, no se puede enviar al cliente (${bloqueos.join('; ')})`;
}

// Días del viaje con la ciudad donde se duerme, el tipo de día y lo que se hace.
function diasDe(p, lineas) {
  const dest = p.destinos && p.destinos.length ? p.destinos : [{ ciudad: 'Perú', noches: Math.max(0, (p.dias || 1) - 1) }];
  const noches = dest.reduce((s, d) => s + d.noches, 0);
  const n = Math.max(1, noches + 1, Number(p.dias) || 0, ...lineas.map((l) => l.dia || 1));
  const acum = []; let t = 0;
  for (const d of dest) { t += d.noches; acum.push(t); }
  const ciudadIdx = (dia) => { const i = acum.findIndex((a) => a > dia - 1); return i < 0 ? dest.length - 1 : i; };
  return { dest, n, ciudadIdx };
}

// Ciudades de paso de un traslado ("Avión Lima → Cusco (privado)" -> ['Lima', 'Cusco']). Hotel, estación, terminal y
// aeropuerto sin ciudad no son lugares del recorrido; "Aeropuerto de Juliaca" cuenta como Juliaca.
const TIPO_TRASLADO = /^(transfer|traslado|auto privado|auto|van|bus|tren|avi[oó]n|vuelo|lancha|bote)\s+/i;
const TIPO_TRASLADO_FIN = /\s+(transfer|traslado|auto privado|auto|van|bus|tren|avi[oó]n|vuelo|lancha|bote)$/i;
function lugaresDeTraslado(desc) {
  const m = String(desc || '').match(/^(.+?)\s*(?:→|->)\s*(.+?)\s*$/);
  if (!m) return [];
  return [m[1], m[2]].map((x) => x.replace(TIPO_TRASLADO, '').replace(/\s*\([^)]*\)\s*$/, '').replace(TIPO_TRASLADO_FIN, '').replace(/^aeropuerto\s+(internacional\s+)?(de\s+)?/i, '').trim())
    .filter((x) => x && x.length <= 40 && !/^(hotel|estaci[oó]n|terminal|aer[eo]{1,2}puerto|bus|puerto)\b/i.test(x));
}

const FLECHA = /(→|->)/;
// Vuelo: "Avión Lima → Cusco", "Vuelo …". Traslado: tipo traslado, o una línea a mano con flecha que no es de la web.
const esVuelo = (l) => /^(avi[oó]n|vuelo)\b/i.test(String(l.descripcion || '').trim()) || /\bavi[oó]n\s*$/i.test(String(l.descripcion || '').replace(/\s*\([^)]*\)\s*$/, ''));
const esTraslado = (l) => !esVuelo(l) && (l.tipo === 'traslado' || (l.tipo === 'manual' && !l.web_producto_id && FLECHA.test(l.descripcion || '')));

// ficha = { id, nombre, fotos[], incluye[], dias_detalle[] } de la web, o null
const fichaDe = (web, id) => (id ? web.find((w) => w.id === id) || null : null);

export function armarDatos({ vista, catalogo = { hoteles: [], servicios: [] }, web = [], textos = {}, hoy, numero, previo = null }) {
  const { cotizacion: c, pedido: p, lineas, totales: t } = vista;
  const pax = Math.max(1, Number(p.pasajeros) || 1);
  const tentativa = Boolean(p.fecha_tentativa);   // fecha elegida al crear el pedido, sin pasajes todavía
  const inicio = p.fecha_inicio || null;
  const { dest, n: nDias, ciudadIdx } = diasDe(p, lineas);
  const fin = p.fecha_fin || (inicio ? sumarDias(inicio, nDias - 1) : null);
  const fechaDia = (d) => (inicio ? sumarDias(inicio, d - 1) : null);
  const servicioDe = (l) => catalogo.servicios.find((s) => s.id === l.servicio_id) || null;
  const hotelDe = (l) => catalogo.hoteles.find((h) => h.id === l.hotel_id) || null;

  // ----- fichas de la web -----
  // Cada línea con su ficha: la de la línea, la de su servicio o, si no tiene, la que mejor coincide por nombre
  // (sin ficha no hay foto, relato ni horarios). Los traslados y vuelos no llevan ficha.
  const prodsWeb = web.filter((w) => w.activo !== 0);
  const fichas = new Map();
  const fichaLinea = (l) => {
    if (fichas.has(l)) return fichas.get(l);
    const s = servicioDe(l);
    let f = fichaDe(web, l.web_producto_id) || fichaDe(web, (s || {}).web_id);
    if (!f && l.tipo !== 'hotel' && !esTraslado(l) && !esVuelo(l)) f = mejorFicha(String(l.descripcion).split(' · ')[0], diasDeDuracion(s && s.duracion), prodsWeb);
    fichas.set(l, f || null);
    return f || null;
  };
  const fotosFicha = (f) => (f ? parse(f.fotos, Array.isArray(f.fotos) ? f.fotos : []) : []).filter((u) => /^https:\/\//.test(u));
  const diaFicha = (f, n) => (f && (f.dias_detalle || []).find((x) => Number(x.dia) === Number(n))) || null;
  const pasosDe = (dd) => (dd ? parse(dd.pasos, Array.isArray(dd.pasos) ? dd.pasos : []) : []).filter((x) => x && (x.titulo || x.texto));
  // Foto de una ciudad: la de un tour de esa ciudad o la de un día de la web que pasa ahí. Nunca la de otra ciudad.
  const fotoCiudad = (ciudad, k = 0) => {
    const n = normalizar(ciudad || '');
    // Primero los tours que nombran la ciudad (City tour Cusco), después el resto de esa ciudad.
    const deTours = web.filter((w) => w.tipo === 'tour' && normalizar(w.ciudad_base || '') === n)
      .sort((a, b) => normalizar(b.nombre || '').includes(n) - normalizar(a.nombre || '').includes(n)).flatMap(fotosFicha);
    const deDias = web.flatMap((w) => (w.dias_detalle || []).filter((d) => normalizar(d.ciudad || '') === n && /^https:\/\//.test(d.foto || '')).map((d) => d.foto));
    const fs = [...new Set([...deTours, ...deDias])];
    return fs.length ? fs[k % fs.length] : FOTO_RESPALDO;
  };

  const hoteles = lineas.filter((l) => l.tipo === 'hotel');
  const resto = lineas.filter((l) => l.tipo !== 'hotel');
  const orden = (a, b) => (a.l.orden ?? 0) - (b.l.orden ?? 0) || (a.l.id ?? 0) - (b.l.id ?? 0);
  // Actividades de varios días (2D/1N): la línea está en su primer día y sigue en los siguientes con su día de la ficha.
  const diasDeLinea = (l) => {
    if (l.web_dia || esTraslado(l) || esVuelo(l)) return 1;
    const s = servicioDe(l);
    const m = String((s && s.duracion) || '').match(/(\d+)\s*D/i) || String(l.descripcion || '').match(/\b(\d+)\s*D\s*\/\s*\d+\s*N\b/i);
    if (m) return Math.max(1, Number(m[1]));
    const f = fichaLinea(l);
    return f && f.tipo === 'tour' && Number(f.dias) > 1 ? Number(f.dias) : 1;
  };
  const porDia = new Map(), vuelos = new Map();
  const poner = (mapa, d, x) => (mapa.get(d) || mapa.set(d, []).get(d)).push(x);
  for (const l of resto) {
    const d0 = l.dia || 1;
    if (esVuelo(l)) { poner(vuelos, d0, { l }); continue; }
    const n = diasDeLinea(l);
    for (let k = 1; k <= n && d0 + k - 1 <= nDias; k++) poner(porDia, d0 + k - 1, { l, parte: l.web_dia || k, de: l.web_dia ? 1 : n });
  }

  // ----- ciudades (estadías) -----
  let desde = 1;
  const estadias = dest.map((d, i) => {
    const e = { i, ciudad: d.ciudad, noches: d.noches, primerDia: desde, ultimoDia: desde + d.noches };
    desde += d.noches;
    return e;
  });
  const hotelDeEstadia = (e) => hoteles.find((h) => h.dia === e.primerDia && normalizar(h.descripcion).includes(normalizar(e.ciudad)))
    || hoteles.find((h) => h.dia >= e.primerDia && h.dia < e.ultimoDia) || null;
  // Sin hotel propio: la noche va dentro de un tour de varios días (2D/1N) o en un bus nocturno.
  const alojamientoSinHotel = (e) => {
    const enRango = resto.filter((l) => (l.dia || 1) >= e.primerDia && (l.dia || 1) < e.ultimoDia);
    const tour = enRango.find((l) => !esTraslado(l) && !esVuelo(l) && diasDeLinea(l) > 1);
    if (tour) return `Incluido en ${String(tour.descripcion).split(' · ')[0].replace(/\s*\(.*\)\s*$/, '')}`;
    if (enRango.some((l) => esTraslado(l) && /nocturno|bus cama|de noche/i.test(l.descripcion || ''))) return 'Noche en bus cama';
    return 'Hotel a confirmar';
  };
  const nombreHotel = (l) => (l ? String(l.descripcion).split(' · ')[0] : 'Hotel a confirmar');
  const ciudadesTxt = new Map((textos.ciudades || []).map((x) => [normalizar(x.nombre), x]));

  const ciudades = estadias.map((e) => {
    const h = hotelDeEstadia(e);
    const tx = ciudadesTxt.get(normalizar(e.ciudad)) || {};
    return {
      nombre: e.ciudad, rango: inicio ? rango(fechaDia(e.primerDia), fechaDia(Math.min(nDias, e.ultimoDia))) : '',
      titulo: tx.titulo || e.ciudad, noches: e.noches, hotel: h ? nombreHotel(h) : alojamientoSinHotel(e), linea: tx.linea || '', tags: lista4(tx.tags),
      foto: fotoCiudad(e.ciudad, 1),
    };
  });

  // ----- día por día -----
  const diasTx = new Map((textos.dias || []).map((x) => [Number(x.dia), x]));
  const flujo = [];
  let estadiaPrev = -1, capN = 0;
  const capitulos = new Set();
  const capitulo = (ciudad, noches, fechaTxt, k) => {
    const tx = ciudadesTxt.get(normalizar(ciudad)) || {};
    capitulos.add(normalizar(ciudad));
    return { t: 'cap', n: ++capN, fecha: fechaTxt, ciudad, foto: fotoCiudad(ciudad, k), titulo: tx.titulo || ciudad, copy: tx.copy || '', noches, pills: [] };
  };
  const limpiaDesc = (t) => String(t || '').replace(/\s*\((privado|compartido)\)\s*$/i, '').trim();
  const bloqueVuelo = (l) => {
    const [a, b] = lugaresDeTraslado(l.descripcion);
    const pp = (Number(l.venta_cent) || 0) / pax / 100;
    return { t: 'vuelo', dia: l.dia || 1, texto: a && b ? `Vuelo ${a} → ${b}` : limpiaDesc(l.descripcion), detalle: [l.horario, inicio ? corta(fechaDia(l.dia || 1)) : ''].filter(Boolean).join(' · '), foto: FOTO_AVION,
      precio: pp > 0 && t.modo !== 'paquete_web' ? `USD ${new Intl.NumberFormat('en-US').format(Math.round(pp))} p/p` : '' };
  };
  const esEstadia = (c) => estadias.some((e) => normalizar(e.ciudad) === normalizar(c));
  for (let d = 1; d <= nDias; d++) {
    const e = estadias[ciudadIdx(d)];
    const items = (porDia.get(d) || []).sort(orden);
    const acts = items.filter((x) => !esTraslado(x.l));
    const tras = items.filter((x) => esTraslado(x.l));
    const vs = (vuelos.get(d) || []).sort(orden).map((x) => x.l);
    const llega = vs.filter((v) => { const [, b] = lugaresDeTraslado(v.descripcion); return b && normalizar(b) === normalizar(e.ciudad); });
    const sale = vs.filter((v) => !llega.includes(v));
    // Un día sin tours pero con un traslado (bus, Ruta del Sol…) es un día de viaje, no un día libre.
    const kind = d === 1 ? 'llegada' : acts.length || tras.length ? 'principal' : d === nDias ? 'regreso' : 'libre';
    // Vuelo de llegada: primero la ciudad de donde sale (Lima), después el vuelo y recién ahí la ciudad del viaje.
    for (const v of llega) {
      const [a] = lugaresDeTraslado(v.descripcion);
      if (a && !esEstadia(a) && !capitulos.has(normalizar(a)) && e.i !== estadiaPrev) flujo.push(capitulo(a, 0, inicio ? corta(fechaDia(d)) : '', 0));
      flujo.push(bloqueVuelo(v));
    }
    if (e.i !== estadiaPrev && kind !== 'regreso') {
      flujo.push(capitulo(e.ciudad, e.noches, inicio ? rango(fechaDia(e.primerDia), fechaDia(Math.min(nDias, e.ultimoDia))) : '', 2));
      estadiaPrev = e.i;
    }
    // Título y relato de cada actividad: del día de su ficha (en un 2D/1N, el día 2 es el día 2 de la ficha).
    const partes = acts.map((x) => {
      const f = fichaLinea(x.l), dd = diaFicha(f, x.parte), nombre = String(x.l.descripcion).split(' · ')[0];
      const titulo = f && f.tipo === 'paquete' && dd && dd.titulo ? dd.titulo : x.de > 1 ? `${nombre} · día ${x.parte} de ${x.de}` : nombre;
      const pasos = pasosDe(dd);
      const relato = pasos.length ? (x.parte === 1 && f && f.resumen ? f.resumen : '') : (dd && dd.relato) || (x.parte === 1 && f && f.resumen) || '';
      return { x, f, dd, titulo, pasos, relato };
    });
    const nombres = [...new Set(partes.map((p) => p.titulo))];
    if (!acts.length && kind === 'principal') nombres.push(...new Set(tras.map(({ l }) => limpiaDesc(l.descripcion))));
    const relatoFicha = recorta(partes.map((p) => p.relato).filter(Boolean).join(' '), 700);
    const base = textosBase(kind, e.ciudad, nombres, relatoFicha, d, tras.length > 0);
    const tx = diasTx.get(d) || {};
    // Hora por hora: los pasos de la ficha (con su hora); los traslados del día van como un paso más.
    const momentos = [
      ...tras.map(({ l }) => ({ time: l.horario || '', title: limpiaDesc(l.descripcion), text: '', image: '' })),
      ...partes.flatMap((p) => p.pasos.map((m) => ({ time: m.hora || '', title: m.titulo || '', text: recorta(m.texto, 300), image: /^https:\/\//.test(m.foto || '') ? m.foto : '' }))),
    ].slice(0, 14);
    const conHora = momentos.filter((m) => m.time || m.text).length;
    const fotoDia = partes.flatMap((p) => [p.dd && p.dd.foto, ...p.pasos.map((m) => m.foto), ...fotosFicha(p.f).slice(p.x.parte > 1 ? 1 : 0)])
      .find((u) => u && /^https:\/\//.test(u)) || fotoCiudad(e.ciudad, d);
    const chips = [...new Set(partes.flatMap((p) => parse(p.f && p.f.incluye, Array.isArray(p.f && p.f.incluye) ? p.f.incluye : [])).map((x) => recorta(typeof x === 'string' ? x : '', 60)).filter(Boolean))].slice(0, 4);
    flujo.push({
      t: 'dia', dia: d, kind, lugar: kind === 'llegada' ? `${e.ciudad} · llegada` : kind === 'regreso' ? 'regreso' : nombres[0] || e.ciudad,
      label: labelDia(d, fechaDia(d)), foto: fotoDia,
      // Día libre: dice "Día libre" y nada más (ni la IA le inventa un relato).
      kicker: tx.kicker || base.kicker, titulo: kind === 'libre' ? base.titulo : tx.titulo || base.titulo, relato: kind === 'libre' ? '' : tx.relato || base.relato,
      chips, momentos: conHora ? momentos : [],
    });
    // el hotel aparece el día que llegas a cada ciudad
    for (const h of hoteles.filter((x) => (x.dia || 1) === d)) {
      const ha = hotelDe(h);
      const unit = h.cantidad * (h.unidades || 1) ? Math.round(h.venta_cent / (h.cantidad * (h.unidades || 1))) / 100 : 0;
      const salida = inicio ? corta(fechaDia(d + h.cantidad)) : '';
      flujo.push({
        t: 'hotel', dia: d, ciudad: e.ciudad, nombre: nombreHotel(h), noches: h.cantidad, foto: FOTO_HOTEL,
        filas: [
          ['Estadía', `${h.cantidad} ${h.cantidad === 1 ? 'noche' : 'noches'}`],
          inicio ? ['Entrada · salida', `${corta(fechaDia(d))} → ${salida}`] : null,
          ['Habitación', `${h.unidades || 1} ${(h.unidades || 1) === 1 ? 'habitación' : 'habitaciones'} ${HAB[h.habitacion] || ''}`.trim()],
          ha && ha.categoria ? ['Categoría', ha.categoria.charAt(0).toUpperCase() + ha.categoria.slice(1)] : null,
          unit > 0 ? ['Tarifa estimativa', `USD ${new Intl.NumberFormat('en-US').format(Math.round(unit))} por habitación / noche`] : null,
        ].filter(Boolean),
      });
    }
    for (const v of sale) flujo.push(bloqueVuelo(v));
  }

  // ----- precio (solo de venta) -----
  const totalPP = Math.round(t.venta_cent / pax) / 100;
  const porPaquete = t.modo === 'paquete_web';
  const ventaHotel = hoteles.reduce((s, l) => s + l.venta_cent, 0);
  const alojPP = porPaquete ? 0 : Math.round(ventaHotel / pax) / 100;
  const nochesAloj = hoteles.reduce((s, l) => s + l.cantidad, 0);
  const tours = [...new Set(resto.map((l) => String(l.descripcion).split(' · ')[0]))];
  // Detalle: el precio de venta por persona de cada cosa (se despliega en la propuesta). Hoteles y vuelos van como
  // "tarifa estimativa": cambian con la disponibilidad hasta reservar.
  const ppDe = (l) => Math.round((Number(l.venta_cent) || 0) / pax) / 100;
  const vuelosL = resto.filter(esVuelo);
  const otros = resto.filter((l) => !esVuelo(l));
  const vuelosPP = porPaquete ? 0 : Math.round(vuelosL.reduce((s, l) => s + ppDe(l), 0) * 100) / 100;
  const detalle = (ls, nombre, est) => ls.slice().sort((a, b) => ((a.dia || 0) - (b.dia || 0)) || ((a.orden ?? 0) - (b.orden ?? 0)))
    .map((l) => ({ t: nombre(l), pp: ppDe(l), nota: est || deEstimativo(l, c.config) ? 'Tarifa estimativa' : '' }));
  const hayEstimativos = lineas.some((l) => deEstimativo(l, c.config));
  const filas = porPaquete
    ? [{ titulo: 'Paquete completo', detalle: 'Alojamiento, tours, entradas y traslados incluidos', montoPP: totalPP, items: tours }]
    : [
      hoteles.length ? { titulo: `Alojamiento · ${nochesAloj} ${nochesAloj === 1 ? 'noche' : 'noches'}`, detalle: 'Tarifa estimativa por persona', montoPP: alojPP,
        items: detalle(hoteles, (h) => `${nombreHotel(h)} · ${h.cantidad} ${h.cantidad === 1 ? 'noche' : 'noches'}`, true) } : null,
      vuelosL.length ? { titulo: `Vuelos internos · ${vuelosL.length}`, detalle: 'Tarifa estimativa por persona: se confirma al emitir', montoPP: vuelosPP,
        items: detalle(vuelosL, (l) => bloqueVuelo(l).texto, true) } : null,
      { titulo: 'Tours, entradas y traslados', detalle: otros.some((l) => deEstimativo(l, c.config)) ? 'Recorrido terrestre con asistencia del equipo · incluye tarifas estimativas' : 'Recorrido terrestre con asistencia del equipo', montoPP: Math.round((totalPP - alojPP - vuelosPP) * 100) / 100,
        items: detalle(otros, (l) => limpiaDesc(l.descripcion), false) },
    ].filter(Boolean);

  const tags = new Set(dest.map((d) => normalizar(d.ciudad)).filter(Boolean).map((x) => x.replace(/\s+/g, '-')));
  for (const l of lineas) for (const [re, tag] of PALABRAS) if (re.test(l.descripcion)) tags.add(tag);

  // Recorrido en orden: por cada día, las ciudades de paso de sus traslados y la ciudad donde duerme
  // (así "llega a Lima y vuela a Cusco" muestra Lima aunque no duerma ahí).
  const recorrido = [];
  const sumar = (c) => { if (c && !recorrido.some((x) => normalizar(x) === normalizar(c))) recorrido.push(c); };
  for (let d = 1; d <= nDias; d++) {
    for (const l of (porDia.get(d) || []).slice().sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0))) lugaresDeTraslado(l.descripcion).forEach(sumar);
    if (d < nDias || !recorrido.length) sumar(estadias[ciudadIdx(d)].ciudad);
  }
  const ciudadesNombre = recorrido.length ? recorrido : dest.map((d) => d.ciudad);
  const datos = {
    v: 1,
    numero: numero || `CT-${p.id}-v${c.version}`,
    cliente: String(p.nombre).trim().split(/\s+/)[0],
    validUntil: previo ? previo.validUntil : sumarDias(hoy, DIAS_VALIDEZ),
    status: 'enviada',
    version: previo ? previo.version : 1,
    updatedAt: previo ? previo.updatedAt : hoy,
    changelog: previo ? previo.changelog : [{ version: 1, fecha: hoy, texto: 'Propuesta enviada.' }],
    videoUrl: previo ? previo.videoUrl : null,
    tags: [...tags],
    viaje: {
      nombre: `Perú: ${listaY(ciudadesNombre)}`, pais: 'Perú', paisOrigen: p.pais || '', inicio, fin, pasajeros: pax,
      // Con menores el precio no es parejo por persona: la propuesta muestra el total del grupo y el reparto adultos / menores.
      adultos: Number.isInteger(p.adultos) ? p.adultos : pax, menores: Array.isArray(p.menores) ? p.menores.filter((e) => Number.isInteger(e)) : [],
      fechas: inicio ? `${rango(inicio, fin || inicio)}${tentativa ? ' (tentativas)' : ''}` : 'Fechas a confirmar',
      dias: nDias, destinos: dest.length, tentativa,
    },
    portada: { foto: (ciudades[0] && ciudades[0].foto) || FOTO_RESPALDO, lugar: (dest[0] && dest[0].ciudad) || 'Perú' },
    recorrido: { copy: textos.recorrido || '' },
    ciudades,
    flujo,
    final: { stats: `${nDias} ${nDias === 1 ? 'día' : 'días'} · ${dest.length} ${dest.length === 1 ? 'destino' : 'destinos'} · ${Math.max(0, nDias - 1)} noches`, titulo: (textos.final && textos.final.titulo) || '', nota: (textos.final && textos.final.nota) || '' },
    incluye: { copy: '', items: incluyeDe(resto, servicioDe, hoteles.length), no_incluye: noIncluyeDe(resto, servicioDe) },
    precio: { totalPP, totalGrupo: Math.round(t.venta_cent) / 100, ventaAdultos: t.venta_adultos_cent == null ? null : Math.round(t.venta_adultos_cent) / 100, ventaMenores: t.venta_menores_cent == null ? null : Math.round(t.venta_menores_cent) / 100, copy: '', filas, nota: hayEstimativos || porPaquete && c.usa_prueba ? 'Las tarifas marcadas como estimativas se confirman al reservar.' : '' },
  };
  return datos;
}

const lista4 = (v) => (Array.isArray(v) ? v.map((x) => recorta(x, 40)).filter(Boolean).slice(0, 4) : []);

// "Qué incluye" desde el catálogo: lo que el cliente compra, sin netos ni notas internas.
function incluyeDe(resto, servicioDe, hayHoteles) {
  const items = [];
  if (hayHoteles) items.push({ title: 'Alojamiento con desayuno', detail: 'En habitación doble, según el detalle de cada ciudad.' });
  const vistos = new Set();
  for (const l of resto) {
    const s = servicioDe(l);
    const clave = s ? s.id : l.descripcion;
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    items.push({ title: recorta(String(l.descripcion).split(' · ')[0], 90), detail: recorta(s && s.incluye, 160) });
  }
  return items.slice(0, 8);
}
function noIncluyeDe(resto, servicioDe) {
  const xs = [...new Set(resto.map((l) => (servicioDe(l) || {}).no_incluye).filter(Boolean))];
  return xs.length ? recorta(xs.join(' · '), 300) : '';
}

// Texto base de un día (lo que queda si la IA no lo redactó): sale de la ficha de la web o es genérico.
function textosBase(kind, ciudad, nombres, relatoFicha, d, conTraslado = false) {
  if (kind === 'llegada') {
    return { kicker: `Llegada a ${ciudad}`, titulo: nombres.length ? `Llegada a ${ciudad} y ${nombres.join(' + ')}`.slice(0, 120) : `Llegada a ${ciudad}`,
      relato: recorta(`${conTraslado ? `Los recibimos en ${ciudad} y los llevamos al hotel.` : `Llegada a ${ciudad}.`} ${relatoFicha}`, 700) };
  }
  if (kind === 'regreso') return { kicker: ciudad, titulo: 'Regreso', relato: `Traslado al aeropuerto con tiempo para tu vuelo de regreso.` };
  if (kind === 'libre') return { kicker: ciudad, titulo: 'Día libre', relato: '' };
  return { kicker: ciudad, titulo: nombres.join(' + ').slice(0, 120) || `Día ${d}`, relato: recorta(relatoFicha, 700) };
}

// ---------- textos con IA ----------
const ESQUEMA = {
  type: 'object', additionalProperties: false, required: ['recorrido', 'ciudades', 'dias', 'final'],
  properties: {
    recorrido: { type: 'string' },
    ciudades: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['nombre', 'titulo', 'linea', 'copy'], properties: {
      nombre: { type: 'string' }, titulo: { type: 'string' }, linea: { type: 'string' }, copy: { type: 'string' } } } },
    dias: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['dia', 'kicker', 'titulo', 'relato'], properties: {
      dia: { type: 'integer' }, kicker: { type: 'string' }, titulo: { type: 'string' }, relato: { type: 'string' } } } },
    final: { type: 'object', additionalProperties: false, required: ['titulo', 'nota'], properties: { titulo: { type: 'string' }, nota: { type: 'string' } } },
  },
};
const SISTEMA = `Redactas los textos de una propuesta de viaje de Luna Llena Travel (agencia de Cusco, Perú). Tono cálido y concreto, en español neutro, tuteando ("tú"/"ustedes"). Frases cortas, sin exagerar ni usar signos de admiración.
REGLAS: usa SOLO los servicios, lugares y datos que te paso. No inventes horarios, hoteles, comidas ni experiencias que no estén en los datos. No menciones precios, dinero, descuentos ni proveedores. Cada relato de día: 2 a 4 oraciones, máximo 600 caracteres. "titulo" de día: máximo 70 caracteres. "kicker": máximo 40 caracteres. "linea" de ciudad: una frase de máximo 140 caracteres. "copy" de ciudad: máximo 220. "recorrido": máximo 250 caracteres, resume el viaje de principio a fin. final.titulo máximo 70; final.nota déjala vacía.
Si el viaje tiene una sola ciudad, no la presentes como "puerta de entrada" ni como punto de partida hacia otros destinos.
Devuelve un texto para CADA día y CADA ciudad que te paso.`;

export function datosParaIA(datos) {
  return {
    cliente: datos.cliente, viajeros: datos.viaje.pasajeros,
    ciudades: datos.ciudades.map((c) => ({ nombre: c.nombre, noches: c.noches, hotel: c.hotel })),
    dias: datos.flujo.filter((x) => x.t === 'dia').map((x) => ({ dia: x.dia, tipo: x.kind, ciudad: x.lugar, que_se_hace: x.titulo, ficha_web: x.relato })),
  };
}

// Valida lo que devolvió la IA: lo que no sirve se descarta y queda el texto base. Nunca precios.
export function validarTextos(crudo, datos) {
  const out = { recorrido: '', ciudades: [], dias: [], final: {} };
  const limpio = (s, max) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return !t || /USD|US\$|\$\s?\d|soles|\bPEN\b/i.test(t) ? '' : t.slice(0, max); };
  if (!crudo || typeof crudo !== 'object') return out;
  out.recorrido = limpio(crudo.recorrido, 300);
  const nombres = new Set(datos.ciudades.map((c) => normalizar(c.nombre)));
  for (const c of Array.isArray(crudo.ciudades) ? crudo.ciudades : []) {
    if (!nombres.has(normalizar(c && c.nombre))) continue;
    out.ciudades.push({ nombre: c.nombre, titulo: limpio(c.titulo, 80), linea: limpio(c.linea, 200), copy: limpio(c.copy, 300) });
  }
  const diasOk = new Set(datos.flujo.filter((x) => x.t === 'dia').map((x) => x.dia));
  const vistos = new Set();
  for (const d of Array.isArray(crudo.dias) ? crudo.dias : []) {
    const n = Number(d && d.dia);
    if (!diasOk.has(n) || vistos.has(n)) continue;
    vistos.add(n);
    out.dias.push({ dia: n, kicker: limpio(d.kicker, 100), titulo: limpio(d.titulo, 120), relato: limpio(d.relato, 700) });
  }
  out.final = { titulo: limpio(crudo.final && crudo.final.titulo, 90), nota: '' };
  return out;
}

// Pide los textos a Claude. Si falla (sin key, sin red, respuesta rota) devuelve null y la propuesta sale con los textos base.
export async function escribirTextos(env, datos) {
  try {
    const { datos: crudo, modelo } = await claudeJson(env, {
      system: SISTEMA, user: JSON.stringify(datosParaIA(datos)), schema: ESQUEMA, maxTokens: 6000, modelo: MODELO_TEXTOS,
    });
    return { textos: validarTextos(crudo, datos), modelo };
  } catch (e) {
    return { textos: null, error: String(e.message || e).slice(0, 160) };
  }
}

// ---------- edición desde la vista previa ----------
// Solo se pueden tocar textos, fotos y vencimiento: la ruta tiene que estar en esta lista.
const URL_HTTPS = /^https:\/\/[^\s"'<>]{4,500}$/;
const REGLAS = [
  [/^validUntil$/, (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined)],
  [/^videoUrl$/, (v) => (v === '' ? null : URL_HTTPS.test(v) ? v : undefined)],
  [/^cliente$/, (v) => (v.trim() ? v.trim().slice(0, 60) : undefined)],
  [/^portada\.foto$/, (v) => (URL_HTTPS.test(v) ? v : undefined)],
  [/^(recorrido|incluye)\.copy$/, (v) => v.trim().slice(0, 300)],
  [/^incluye\.no_incluye$/, (v) => v.trim().slice(0, 300)],
  [/^precio\.(copy|nota)$/, (v) => v.trim().slice(0, 400)],
  [/^final\.(titulo|nota)$/, (v) => v.trim().slice(0, 240)],
  [/^ciudades\.\d+\.(linea|titulo)$/, (v) => v.trim().slice(0, 200)],
  [/^ciudades\.\d+\.foto$/, (v) => (URL_HTTPS.test(v) ? v : undefined)],
  [/^flujo\.\d+\.(titulo|kicker)$/, (v) => (v.trim() ? v.trim().slice(0, 120) : undefined)],
  [/^flujo\.\d+\.(relato|copy)$/, (v) => v.trim().slice(0, 700)],
  [/^flujo\.\d+\.foto$/, (v) => (URL_HTTPS.test(v) ? v : undefined)],
];

// cambios = [{ ruta: 'flujo.3.relato', valor: '...' }]. Devuelve { datos, errores }; no toca el original.
export function aplicarCambios(datos, cambios) {
  const nuevo = JSON.parse(JSON.stringify(datos));
  const errores = [];
  for (const c of Array.isArray(cambios) ? cambios : []) {
    const ruta = String(c && c.ruta || '');
    const regla = REGLAS.find(([re]) => re.test(ruta));
    if (!regla || typeof c.valor !== 'string') { errores.push(`No se puede editar "${ruta}"`); continue; }
    const v = regla[1](c.valor);
    if (v === undefined) { errores.push(`Valor no válido en "${ruta}"`); continue; }
    const partes = ruta.split('.');
    let o = nuevo;
    for (const k of partes.slice(0, -1)) o = o == null ? undefined : o[k];
    const ultimo = partes[partes.length - 1];
    if (!o || typeof o !== 'object') { errores.push(`No existe "${ruta}"`); continue; }
    o[ultimo] = v;
  }
  return { datos: nuevo, errores };
}
