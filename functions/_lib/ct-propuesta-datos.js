// Cotización -> datos_json de la propuesta (lo que dibuja propuesta-pagina.js). Funciones puras, salvo escribirTextos (IA).
//
// REGLA: solo precios de venta. Nada de netos, márgenes, proveedores ni notas internas: lo que se arma acá es lo que ve el
// cliente. Los textos los redacta la IA UNA vez a partir de la ficha publicada en la web (no inventa servicios, horarios ni
// precios; el código descarta lo que se pase) y quedan guardados y editables en la vista previa.

import { normalizar, HABITACIONES, habTxt } from './tarifario.js';
import { sumarDias, estadiasPaquete, cambiosHotelDe } from './cotizar.js';
import { claudeJson } from './claude.js';
import { CRITERIO_PROPUESTAS } from './criterio-propuestas.js';
import { mejorFicha, diasDeDuracion } from './ct-vincular.js';
import { nochesDePaquete } from './ct-noches.js';
import { registroFotos, reservadasDe, fotografiarDia } from './ct-fotos.js';
import { fotosDe, fotosHotel, lugar, lugaresDe, lugarDeCiudad, paradasDeActividad, paradasDe } from './ct-mapa.js';

export const DIAS_VALIDEZ = 15;
export const FOTO_RESPALDO = 'https://lunallenatravel.vercel.app/assets/wp/2023/11/puno1-1024x445.jpg';
// Bloque de vuelo: ala de avión sobre las nubes (Unsplash, licencia libre).
// Hoteles: el catálogo no tiene fotos propias; una habitación genérica antes que un paisaje de otro lugar.
export const FOTO_HOTEL = 'https://images.unsplash.com/photo-1611892440504-42a792e24d32?w=1600&q=80&auto=format&fit=crop';
export const FOTO_AVION = 'https://images.unsplash.com/photo-1436491865332-7a61a109cc05?w=1600&q=80&auto=format&fit=crop';
// Pasar a 'claude-opus-5-5' cuando Lorenzo lo decida (plan de propuestas con Opus, fase 9): es solo esta constante.
const MODELO_TEXTOS = 'claude-sonnet-5-5';
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const HAB = Object.fromEntries(HABITACIONES.map((h) => [h, habTxt(h)]));
const pad2 = (n) => String(n).padStart(2, '0');
const parse = (v, d) => { try { return v ? JSON.parse(v) : d; } catch { return d; } };
// Columnas JSON de la web: vienen como texto de la base o ya como objeto (pruebas, armado en memoria).
const deJson = (v, d) => (v && typeof v === 'object' ? v : parse(v, d));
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
  const faltan = (vista.lineas || []).filter((l) => l.sin_confirmar && !(Number(l.venta_cent) > 0)).map((l) => l.descripcion);
  if (faltan.length) out.push(`sin precio y fuera del total: ${faltan.join(', ')} (al cliente le sale "A confirmar")`);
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
// Horas del vuelo para el cliente: "08:00 → 13:00" con las horas cargadas; si no, el horario escrito.
const horasVuelo = (l) => (l.hora_salida && l.hora_llegada ? `${l.hora_salida} → ${l.hora_llegada}` : l.hora_salida ? `Sale ${l.hora_salida}` : l.hora_llegada ? `Llega ${l.hora_llegada}` : l.horario || '');
// Vuelo: "Avión Lima → Cusco", "Vuelo …". Traslado: tipo traslado, o una línea a mano con flecha que no es de la web.
const esVuelo = (l) => /^(avi[oó]n|vuelo)\b/i.test(String(l.descripcion || '').trim()) || /\bavi[oó]n\s*$/i.test(String(l.descripcion || '').replace(/\s*\([^)]*\)\s*$/, ''));
// Vuelo con número cargado = ya está reservado: el precio sale normal, sin "Tarifa estimativa".
// Salvo el elegido en el buscador (vuelo_estimado): tiene número y precio, pero falta reservarlo.
const vueloConfirmado = (l) => !l.vuelo_estimado && !!String(l.numero_vuelo || '').trim() && Number(l.venta_cent) > 0;
const esTraslado = (l) => !esVuelo(l) && (l.tipo === 'traslado' || (l.tipo === 'manual' && !l.web_producto_id && FLECHA.test(l.descripcion || '')));

// Alojado por su cuenta (Airbnb, familia…): no hay hotel que confirmar.
const sinHotel = (p) => p.categoria_hotel === 'sin_hotel';
// Sin precio y fuera del total: al cliente le sale "A confirmar".
const aConfirmar = (l) => Boolean(l.sin_confirmar) && !(Number(l.venta_cent) > 0);
const esAguas = (c) => normalizar(c || '') === 'aguas-calientes';
// Las fichas leídas de la web traen a veces "&amp;" en la dirección de la foto: así Unsplash ignora el tamaño y baja el original.
const urlFoto = (u) => { const x = String(u || '').replace(/&amp;/g, '&'); return /^https:\/\//.test(x) ? x : ''; };
// Pasos que cuentan la vuelta a la ciudad de salida: no van si esa noche duerme en otro lado.
const VUELVE = /\b(regres\w*|retorn\w*|volve\w*|lleg\w+|hasta)\b[^.]{0,40}\bcusco\b/i;
// Tours con dos turnos ("turno tarde: 13:30" en la ficha): el día de llegada, o si la línea tiene ese horario, se muestra el de la tarde.
const aMin = (h) => { const m = String(h || '').match(/(\d{1,2})[:.](\d{2})\s*(pm|p\.m)?/i); return m ? (Number(m[1]) % 24 + (m[3] && Number(m[1]) < 12 ? 12 : 0)) * 60 + Number(m[2]) : null; };
const aHora = (n) => `${pad2(Math.floor(n / 60) % 24)}:${pad2(n % 60)}`;
const TURNO = /\s*\(?\s*turno (?:de la )?tarde:?\s*(\d{1,2}[:.]\d{2})(?:\s*(?:pm|hrs?|h))?\s*\)?/i;
export function turnoTarde(pasos, { llegada = false, horario = '' } = {}) {
  const tx = pasos.map((m) => `${m.titulo || ''} ${m.texto || ''}`).join(' ').match(TURNO);
  if (!tx) return pasos;
  const tarde = aMin(tx[1]), ini = aMin((pasos.find((m) => aMin(m.hora) !== null) || {}).hora);
  if (tarde === null || ini === null || !(llegada || aMin(horario) === tarde)) return pasos;
  return pasos.map((m) => ({ ...m, hora: aMin(m.hora) === null ? m.hora : aHora(aMin(m.hora) + tarde - ini), texto: String(m.texto || '').replace(TURNO, '') }));
}
// Un recojo del aeropuerto o del hotel abre el día; los demás traslados van donde los pone el orden del itinerario.
const ABRE_DIA = /^(recojo|recogida)\b|aeropuerto[^→>]*(→|->)|^\s*(\w+\s+){0,3}hotel\s*(→|->)/i;

// ficha = { id, nombre, fotos[], incluye[], dias_detalle[] } de la web, o null
const fichaDe = (web, id) => (id ? web.find((w) => w.id === id) || null : null);

export function armarDatos(args, reservar = null) {
  // Dos pasadas: la primera sabe qué ciudades y paradas tiene el viaje (sus primeras fotos son del capítulo y del mapa); la segunda
  // reparte el resto sin tocarlas. Lo que no son fotos sale igual en las dos.
  if (!reservar) return armarDatos(args, reservadasDe(armarDatos(args, new Set())));
  return conHotelElegidoEnTextos(armarUnaVez(args, reservar), args);
}
// Paquete con el hotel cambiado (pedido 42: Luz Garden en vez del Vista): la ficha de la web, el "Incluye" del servicio y los
// textos de la IA siguen nombrando el hotel del paquete. Todo texto de la propuesta que lo nombre pasa a nombrar el elegido,
// salvo que el viaje duerma también en ese hotel en otra noche.
export function conHotelElegidoEnTextos(datos, { vista, catalogo = { hoteles: [], servicios: [] } }) {
  const lineas = (vista && vista.lineas) || [];
  const enUso = new Set(lineas.filter((l) => l.tipo === 'hotel').map((l) => l.hotel_id));
  const cambios = new Map();
  for (const l of lineas) {
    if (l.tipo === 'hotel' || !cambiosHotelDe(l).length) continue;
    const s = catalogo.servicios.find((x) => x.id === l.servicio_id);
    for (const e of estadiasPaquete(s, cambiosHotelDe(l))) {
      if (e.hotel_id === e.original_id || enUso.has(e.original_id)) continue;
      const viejo = catalogo.hoteles.find((h) => h.id === e.original_id), nuevo = catalogo.hoteles.find((h) => h.id === e.hotel_id);
      if (viejo && nuevo) cambios.set(viejo.nombre, nuevo.nombre);
    }
  }
  if (!cambios.size) return datos;
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp([...cambios.keys()].map(esc).join('|'), 'gi');
  const porNombre = new Map([...cambios].map(([k, v]) => [k.toLowerCase(), v]));
  const cambiar = (v) => (typeof v === 'string' ? v.replace(re, (m) => porNombre.get(m.toLowerCase()) || m)
    : Array.isArray(v) ? v.map(cambiar) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cambiar(x)])) : v);
  return cambiar(datos);
}
// Paquetes que ya traen la noche en un hotel (servicio_id -> nombre del hotel, tal como está en Hoteles). En la propuesta el
// hotel va aparte, con sus fotos y el precio de cada habitación, y al paquete se le descuenta eso: el total no cambia
// (Lorenzo, 18/12/2026, pedido 34). Si esa noche ya tiene un hotel cargado a mano (ej. Luz Garden), manda ese.
export const HOTEL_DEL_PAQUETE = { 2: 'Hotel Vista Machupicchu', 224: 'Hotel Vista Machupicchu' };   // 224: el mismo paquete cargado para el #42
// Habitaciones para n personas: triples y, lo que sobra, dobles (5 = 1 doble + 1 triple; 4 = 2 dobles; 1 = simple).
export function habitacionesPara(n) {
  const out = [];
  let r = Math.max(1, Math.floor(Number(n) || 1));
  while (r > 0) {
    if (r === 1) { out.push('SGL'); r = 0; } else if (r === 2 || r === 4) { out.push('DBL'); r -= 2; } else { out.push('TPL'); r -= 3; }
  }
  return out;
}
export function conHotelDelPaquete(lineas, catalogo, pax, config = {}) {
  const tc = Number(config && config.tc_pen_por_usd) || 0;
  const out = lineas.slice();
  for (const l of lineas) {
    const nombre = l.tipo !== 'hotel' && HOTEL_DEL_PAQUETE[l.servicio_id];
    if (!nombre || !l.dia) continue;
    if (lineas.some((h) => h.tipo === 'hotel' && (h.dia || 0) <= l.dia && l.dia < (h.dia || 0) + (Number(h.cantidad) || 1))) continue;
    // Hotel cambiado en la línea (pedido 42: Luz Garden en vez del Vista): va ese, con sus fotos y su precio.
    const cambio = cambiosHotelDe(l).find((x) => x.orden === 0);
    const hotel = (cambio && (catalogo.hoteles || []).find((h) => h.id === cambio.hotel_id))
      || (catalogo.hoteles || []).find((h) => normalizar(h.nombre) === normalizar(nombre));
    if (!hotel) continue;
    const precio = (hab) => {
      const tf = (hotel.tarifas || []).find((x) => x.habitacion === hab && !x.es_ilustrativa);
      if (!tf) return null;
      const c = Number(tf.neto_cent) || 0;
      return tf.moneda === 'PEN' ? (tc > 0 ? Math.round(c / tc) : null) : c;
    };
    const habs = habitacionesPara(pax);
    const precios = habs.map(precio);
    if (precios.some((x) => !(x > 0))) continue;
    const suma = precios.reduce((a, b) => a + b, 0);
    if (suma >= (Number(l.venta_cent) || 0)) continue;
    const grupos = [...new Set(habs)].map((hab) => ({ hab, n: habs.filter((x) => x === hab).length, c: precios[habs.indexOf(hab)] }));
    out.splice(out.indexOf(l), 1, { ...l, venta_cent: (Number(l.venta_cent) || 0) - suma });
    for (const g of grupos) out.push({ tipo: 'hotel', dia: l.dia, orden: (l.orden ?? 0) + 0.5, hotel_id: hotel.id, habitacion: g.hab, cantidad: 1, unidades: g.n,
      venta_cent: g.c * g.n, neto_cent: 0, descripcion: `${hotel.nombre} · ${g.n} hab. ${HAB[g.hab] || ''} × 1 noche`, del_paquete: true });
  }
  return out;
}

// Las noches de hotel que van dentro de un paquete: Map(día del viaje -> { hotel, ciudad, l, seguro }). Una noche con un hotel
// cargado en la cotización no entra: manda ese.
export function nochesIncluidas(lineas, catalogo, web = []) {
  const out = new Map();
  const cargada = (d) => lineas.some((h) => h.tipo === 'hotel' && (h.dia || 0) <= d && d < (h.dia || 0) + (Number(h.cantidad) || 1));
  for (const l of lineas) {
    const s = l.tipo !== 'hotel' && l.dia ? (catalogo.servicios || []).find((x) => x.id === l.servicio_id) : null;
    const m = s && (s.hoteles || []).length ? String(s.duracion || '').match(/(\d+)\s*D/i) : null;
    if (!m) continue;
    const r = nochesDePaquete(s, { catalogo, ficha: fichaDe(web, l.web_producto_id) || fichaDe(web, s.web_id), dias: Number(m[1]), cambios: cambiosHotelDe(l) });
    r.noches.forEach((x, k) => { const d = l.dia + k; if ((x.hotel || x.ciudad) && !cargada(d) && !out.has(d)) out.set(d, { ...x, l, seguro: r.seguro }); });
  }
  return out;
}
// Reordena las estadías del pedido según las noches del paquete. Solo cambia el ORDEN: si las noches por ciudad no son las mismas
// (alguien cambió el itinerario a mano), quedan como están. La noche en un pueblo sin hotel cargado sigue contada donde estaba.
export function destinosPorNoche(destinos, noches) {
  const antes = destinos.flatMap((d) => Array(Math.max(0, Number(d.noches) || 0)).fill(d.ciudad));
  const dias = [...noches].filter(([d, x]) => x.seguro && d <= antes.length).map(([d]) => d);
  if (!dias.length) return destinos;
  const quedan = dias.map((d) => antes[d - 1]), despues = antes.slice(), sinCiudad = [];
  for (const d of dias) {
    const x = noches.get(d), i = x.hotel ? quedan.findIndex((c) => normalizar(c) === normalizar(x.ciudad)) : -1;
    if (i >= 0) despues[d - 1] = quedan.splice(i, 1)[0]; else if (x.hotel) return destinos; else sinCiudad.push(d);
  }
  for (const d of sinCiudad) despues[d - 1] = quedan.shift();
  if (despues.every((c, i) => c === antes[i])) return destinos;
  const out = [];
  for (const c of despues) { const u = out[out.length - 1]; if (u && u.ciudad === c) u.noches++; else out.push({ ciudad: c, noches: 1 }); }
  const ultimo = destinos[destinos.length - 1];   // la última ciudad puede no tener noches (se vuela desde ahí)
  if (!(Number(ultimo.noches) > 0)) out.push(ultimo);
  return out;
}

function armarUnaVez({ vista, catalogo = { hoteles: [], servicios: [] }, web = [], textos = {}, hoy, numero, previo = null }, reservar) {
  const { cotizacion: c, totales: t } = vista;
  let p = vista.pedido;
  const pax = Math.max(1, Number(p.pasajeros) || 1);
  const lineas = conHotelDelPaquete(vista.lineas, catalogo, pax, c.config);
  // Los hoteles que trae un paquete van en su propio bloque con fotos, igual que uno cargado aparte (Lorenzo, 22/12/2026), y la
  // noche fuera de Cusco en el día que dice la ficha. El precio no cambia: siguen dentro del paquete.
  const nochesPaq = nochesIncluidas(lineas, catalogo, web);
  p = { ...p, destinos: destinosPorNoche(p.destinos || [], nochesPaq) };
  const tentativa = Boolean(p.fecha_tentativa);   // fecha elegida al crear el pedido, sin pasajes todavía
  const inicio = p.fecha_inicio || null;
  const { dest, n: nDias, ciudadIdx } = diasDe(p, lineas);
  const fin = p.fecha_fin || (inicio ? sumarDias(inicio, nDias - 1) : null);
  const fechaDia = (d) => (inicio ? sumarDias(inicio, d - 1) : null);
  const servicioDe = (l) => catalogo.servicios.find((s) => s.id === l.servicio_id) || null;
  const hotelDe = (l) => catalogo.hoteles.find((h) => h.id === l.hotel_id) || null;
  const descripcionHotel = (ha) => {
    const desc = ha && ha.descripcion ? String(ha.descripcion).split('\n').map((x) => x.trim()).filter(Boolean) : [];
    const servicios = ha && ha.servicios ? String(ha.servicios).split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 14) : [];
    if (!servicios.length) return { descripcion: desc.slice(0, 6), servicios: [] };
    const frase = desc.length ? (desc[0].match(/^.+?[.!?](?=\s|$)/) || [desc[0]])[0] : '';
    return { descripcion: frase ? [frase] : [], servicios };
  };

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
  const fotosFicha = (f) => (f ? parse(f.fotos, Array.isArray(f.fotos) ? f.fotos : []) : []).map(urlFoto).filter(Boolean);
  const diaFicha = (f, n) => (f && (f.dias_detalle || []).find((x) => Number(x.dia) === Number(n))) || null;
  const pasosDe = (dd) => (dd ? parse(dd.pasos, Array.isArray(dd.pasos) ? dd.pasos : []) : []).filter((x) => x && (x.titulo || x.texto));
  // Foto de una ciudad: la de un tour de esa ciudad, la de un día de la web que pasa ahí o la de una ficha que la nombra.
  // Nunca la de otra ciudad: si nada coincide, la de lo que se hace durante esa estadía (deEstadia).
  // Los lugares conocidos tienen sus fotos fijas (ct-mapa.js): lo de abajo solo corre para uno que no está en el banco.
  // Ninguna foto se repite en una propuesta (ct-fotos.js): la primera de cada ciudad o parada es del capítulo y del mapa.
  const reg = registroFotos(reservar.size ? reservar : null), { usadas, usar, nueva, delBanco } = reg;
  const fotoCiudad = (ciudad, k = 0, deEstadia = [], capitulo = true) => {
    const x = lugarDeCiudad(ciudad), fija = x ? delBanco(x.id === 'aguas-calientes' ? ['machu-picchu'] : [x.id], { capitulo }) : '';
    if (fija) return usar(fija);
    const n = esAguas(ciudad) ? 'machu-picchu' : normalizar(ciudad || '');   // a Aguas Calientes se va por Machu Picchu
    // Primero los tours que nombran la ciudad (City tour Cusco), después el resto de esa ciudad.
    const deTours = web.filter((w) => w.tipo === 'tour' && normalizar(w.ciudad_base || '') === n)
      .sort((a, b) => normalizar(b.nombre || '').includes(n) - normalizar(a.nombre || '').includes(n)).flatMap(fotosFicha);
    const deDias = web.flatMap((w) => (w.dias_detalle || []).filter((d) => normalizar(d.ciudad || '') === n).map((d) => urlFoto(d.foto)).filter(Boolean));
    let fs = [...new Set([...deTours, ...deDias])];
    if (!fs.length && n) {
      const nombran = prodsWeb.filter((w) => normalizar(w.nombre || '').includes(n));
      // De un 2D/1N a Machu Picchu, el día que se sube es el 2: su foto primero.
      fs = [...new Set([...nombran.flatMap((w) => (w.dias_detalle || []).filter((d) => !esAguas(ciudad) || Number(d.dia) === 2).map((d) => urlFoto(d.foto)).filter(Boolean)), ...nombran.flatMap(fotosFicha)])];
    }
    if (!fs.length) fs = deEstadia;
    return fs.length ? fs[k % fs.length] : FOTO_RESPALDO;
  };

  const hoteles = lineas.filter((l) => l.tipo === 'hotel');
  const resto = lineas.filter((l) => l.tipo !== 'hotel');
  const orden = (a, b) => (a.l.orden ?? 0) - (b.l.orden ?? 0) || (a.l.id ?? 0) - (b.l.id ?? 0);
  // Día de la ficha que muestra la línea: el suyo, o el de su servicio ("Machu Picchu desde Aguas Calientes" es el día 2 de un 2D/1N).
  const diaPropio = (l) => { if (l.web_dia) return l.web_dia; const s = servicioDe(l); return s && s.web_dia && (!l.web_producto_id || l.web_producto_id === s.web_id) ? s.web_dia : null; };
  // Actividades de varios días (2D/1N): la línea está en su primer día y sigue en los siguientes con su día de la ficha.
  const unSoloDia = (s) => !!s && /full\s*day|d[ií]a\s+completo|medio\s+d[ií]a|half\s*day/i.test(String(s.duracion || ''));
  const diasDeLinea = (l) => {
    const s = servicioDe(l);
    if (diaPropio(l) || esTraslado(l) || esVuelo(l)) return 1;
    // Un full day (o medio día) es un solo día aunque su ficha web venga en dos secciones (Ica: Paracas de mañana, Ica de tarde).
    if (unSoloDia(s)) return 1;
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
    for (let k = 1; k <= n && d0 + k - 1 <= nDias; k++) poner(porDia, d0 + k - 1, { l, parte: diaPropio(l) || k, de: diaPropio(l) ? 1 : n, todaLaFicha: !diaPropio(l) && unSoloDia(servicioDe(l)) });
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
    if (tour) {
      const incl = `Incluido en ${String(tour.descripcion).split(' · ')[0].replace(/\s*\(.*\)\s*$/, '')}`;
      // Hotel cambiado en el paquete: se nombra el que eligió el equipo (el de la misma ciudad que la estadía).
      const cambiado = cambiosHotelDe(tour).length ? estadiasPaquete(servicioDe(tour), cambiosHotelDe(tour))
        .map((x) => catalogo.hoteles.find((h) => h.id === x.hotel_id)).find((h) => h && normalizar(h.ciudad) === normalizar(e.ciudad)) : null;
      return cambiado ? `${cambiado.nombre} · i${incl.slice(1)}` : incl;
    }
    // Un día de una ficha con noches (el día 1 de un 2D/1N cargado día por día): esa noche es parte del tour.
    const conNoche = enRango.find((l) => { const n = diaPropio(l), f = n ? fichaLinea(l) : null; return f && n <= Number(f.noches || 0); });
    if (conNoche) return `Incluido en ${String(conNoche.descripcion).split(' · ')[0].replace(/\s*\(.*\)\s*$/, '')}`;
    if (enRango.some((l) => esTraslado(l) && /nocturno|bus cama|de noche/i.test(l.descripcion || ''))) return 'Noche en bus cama';
    return sinHotel(p) ? 'Alojamiento por tu cuenta' : 'Hotel a confirmar';
  };
  // Los hoteles de una estadía, con los que trae el paquete: "Hotel Boutique Auri, 1 noche en Santa Teresa y Hotel Polo".
  const hotelesDeEstadia = (e) => {
    const xs = [];
    for (let d = e.primerDia; d < e.ultimoDia; d++) {
      const h = hoteles.find((y) => (y.dia || 1) <= d && d < (y.dia || 1) + (Number(y.cantidad) || 1)), i = nochesPaq.get(d);
      if (h) xs.push(nombreHotel(h)); else if (i) xs.push(i.hotel ? i.hotel.nombre : `una noche en ${i.ciudad}`);
    }
    return [...new Set(xs)];
  };
  const nombreHotel = (l) => (l ? String(l.descripcion).split(' · ')[0] : 'Hotel a confirmar');
  // Textos de cada estadía: por número de tramo (puede haber dos en Cusco); los guardados de antes, por nombre.
  const textoDe = (ciudad, i = null) => (textos.ciudades || []).find((x) => x.tramo != null && x.tramo === (i == null ? -1 : i + 1))
    || (textos.ciudades || []).find((x) => x.tramo == null && normalizar(x.nombre) === normalizar(ciudad)) || {};
  // Fotos de lo que se hace durante la estadía (respaldo de una ciudad sin fotos propias).
  const fotosEstadia = (e) => [...new Set(resto.filter((l) => !esTraslado(l) && !esVuelo(l) && (l.dia || 1) >= e.primerDia && (l.dia || 1) <= Math.max(e.primerDia, e.ultimoDia - 1)).flatMap((l) => fotosFicha(fichaLinea(l))))];

  // Portada: si el viaje pasa por Machu Picchu, esa; si no, la primera ciudad.
  // Un paquete no lo dice en su nombre (Cusco Completo): se mira también el título de cada día de su ficha.
  const vaAMachu = resto.some((l) => [l.descripcion, ...(diasDeLinea(l) > 1 ? ((fichaLinea(l) || {}).dias_detalle || []).map((x) => x.titulo || '') : [])]
    .some((tx) => lugaresDe(tx).some((x) => x.id === 'machu-picchu')));
  const fotoPortada = vaAMachu ? usar(fotosDe('machu-picchu')[1]) : fotoCiudad(dest[0] && dest[0].ciudad, 1, fotosEstadia(estadias[0]), false);

  const ciudades = estadias.map((e) => {
    const h = hotelDeEstadia(e);
    const tx = textoDe(e.ciudad, e.i);
    const varios = [...nochesPaq.keys()].some((d) => d >= e.primerDia && d < e.ultimoDia) ? hotelesDeEstadia(e) : [];
    return {
      nombre: e.ciudad, rango: inicio ? rango(fechaDia(e.primerDia), fechaDia(Math.min(nDias, e.ultimoDia))) : '',
      titulo: tx.titulo || e.ciudad, noches: e.noches, ...(varios.length > 1 ? { hoteles: varios } : {}), hotel: varios.length ? listaY(varios) : h ? nombreHotel(h) : alojamientoSinHotel(e), propio: !varios.length && !h && alojamientoSinHotel(e) === 'Alojamiento por tu cuenta', linea: tx.linea || '', tags: lista4(tx.tags),
      foto: '',   // la de su capítulo: se completa al armar el día por día
    };
  });

  // ----- día por día -----
  const diasTx = new Map((textos.dias || []).map((x) => [Number(x.dia), x]));
  const flujo = [];
  let estadiaPrev = -1, capN = 0;
  const capitulos = new Set(), chipsUsados = new Set();
  const capitulo = (ciudad, noches, fechaTxt, k, e = null) => {
    const tx = textoDe(ciudad, e ? e.i : null);
    capitulos.add(normalizar(ciudad));
    const foto = fotoCiudad(ciudad, k, e ? fotosEstadia(e) : []);
    if (e) ciudades[e.i].foto = foto;
    return { t: 'cap', n: ++capN, tramo: e ? e.i + 1 : null, fecha: fechaTxt, ciudad, foto, titulo: tx.titulo || ciudad, copy: tx.copy || '', noches, pills: [] };
  };
  const limpiaDesc = (t) => String(t || '').replace(/\s*\((privado|compartido)\)\s*$/i, '').trim();
  const bloqueVuelo = (l) => {
    const [a, b] = lugaresDeTraslado(l.descripcion);
    const pp = (Number(l.venta_cent) || 0) / pax / 100;
    return { t: 'vuelo', dia: l.dia || 1, texto: a && b ? `Vuelo ${a} → ${b}` : limpiaDesc(l.descripcion), detalle: [[l.aerolinea, l.numero_vuelo].filter(Boolean).join(' '), horasVuelo(l), inicio ? corta(fechaDia(l.dia || 1)) : ''].filter(Boolean).join(' · '), foto: FOTO_AVION, confirmado: vueloConfirmado(l),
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
    // El capítulo de la ciudad nueva va antes del día si el día ya transcurre ahí, y después si primero se hace algo en la ciudad
    // anterior: Valle Sagrado -> (Aguas Calientes) -> Machu Picchu -> (Cusco). Al revés, el cliente lee el viaje desordenado.
    const desdeE = d > 1 && e.i !== estadiaPrev && estadiaPrev >= 0 ? estadias[estadiaPrev] : null;
    const enAnterior = (x) => x.parte > 1 && x.de > 1 || normalizar((servicioDe(x.l) || {}).ciudad || (fichaLinea(x.l) || {}).ciudad_base || '') === normalizar(desdeE.ciudad);
    const capDespues = !!desdeE && !llega.length && acts.length > 0 && acts.every(enAnterior);
    const abrirCapitulo = () => { flujo.push(capitulo(e.ciudad, e.noches, inicio ? rango(fechaDia(e.primerDia), fechaDia(Math.min(nDias, e.ultimoDia))) : '', e.i ? e.i + 1 : 2, e)); estadiaPrev = e.i; };
    if (e.i !== estadiaPrev && kind !== 'regreso' && !capDespues) abrirCapitulo();
    const cambia = desdeE && normalizar(desdeE.ciudad) !== normalizar(e.ciudad);
    // Título y relato de cada actividad: del día de su ficha (en un 2D/1N, el día 2 es el día 2 de la ficha).
    const partes = acts.map((x) => {
      const f = fichaLinea(x.l), dd = diaFicha(f, x.parte), nombre = String(x.l.descripcion).split(' · ')[0];
      const titulo = f && f.tipo === 'paquete' && dd && dd.titulo ? dd.titulo : x.de > 1 ? `${nombre} · día ${x.parte} de ${x.de}` : nombre;
      let pasos = turnoTarde(x.todaLaFicha && f && (f.dias_detalle || []).length > 1 ? [...f.dias_detalle].sort((u, v) => Number(u.dia) - Number(v.dia)).flatMap(pasosDe) : pasosDe(dd), { llegada: d === 1, horario: x.l.horario });
      // El tren a Aguas Calientes sale de Ollantaytambo: el Valle Sagrado de ese día termina ahí (sin Pisac después ni regreso).
      if (cambia && esAguas(e.ciudad) && x.parte === 1 && x.de === 1) { const k = pasos.findIndex((m) => /ollanta/i.test(m.titulo || (m.texto || ''))); if (k > 0) pasos = pasos.slice(0, k + 1); }
      // Si esa noche no vuelve a la ciudad de salida, el tour se corta antes del regreso.
      if (cambia && d < nDias && x.parte === 1 && x.de === 1 && normalizar(desdeE.ciudad) === 'cusco') { const k = pasos.findIndex((m, i) => i > 0 && VUELVE.test(`${m.titulo || ''}. ${m.texto || ''}`)); if (k > 0) pasos = pasos.slice(0, k); }
      const relato = pasos.length ? (x.parte === 1 && f && f.resumen ? f.resumen : '') : (dd && dd.relato) || (x.parte === 1 && f && f.resumen) || '';
      return { x, f, dd, titulo, pasos, relato };
    });
    const nombres = [...new Set(partes.map((p) => p.titulo))];
    if (!acts.length && kind === 'principal') nombres.push(...new Set(tras.map(({ l }) => limpiaDesc(l.descripcion))));
    const relatoFicha = recorta(partes.map((p) => p.relato).filter(Boolean).join(' '), 700);
    const lugarDia = cambia ? `${desdeE.ciudad} → ${e.ciudad}` : e.ciudad;
    const base = textosBase(kind, kind === 'llegada' ? e.ciudad : lugarDia, nombres, relatoFicha, d, tras.length > 0);
    const tx = diasTx.get(d) || {};
    // Hora por hora, en el orden del itinerario: los pasos de cada ficha (con su hora) y los traslados como un paso más.
    const pasoTraslado = ({ l }) => ({ time: l.horario || '', title: limpiaDesc(l.descripcion), text: '', image: '' });
    const abren = tras.filter((x) => ABRE_DIA.test(limpiaDesc(x.l.descripcion)));
    let momentos = [
      ...abren.map(pasoTraslado),
      ...items.filter((x) => !abren.includes(x)).flatMap((x) => {
        const p = partes.find((y) => y.x === x);
        // Un tren con horario y sin ficha va como paso, igual que un traslado: si no, el cliente no ve a qué hora sale.
        return p && !(x.l.tipo === 'tren' && x.l.horario && !p.pasos.length) ? p.pasos.map((m) => ({ time: m.hora || '', title: m.titulo || '', text: recorta(m.texto, 300), image: urlFoto(m.foto) })) : [pasoTraslado(x)];
      }),
    ].slice(0, 14);
    const conHora = momentos.filter((m) => m.time || m.text).length;
    // Lugares del día: las paradas (lo que se visita), por dónde pasa y las fotos fijas de cada uno.
    const nombreAct = (p) => (p.f && p.f.tipo === 'paquete' ? `${p.titulo} ${p.pasos.map((m) => m.titulo || '').join(' ')}` : String(p.x.l.descripcion).split(' · ')[0]);
    const lugares = [...new Set(partes.flatMap((p) => paradasDeActividad(nombreAct(p), { parte: p.x.parte, de: p.x.de })))];
    const ctxDia = `${e.ciudad} ${desdeE ? desdeE.ciudad : ''}`;
    const enPasos = partes.flatMap((p) => p.pasos.flatMap((m) => lugaresDe(m.titulo || m.texto, ctxDia)));
    const cerca = (x) => { const c = lugar(lugares.find((id) => lugar(id).ll)); return x.ll && (!c || Math.hypot(x.ll[0] - c.ll[0], x.ll[1] - c.ll[1]) < 1.3); };
    // Por dónde pasa: el orden de los pasos si nombran las paradas; si no, las paradas.
    const deRuta = enPasos.filter((x) => x.tipo !== 'detalle' && cerca(x)).map((x) => x.id);
    const ruta = lugares.length && lugares.every((id) => deRuta.includes(id)) ? deRuta : [...lugares];
    const conocido = lugares.some((id) => fotosDe(id).length) || (!acts.length && (lugarDeCiudad(e.ciudad) || { n: 0 }).n > 0);
    const delNombre = partes.flatMap((p) => lugaresDe(nombreAct(p), ctxDia)).filter((x) => fotosDe(x.id).length).sort((a, b) => (b.tipo === 'detalle') - (a.tipo === 'detalle')).map((x) => x.id);
    let galeria = [], fotoFija = '';
    if (conocido) {
      const propios = acts.length ? lugares : [lugarDeCiudad(e.ciudad).id === 'aguas-calientes' ? 'machu-picchu' : lugarDeCiudad(e.ciudad).id];
      // Cada paso con la foto del lugar que nombra, la del día y la galería (ct-fotos.js).
      const r = fotografiarDia(reg, { momentos, delNombre, propios, enPasos, ctx: ctxDia, kind });
      momentos = r.momentos; fotoFija = r.foto; galeria = r.galeria;
    }
    const fotoDia = fotoFija || (conocido && fotoCiudad(cambia && acts.length ? desdeE.ciudad : e.ciudad, d, [], false)) || partes.flatMap((p) => [urlFoto(p.dd && p.dd.foto), ...p.pasos.map((m) => urlFoto(m.foto)), ...fotosFicha(p.f).slice(p.x.parte > 1 ? 1 : 0)])
      .find(Boolean) || fotoCiudad(cambia && acts.length ? desdeE.ciudad : e.ciudad, d);
    // Lo que incluye: lo de la ficha; si el servicio es solo un día de esa ficha, lo que dice el tarifario (es lo que se vende).
    // Los enteros antes que los que habría que cortar, y en el día 2 de un 2D/1N sin repetir los del día 1.
    const incluyeParte = (p) => {
      const s = servicioDe(p.x.l);
      if (s && diaPropio(p.x.l)) return String(s.incluye || '').split(/\s*[;,]\s*(?![^(]*\))/);
      return parse(p.f && p.f.incluye, Array.isArray(p.f && p.f.incluye) ? p.f.incluye : []);
    };
    // Si esa noche va en un hotel cargado aparte (ej. Luz Garden en vez del Vista que trae el paquete de Machu Picchu),
    // el hotel que nombra la ficha del paquete no va: el cliente duerme en el de la línea (Lorenzo, #34).
    const hotelesDia = hoteles.filter((h) => (h.dia || 0) <= d && d <= (h.dia || 0) + (Number(h.cantidad) || 1))   // también la mañana del check-out (día 2 del paquete)
     .map((h) => normalizar(nombreHotel(h)));
    // Paquete con el hotel cambiado (Cusco Tradicional con Polo en vez de Auri): el que nombra la ficha no va, va el elegido.
    // (El 2D/1N de Machu Picchu ya lleva el hotel en bloque aparte: ahí no se suma como chip.)
    const cambiadosDia = [...new Set(partes.filter((p) => cambiosHotelDe(p.x.l).length && !HOTEL_DEL_PAQUETE[p.x.l.servicio_id]).flatMap((p) => estadiasPaquete(servicioDe(p.x.l), cambiosHotelDe(p.x.l))
      .filter((x) => x.hotel_id !== x.original_id).map((x) => (catalogo.hoteles.find((h) => h.id === x.hotel_id) || {}).nombre).filter(Boolean)))];
    hotelesDia.push(...cambiadosDia.map(normalizar));
    const otroHotel = (x) => hotelesDia.length && /\bhotel\b/i.test(x) && /^hotel\s+\S/i.test(x.trim()) && !hotelesDia.some((n) => normalizar(x).includes(n));
    const todosChips = [...new Set([...cambiadosDia, ...partes.flatMap(incluyeParte).map((x) => (typeof x === 'string' ? x.trim() : '')).filter(Boolean)])].filter((x) => !otroHotel(x));
    const enteros = todosChips.filter((x) => x.length <= 60 && !chipsUsados.has(x));
    const variosDias = partes.some((p) => p.x.de > 1);
    // En un paquete, lo que no entra entero ya está en "Qué incluye": recortado y repetido cada día no dice nada.
    const chips = (enteros.length || (variosDias && partes.some((p) => p.x.parte > 1)) ? enteros : todosChips.filter((x) => !chipsUsados.has(x)).map((x) => recorta(x, 60))).slice(0, 4);
    if (variosDias) chips.forEach((x) => chipsUsados.add(x));
    // Lo que NO incluye y qué llevar, de la ficha de cada actividad (en un 2D/1N, solo su primer día).
    // Si el servicio es un solo día de su ficha, manda lo que dice el tarifario (es lo que se vende).
    const noIncDia = [], llevarDia = [];
    for (const p of partes) {
      if (p.x.de > 1 && p.x.parte > 1) continue;
      const s = servicioDe(p.x.l);
      if (s && diaPropio(p.x.l)) noIncDia.push(...String(s.no_incluye || '').split(/\s*[;·]\s*/));
      else noIncDia.push(...deJson(p.f && p.f.no_incluye, []));
      const info = deJson(p.f && p.f.info, {});
      llevarDia.push(...(Array.isArray(info.llevar) ? info.llevar : []));
    }
    const unicos = (xs, n, max) => [...new Set(xs.map((x) => (typeof x === 'string' ? recorta(x, max) : '')).filter(Boolean))].slice(0, n);
    flujo.push({
      t: 'dia', dia: d, kind, ciudad: e.ciudad, empieza_en: desdeE ? desdeE.ciudad : e.ciudad, duerme_en: d < nDias ? e.ciudad : '', lugar: kind === 'llegada' ? `${e.ciudad} · llegada` : kind === 'regreso' ? 'regreso' : nombres[0] || e.ciudad,
      label: labelDia(d, fechaDia(d)), foto: fotoDia,
      // Día libre: dice "Día libre" y nada más (ni la IA le inventa un relato).
      kicker: tx.kicker || base.kicker, titulo: kind === 'libre' ? base.titulo : tx.titulo || base.titulo, relato: kind === 'libre' ? '' : tx.relato || base.relato,
      lugares, ruta, galeria, chips, momentos: conHora ? momentos : [],
      // Lo que se hace ese día (nombres de la cotización, sin la redacción) y sus servicios: para unir "Se paga en destino" y
      // para que la IA no nombre servicios que no están cotizados.
      se_hace: nombres.slice(0, 8), servicios: [...new Set(acts.map((x) => x.l.servicio_id).filter(Boolean))],
      no_incluye: kind === 'libre' ? [] : unicos(noIncDia, 6, 110), llevar: kind === 'libre' ? [] : unicos(llevarDia, 8, 90),
      // Lo de ese día que todavía no tiene precio: el cliente lo ve marcado en el día, no solo en la lista de precios.
      confirmar: [...new Set(acts.filter((x) => aConfirmar(x.l)).map((x) => String(x.l.descripcion).split(' · ')[0]))],
    });
    // El hotel cierra el día en que llegas (antes del capítulo de la ciudad nueva, si ese capítulo va después del día).
    // Varias habitaciones del mismo hotel (una triple y una doble) son un solo bloque.
    const delDia = hoteles.filter((x) => (x.dia || 1) === d);
    for (const nombre of [...new Set(delDia.map(nombreHotel))]) {
      const hs = delDia.filter((x) => nombreHotel(x) === nombre), ha = hotelDe(hs[0]);
      const noches = Math.max(...hs.map((x) => Number(x.cantidad) || 1));
      const salida = inicio ? corta(fechaDia(d + noches)) : '';
      const hab = (x) => `${x.unidades || 1} ${HAB[x.habitacion] || ''}`.trim();
      const usd = (n) => `USD ${new Intl.NumberFormat('en-US').format(Math.round(n))}`;
      const unit = (x) => (x.cantidad * (x.unidades || 1) ? Math.round(x.venta_cent / (x.cantidad * (x.unidades || 1))) / 100 : 0);
      const tarifas = hs.filter((x) => unit(x) > 0).map((x) => (hs.length > 1 ? `${usd(unit(x))} la ${HAB[x.habitacion] || 'habitación'}` : usd(unit(x))));
      const fotos = fotosHotel(nombre);
      flujo.push({
        t: 'hotel', dia: d, ciudad: e.ciudad, nombre, noches, foto: fotos[0] || FOTO_HOTEL, galeria: fotos.slice(1),
        // Con servicios cargados (migración 097): la primera frase de la descripción + los servicios como checklist.
        // Sin servicios, la descripción entera como antes.
        ...descripcionHotel(ha),
        filas: [
          ['Estadía', `${noches} ${noches === 1 ? 'noche' : 'noches'}`],
          inicio ? ['Entrada · salida', `${corta(fechaDia(d))} → ${salida}`] : null,
          ['Habitación', hs.length > 1 ? hs.map(hab).join(' y ') : `${hs[0].unidades || 1} ${(hs[0].unidades || 1) === 1 ? 'habitación' : 'habitaciones'} ${HAB[hs[0].habitacion] || ''}`.trim()],
          // Lo que ve el cliente son las estrellas (el Nivel Básico/Intermedio/Lujo es interno). Sin estrellas, no hay fila.
          ha && Number(ha.estrellas) >= 1 ? ['Categoría', `${Number(ha.estrellas)}★`] : null,
          tarifas.length ? ['Tarifa estimativa', `${tarifas.join(' · ')} por noche`] : null,
        ].filter(Boolean),
      });
    }
    // El hotel que trae el paquete, la primera noche que se duerme ahí en cada estadía. Al volver a la misma ciudad (Cusco después de
    // Aguas Calientes) va otra vez, con las noches de esa vuelta y otra foto adelante (Lorenzo, 22/12/2026).
    const inc = nochesPaq.get(d);
    const enHotel = inc && inc.hotel ? [...nochesPaq].filter(([, x]) => x.hotel && x.hotel.id === inc.hotel.id).map(([k]) => k).sort((a, b) => a - b) : [];
    const suyas = enHotel.filter((k) => k >= e.primerDia && k < e.ultimoDia);
    if (suyas[0] === d) {
      const seguidas = suyas.every((k, i) => !i || k === suyas[i - 1] + 1), n = suyas.length, todas = fotosHotel(inc.hotel.nombre);
      const vuelta = todas.length ? new Set(enHotel.filter((k) => k < d).map((k) => ciudadIdx(k))).size % todas.length : 0;
      const fotos = [...todas.slice(vuelta), ...todas.slice(0, vuelta)];
      const habs = habitacionesPara(pax), tipos = [...new Set(habs)].map((h) => [habs.filter((x) => x === h).length, HAB[h]]);
      flujo.push({
        t: 'hotel', dia: d, ciudad: inc.hotel.ciudad || e.ciudad, nombre: inc.hotel.nombre, noches: n, incluido: true, foto: fotos[0] || FOTO_HOTEL, galeria: fotos.slice(1),
        ...descripcionHotel(inc.hotel),
        filas: [
          ['Estadía', `${n} ${n === 1 ? 'noche' : 'noches'}${inc.seguro && !seguidas ? `: días ${listaY(suyas)}` : ''}`],
          inicio && inc.seguro && seguidas ? ['Entrada · salida', `${corta(fechaDia(d))} → ${corta(fechaDia(d + n))}`] : null,
          ['Habitación', tipos.length > 1 ? tipos.map(([k, x]) => `${k} ${x}`).join(' y ') : `${tipos[0][0]} ${tipos[0][0] === 1 ? 'habitación' : 'habitaciones'} ${tipos[0][1]}`],
          Number(inc.hotel.estrellas) >= 1 ? ['Categoría', `${Number(inc.hotel.estrellas)}★`] : null,
          ['Precio', 'Incluido en el total'],
        ].filter(Boolean),
      });
    }
    if (capDespues && kind !== 'regreso') abrirCapitulo();
    for (const v of sale) flujo.push(bloqueVuelo(v));
  }

  for (const c of ciudades) if (!c.foto) c.foto = fotoCiudad(c.nombre);   // una estadía sin capítulo propio

  // ----- precio (solo de venta) -----
  const totalPP = Math.round(t.venta_cent / pax) / 100;
  const porPaquete = t.modo === 'paquete_web';
  const ventaHotel = hoteles.reduce((s, l) => s + l.venta_cent, 0);
  const alojPP = porPaquete ? 0 : Math.round(ventaHotel / pax) / 100;
  // Noches, no habitaciones: una triple y una doble la misma noche son 1 noche.
  const nochesAloj = [...hoteles.reduce((m, l) => m.set(l.dia || 1, Math.max(m.get(l.dia || 1) || 0, Number(l.cantidad) || 1)), new Map()).values()].reduce((a, b) => a + b, 0);
  const tours = [...new Set(resto.map((l) => String(l.descripcion).split(' · ')[0]))];
  // Detalle: el precio de venta por persona de cada cosa (se despliega en la propuesta). Hoteles y vuelos van como
  // "tarifa estimativa": cambian con la disponibilidad hasta reservar.
  const ppDe = (l) => Math.round((Number(l.venta_cent) || 0) / pax) / 100;
  const vuelosL = resto.filter(esVuelo);
  const otros = resto.filter((l) => !esVuelo(l));
  const vuelosPP = porPaquete ? 0 : Math.round(vuelosL.reduce((s, l) => s + ppDe(l), 0) * 100) / 100;
  const detalle = (ls, nombre, est) => ls.slice().sort((a, b) => ((a.dia || 0) - (b.dia || 0)) || ((a.orden ?? 0) - (b.orden ?? 0)))
    .map((l) => (l.sin_confirmar && !(Number(l.venta_cent) > 0) ? { t: nombre(l), pp: 0, nota: '', falta: true } : { t: nombre(l), pp: ppDe(l), nota: (typeof est === 'function' ? est(l) : est || deEstimativo(l, c.config)) ? 'Tarifa estimativa' : '' }));
  const ordenados = (ls) => ls.slice().sort((a, b) => ((a.dia || 0) - (b.dia || 0)) || ((a.orden ?? 0) - (b.orden ?? 0)));
  const hotelHab = (h) => { const u = Number(h.unidades) || 1, t = HAB[h.habitacion] || 'habitación'; return u === 1 ? `hab. ${t}` : `${u} hab. ${t}`; };
  const hayEstimativos = lineas.some((l) => !(esVuelo(l) && vueloConfirmado(l)) && deEstimativo(l, c.config));
  const filas = porPaquete
    ? [{ titulo: 'Paquete completo', detalle: 'Alojamiento, tours, entradas y traslados incluidos', montoPP: totalPP, items: tours }]
    : [
      hoteles.length ? { titulo: `Alojamiento · ${nochesAloj} ${nochesAloj === 1 ? 'noche' : 'noches'}`, detalle: 'Tarifa estimativa por persona', montoPP: alojPP,
        // Cada habitación con su precio total (no por persona): en una doble y una triple nadie paga menos por dormir en la doble.
        items: detalle(hoteles, (h) => `${nombreHotel(h)} · ${hotelHab(h)} · ${h.cantidad} ${h.cantidad === 1 ? 'noche' : 'noches'}`, true)
          .map((x, i, xs) => (x.falta ? x : { ...x, total: Math.round(Number(ordenados(hoteles)[i].venta_cent) || 0) / 100 })) } : null,
      vuelosL.length ? { titulo: `Vuelos internos · ${vuelosL.length}`, detalle: vuelosL.every(vueloConfirmado) ? 'Por persona' : vuelosL.some(vueloConfirmado) ? 'Por persona · los vuelos sin reservar son tarifa estimativa' : 'Tarifa estimativa por persona: se confirma al emitir', montoPP: vuelosPP,
        items: detalle(vuelosL, (l) => bloqueVuelo(l).texto, (l) => !vueloConfirmado(l)) } : null,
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
  const nDestinos = new Set(dest.map((d) => normalizar(d.ciudad))).size;   // Cusco dos veces es un solo destino
  const paradas = paradasDe({ ciudades, flujo });   // los destinos del mapa: ciudades y lugares que se visitan
  const datos = {
    v: 1,
    // Plantilla corta (propuesta-pagina.js). Una propuesta que el cliente ya recibió con la anterior la conserva al rearmarla.
    ...(previo && previo.plantillaVieja ? {} : { plantilla: 2 }),
    numero: numero || `CT-${p.id}-v${c.version}`,
    cliente: String(p.nombre).trim().split(/\s+/)[0],
    validUntil: previo ? previo.validUntil : sumarDias(hoy, DIAS_VALIDEZ),
    status: 'enviada',
    version: previo ? previo.version : 1,
    updatedAt: previo ? previo.updatedAt : hoy,
    changelog: previo ? previo.changelog : [{ version: 1, fecha: hoy, texto: 'Propuesta enviada.' }],
    videoUrl: previo ? previo.videoUrl : null,
    // Condiciones de pago fijadas a mano para esta propuesta (p. ej. el pedido 34 sigue con 5 % de recargo): sobreviven al regenerar.
    ...(previo && previo.pago && Object.keys(previo.pago).length ? { pago: previo.pago } : {}),
    tags: [...tags],
    viaje: {
      nombre: `Perú: ${listaY(ciudadesNombre)}`, pais: 'Perú', paisOrigen: p.pais || '', inicio, fin, pasajeros: pax,
      // Con menores el precio no es parejo por persona: la propuesta muestra el total del grupo y el reparto adultos / menores.
      adultos: Number.isInteger(p.adultos) ? p.adultos : pax, menores: Array.isArray(p.menores) ? p.menores.filter((e) => Number.isInteger(e)) : [],
      fechas: inicio ? `${rango(inicio, fin || inicio)}${tentativa ? ' (tentativas)' : ''}` : 'Fechas a confirmar',
      dias: nDias, destinos: paradas.length || nDestinos, tentativa,
    },
    portada: { foto: fotoPortada || FOTO_RESPALDO, lugar: (dest[0] && dest[0].ciudad) || 'Perú' },
    recorrido: { copy: textos.recorrido || '' },
    ciudades,
    flujo,
    final: { stats: `${nDias} ${nDias === 1 ? 'día' : 'días'} · ${paradas.length || nDestinos} ${(paradas.length || nDestinos) === 1 ? 'destino' : 'destinos'} · ${Math.max(0, nDias - 1)} noches`, titulo: (textos.final && textos.final.titulo) || '', nota: (textos.final && textos.final.nota) || '' },
    incluye: { copy: '', items: incluyeDe(resto, servicioDe, hoteles.length, fichaLinea, sinHotel(p) ? hoteles : null, pax), no_incluye: recorta([sinHotel(p) ? (hoteles.length ? 'Alojamiento (salvo el indicado)' : 'Alojamiento') : '', noIncluyeDe(resto, servicioDe, fichaLinea)].filter(Boolean).join(' · '), 600) },
    precio: { totalPP, totalGrupo: Math.round(t.venta_cent) / 100, ventaAdultos: t.venta_adultos_cent == null ? null : Math.round(t.venta_adultos_cent) / 100, ventaMenores: t.venta_menores_cent == null ? null : Math.round(t.venta_menores_cent) / 100, copy: '', filas,
      aConfirmar: [...new Set(resto.filter(aConfirmar).map((l) => String(l.descripcion).split(' · ')[0]))], nota: hayEstimativos || porPaquete && c.usa_prueba ? 'Las tarifas marcadas como estimativas se confirman al reservar.' : '' },
  };
  return datos;
}

const lista4 = (v) => (Array.isArray(v) ? v.map((x) => recorta(x, 40)).filter(Boolean).slice(0, 4) : []);

// "Qué incluye" desde el catálogo: lo que el cliente compra, sin netos ni notas internas.
// Sin "incluye" en el tarifario, el de la ficha de la web (lo que el cliente ve publicado).
function incluyeDe(resto, servicioDe, hayHoteles, fichaLinea = () => null, sueltos = null, pax = 2) {
  const items = [];
  // Alojamiento por su cuenta salvo alguna noche puntual (Aguas Calientes): se nombra ese hotel, no "alojamiento con desayuno".
  if (sueltos && sueltos.length) {
    const nombres = [...new Set(sueltos.map((h) => String(h.descripcion).split(' · ')[0]))];
    const noches = Math.max(...sueltos.map((h) => Number(h.cantidad) || 1));
    items.push({ title: `Alojamiento en ${nombres.join(' y ')}`, detail: `Solo ${noches === 1 ? 'esa noche' : 'esas noches'}: el resto del alojamiento va por tu cuenta.` });
  } else if (hayHoteles) items.push({ title: 'Alojamiento con desayuno', detail: `En habitación ${pax === 1 ? 'simple' : 'doble'}, según el detalle de cada ciudad.` });
  const vistos = new Set();
  for (const l of resto) {
    const s = servicioDe(l);
    // Un tour cargado día por día ("… · día 1 de 2", "… · día 2 de 2") va una sola vez.
    const clave = s ? s.id : String(l.descripcion).split(' · ')[0];
    if (vistos.has(clave)) { if (aConfirmar(l)) { const it = items.find((x) => x.clave === clave); if (it) it.confirmar = true; } continue; }
    vistos.add(clave);
    const f = !(s && s.incluye) && !esTraslado(l) && !esVuelo(l) ? fichaLinea(l) : null;
    items.push({ clave, title: recorta(String(l.descripcion).split(' · ')[0], 90), detail: recorta((s && s.incluye) || deJson(f && f.incluye, []).join(', '), 160), confirmar: aConfirmar(l) });
  }
  return items.slice(0, 16).map(({ clave, ...it }) => it);
}
// Lo que no incluye cada tour: lo del tarifario o, si no tiene, lo de su ficha de la web ("City Tour Cusco: boleto turístico…").
function noIncluyeDe(resto, servicioDe, fichaLinea = () => null) {
  const xs = [], vistos = new Set();
  for (const l of resto) {
    const s = servicioDe(l);
    const clave = s ? s.id : l.descripcion;
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    if (s && s.no_incluye) { xs.push(s.no_incluye); continue; }
    if (esTraslado(l) || esVuelo(l)) continue;
    const f = fichaLinea(l), ni = deJson(f && f.no_incluye, []);
    if (ni.length) xs.push(`${String(l.descripcion).split(' · ')[0].replace(/\s*\(.*\)\s*$/, '')}: ${ni.join(', ')}`);
  }
  return [...new Set(xs)].join(' · ');
}

// Texto base de un día (lo que queda si la IA no lo redactó): sale de la ficha de la web o es genérico.
function textosBase(kind, ciudad, nombres, relatoFicha, d, conTraslado = false) {
  if (kind === 'llegada') {
    return { kicker: `Llegada a ${ciudad}`, titulo: nombres.length ? `Llegada a ${ciudad} y ${nombres.join(' + ')}`.slice(0, 120) : `Llegada a ${ciudad}`,
      relato: recorta(`${conTraslado ? `Los recibimos en ${ciudad} y los llevamos al hotel.` : `Llegada a ${ciudad}.`} ${relatoFicha}`, 700) };
  }
  if (kind === 'regreso') return { kicker: ciudad, titulo: 'Regreso', relato: `Termina tu viaje en ${String(ciudad).split(' → ').pop()}. Buen regreso a casa.` };   // sin prometer un traslado que no está en la cotización
  if (kind === 'libre') return { kicker: ciudad, titulo: 'Día libre', relato: '' };
  return { kicker: ciudad, titulo: nombres.join(' + ').slice(0, 120) || `Día ${d}`, relato: recorta(relatoFicha, 700) };
}

// ---------- textos con IA ----------
const ESQUEMA = {
  type: 'object', additionalProperties: false, required: ['recorrido', 'ciudades', 'dias', 'final'],
  properties: {
    recorrido: { type: 'string' },
    ciudades: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['tramo', 'nombre', 'titulo', 'linea', 'copy'], properties: {
      tramo: { type: 'integer' }, nombre: { type: 'string' }, titulo: { type: 'string' }, linea: { type: 'string' }, copy: { type: 'string' } } } },
    dias: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['dia', 'kicker', 'titulo', 'relato'], properties: {
      dia: { type: 'integer' }, kicker: { type: 'string' }, titulo: { type: 'string' }, relato: { type: 'string' } } } },
    final: { type: 'object', additionalProperties: false, required: ['titulo', 'nota'], properties: { titulo: { type: 'string' }, nota: { type: 'string' } } },
  },
};
const SISTEMA = `Redactas los textos de una propuesta de viaje de Luna Llena Travel (agencia de Cusco, Perú). Tono cálido y concreto, en español neutro, tuteando ("tú"/"ustedes"). Frases cortas, sin exagerar ni usar signos de admiración.
REGLAS: usa SOLO los servicios, lugares y datos que te paso. No inventes horarios, hoteles, comidas ni experiencias que no estén en los datos. No menciones precios, dinero, descuentos ni proveedores. Cada relato de día: 2 a 4 oraciones, máximo 600 caracteres. "titulo" de día: máximo 70 caracteres. "kicker": máximo 40 caracteres. "linea" de ciudad: una frase de máximo 140 caracteres. "copy" de ciudad: máximo 220. "recorrido": máximo 250 caracteres, resume el viaje de principio a fin. final.titulo máximo 70; final.nota déjala vacía.
CÓMO ESCRIBIR CADA DÍA
- "pasos" es lo que de verdad pasa ese día, en orden. El relato cuenta esos pasos en ese mismo orden y nombra los lugares. Si hay pasos, no escribas frases que sirvan para cualquier día ("hoy haces la conexión", "cierras esta parte del viaje").
- Habla de lo que se vive, no del producto: no digas "el programa", "el paquete" ni copies el nombre comercial o códigos como "2D/1N".
- "empieza_en" y "duerme_en" mandan: si duerme en otra ciudad, el día termina ahí y no digas que vuelve. No adelantes lo que pasa otro día.
- Nombra un recojo o un traslado solo si está en los "pasos", en "se_hace" o en "incluye" de ese día. Si no está, no lo prometas (tampoco al aeropuerto el último día).
- Un día sin pasos: una o dos oraciones con lo que sí sabes, sin rellenar.
- "se_hace" es el nombre interno del servicio: te sirve para entender el día, no para copiarlo.
CIUDADES: cada tramo es una estadía y puede haber dos en la misma ciudad (por ejemplo, Cusco antes y después de Machu Picchu): escríbeles textos distintos y devuelve su "tramo". Si el alojamiento es por su cuenta, no hables de hotel.
Si el viaje tiene una sola ciudad, no la presentes como "puerta de entrada" ni como punto de partida hacia otros destinos.
Devuelve un texto para CADA día y CADA ciudad que te paso.`;

// El criterio de la agencia (propuestas/CRITERIO.md + casos, generado en criterio-propuestas.js): el mismo que lee Opus en el
// Proyecto. Acá solo se escriben los campos del esquema; el minuto a minuto y las aclaraciones los agrega Opus.
const SISTEMA_CON_CRITERIO = `${SISTEMA}\n\nCRITERIO DE LA AGENCIA (úsalo para decidir qué decir; escribe SOLO los campos del esquema, sin montos)\n${CRITERIO_PROPUESTAS}`;

// Va al final para que mande sobre "un texto para CADA día y CADA ciudad".
const SOLO_LO_QUE_CAMBIO = `ESTA VEZ LA PROPUESTA YA ESTÁ ESCRITA Y SOLO CAMBIÓ UNA PARTE. Escribe únicamente lo que pide "escribir": los días de "dias", los tramos de "tramos", y "recorrido" y "final" solo si están en true. En "dias" y "ciudades" devuelve solo esos; si "recorrido" o "final" están en false, devuelve sus textos vacíos.
Lo que trae "titulo_actual", "relato_actual", "linea_actual" o "recorrido_actual" ya lo leyó el cliente y no se toca: úsalo para seguir el mismo tono y no repetir lo que ya se cuenta.`;

export function datosParaIA(datos) {
  return {
    cliente: datos.cliente, viajeros: datos.viaje.pasajeros,
    ciudades: datos.ciudades.map((c, i) => ({ tramo: i + 1, nombre: c.nombre, noches: c.noches, alojamiento: c.hotel })),
    dias: datos.flujo.filter((x) => x.t === 'dia').map((x) => ({
      dia: x.dia, tipo: x.kind, empieza_en: x.empieza_en || x.ciudad || '', duerme_en: x.duerme_en || '', se_hace: x.titulo, resumen: x.relato,
      pasos: (x.momentos || []).map((m) => [m.time, [m.title, m.text].filter(Boolean).join(': ')].filter(Boolean).join(' · ')), incluye: x.chips || [], no_incluye: x.no_incluye || [],
    })),
  };
}

// Valida lo que devolvió la IA: lo que no sirve se descarta y queda el texto base. Nunca precios.
export function validarTextos(crudo, datos) {
  const out = { recorrido: '', ciudades: [], dias: [], final: {} };
  const limpio = (s, max) => { const t = String(s ?? '').replace(/<\/?[a-z][^>]*>/gi, ' ').replace(/\s+/g, ' ').trim(); return !t || /USD|US\$|\$\s?\d|soles|\bPEN\b/i.test(t) ? '' : t.slice(0, max); };
  if (!crudo || typeof crudo !== 'object') return out;
  out.recorrido = limpio(crudo.recorrido, 300);
  const nombres = new Set(datos.ciudades.map((c) => normalizar(c.nombre)));
  for (const c of Array.isArray(crudo.ciudades) ? crudo.ciudades : []) {
    if (!nombres.has(normalizar(c && c.nombre))) continue;
    const tramo = Number(c.tramo);
    out.ciudades.push({ ...(Number.isInteger(tramo) && datos.ciudades[tramo - 1] && normalizar(datos.ciudades[tramo - 1].nombre) === normalizar(c.nombre) ? { tramo } : {}), nombre: c.nombre, titulo: limpio(c.titulo, 80), linea: limpio(c.linea, 200), copy: limpio(c.copy, 300) });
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

// Los textos que ya tiene una propuesta (los de la IA y lo que se editó a mano), en el formato de armarDatos: sirve para rehacer
// la propuesta (fotos, pasos) sin volver a redactar ni perder lo editado.
export function textosDeDatos(d) {
  const caps = (d.flujo || []).filter((x) => x.t === 'cap'), usados = new Set();
  const capDe = (c, i) => {
    let k = caps.findIndex((x) => x.tramo === i + 1);
    if (k < 0) k = caps.findIndex((x, j) => x.tramo == null && !usados.has(j) && normalizar(x.ciudad) === normalizar(c.nombre) && !('tramo' in x && x.tramo === null));
    if (k < 0) k = caps.findIndex((x, j) => !usados.has(j) && normalizar(x.ciudad) === normalizar(c.nombre));
    if (k >= 0) usados.add(k);
    return k >= 0 ? caps[k] : {};
  };
  return {
    recorrido: (d.recorrido && d.recorrido.copy) || '',
    ciudades: (d.ciudades || []).map((c, i) => { const cap = capDe(c, i); return { tramo: i + 1, nombre: c.nombre, titulo: c.titulo || '', linea: c.linea || '', copy: cap.copy || '', tags: c.tags || [] }; }),
    dias: (d.flujo || []).filter((x) => x.t === 'dia').map((x) => ({ dia: x.dia, kicker: x.kicker || '', titulo: x.titulo || '', relato: x.relato || '' })),
    final: { titulo: (d.final && d.final.titulo) || '', nota: (d.final && d.final.nota) || '' },
  };
}

// Pide los textos a Claude. Si falla (sin key, sin red, respuesta rota) devuelve null y la propuesta sale con los textos base.
// effort: 'low' para las que arma el equipo; 'medium' para la que arma la IA sola (ia-armado.js).
// escribir (propuesta-rearmar.js): al volver a armar, solo los días y ciudades que cambiaron; el resto va como contexto.
export async function escribirTextos(env, datos, { effort = 'low', escribir = null } = {}) {
  try {
    const pedido = datosParaIA(datos);
    if (escribir) {
      pedido.escribir = escribir;
      pedido.recorrido_actual = (datos.recorrido && datos.recorrido.copy) || '';
      pedido.ciudades = pedido.ciudades.map((c, i) => (escribir.tramos.includes(i + 1) ? c : { ...c, titulo_actual: datos.ciudades[i].titulo, linea_actual: datos.ciudades[i].linea }));
      pedido.dias = pedido.dias.map((x) => (escribir.dias.includes(x.dia) ? x : { dia: x.dia, tipo: x.tipo, empieza_en: x.empieza_en, duerme_en: x.duerme_en, titulo_actual: x.se_hace, relato_actual: x.resumen }));
    }
    const { datos: crudo, modelo, usage } = await claudeJson(env, {
      system: escribir ? `${SISTEMA_CON_CRITERIO}\n\n${SOLO_LO_QUE_CAMBIO}` : SISTEMA_CON_CRITERIO, user: JSON.stringify(pedido), schema: ESQUEMA, maxTokens: effort === 'low' ? 6000 : 12000, modelo: MODELO_TEXTOS, effort,
    });
    return { textos: validarTextos(crudo, datos), modelo, usage };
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
  // Minuto a minuto y aclaraciones del día (los escribe Opus; se retocan a mano en la vista previa).
  [/^flujo\.\d+\.momentos\.\d+\.time$/, (v) => v.trim().slice(0, 30)],
  [/^flujo\.\d+\.momentos\.\d+\.(title|text)$/, (v) => v.trim().slice(0, 300)],
  [/^flujo\.\d+\.aclaraciones\.\d+\.texto$/, (v) => v.trim().slice(0, 260)],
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
