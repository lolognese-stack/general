// Motor de precios del cotizador interno. Funciones puras (sin base): las usa /api/ct y las prueba crm/probar-cotizar.mjs.
// Todo en centavos enteros. Moneda de la cotización: USD. Las tarifas en PEN se pasan a USD con el tipo de cambio.
//
// catalogo = { servicios: [{id, nombre, ciudad, tipo, duracion, pax_min, precio_es_venta, activo, tarifas: [...]}],
//              hoteles:   [{id, nombre, ciudad, categoria, precio_es_venta, es_ilustrativo, activo, tarifas: [...]}] }
// config   = { margen_pct, tc_pen_por_usd, recargo_tarjeta_pct, igv_pct, temporadas: [{temporada, desde_md, hasta_md}] }

import { normalizar, HABITACIONES, habTxt, habPax } from './tarifario.js';
import { reglaEdadDe, categoriaDe, tieneEdad } from './edades.js';

export const sumarDias = (iso, n) => {
  const d = new Date(Date.parse(iso + 'T12:00:00Z') + n * 86400e3);
  return d.toISOString().slice(0, 10);
};
export const diasEntre = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400e3);

// Temporada de un día: 'alta' si cae en algún rango alta (los rangos pueden cruzar el año), si no 'baja'.
export function temporadaDe(fecha, temporadas = []) {
  if (!fecha) return 'baja';
  const md = fecha.slice(5, 10);
  const dentro = (t) => t.desde_md <= t.hasta_md ? md >= t.desde_md && md <= t.hasta_md : md >= t.desde_md || md <= t.hasta_md;
  return temporadas.some((t) => t.temporada === 'alta' && dentro(t)) ? 'alta' : 'baja';
}

// La tarifa que vale para esa fecha, temporada y cantidad de pasajeros.
// Preferencia: real antes que de prueba, temporada específica antes que 'todas', tramo más angosto, la más nueva.
// Tipo de pasajero por país (Perú cobra distinto a peruanos, a la Comunidad Andina y al resto en trenes y entradas).
const CAN = ['bolivia', 'colombia', 'ecuador'];
export function tipoPaxDe(pais) {
  const p = String(pais || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
  if (!p) return 'extranjero';
  if (p === 'peru') return 'nacional';
  return CAN.includes(p) ? 'can' : 'extranjero';
}
// edad: la del viajero (un adulto es 18). Una tarifa con edad_desde / edad_hasta solo vale para esas edades y gana sobre la general.
// Sin edad (hoteles, llamadas viejas) las tarifas con límites de edad no se eligen nunca.
export function elegirTarifa(tarifas, { pax = null, fecha, temporada, habitacion = null, tipoPax = null, edad = null }) {
  const ok = (tarifas || []).filter((t) =>
    (!t.tipo_pax || t.tipo_pax === 'general' || t.tipo_pax === tipoPax) &&
    t.vigente_desde <= fecha && fecha <= t.vigente_hasta &&
    (t.temporada === 'todas' || t.temporada === temporada) &&
    (habitacion ? t.habitacion === habitacion : true) &&
    (edad === null ? !tieneEdad(t) : ((t.edad_desde ?? null) === null || edad >= t.edad_desde) && ((t.edad_hasta ?? null) === null || edad <= t.edad_hasta)) &&
    (pax === null || (t.pax_desde <= pax && (t.pax_hasta === null || t.pax_hasta === undefined || pax <= t.pax_hasta))));
  const ancho = (t) => (t.pax_hasta ?? 999) - (t.pax_desde ?? 1);
  const general = (t) => (!t.tipo_pax || t.tipo_pax === 'general' ? 1 : 0);
  const sinEdad = (t) => (tieneEdad(t) ? 0 : 1);
  ok.sort((a, b) => (a.es_ilustrativa - b.es_ilustrativa) || (general(a) - general(b)) || (sinEdad(a) - sinEdad(b)) || ((a.temporada === 'todas') - (b.temporada === 'todas'))
    || (ancho(a) - ancho(b)) || (b.vigente_desde < a.vigente_desde ? -1 : b.vigente_desde > a.vigente_desde ? 1 : 0));
  return ok[0] || null;
}

// Centavos en la moneda de la tarifa -> centavos de USD.
export function aUsd(cent, moneda, tc) {
  if (moneda === 'USD') return cent;
  if (moneda === 'PEN') {
    if (!(tc > 0)) throw new Error('Falta el tipo de cambio');
    return Math.round(cent / tc);
  }
  throw new Error(`Moneda desconocida: ${moneda}`);
}

export const conMargen = (netoCent, margenPct) => Math.round(netoCent * (1 + (Number(margenPct) || 0) / 100));

// Habitaciones para N pasajeros: parejas en DBL; si quedan 3, una TPL; si queda 1, una SGL.
export function habitaciones(pax) {
  pax = Math.max(1, Number(pax) || 1);
  if (pax === 1) return { SGL: 1 };
  const r = {};
  let resto = pax;
  if (resto % 2 === 1) { r.TPL = 1; resto -= 3; }
  if (resto > 0) r.DBL = resto / 2;
  return r;
}

export const diasDe = (duracion) => { const m = String(duracion || '').match(/(\d+)\s*D/i); return m ? Math.max(1, +m[1]) : 1; };
const etiquetaHab = Object.fromEntries(HABITACIONES.map((h) => [h, habTxt(h)]));

// Lo que paga cada viajero en un servicio, por edad. Devuelve { neto (centavos USD del grupo), desglose, aviso }.
// Orden para cada menor: 1) tarifa cargada con edad_desde / edad_hasta (en monto, o en % del adulto con pct_adulto);
// 2) regla pública de edad del servicio (gratis, o % del adulto si el operador lo publica: PeruRail 75%);
// 3) sin información: se cobra como adulto (menores_pct, por defecto 100) y la línea avisa. Nunca se bloquea el total.
export function precioPorEdad({ s, t, unitAd, viajeros, grupo, fecha, temporada, tipoPax, tc, menoresPct = null }) {
  const regla = reglaEdadDe(s);
  const factor = menoresPct === null || menoresPct === undefined || menoresPct === '' ? 100 : Number(menoresPct);
  const porcentaje = (p) => Math.round((unitAd * p) / 100);
  const grupos = new Map();
  const suma = (c, unit, edad) => {
    const k = `${c}|${unit}`;
    const g = grupos.get(k) || grupos.set(k, { c, n: 0, unit_cent: unit, edades: [] }).get(k);
    g.n++;
    if (edad !== null) g.edades.push(edad);
  };
  for (let i = 0; i < viajeros.adultos; i++) suma('adulto', unitAd, null);
  const sinDato = [];
  for (const edad of viajeros.edades) {
    const cat = categoriaDe(edad, regla);
    const tk = elegirTarifa(s.tarifas, { pax: grupo, fecha, temporada, tipoPax, edad });
    if (tk && tieneEdad(tk)) {
      suma(cat === 'gratis' && !Number(tk.neto_cent) ? 'gratis' : cat, tk.pct_adulto != null ? porcentaje(Number(tk.pct_adulto)) : aUsd(tk.neto_cent, tk.moneda, tc), edad);
    } else if (cat === 'gratis') {
      suma('gratis', 0, edad);
      if (regla && !regla.confirmado) sinDato.push({ edad, nota: 'confirmar' });
    } else if (cat === 'menor' && regla && regla.pct_menor != null) {
      suma('menor', porcentaje(regla.pct_menor), edad);
    } else if (cat === 'menor') {
      suma('menor', porcentaje(factor), edad);
      sinDato.push({ edad, nota: 'sin_tarifa' });
    } else {
      suma('adulto', unitAd, edad);   // 12 a 17 en un tren, p. ej.: ya paga como adulto
    }
  }
  const desglose = [...grupos.values()].map((g) => (g.edades.length ? g : { c: g.c, n: g.n, unit_cent: g.unit_cent }));
  const neto = desglose.reduce((a, g) => a + g.n * g.unit_cent, 0);
  const edadesTxt = (xs) => xs.map((e) => (e === 0 ? 'menos de 1' : e)).join(', ');
  const sin = sinDato.filter((d) => d.nota === 'sin_tarifa').map((d) => d.edad);
  const conf = sinDato.filter((d) => d.nota === 'confirmar').map((d) => d.edad);
  const partes = [];
  if (sin.length) partes.push(`${sin.length === 1 ? '1 menor' : sin.length + ' menores'} (${edadesTxt(sin)} años) sin tarifa de menor cargada: se cobra ${factor === 100 ? 'como adulto' : factor + '% del adulto'}. Cargala en el tarifario (con edad desde / hasta) o poné el precio.`);
  if (conf.length) partes.push(`Menores de ${edadesTxt(conf)} años gratis según una fuente sin confirmar (${regla.fuente}).`);
  return { neto, desglose, aviso: partes.length ? partes.join(' ') : null };
}

// Paquete con hotel adentro, tarifado en base doble (ct_servicio_hoteles: qué hotel y cuántas noches). Si al grupo le toca
// una habitación triple, cada uno de esos 3 paga menos: por noche, (DBL / 2) − (TPL / 3) del hotel. La ganancia no cambia.
// Devuelve { cent: cuánto baja la línea entera, nota, aviso } (cent 0 si no corresponde).
export function ajusteTriple({ s, catalogo, grupo, pasajerosLinea, fecha, temps = [], tc, margenPct = 0, cambios = null }) {
  const vinculos = estadiasPaquete(s, cambios);
  const tpl = habitaciones(grupo).TPL || 0;
  if (!vinculos.length || !tpl || !fecha || (pasajerosLinea && pasajerosLinea !== grupo)) return { cent: 0, nota: null, aviso: null };
  let porPax = 0, desde = 0;
  const partes = [], faltan = [];
  for (const v of [...vinculos].sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0))) {
    const h = (catalogo.hoteles || []).find((y) => y.id === v.hotel_id);
    const noches = Math.max(0, Number(v.noches) || 0);
    if (!h || !noches) { desde += noches; continue; }
    let suma = 0, ok = true;
    for (let i = 0; i < noches; i++) {
      const f = sumarDias(fecha, desde + i), temporada = temporadaDe(f, temps);
      const d = elegirTarifa(h.tarifas, { fecha: f, temporada, habitacion: 'DBL' });
      const t = elegirTarifa(h.tarifas, { fecha: f, temporada, habitacion: 'TPL' });
      if (!d || !t) { ok = false; break; }
      const usd = (x) => (h.precio_es_venta ? aUsd(x.neto_cent, x.moneda, tc) : conMargen(aUsd(x.neto_cent, x.moneda, tc), margenPct));
      suma += usd(d) / 2 - usd(t) / 3;
    }
    desde += noches;
    if (!ok) { faltan.push(h.nombre); continue; }
    porPax += suma;
    partes.push(`${h.nombre} ${noches} noche${noches === 1 ? '' : 's'}`);
  }
  const cent = Math.round(porPax) * 3 * tpl;
  const nota = cent ? `Habitación triple (${3 * tpl} pasajeros): USD ${(Math.round(porPax) / 100).toFixed(2)} menos por persona (${partes.join(', ')}).` : null;
  const aviso = faltan.length ? `Falta tarifa triple de ${faltan.join(' y ')}: ${3 * tpl} pasajeros en triple se cobran en doble.` : null;
  return { cent, nota, aviso };
}

// Hoteles que cambió el equipo en la línea de un paquete: JSON [{orden, hotel_id}] (ct_lineas.hoteles_paquete, migración 095).
export function cambiosHotelDe(l) {
  let v = l && l.hoteles_paquete;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { v = null; } }
  return Array.isArray(v) ? v.filter((c) => c && Number.isInteger(Number(c.orden)) && Number(c.hotel_id) > 0).map((c) => ({ orden: Number(c.orden), hotel_id: Number(c.hotel_id) })) : [];
}
// Estadías del paquete en orden (ct_servicio_hoteles), con el hotel que duerme de verdad: el cambiado o el del paquete.
// original_id = el que trae el paquete; desde = noches antes de esa estadía (0 = la primera noche del paquete).
export function estadiasPaquete(s, cambios = null) {
  const cs = Array.isArray(cambios) ? cambios : cambiosHotelDe({ hoteles_paquete: cambios });
  let desde = 0;
  return [...((s && s.hoteles) || [])].sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0)).map((v) => {
    const c = cs.find((x) => x.orden === (v.orden ?? 0));
    const e = { orden: v.orden ?? 0, noches: Math.max(0, Number(v.noches) || 0), desde, original_id: v.hotel_id, hotel_id: c ? c.hotel_id : v.hotel_id };
    desde += e.noches;
    return e;
  });
}
// Diferencia de precio por dormir en otro hotel que el del paquete. El paquete está en base doble: por noche, cada pasajero
// paga la mitad de la doble del hotel nuevo menos la del viejo; un pasajero solo (tramo de 1), la simple. La triple la ajusta
// después ajusteTriple con el hotel nuevo. Devuelve { cent (total de la línea, puede ser negativo), nota, aviso }.
export function cambioHotelPaquete({ s, catalogo, pasajeros, fecha, temps = [], tc, margenPct = 0, cambios }) {
  const est = estadiasPaquete(s, cambios).filter((e) => e.hotel_id !== e.original_id && e.noches);
  if (!est.length || !fecha) return { cent: 0, nota: null, aviso: null };
  const n = Math.max(1, Number(pasajeros) || 1), hab = n === 1 ? 'SGL' : 'DBL';
  let cent = 0;
  const partes = [], faltan = [];
  for (const e of est) {
    const nuevo = (catalogo.hoteles || []).find((y) => y.id === e.hotel_id), viejo = (catalogo.hoteles || []).find((y) => y.id === e.original_id);
    if (!nuevo || !viejo) { faltan.push(nuevo ? nuevo.nombre : 'el hotel elegido'); continue; }
    const usd = (h, x) => (h.precio_es_venta ? aUsd(x.neto_cent, x.moneda, tc) : conMargen(aUsd(x.neto_cent, x.moneda, tc), margenPct));
    let suma = 0, ok = true;
    for (let i = 0; i < e.noches; i++) {
      const f = sumarDias(fecha, e.desde + i), temporada = temporadaDe(f, temps);
      const tn = elegirTarifa(nuevo.tarifas, { fecha: f, temporada, habitacion: hab }), tv = elegirTarifa(viejo.tarifas, { fecha: f, temporada, habitacion: hab });
      if (!tn || !tv) { ok = false; break; }
      suma += usd(nuevo, tn) - usd(viejo, tv);
    }
    if (!ok) { faltan.push(nuevo.nombre); continue; }
    const linea = Math.round(hab === 'SGL' ? suma : (suma / 2) * n);
    cent += linea;
    partes.push(`${nuevo.nombre} en vez de ${viejo.nombre} (${linea >= 0 ? '+' : '−'}USD ${(Math.abs(linea) / 100).toFixed(2)})`);
  }
  const nota = partes.length ? `Hotel cambiado: ${partes.join('; ')}.` : null;
  const aviso = faltan.length ? `Falta tarifa ${hab} de ${faltan.join(' y ')}: el cambio de hotel no cambió el precio.` : null;
  return { cent, nota, aviso };
}

// Machu Picchu con montaña (pedido del 23/12/2026): la ruta 1-A (Montaña Machu Picchu) y la 3-A (Huayna Picchu) suman
// USD 10 por persona a la línea. Va igual al costo y a la venta, sin margen: el cliente paga 10 más y la ganancia no cambia.
export const RECARGO_MONTANA_CENT = 1000;
export const RUTAS_MONTANA = ['1-A', '3-A'];
export const recargoMontana = (l) => (l.tipo !== 'hotel' && RUTAS_MONTANA.includes(l.circuito_mp) ? RECARGO_MONTANA_CENT * Math.max(1, Number(l.pasajeros) || 1) : 0);

// Precio de una línea. Devuelve una copia con neto_cent, venta_cent, margen_pct, problema, etc. actualizados.
// Lo que se pisó a mano (pisado_neto / pisado_venta) no se toca.
export function precioLinea(l, { catalogo, config, pax, viajeros = null }) {
  const x = { ...l, problema: null, temporada_usada: null, desglose: null, aviso_edad: null, ajuste_hab: null };
  const margenDefecto = Number(config.margen_pct);
  const tc = Number(config.tc_pen_por_usd);
  const temps = config.temporadas || [];
  let netoCalc = null, esVenta = 0, ilus = 0, gananciaCalc = null;

  if (x.tipo === 'manual') {
    esVenta = x.precio_es_venta ? 1 : 0;
    netoCalc = x.neto_cent ?? 0;
    ilus = x.es_ilustrativa ? 1 : 0;   // las ilustraciones del armado (destino que la web no tiene) siguen marcadas hasta que alguien las corrija
  } else if (x.tipo === 'hotel') {
    const h = (catalogo.hoteles || []).find((y) => y.id === x.hotel_id);
    if (!h) x.problema = 'Falta elegir el hotel';
    else if (!x.fecha) x.problema = 'Falta la fecha de llegada';
    else {
      esVenta = h.precio_es_venta ? 1 : 0;
      let total = 0, primera = null, faltan = 0;
      for (let i = 0; i < (x.cantidad || 1); i++) {
        const f = sumarDias(x.fecha, i);
        const t = elegirTarifa(h.tarifas, { fecha: f, temporada: temporadaDe(f, temps), habitacion: x.habitacion });
        if (!t) { faltan++; continue; }
        if (!primera) primera = t;
        if (t.temporada !== 'todas') x.temporada_usada = t.temporada;
        if (t.es_ilustrativa || h.es_ilustrativo) ilus = 1;
        total += aUsd(t.neto_cent, t.moneda, tc) * (x.unidades || 1);
      }
      if (faltan) x.problema = `Sin tarifa ${x.habitacion} para ${faltan} de ${x.cantidad} noches`;
      if (viajeros && viajeros.edades.length) x.aviso_edad = `Hay ${viajeros.edades.length === 1 ? '1 menor' : viajeros.edades.length + ' menores'}: el hotel se cobra por habitación como si fueran adultos. Falta cargar la política de menores de los hoteles (cama compartida, cama extra).`;
      if (primera) { x.tarifa_id = primera.id; x.neto_unit_cent = primera.neto_cent; x.moneda = primera.moneda; }
      netoCalc = faltan ? null : total;
    }
  } else {
    const s = (catalogo.servicios || []).find((y) => y.id === x.servicio_id);
    if (!s) x.problema = 'El servicio ya no está en el catálogo';
    else if (!x.fecha) x.problema = 'Falta la fecha';
    else {
      esVenta = s.precio_es_venta ? 1 : 0;
      // El tramo se elige por el tamaño del grupo (todos hacen el tour juntos), no por los pasajeros de la línea.
      const grupo = pax || x.pasajeros;
      const tipoPax = config.tipo_pax || null, temporada = temporadaDe(x.fecha, temps);
      const conEdades = !!(viajeros && viajeros.edades.length && x.pasajeros === viajeros.total);   // una línea editada a mano con otra cantidad no se reparte
      const t = elegirTarifa(s.tarifas, { pax: grupo, fecha: x.fecha, temporada, tipoPax, edad: viajeros ? 18 : null });
      if (!t) x.problema = `Sin tarifa para ${grupo} pasajeros el ${x.fecha}`;
      else {
        if (t.es_ilustrativa) ilus = 1;
        x.temporada_usada = t.temporada;
        x.tarifa_id = t.id; x.neto_unit_cent = t.neto_cent; x.moneda = t.moneda;
        const unitAd = aUsd(t.neto_cent, t.moneda, tc);
        if (!conEdades) {
          netoCalc = unitAd * (x.pasajeros || 1);
          if (esVenta && t.ganancia_cent != null) gananciaCalc = aUsd(t.ganancia_cent, t.moneda, tc) * (x.pasajeros || 1);
        } else {
          const r = precioPorEdad({ s, t, unitAd, viajeros, grupo, fecha: x.fecha, temporada, tipoPax, tc, menoresPct: config.menores_pct });
          netoCalc = r.neto; x.desglose = JSON.stringify(r.desglose); x.aviso_edad = r.aviso;
          if (esVenta && t.ganancia_cent != null && unitAd > 0) gananciaCalc = Math.round(aUsd(t.ganancia_cent, t.moneda, tc) * (r.neto / unitAd));
        }
        // Base doble → triple: baja el precio (y el costo) de la línea; la ganancia queda igual.
        // Otro hotel que el del paquete (pedido 42: Luz Garden en vez del Vista): suma o resta la diferencia de tarifa.
        const cambios = cambiosHotelDe(x);
        const ch = cambioHotelPaquete({ s, catalogo, pasajeros: x.pasajeros || grupo, fecha: x.fecha, temps, tc, margenPct: margenDefecto, cambios });
        if (ch.cent) netoCalc = Math.max(0, netoCalc + ch.cent);
        if (ch.aviso) x.aviso_edad = x.aviso_edad ? `${x.aviso_edad} ${ch.aviso}` : ch.aviso;
        const aj = ajusteTriple({ s, catalogo, grupo, pasajerosLinea: x.pasajeros, fecha: x.fecha, temps, tc, margenPct: margenDefecto, cambios });
        if (aj.cent) netoCalc = Math.max(0, netoCalc - aj.cent);
        x.ajuste_hab = [ch.nota, aj.cent ? aj.nota : null].filter(Boolean).join(' ') || null;
        if (aj.aviso) x.aviso_edad = x.aviso_edad ? `${x.aviso_edad} ${aj.aviso}` : aj.aviso;
      }
      if (s.pax_min && grupo < s.pax_min) x.problema = `Sale desde ${s.pax_min} pasajeros`;
    }
  }

  x.precio_es_venta = esVenta;
  x.es_ilustrativa = ilus;
  // recargo_mp_cent = lo que la línea YA lleva sumado por la montaña. Un precio guardado (línea manual o puesto a mano) ya lo
  // incluye: se le suma solo la diferencia. Si es null, el precio a mano es anterior a esta regla y no se toca
  // (editarLinea lo pasa a 0 cuando alguien cambia el circuito).
  const conPrecioFijo = x.tipo === 'manual' || x.pisado_neto || x.pisado_venta;
  const recAntes = l.recargo_mp_cent ?? null;
  const rec = conPrecioFijo && recAntes === null ? 0 : recargoMontana(x);
  x.recargo_mp_cent = conPrecioFijo && recAntes === null ? null : rec;
  const sinRecargo = (cent) => (cent || 0) - (recAntes || 0);
  if (x.tipo === 'manual') netoCalc = sinRecargo(x.neto_cent);
  // Servicio de venta con ganancia conocida: la tarifa es el precio de venta y el costo (neto) es precio menos ganancia.
  const ventaTarifa = esVenta && gananciaCalc !== null && !x.pisado_neto ? (netoCalc ?? 0) : null;
  const netoBase = x.pisado_neto ? sinRecargo(x.neto_cent) : ventaTarifa !== null ? Math.max(0, ventaTarifa - gananciaCalc) : (netoCalc ?? 0);
  x.neto_cent = Math.max(0, netoBase + rec);
  if ((x.pisado_neto || x.pisado_venta) && x.problema && x.tipo !== 'manual') x.problema = null;   // precio puesto a mano (costo o venta): ya no falta tarifa
  x.margen_pct = esVenta ? 0 : (x.margen_fijo ?? margenDefecto);
  x.venta_cent = Math.max(0, rec + (x.pisado_venta ? sinRecargo(x.venta_cent) : ventaTarifa !== null ? ventaTarifa : esVenta ? netoBase : conMargen(Math.max(0, netoBase), x.margen_pct)));
  return x;
}

export function totales(lineas, { pax, config, modo = 'componentes', paquete_web_cent = null, viajeros = null }) {
  // El precio publicado del paquete no suma las líneas: el recargo por montaña se le agrega acá.
  const recargoMp = lineas.reduce((s, l) => s + (l.recargo_mp_cent || 0), 0);
  if (paquete_web_cent != null) paquete_web_cent += recargoMp;
  const neto = lineas.reduce((s, l) => s + (l.neto_cent || 0), 0);
  const ventaComponentes = lineas.reduce((s, l) => s + (l.venta_cent || 0), 0);
  // Paquete publicado: el precio web es de venta y no trae neto, así que no hay ganancia que calcular.
  const porPaquete = modo === 'paquete_web' && paquete_web_cent != null;
  const venta = porPaquete ? paquete_web_cent : ventaComponentes;
  const n = Math.max(1, Number(pax) || 1);
  // Con menores: cuánto de la venta es de los adultos y cuánto de los menores. Una línea con desglose reparte por su neto;
  // las demás (hoteles, manuales) por cabeza.
  let ventaAdultos = null, ventaMenores = null;
  if (!porPaquete && viajeros && viajeros.edades.length) {
    const total = Math.max(1, viajeros.adultos + viajeros.edades.length);
    ventaAdultos = 0; ventaMenores = 0;
    for (const l of lineas) {
      const rec = l.recargo_mp_cent || 0, v = (l.venta_cent || 0) - rec;   // el recargo por montaña es igual para todos: va por cabeza
      let d = null;
      try { d = l.desglose ? (typeof l.desglose === 'string' ? JSON.parse(l.desglose) : l.desglose) : null; } catch { d = null; }
      const netoDes = d ? d.reduce((a, g) => a + g.n * g.unit_cent, 0) : 0;
      const aAd = d && netoDes > 0 ? v * (d.filter((g) => !g.edades).reduce((a, g) => a + g.n * g.unit_cent, 0) / netoDes) : v * (viajeros.adultos / total);
      ventaAdultos += aAd + rec * (viajeros.adultos / total); ventaMenores += v - aAd + rec * (viajeros.edades.length / total);
    }
    ventaAdultos = Math.round(ventaAdultos); ventaMenores = Math.round(ventaComponentes - ventaAdultos);
  }
  return {
    venta_adultos_cent: ventaAdultos,
    venta_menores_cent: ventaMenores,
    modo: porPaquete ? 'paquete_web' : 'componentes',
    componentes_venta_cent: ventaComponentes,
    paquete_web_cent,
    recargo_montana_cent: recargoMp,
    neto_cent: neto,
    venta_cent: venta,
    ganancia_cent: porPaquete ? null : venta - neto,
    margen_efectivo_pct: !porPaquete && neto ? Math.round(((venta - neto) / neto) * 1000) / 10 : null,
    venta_por_persona_cent: Math.round(venta / n),
    con_factura_cent: Math.round(venta * (1 + (Number(config.igv_pct) || 0) / 100)),
    con_tarjeta_cent: Math.round(venta * (1 + (Number(config.recargo_tarjeta_pct) || 0) / 100)),
    problemas: lineas.filter((l) => l.problema).length,
    usa_ilustrativas: lineas.some((l) => l.es_ilustrativa) ? 1 : 0,
    ilustrativas: lineas.filter((l) => l.es_ilustrativa && l.origen_precio === 'ilustrativa').length,
    sin_confirmar: lineas.filter((l) => l.sin_confirmar).length,
  };
}

// ¿La cotización tiene que salir con el cartel PRECIOS DE PRUEBA?
export function usaPrueba(lineas, config) {
  if (lineas.some((l) => l.es_ilustrativa)) return true;
  const prueba = config.es_prueba || {};
  if (prueba.margen_pct && lineas.some((l) => !l.precio_es_venta && !l.pisado_venta && l.margen_fijo == null)) return true;
  if (prueba.tc_pen_por_usd && lineas.some((l) => l.moneda === 'PEN' && !l.pisado_neto)) return true;
  if (prueba.temporadas && lineas.some((l) => l.temporada_usada && l.temporada_usada !== 'todas')) return true;
  return false;
}

// Noches de alojamiento que trae un servicio (Colca 2D/1N, duerme en Chivay = 1): las del tarifario
// (noches_incluidas) o, si no están cargadas, el "N" de su duración o de la descripción de la línea.
export function nochesIncluidasDe(s, l) {
  const n = Math.floor(Number(s && s.noches_incluidas) || 0);
  if (n > 0) return n;
  const re = /\d+\s*D\s*\/\s*(\d+)\s*N/i;
  const m = String((s && s.duracion) || '').match(re) || String((l && l.descripcion) || '').match(re);
  return m ? Math.min(14, Number(m[1])) : 0;
}

const nochesTxt = (desc, n) => String(desc || '').replace(/× \d+ noches?/, `× ${n} noche${n > 1 ? 's' : ''}`);
// Una línea de hotel con otra cantidad de noches: el precio puesto a mano se reparte por noche (el de tarifario se recalcula solo).
export function hotelConNoches(h, dia, cant) {
  const por = (c) => (c == null ? c : Math.round((c * cant) / Math.max(1, h.cantidad)));
  return { ...h, dia, cantidad: cant, fecha: h.fecha ? sumarDias(h.fecha, dia - h.dia) : h.fecha, descripcion: nochesTxt(h.descripcion, cant),
    neto_cent: h.pisado_neto ? por(h.neto_cent) : h.neto_cent, venta_cent: h.pisado_venta ? por(h.venta_cent) : h.venta_cent };
}
// Saca del hotel las noches [desde, desde + n): la línea se corta en lo de antes y lo de después.
// `hoteles` no se toca; devuelve { cambiadas (con id), nuevas (sin id), borradas }.
export function quitarNochesHotel(hoteles, desde, n) {
  const res = { cambiadas: [], nuevas: [], borradas: [] };
  const hasta = desde + n;
  for (const h of hoteles) {
    const fin = h.dia + h.cantidad;
    if (!n || fin <= desde || h.dia >= hasta) continue;
    const antes = Math.max(0, desde - h.dia), despues = Math.max(0, fin - hasta);
    if (antes) {
      res.cambiadas.push(hotelConNoches(h, h.dia, antes));
      if (despues) { const { id, ...resto } = hotelConNoches(h, hasta, despues); res.nuevas.push(resto); }
    } else if (despues) res.cambiadas.push(hotelConNoches(h, hasta, despues));
    else res.borradas.push(h);
  }
  return res;
}
// Lo contrario: vuelve a poner en el hotel las noches [desde, desde + n) si quedó el hueco (une las dos mitades del mismo hotel).
export function devolverNochesHotel(hoteles, desde, n) {
  const res = { cambiadas: [], nuevas: [], borradas: [] };
  const hasta = desde + n, grupos = new Map();
  for (const h of hoteles) { const k = `${h.hotel_id}|${h.habitacion}|${h.unidades}`; (grupos.get(k) || grupos.set(k, []).get(k)).push(h); }
  for (const g of grupos.values()) {
    if (!n || g.some((h) => h.dia < hasta && h.dia + h.cantidad > desde)) continue;   // ya duerme ahí: no hay hueco
    const a = g.find((h) => h.dia + h.cantidad === desde), b = g.find((h) => h.dia === hasta);
    if (a && b) { res.cambiadas.push(hotelConNoches(a, a.dia, a.cantidad + n + b.cantidad)); res.borradas.push(b); }
    else if (a) res.cambiadas.push(hotelConNoches(a, a.dia, a.cantidad + n));
    else if (b) res.cambiadas.push(hotelConNoches(b, desde, b.cantidad + n));
  }
  return res;
}

// Servicios con noches incluidas (ej. Colca 2D/1N, duerme en Chivay): esas noches ya van en el precio del servicio,
// así que se sacan del hotel justo en las noches de la actividad. Modifica `lineas` y devuelve los avisos.
export function descontarNochesIncluidas(lineas, catalogo, tramos) {
  const avisos = [];
  for (const l of [...lineas]) {
    if (l.tipo === 'hotel') continue;
    const s = l.servicio_id ? (catalogo.servicios || []).find((x) => x.id === l.servicio_id) : null;
    const n = nochesIncluidasDe(s, l);
    if (!n || !l.dia) continue;
    const hoteles = lineas.filter((h) => h.tipo === 'hotel' && h.cantidad > 0);
    const r = quitarNochesHotel(hoteles, l.dia, n);
    if (!r.cambiadas.length && !r.nuevas.length && !r.borradas.length) continue;
    // En memoria las líneas no tienen id: las tocadas salen y entran las cortadas.
    const tocadas = hoteles.filter((h) => h.dia < l.dia + n && h.dia + h.cantidad > l.dia);
    for (const h of tocadas) lineas.splice(lineas.indexOf(h), 1);
    lineas.push(...r.cambiadas, ...r.nuevas);
    avisos.push(`${(s && s.nombre) || l.descripcion} incluye ${n} noche${n === 1 ? '' : 's'} de alojamiento: se ${n === 1 ? 'sacó' : 'sacaron'} del hotel (noche${n === 1 ? '' : 's'} del día ${l.dia}${n > 1 ? ` al ${l.dia + n - 1}` : ''}).`);
  }
  return avisos;
}

// Borrador automático a partir del pedido.
// pedido = { fecha_inicio, fecha_fin, pasajeros, destinos: [{ciudad, noches}], categoria_hotel, servicios: [id] }
// Devuelve { lineas, avisos }: líneas sin precio (pasan después por precioLinea).
export function armarBorrador(pedido, catalogo) {
  const avisos = [];
  const pax = Math.max(1, Number(pedido.pasajeros) || 1);
  const destinos = (pedido.destinos || []).filter((d) => d && d.ciudad).map((d) => ({ ciudad: d.ciudad, noches: Math.max(0, Number(d.noches) || 0) }));
  const inicio = pedido.fecha_inicio || null;
  const lineas = [];
  let orden = 0;
  const fechaDia = (dia) => inicio ? sumarDias(inicio, dia - 1) : null;
  if (!inicio) avisos.push('El pedido no tiene fecha de inicio: no se puede elegir tarifa');

  // Tramos de días por destino: llega el día "desde" y se va el día "desde + noches".
  let dia = 1;
  const tramos = destinos.map((d) => { const t = { ...d, desde: dia, hasta: dia + d.noches }; dia += d.noches; return t; });
  const totalDias = Math.max(1, dia);
  if (inicio && pedido.fecha_fin) {
    const segunFechas = diasEntre(inicio, pedido.fecha_fin) + 1;
    if (segunFechas !== totalDias) avisos.push(`Las fechas dan ${segunFechas} días y las noches por destino dan ${totalDias}: revisá las noches`);
  }

  // Alojamiento.
  const cat = pedido.categoria_hotel;
  if (cat && cat !== 'sin_hotel') {
    for (const t of tramos) {
      if (!t.noches) continue;
      const enCiudad = (catalogo.hoteles || []).filter((h) => h.activo && normalizar(h.ciudad) === normalizar(t.ciudad) && h.categoria === cat);
      const llegada = fechaDia(t.desde);
      const rooms = habitaciones(pax);
      // Primero un hotel real con tarifa para todas las habitaciones; si no, uno de prueba.
      const cubre = (h) => !!llegada && Object.keys(rooms).every((hab) => (h.tarifas || []).some((x) => x.habitacion === hab && x.vigente_desde <= llegada && llegada <= x.vigente_hasta));
      const hotel = [...enCiudad].sort((a, b) => (a.es_ilustrativo - b.es_ilustrativo) || (cubre(b) - cubre(a)) || a.nombre.localeCompare(b.nombre))[0];
      for (const [hab, n] of Object.entries(rooms)) {
        lineas.push({
          dia: t.desde, orden: orden++, tipo: 'hotel', hotel_id: hotel ? hotel.id : null, habitacion: hab, unidades: n, cantidad: t.noches,
          pasajeros: n * habPax(hab), fecha: llegada,
          descripcion: hotel ? `${hotel.nombre} · ${n} hab. ${etiquetaHab[hab]} × ${t.noches} noche${t.noches > 1 ? 's' : ''}` : `Hotel ${cat} en ${t.ciudad} (sin hotel cargado)`,
        });
      }
    }
  }

  // Servicios pedidos: en su ciudad, en días libres. Primero los de varios días, después los de día completo y al final
  // los de medio día (que, si no hay lugar, pueden ir la tarde del día de llegada).
  const ocupado = new Map();     // día -> ocupado por un servicio
  const largoDe = (s) => diasDe(s.duracion);
  const medioDia = (s) => /medio|half|\bhoras?\b|minutos/i.test(s.duracion || '');
  const pedidos = (pedido.servicios || []).map((id) => (catalogo.servicios || []).find((s) => s.id === Number(id))).filter(Boolean)
    .map((s, i) => ({ s, i })).sort((a, b) => (largoDe(b.s) - largoDe(a.s)) || (medioDia(a.s) - medioDia(b.s)) || (a.i - b.i)).map((x) => x.s);
  const libre = (d, largo) => [...Array(largo).keys()].every((i) => !ocupado.get(d + i));
  for (const s of pedidos) {
    const t = tramos.find((x) => normalizar(x.ciudad) === normalizar(s.ciudad));
    const largo = largoDe(s);
    let d = null;
    if (!t) { d = totalDias; avisos.push(`${s.nombre} es de ${s.ciudad}, que no está en los destinos: quedó en el último día`); }
    else {
      // Días libres: del siguiente a la llegada al anterior a la salida (el de salida es de viaje).
      // Un paquete de varios días puede terminar el día de salida. Con 1 noche, el único día es el de salida; con 0, el de llegada.
      const primero = t.noches ? t.desde + 1 : t.desde;
      const ultimo = largo > 1 ? Math.max(primero, t.hasta) : (t.noches >= 2 ? t.hasta - 1 : primero);
      for (let x = primero; x + largo - 1 <= ultimo; x++) if (libre(x, largo)) { d = x; break; }
      if (d === null && medioDia(s) && t.noches && libre(t.desde, 1)) d = t.desde;
      if (d === null) {
        d = Math.max(primero, ultimo - largo + 1);
        avisos.push(`${s.nombre} no entra en los días libres de ${t.ciudad} (${t.noches} noche${t.noches === 1 ? '' : 's'}): quedó el día ${d} junto con otro servicio, revisalo`);
      }
    }
    for (let i = 0; i < largo; i++) ocupado.set(d + i, true);
    const noches = (String(s.duracion || '').match(/(\d+)\s*N/i) || [])[1];
    // Solo si descontarNochesIncluidas (abajo) no las puede leer; si las lee, las saca del hotel y avisa ella.
    if (noches && !nochesIncluidasDe(s, { descripcion: s.nombre }) && cat && cat !== 'sin_hotel') avisos.push(`${s.nombre} incluye ${noches} noche${noches === '1' ? '' : 's'} de alojamiento: revisá que no se cobre doble hotel`);
    lineas.push({ dia: d, orden: orden++, tipo: s.tipo, servicio_id: s.id, pasajeros: pax, cantidad: 1, unidades: 1, fecha: fechaDia(d), descripcion: s.nombre });
  }
  avisos.push(...descontarNochesIncluidas(lineas, catalogo, tramos));
  lineas.sort((a, b) => (a.dia - b.dia) || ((a.tipo === 'hotel') - (b.tipo === 'hotel')) || (a.orden - b.orden));
  lineas.forEach((l, i) => { l.orden = i; });
  return { lineas, avisos, dias: totalDias };
}
