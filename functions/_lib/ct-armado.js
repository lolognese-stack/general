// Armado automático del itinerario (Fase 3). Funciones puras: no tocan la base ni la red, así se prueban solas.
//
// Reparto de trabajo (decisión 10 del plan): quien PROPONE puede ser la IA, que elige tours del catálogo por clave y
// nunca ve un precio; el CÓDIGO valida lo que propuso (que exista, que quepa, que no se repita), pone los precios y
// avisa lo que huele mal. Sin IA (o si falla) propone el armado base de acá.
//
// Qué sale:
//   - paquete publicado tal cual (misma ciudad y mismos días): precio por componentes Y precio web, Álvaro marca cuál vale;
//   - a medida: hoteles del tarifario + tours del tarifario o de la web en los días libres;
//   - días que no alcanzan: dos borradores (A respeta los días y recorta, B arma lo que se pidió y explica por qué no entra);
//   - destino que la web no tiene: línea ILUSTRATIVA, sin precio, marcada.
// Todo precio que no viene del tarifario sale "sin confirmar" y bloquea la aprobación hasta que Álvaro lo confirme.
import { armarBorrador, sumarDias, diasDe, descontarNochesIncluidas, nochesIncluidasDe } from './cotizar.js';
import { leerExcursion, excursionDe, esAguasCalientes, conNocheEnAguasCalientes } from './ct-lugares.js';

const sinAcentos = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '');
export const normCiudad = (s) => sinAcentos(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const mismaCiudad = (a, b) => normCiudad(a) === normCiudad(b);
const usd = (c) => `US$ ${(c / 100).toFixed(2)}`;
// Cosas que no se arman solas: solo si el cliente las pide por nombre.
const SOLO_SI_LO_PIDEN = /ayahuasca|kambo|pachamama|espiritual|mistic|florecimiento|retiro|vivencial|free-|salsa|cooking/i;

// ---------- reglas ----------
// filas de ct_reglas -> { alturas: Map ciudad -> m, conexiones: Map "A>B" -> {horas, dia_completo}, aclimatacion, hayPrueba }
export function indexarReglas(filas = []) {
  const alturas = new Map(), conexiones = new Map();
  let aclimatacion = { altura_aviso_m: 3000, salto_aviso_m: 2000, dia_completo_primer_dia: false }, hayPrueba = false;
  for (const f of filas) {
    let d = {}; try { d = typeof f.datos === 'string' ? JSON.parse(f.datos) : (f.datos || {}); } catch { /* regla dañada: se ignora */ }
    if (f.es_prueba) hayPrueba = true;
    if (f.tipo === 'ciudad') alturas.set(normCiudad(f.clave), Number(d.altura_m));
    else if (f.tipo === 'conexion') { const [a, b] = String(f.clave).split('>'); conexiones.set(`${normCiudad(a)}>${normCiudad(b)}`, d); }
    else if (f.tipo === 'aclimatacion') aclimatacion = { ...aclimatacion, ...d };
  }
  return { alturas, conexiones, aclimatacion, hayPrueba };
}

// ---------- tramos ----------
export function tramosDe(destinos) {
  let dia = 1;
  const tramos = destinos.map((d) => { const t = { ciudad: d.ciudad, noches: d.noches, desde: dia, hasta: dia + d.noches }; dia += d.noches; return t; });
  return { tramos, totalDias: Math.max(1, dia) };
}

// Si los días que pidió el cliente no alcanzan para las noches pedidas.
// A: recorta noches desde el último destino (mínimo 1 noche por destino) y si no alcanza saca destinos del final.
export function recortar(destinos, dias) {
  const out = destinos.map((d) => ({ ...d })), avisos = [];
  const noches = () => out.reduce((n, d) => n + d.noches, 0);
  let pasos = 0;
  while (noches() > dias - 1 && pasos++ < 500) {
    const i = [...out.keys()].reverse().find((k) => out[k].noches > 1);
    if (i !== undefined) { out[i].noches -= 1; continue; }
    if (out.length > 1) { const sacado = out.pop(); avisos.push(`Se sacó ${sacado.ciudad} (${sacado.noches} noche${sacado.noches === 1 ? '' : 's'}): no entra en ${dias} días`); continue; }
    out[0].noches = Math.max(0, dias - 1); break;
  }
  destinos.forEach((d) => { const n = out.find((x) => mismaCiudad(x.ciudad, d.ciudad)); if (n && n.noches < d.noches) avisos.push(`${d.ciudad}: ${d.noches} → ${n.noches} noche${n.noches === 1 ? '' : 's'}`); });
  return { destinos: out, avisos };
}

// ---------- catálogo de candidatos ----------
// Cada candidato es un servicio del tarifario (precio real) o un tour de la web sin tarifa (precio publicado, sin confirmar).
// incluirSinTarifa: servicios cargados pero sin precio todavía; solo para lo que el cliente pidió por nombre (la línea sale marcada sin tarifa).
export function candidatosDe({ catalogo, web, incluirSinTarifa = false }) {
  const out = [];
  const usados = new Set();
  for (const s of (catalogo.servicios || []).filter((x) => x.activo && (incluirSinTarifa || (x.tarifas || []).length))) {
    if (!['tour', 'paquete', 'entrada'].includes(s.tipo)) continue;
    const w = s.web_id ? web.find((p) => p.id === s.web_id) : null;
    if (w) usados.add(w.id);
    out.push({ clave: `s${s.id}`, origen: 'tarifario', servicio: s, producto: w || null, ciudad: s.ciudad, dias: diasDe(s.duracion), nombre: s.nombre, duracion: s.duracion || '' });
  }
  for (const p of web.filter((x) => x.tipo === 'tour' && !usados.has(x.id))) {
    out.push({ clave: `w:${p.id}`, origen: 'web', servicio: null, producto: p, ciudad: p.ciudad_base, dias: Math.max(1, p.dias), nombre: p.nombre, duracion: `${p.dias} día${p.dias > 1 ? 's' : ''}` });
  }
  return out;
}

// Un tour que la web publica "a consultar" no tiene ni precio sugerido: va al final.
const sinPrecio = (c) => (c.origen === 'web' && c.producto.precio_web_cent == null ? 1 : 0);

// Lo que se hace por defecto sin IA: primero lo que tiene tarifa real, después el orden de la web. Sin lo "solo si lo piden".
export function ordenBase(cands) {
  return cands.filter((c) => !SOLO_SI_LO_PIDEN.test(c.producto?.id || c.nombre))
    .sort((a, b) => (a.origen === b.origen ? 0 : a.origen === 'tarifario' ? -1 : 1) || (sinPrecio(a) - sinPrecio(b)) || (a.dias - b.dias) || a.nombre.localeCompare(b.nombre, 'es'));
}

// ---------- armado de una variante ----------
export function lineaDeCandidato(c, { dia, fecha, pax, orden }) {
  const base = { dia, orden, fecha, pasajeros: pax, cantidad: 1, web_producto_id: c.producto?.id || null };
  if (c.origen === 'tarifario') return { ...base, tipo: c.servicio.tipo, servicio_id: c.servicio.id, descripcion: c.servicio.nombre, origen_precio: 'tarifario' };
  const p = c.producto, conPrecio = p.precio_web_cent != null;
  const total = conPrecio ? p.precio_web_cent * pax : 0;
  return {
    ...base, tipo: 'manual', descripcion: p.nombre, origen_precio: 'web', sin_confirmar: 1, precio_es_venta: 1, neto_cent: total, venta_cent: total,
    nota: conPrecio ? `Precio publicado en la web: ${usd(p.precio_web_cent)} por persona. Sin tarifa propia: confirmar.` : 'La web lo publica "a consultar": falta el precio.',
  };
}

// Días libres de cada tramo donde cabe una actividad.
function huecos(tramo, esUltimo, ocupados) {
  const dias = [];
  for (let d = tramo.desde + 1; d <= tramo.hasta - 1; d++) dias.push(d);
  if (!dias.length && tramo.noches === 1) dias.push(tramo.hasta);   // 1 noche: el único día es el de salida (media jornada)
  return dias.filter((d) => !ocupados.has(d));
}

// ---------- buscar un tour por como lo escribe la gente ----------
// Palabras sueltas como "lago" o "del" no cuentan: todas las demás tienen que aparecer.
const PALABRAS_VACIAS = new Set(['de', 'del', 'la', 'el', 'las', 'los', 'y', 'en', 'a', 'al', 'lago', 'valle', 'tour', 'excursion', 'visita']);
// Misma cosa, distinta escritura.
const ESCRITURAS = [
  [/\bmachu ?pic?c?hu\b|\bmapi\b/g, 'machu picchu'], [/\bcuzco\b/g, 'cusco'], [/\binca\b/g, 'inka'], [/\bsal[ck]antay\b/g, 'salkantay'],
  [/\b(montana )?(de )?(los )?(7|siete) colores\b|\bvinicunca\b/g, 'montana de colores'], [/\b(0?7|siete) lagunas\b/g, '7 lagunas'], [/\b(waqra|huacra)(pu[ck]ara)\b/g, 'waqrapucara'],
];
const canon = (s) => ESCRITURAS.reduce((t, [re, x]) => t.replace(re, x), normCiudad(s)).replace(/\s+/g, ' ').trim();
const palabrasDe = (s) => canon(s).split(' ').filter((w) => w && !PALABRAS_VACIAS.has(w));
// Palabras del nombre que no dicen qué se visita (duración y formato): no cuentan como diferencia con lo pedido.
const FORMATO = /^(full|day|medio|dia|dias|\d+d|\d+n)$/;
// Actividades que nadie quiere de sorpresa: "Valle Sagrado" no es "Cuatrimotos + Zip Line en el Valle Sagrado".
const ACTIVIDAD = /\b(cuatrimotos?|cabalgata|zip|skybike|kayak|paddle|rafting|parapente|bicicleta|vertical|vivencial|vip service)\b/g;
const otraActividad = (nombre, pedido) => (nombre.match(ACTIVIDAD) || []).some((a) => !pedido.includes(a.replace(/s$/, '')));
const tieneTarifa = (c) => (c.servicio ? (c.servicio.tarifas || []).some((t) => !t.es_ilustrativa) : c.producto?.precio_web_cent != null);

// Los candidatos que coinciden con lo escrito, del que más se parece al que menos.
// ciudades = las del viaje: si hay "City Tour" en dos ciudades, gana la del recorrido. soloNombre = no mirar el resumen de la ficha.
export function buscarTour(texto, candidatos, { ciudades = [], soloNombre = false } = {}) {
  const frase = canon(texto), palabras = palabrasDe(texto);
  if (!palabras.length) return [];
  const viaje = new Set(ciudades.map(normCiudad));
  const esta = (t, w) => ` ${t}`.includes(` ${w}`);
  const out = [];
  for (const c of candidatos) {
    const nombres = [c.nombre, c.producto?.nombre].filter(Boolean).map(canon);
    const enNombre = nombres.filter((n) => palabras.every((w) => esta(n, w)));
    const enResumen = !enNombre.length && !soloNombre && palabras.every((w) => esta(canon(`${c.nombre} ${c.producto?.resumen || ''}`), w));
    if (!enNombre.length && !enResumen) continue;
    // Retiros, clases y gratuitos solo si los nombró; que aparezcan en un resumen no alcanza.
    if (enResumen && SOLO_SI_LO_PIDEN.test(c.producto?.id || c.nombre)) continue;
    const sobran = (n) => n.split(' ').filter((w) => w && !PALABRAS_VACIAS.has(w) && !FORMATO.test(w) && !palabras.some((p) => w.startsWith(p))).length;
    out.push({ c, nota: [
      nombres.includes(frase) ? 0 : 1,
      enNombre.some((n) => esta(n, frase)) ? 0 : enNombre.length ? 1 : 2,
      !viaje.size || viaje.has(normCiudad(c.ciudad)) ? 0 : 1,
      c.servicio?.tipo === 'entrada' && !nombres.includes(frase) ? 1 : 0,          // una excursión pedida es un tour: los tickets, solo si no hay otra cosa
      otraActividad(nombres[0], frase) ? 1 : 0,
      tieneTarifa(c) ? 0 : 1,
      c.origen === 'tarifario' ? 0 : 1,
      c.dias,
      Math.min(...(enNombre.length ? enNombre : nombres).map(sobran)),
    ] });
  }
  return out.sort((a, b) => { for (let k = 0; k < a.nota.length; k++) if (a.nota[k] !== b.nota[k]) return a.nota[k] - b.nota[k]; return a.c.nombre.localeCompare(b.c.nombre, 'es'); }).map((x) => x.c);
}

// Machu Picchu durmiendo en Aguas Calientes es otro servicio que el full day desde Cusco.
const DE_AGUAS = 'aguas calientes';
const esMachu = (s) => canon(s) === 'machu picchu';

// Excursiones que pidió el cliente por nombre ("Cañón del Colca"): cada una se busca entre los candidatos.
// "Valle Sagrado (día 3)" pide ese día. Devuelve { forzadas: [candidato], dias: Map(candidato -> día), sueltas: [{nombre, dia}], avisos };
// sueltas = lo que pidió para un día y no está en ningún lado: va como línea sin precio, para que el día no se llene con otra cosa.
export function resolverExcursiones(excursiones, candidatos, ciudades = []) {
  const forzadas = [], avisos = [], dias = new Map(), sueltas = [];
  const duermeEnAguas = ciudades.some((c) => normCiudad(c) === DE_AGUAS);
  for (const pedida of excursiones || []) {
    const { texto: nombre, dia } = leerExcursion(pedida);
    if (!palabrasDe(nombre).length) continue;
    const libres = candidatos.filter((c) => !forzadas.includes(c));
    const hits = buscarTour(nombre, libres, { ciudades });
    const c = (duermeEnAguas && esMachu(nombre) && hits.find((x) => normCiudad(x.ciudad) === DE_AGUAS && x.servicio?.tipo !== 'entrada')) || hits[0];
    if (c) { forzadas.push(c); if (dia) dias.set(c, dia); }
    else {
      if (dia) sueltas.push({ nombre, dia });
      avisos.push(`No encontré "${nombre}" en el tarifario ni en la web: ${dia ? `quedó el día ${dia} sin precio, ponéselo o reemplazalo.` : 'armalo a mano.'}`);
    }
  }
  return { forzadas, dias, sueltas, avisos };
}

// ---------- tours escritos como destino ----------
// "Cusco 2, Valle Sagrado 1, Montaña de Colores 1": los dos últimos son tours que salen de Cusco, no ciudades donde dormir.
// Pasan a excursiones y sus noches se suman a la ciudad de donde salen. Solo lo que es claramente un atractivo (o el nombre
// exacto de un tour): Ollantaytambo, Urubamba o Huacachina son lugares donde se duerme y quedan como destino.
const ATRACTIVO = /\b(valle sagrado|valle sur|machu picchu|huayna picchu|montana|laguna|7 lagunas|humantay|maras|moray|camino inka|inka trail|inka jungle|salkantay|ausangate|choquequirao|lares|waqrapucara|queswachaca|palccoyo|pallay punchu|canon del colca|lago titicaca|lineas de nazca|city tour|circuito magico|islas ballestas)\b/;
// Dormir una noche por Machu Picchu es el 2D/1N con tren turístico, hotel y entrada (preciario de Álvaro), no el más corto que aparezca.
const MACHU_2D = 'mapi-2d-1n-conexion-valle-sagrado-machupicchu';

export function ubicarDestinos({ destinos, excursiones = [], candidatos, esCiudad }) {
  const avisos = [], nuevas = [];
  const limpio = (s) => String(s || '').replace(/^otro:\s*/i, '').trim();
  const propios = destinos.filter((d) => esCiudad(d.ciudad)).map((d) => d.ciudad);
  const aguas = propios.find((c) => normCiudad(c) === DE_AGUAS);
  const chico = candidatos.filter((c) => c.dias <= 5);
  const nombre = (c) => c.producto?.nombre && c.origen === 'web' ? c.producto.nombre : c.nombre;
  const plan = destinos.map((d) => {
    if (esCiudad(d.ciudad)) return { d };
    const que = limpio(d.ciudad);
    let c = null;
    if (esMachu(que)) {
      c = aguas ? chico.find((x) => normCiudad(x.ciudad) === DE_AGUAS && x.servicio?.tipo !== 'entrada' && canon(x.nombre).includes('machu picchu'))
        : d.noches > 0 ? chico.find((x) => x.producto?.id === MACHU_2D) : null;
      c = c || buscarTour(que, chico.filter((x) => x.servicio?.tipo !== 'entrada' && normCiudad(x.ciudad) !== DE_AGUAS), { ciudades: propios, soloNombre: true })[0];
    } else {
      const hits = buscarTour(que, chico, { ciudades: propios, soloNombre: true });
      const exacto = hits.find((x) => [x.nombre, x.producto?.nombre].some((n) => n && canon(n) === canon(que)));
      // Un trek de 3 días no entra en la única noche que pidió: queda como estaba, con el aviso.
      const entra = hits.find((x) => x.dias <= d.noches + 1);
      c = exacto || (ATRACTIVO.test(canon(que)) ? entra : null);
      if (!c && hits.length && ATRACTIVO.test(canon(que))) avisos.push(`${que}: está "${nombre(hits[0])}", pero dura ${hits[0].dias} días y el pedido tiene ${d.noches} noche${d.noches === 1 ? '' : 's'} ahí. Sumá noches o elegilo a mano.`);
    }
    return { d, que, c: c || null };
  });
  if (!plan.some((x) => x.c)) return { destinos, excursiones, avisos, cambio: false };
  // Un tour puede traer lo que se pidió en otro renglón: "Valle Sagrado VIP + Maras Moray" cubre Valle Sagrado, Maras y Moray.
  const yaPedidas = resolverExcursiones(excursiones, candidatos, propios).forzadas;
  const trae = (t, que) => [t.nombre, t.producto?.nombre].some((n) => n && ` ${canon(n)} `.includes(` ${canon(que)} `));
  const elegidos = plan.filter((y) => y.c);
  for (const x of elegidos) {
    const ya = yaPedidas.find((t) => t === x.c || trae(t, x.que)) || nuevas.find((t) => t === x.c)
      || elegidos.map((y) => y.c).find((t) => t !== x.c && trae(t, x.que) && !trae(x.c, elegidos.find((y) => y.c === t).que));
    const base = x.c.ciudad, n = x.d.noches;
    const noches = n ? ` ${n === 1 ? 'Su noche queda' : `Sus ${n} noches quedan`} en ${base}.` : '';
    if (ya) avisos.push(`${x.que} es un tour, no una ciudad donde dormir: ya va dentro de "${nombre(ya)}".${noches}`);
    else { nuevas.push(x.c); avisos.push(`${x.que} es un tour, no una ciudad donde dormir: va como excursión "${nombre(x.c)}".${noches}`); }
  }
  // Cada tour deja su lugar a la ciudad de donde sale; las ciudades iguales seguidas se unen.
  const out = [];
  for (const x of plan) {
    const r = x.c ? { ciudad: x.c.ciudad, noches: x.d.noches } : { ...x.d };
    const ult = out[out.length - 1];
    if (ult && mismaCiudad(ult.ciudad, r.ciudad)) ult.noches += r.noches;
    else if (x.c && !r.noches && (propios.some((p) => mismaCiudad(p, r.ciudad)) || out.some((o) => mismaCiudad(o.ciudad, r.ciudad)))) continue;   // tour de un día: no suma una parada
    else out.push(r);
  }
  const pedidas = (excursiones || []).filter((e) => !nuevas.some((c) => canon(nombre(c)) === canon(e)));
  return { destinos: out, excursiones: [...pedidas, ...nuevas.map(nombre)], avisos, cambio: true };
}

// ---------- Valle Sagrado -> noche en Aguas Calientes -> Machu Picchu ----------
// El tren a Machu Picchu sale de Ollantaytambo, donde termina el Valle Sagrado: por eso van seguidos y en ese orden, nunca al revés.
//   - con hotel: el 2D/1N del tarifario (trae tren, hotel y entrada) ocupa los dos días;
//   - con alojamiento propio: el tour del Valle, el tren y la subida "desde Aguas Calientes", cada uno con su precio.
// Devuelve { destinos, forzadas, dias } ya ordenados, o null si no corresponde (no pidió los dos, o los pidió en días separados).
const esValle = (c) => c.dias === 1 && /^Valle Sagrado( Maras Moray)?$/.test(excursionDe(c.nombre)?.nombre || '');
const esMapi = (c) => c.dias === 1 && c.servicio?.tipo !== 'entrada' && excursionDe(c.nombre)?.nombre === 'Machu Picchu';
export const esMapiConNoche = (c) => c.dias === 2 && /^machu picchu|valle sagrado.*machu picchu/.test(canon(c.nombre)) && nochesIncluidasDe(c.servicio, { descripcion: c.nombre }) === 1;
export function conexionMachuPicchu({ destinos, exc, candidatos, sinHotel = false }) {
  const vs = exc.forzadas.find(esValle), mp = exc.forzadas.find(esMapi), noche = exc.forzadas.find(esMapiConNoche);
  const { tramos } = tramosDe(destinos);
  const aguas = tramos.find((t) => esAguasCalientes(t.ciudad) && t.noches === 1);
  if (!noche && !(mp && (vs || (aguas && !sinHotel)))) return null;
  const dv = exc.dias.get(vs) || null, dm = exc.dias.get(mp) || null;
  if (!noche && dv && dm && dm !== dv + 1) return null;
  const desdeAguas = candidatos.find((c) => esAguasCalientes(c.ciudad) && c.servicio?.tipo !== 'entrada' && canon(c.nombre).startsWith('machu picchu'));
  const valle = vs || (noche && buscarTour('Valle Sagrado Maras Moray', candidatos, { soloNombre: true }).find(esValle)) || null;
  const conTodo = noche || (vs ? candidatos.find((c) => esMapiConNoche(c) && /valle sagrado/.test(canon(c.nombre)) && tieneTarifa(c)) : null);
  const separado = sinHotel && desdeAguas && valle;
  if (!separado && !conTodo) return null;

  // El día del Valle Sagrado: donde ya está la noche en Aguas Calientes, el que pidió, o el primero con lugar para los dos.
  let dia = (aguas && aguas.desde) || exc.dias.get(noche) || dv || (dm && dm - 1) || null;
  const juntos = aguas ? unirTramos(destinos.map((d) => (esAguasCalientes(d.ciudad) ? { ciudad: valle?.ciudad || conTodo?.ciudad || 'Cusco', noches: d.noches } : d))) : destinos;
  if (!dia) {
    const ciudad = (valle || conTodo).ciudad, t = tramosDe(juntos).tramos.find((x) => mismaCiudad(x.ciudad, ciudad) && x.noches >= 2);
    if (!t) return null;
    const tomados = new Set([...exc.dias.values(), ...exc.sueltas.map((x) => x.dia)]);
    const antes = exc.forzadas.some((c) => /^City Tour/.test(excursionDe(c.nombre)?.nombre || '') && mismaCiudad(c.ciudad, ciudad) && !exc.dias.has(c)) ? 1 : 0;   // el City Tour primero, para aclimatar
    const libre = (d, tope) => d + 1 <= tope && !tomados.has(d) && !tomados.has(d + 1);
    for (const [ini, tope] of [[t.desde + 1 + antes, t.hasta - 1], [t.desde + 1, t.hasta - 1], [t.desde + 1, t.hasta]]) {
      for (let d = ini; d <= tope && !dia; d++) if (libre(d, tope)) dia = d;
      if (dia) break;
    }
    if (!dia) return null;
  }
  const otras = exc.forzadas.filter((c) => c !== vs && c !== mp && c !== noche), dias = new Map(exc.dias);
  for (const c of [vs, mp, noche]) dias.delete(c);
  if (separado) { dias.set(valle, dia); dias.set(desdeAguas, dia + 1); return { destinos: conNocheEnAguasCalientes(juntos, dia), forzadas: [valle, desdeAguas, ...otras], dias }; }
  dias.set(conTodo, dia);
  return { destinos: juntos, forzadas: [conTodo, ...otras], dias };
}
const unirTramos = (ds) => ds.reduce((out, d) => { const u = out[out.length - 1]; if (u && mismaCiudad(u.ciudad, d.ciudad)) u.noches += d.noches; else out.push({ ...d }); return out; }, []);

// ¿Es una ciudad que el sistema conoce? (tiene tours, hoteles o altura cargada, o la recorre un paquete de la web)
export function ciudadesConocidas({ catalogo, web, reglas }) {
  const s = new Set([
    ...candidatosDe({ catalogo, web, incluirSinTarifa: true }).map((c) => c.ciudad), ...(catalogo.hoteles || []).filter((h) => h.activo).map((h) => h.ciudad),
    ...web.flatMap((p) => p.ciudades || []),
  ].map(normCiudad));
  return (ciudad) => s.has(normCiudad(ciudad)) || reglas.alturas.has(normCiudad(ciudad));
}

const nombraMapi = (c) => /\bmachu ?picchu\b/.test(canon(c.nombre));
const visitaMapi = (c) => nombraMapi(c) && c.servicio?.tipo !== 'entrada';

// Elige qué va en cada hueco. `elegir` (opcional, puede ser async) = la IA: recibe los huecos y los candidatos por ciudad
// y devuelve { "<ciudad>|<dia>": clave }. Lo que devuelva se valida acá: clave inexistente, repetida o que no entra se descarta.
export async function llenarHuecos({ tramos, candidatos, ocupados, pedido, elegir = null, forzadas = [], dias: pedidos = new Map() }) {
  const slots = [];
  tramos.forEach((t, i) => { for (const d of huecos(t, i === tramos.length - 1, ocupados)) slots.push({ id: `${t.ciudad}|${d}`, ciudad: t.ciudad, dia: d, hasta: t.hasta }); });
  const porCiudad = (ciudad) => candidatos.filter((c) => mismaCiudad(c.ciudad, ciudad));
  let propuesta = {}, avisoIA = null;
  const avisosForzadas = [];
  const usadas = new Set(), elegidas = [];
  const ocup = new Set(ocupados);
  const cabe = (c, slot) => { for (let k = 0; k < c.dias; k++) if (slot.dia + k > slot.hasta || (k > 0 && ocup.has(slot.dia + k))) return false; return !ocup.has(slot.dia); };
  const poner = (c, slot) => { for (let k = 0; k < c.dias; k++) ocup.add(slot.dia + k); usadas.add(c.clave); elegidas.push({ c, slot }); };
  // 0) lo que el cliente pidió por nombre va primero, en un día libre de su ciudad (o el único día, si el viaje es de uno solo)
  const unDia = tramos.length === 1 && !tramos[0].noches ? tramos[0] : null;
  // Lo que tiene un día pedido se ubica antes, en ese día (también el de llegada o el de cambio de ciudad).
  const ubicadas = new Set();
  for (const c of forzadas.filter((x) => pedidos.has(x)).sort((a, b) => pedidos.get(a) - pedidos.get(b))) {
    const d = pedidos.get(c), t = tramos.find((x) => mismaCiudad(x.ciudad, c.ciudad) && d >= x.desde && d + c.dias - 1 <= x.hasta);
    const slot = t && { id: `${t.ciudad}|${d}`, ciudad: t.ciudad, dia: d, hasta: t.hasta };
    if (slot && cabe(c, slot)) { poner(c, slot); ubicadas.add(c); }
    else avisosForzadas.push(`${c.nombre}: el cliente lo pidió para el día ${d} y ahí no entra. Revisá en qué día quedó.`);
  }
  for (const c of forzadas) {
    if (ubicadas.has(c)) continue;
    const slot = slots.find((s) => mismaCiudad(s.ciudad, c.ciudad) && cabe(c, s))
      || (unDia && c.dias === 1 && mismaCiudad(unDia.ciudad, c.ciudad) && !ocup.has(1) ? { id: `${c.ciudad}|1`, ciudad: c.ciudad, dia: 1, hasta: 1 } : null);
    if (slot) poner(c, slot); else avisosForzadas.push(`${c.nombre} (lo pidió el cliente) no entra: ${c.ciudad} no tiene ${c.dias} día${c.dias > 1 ? 's' : ''} libre${c.dias > 1 ? 's' : ''} seguido${c.dias > 1 ? 's' : ''}. Sumá noches ahí o sacá otra actividad.`);
  }
  // A Machu Picchu se va una sola vez: si ya está puesto, o si duerme 2 noches o más en Aguas Calientes (la visita va ahí), el relleno no lo suma desde Cusco
  // (tampoco la entrada suelta, que ya viene en la visita).
  const mapiEnAguas = tramos.some((t) => esAguasCalientes(t.ciudad) && t.noches >= 2);
  const repiteMapi = (c) => nombraMapi(c) && (elegidas.some((e) => visitaMapi(e.c)) || (mapiEnAguas && !esAguasCalientes(c.ciudad)));
  if (elegir && slots.some((s) => !ocup.has(s.dia))) {
    try { propuesta = (await elegir({ slots: slots.filter((s) => !ocup.has(s.dia)), candidatos: candidatos.filter((c) => !usadas.has(c.clave) && !repiteMapi(c)).map((c) => ({ clave: c.clave, ciudad: c.ciudad, nombre: c.nombre, dias: c.dias, duracion: c.duracion, resumen: c.producto?.resumen || '' })), pedido })) || {}; }
    catch (e) { avisoIA = `La IA no pudo elegir (${String(e.message || e).slice(0, 80)}): se usó el armado automático.`; }
  }
  // 1) lo que propuso la IA, validado
  for (const slot of slots) {
    const c = porCiudad(slot.ciudad).find((x) => x.clave === propuesta[slot.id]);
    if (c && !usadas.has(c.clave) && !repiteMapi(c) && cabe(c, slot)) poner(c, slot);
  }
  // 2) lo que falte, con el orden base
  for (const slot of slots) {
    if (ocup.has(slot.dia)) continue;
    const c = ordenBase(porCiudad(slot.ciudad)).find((x) => !usadas.has(x.clave) && !repiteMapi(x) && cabe(x, slot));
    if (c) poner(c, slot);
  }
  return { elegidas, ocupados: ocup, avisoIA, avisosForzadas };
}

// Avisos de viaje (no bloquean). `lineas` ya tienen dia y descripcion; `tramos` son los de la variante.
export function validarItinerario({ tramos, lineas, reglas, diasPedidos = null, esPaquete = false }) {
  const avisos = [];
  // Traslados, trenes y vuelos no son actividades del día (no cuentan para la aclimatación ni para el día de viaje).
  const esMovimiento = (l) => ['traslado', 'tren'].includes(l.tipo) || vueloDeTexto(l.descripcion) || /aeropuerto/i.test(String(l.descripcion || ''));
  const enDia = (d) => lineas.filter((l) => l.dia === d && l.tipo !== 'hotel' && !esMovimiento(l));
  const alt = (c) => reglas.alturas.get(normCiudad(c));
  const { altura_aviso_m: tope, salto_aviso_m: salto, dia_completo_primer_dia: soloLiviano } = reglas.aclimatacion;
  tramos.forEach((t, i) => {
    const h = alt(t.ciudad), previa = i ? alt(tramos[i - 1].ciudad) : null;
    if (h == null) { avisos.push(`No hay altura cargada para ${t.ciudad}: no se pudo revisar la aclimatación.`); return; }
    const sube = previa != null ? h - previa : null;
    if (h >= tope && (previa == null || sube >= salto) && !soloLiviano) {
      const act = enDia(t.desde).filter((l) => l.origen_precio !== 'ilustrativa');
      if (act.length) avisos.push(`Día ${t.desde}: llega a ${t.ciudad} (${h.toLocaleString('es-PE')} m${sube ? `, sube ${sube.toLocaleString('es-PE')} m` : ''}) y tiene ${act.map((l) => l.descripcion).join(', ')}. Mejor un primer día liviano.`);
    }
    // Machu Picchu antes de aclimatar: un día en altura sin pasar antes por una ciudad baja y sin día de adaptación.
    if (i < tramos.length - 1) {
      const sig = tramos[i + 1], conex = reglas.conexiones.get(`${normCiudad(t.ciudad)}>${normCiudad(sig.ciudad)}`);
      if (!conex) avisos.push(`No hay regla de traslado ${t.ciudad} → ${sig.ciudad}: revisá cómo y cuánto se tarda.`);
      else if (conex.dia_completo && !esPaquete && enDia(t.hasta).length) avisos.push(`Día ${t.hasta}: el traslado ${t.ciudad} → ${sig.ciudad} lleva el día (${conex.horas} h) y hay ${enDia(t.hasta).map((l) => l.descripcion).join(', ')}.`);
    }
  });
  const vistos = new Map();
  for (const l of lineas) if (l.web_producto_id && !l.web_dia) vistos.set(l.web_producto_id, (vistos.get(l.web_producto_id) || 0) + 1);
  for (const [id, n] of vistos) if (n > 1) avisos.push(`${id} está ${n} veces en el itinerario.`);
  if (diasPedidos && tramos.length) { const tot = tramos[tramos.length - 1].hasta; if (tot !== diasPedidos) avisos.push(`El itinerario dura ${tot} días y el cliente pidió ${diasPedidos}.`); }
  if (avisos.length && reglas.hayPrueba) avisos.push('Estas reglas de viaje las propuso el sistema y Álvaro todavía no las validó: se avisa, no se bloquea.');
  return avisos;
}

// ¿Hay un paquete publicado que sea justo lo pedido? Mismas ciudades (como conjunto) y mismos días.
export function paqueteExacto({ destinos, dias, web }) {
  const pedidas = new Set(destinos.map((d) => normCiudad(d.ciudad)));
  return web.filter((p) => p.tipo === 'paquete' && p.dias === dias && p.ciudades.length === pedidas.size && p.ciudades.every((c) => pedidas.has(normCiudad(c))))
    .sort((a, b) => (a.precio_web_cent ?? 1e12) - (b.precio_web_cent ?? 1e12))[0] || null;
}

// Noches por ciudad de un paquete según sus días (el último día es de salida).
// Si un tour tiene menos días leídos que los que dura (como "Experiencia Total": un solo
// "Programa del día" para 2D/1N), se usan la ciudad base y las noches publicadas.
export function destinosDePaquete(p) {
  if (p.tipo === 'tour' && (p.dias_detalle || []).length < (Number(p.dias) || 0)) return [{ ciudad: p.ciudad_base, noches: Math.max(0, Number(p.noches) || 0) }];
  const out = [];
  (p.dias_detalle || []).forEach((d, i, todos) => {
    const noche = i < todos.length - 1 ? 1 : 0;
    const ult = out[out.length - 1];
    if (ult && mismaCiudad(ult.ciudad, d.ciudad)) ult.noches += noche; else out.push({ ciudad: d.ciudad, noches: noche });
  });
  return out.length ? out : [{ ciudad: p.ciudad_base, noches: Math.max(0, p.noches) }];
}

// Un tour con noches que ya trae el alojamiento (Machu Picchu 2D/1N: hotel en Aguas Calientes) no suma hoteles del tarifario.
export const tourConHotel = (p) => p.tipo === 'tour' && Number(p.noches) > 0 && /hotel|alojamiento|hospedaje|hostal/i.test(String(p.incluye || ''));

// sinVuelta: el Pre-pedido ya dice dónde termina el viaje (no se suma el vuelo a Lima).
// vuelos: los del Pre-pedido ([{ dia, desde, hasta }]); sin ellos, llega en avión el día 1 y se va el día de la vuelta a Lima.
export function armarPaquete({ pedido, p, catalogo, reglas, sinVuelta = false, vuelos = null }) {
  const pax = Math.max(1, Number(pedido.pasajeros) || 1);
  const destinos = destinosDePaquete(p);
  const conHotel = tourConHotel(p);
  const { lineas: hoteles, avisos } = conHotel ? { lineas: [], avisos: [] } : armarBorrador({ ...pedido, destinos, servicios: [] }, catalogo);
  const fechaDia = (d) => (pedido.fecha_inicio ? sumarDias(pedido.fecha_inicio, d - 1) : null);
  let orden = 0;
  // Días que la ficha no trae (el tour dura más que lo leído): una línea con el nombre, para que el itinerario tenga todos.
  const detalle = [...(p.dias_detalle || [])];
  if (p.tipo === 'tour') for (let n = 1; n <= (Number(p.dias) || 0); n++) if (!detalle.some((d) => d.dia === n)) detalle.push({ dia: n, titulo: '', relato: null });
  detalle.sort((a, b) => a.dia - b.dia);
  const dias = detalle.map((d) => ({
    dia: d.dia, orden: orden++, fecha: fechaDia(d.dia), tipo: 'manual', descripcion: `${p.nombre} · día ${d.dia}${d.titulo ? ': ' + d.titulo : ''}`.slice(0, 200), pasajeros: pax, cantidad: 1,
    origen_precio: 'web', web_producto_id: p.id, web_dia: d.dia, precio_es_venta: 1, neto_cent: 0, venta_cent: 0, nota: d.relato || null,
  }));
  const tras = lineasTraslados({ pedido: { ...pedido, destinos }, catalogo, orden: orden + hoteles.length });
  const lineas = [...dias, ...hoteles.map((l) => ({ ...l, orden: orden++, origen_precio: 'tarifario' })), ...tras.lineas];
  // Un tour suelto se hace estando ya en su ciudad: ni vuelo de vuelta a Lima ni reglas de llegada (altura del primer día).
  const esTour = p.tipo === 'tour';
  const vuelta = esTour || sinVuelta ? { lineas: [], avisos: [] } : regresoALima({ pedido: { ...pedido, dias: p.dias }, destinos, lineas, orden: orden + tras.lineas.length });
  lineas.push(...vuelta.lineas);
  // Traslados aeropuerto ↔ hotel de cada vuelo, salvo los que ya trae el paquete ("Traslados aeropuerto – hotel – aeropuerto").
  const listaVuelos = vuelos || (esTour ? [] : [{ dia: 1, desde: null, hasta: destinos[0] && destinos[0].ciudad }, ...(vuelta.vuelo ? [vuelta.vuelo] : [])]);
  const aero = trasladosDeVuelos({ vuelos: listaVuelos, lineas, catalogo, pax, fechaDia, orden: orden + tras.lineas.length + vuelta.lineas.length,
    incluyeDia: ((m) => (d) => m.get(d) || [])(incluyePorDia(lineas, { catalogo, web: [p] })) });
  lineas.push(...aero.lineas);
  if (aero.lineas.length) { lineas.sort((a, b) => (a.dia - b.dia) || (a.orden - b.orden)); lineas.forEach((l, k) => { l.orden = k; }); }
  const { tramos } = tramosDe(destinos);
  const av = [
    `${esTour ? 'Tour' : 'Paquete'} publicado en la web: ${p.nombre} (${p.dias === 1 ? '1 día' : p.dias + ' días'}). Los días vienen de la ficha; el precio por componentes solo suma los hoteles con tarifa cargada.`,
    ...(conHotel ? ['El tour ya incluye el alojamiento: no se suman hoteles del tarifario.'] : []),
    ...avisos.filter((a) => !/fechas dan/.test(a)),
    ...tras.avisos, ...vuelta.avisos, ...aero.avisos,
    ...(vuelta.lineas.length ? ['Con el precio del paquete el vuelo a Lima no se suma: sumalo aparte o cobrá por componentes.'] : []),
    ...(esTour ? [] : validarItinerario({ tramos, lineas: dias.map((l) => ({ ...l, origen_precio: 'paquete' })), reglas, diasPedidos: pedido.dias || null, esPaquete: true })),
  ];
  return { variante: null, titulo: p.nombre, lineas, avisos: av, precio_modo: 'paquete_web', paquete_web_id: p.id, paquete_web_cent: p.precio_web_cent == null ? null : p.precio_web_cent * pax, tramos };
}

async function armarMedida({ pedido, destinos, catalogo, web, reglas, elegir, titulo, variante, avisosExtra = [] }) {
  const pax = Math.max(1, Number(pedido.pasajeros) || 1);
  const todos = candidatosDe({ catalogo, web, incluirSinTarifa: true });
  const exc = resolverExcursiones(pedido.excursiones, todos, destinos.map((t) => t.ciudad));
  const recibidos = JSON.stringify(destinos);
  const con = conexionMachuPicchu({ destinos, exc, candidatos: todos, sinHotel: pedido.categoria_hotel === 'sin_hotel' });
  if (con) { destinos = con.destinos; exc.forzadas = con.forzadas; exc.dias = con.dias; }
  const { tramos } = tramosDe(destinos);
  const candidatos = candidatosDe({ catalogo, web });
  const conOferta = (ciudad) => candidatos.some((c) => mismaCiudad(c.ciudad, ciudad)) || (catalogo.hoteles || []).some((h) => h.activo && mismaCiudad(h.ciudad, ciudad)) || reglas.alturas.has(normCiudad(ciudad));
  const ilustrativas = tramos.filter((t) => !conOferta(t.ciudad));
  const reales = tramos.filter((t) => !ilustrativas.includes(t));
  // Hoteles del tarifario por tramo (la numeración de días sale de todos los destinos); los destinos ilustrativos no llevan hotel.
  const { lineas: hoteles, avisos } = armarBorrador({ ...pedido, destinos, servicios: [] }, catalogo);
  const fechaDia = (d) => (pedido.fecha_inicio ? sumarDias(pedido.fecha_inicio, d - 1) : null);
  const desdeIlustrativo = new Set(ilustrativas.map((t) => t.desde));
  const lineas = [];
  let orden = 0;
  for (const l of hoteles) if (!desdeIlustrativo.has(l.dia)) lineas.push({ ...l, orden: orden++, origen_precio: 'tarifario' });
  for (const t of ilustrativas) {
    lineas.push({
      dia: t.desde, orden: orden++, fecha: fechaDia(t.desde), tipo: 'manual', descripcion: `${t.ciudad}: ${t.noches} noche${t.noches === 1 ? '' : 's'} (destino sin ficha en la web)`.slice(0, 200), pasajeros: pax, cantidad: 1,
      origen_precio: 'ilustrativa', es_ilustrativa: 1, precio_es_venta: 1, neto_cent: 0, venta_cent: 0,
      nota: 'Ilustración: la web no publica este destino. Álvaro tiene que armarlo y ponerle precio.',
    });
  }
  const ocupados = new Set(exc.sueltas.map((x) => x.dia));
  const { elegidas, avisoIA, avisosForzadas } = await llenarHuecos({ tramos: reales, candidatos, ocupados, pedido, elegir, forzadas: exc.forzadas, dias: exc.dias });
  for (const { c, slot } of elegidas) lineas.push({ ...lineaDeCandidato(c, { dia: slot.dia, fecha: fechaDia(slot.dia), pax, orden: orden++ }) });
  for (const x of exc.sueltas) lineas.push({ dia: x.dia, orden: orden++, fecha: fechaDia(x.dia), tipo: 'manual', descripcion: x.nombre, pasajeros: pax, cantidad: 1, origen_precio: 'pedido', sin_confirmar: 1, precio_es_venta: 0, neto_cent: 0, venta_cent: 0,
    nota: 'Lo pidió el cliente y no está en el tarifario: poné el precio (Editar) o reemplazalo.' });
  // Si duerme en Aguas Calientes y ningún servicio trae la ida, falta el tren: se suma sin precio para que no se pase por alto.
  const aguas = tramos.find((t) => esAguasCalientes(t.ciudad) && t.noches);
  const yaVa = (pedido.traslados || []).some((t) => /(→|->)\s*(aguas calientes|machu)/i.test(t.que || '')) || elegidas.some((e) => esMapiConNoche(e.c));
  const ida = aguas && aguas.desde > 1 && !yaVa ? [{ que: 'Tren Ollantaytambo → Aguas Calientes', dia: aguas.desde, modalidad: 'GRU' }] : [];
  const tras = lineasTraslados({ pedido: { ...pedido, destinos, traslados: [...(pedido.traslados || []), ...ida] }, catalogo, orden });
  orden += tras.lineas.length;
  lineas.push(...tras.lineas);
  // El 2D/1N duerme en Aguas Calientes: el recorrido del pedido lo dice, así el itinerario y la propuesta leen bien cada día.
  const mapi = !aguas && elegidas.find((e) => esMapiConNoche(e.c));
  const ruta = mapi ? conNocheEnAguasCalientes(destinos, mapi.slot.dia) : destinos;
  const vuelta = regresoALima({ pedido, destinos, lineas, orden });
  orden += vuelta.lineas.length;
  lineas.push(...vuelta.lineas);
  // Traslados aeropuerto ↔ hotel: llegada del día 1, cada vuelo interno pedido y la vuelta a Lima.
  const ultimoDia = Math.max(1, Number(pedido.dias) || tramosDe(destinos).totalDias);
  const aero = trasladosDeVuelos({ vuelos: vuelosDeLineas(lineas, { primera: destinos[0] && destinos[0].ciudad, ultimoDia }), lineas, catalogo, pax, fechaDia, orden,
    incluyeDia: ((m) => (d) => m.get(d) || [])(incluyePorDia(lineas, { catalogo, web })) });
  orden += aero.lineas.length;
  lineas.push(...aero.lineas);
  const avNoches = descontarNochesIncluidas(lineas, catalogo, reales);
  lineas.sort((a, b) => (a.dia - b.dia) || (a.orden - b.orden));
  lineas.forEach((l, k) => { l.orden = k; });
  const av = [
    ...avisosExtra,
    ...avNoches,
    ...(avisoIA ? [avisoIA] : []),
    ...exc.avisos, ...avisosForzadas, ...tras.avisos, ...vuelta.avisos, ...aero.avisos,
    ...ilustrativas.map((t) => `${t.ciudad} no está en la web ni en el tarifario: quedó como ilustración, sin precio.`),
    ...avisos.filter((a) => !/fechas dan/.test(a)),
    ...validarItinerario({ tramos, lineas, reglas, diasPedidos: pedido.dias || null }),
  ];
  const sinHueco = reales.filter((t) => t.noches > 1 && !elegidas.some((e) => mismaCiudad(e.slot.ciudad, t.ciudad)));
  for (const t of sinHueco) av.push(`${t.ciudad}: no hay tours cargados para llenar sus días libres.`);
  return { variante, titulo, lineas, avisos: av, precio_modo: 'componentes', paquete_web_id: null, paquete_web_cent: null, tramos, destinos: (con || mapi) && JSON.stringify(ruta) !== recibidos ? ruta : null };
}


// ---------- traslados y trenes que pidió el cliente ----------
// pedido.traslados = [{ que, dia|null, modalidad PRI|GRU }]. Sin día, se deduce del texto:
//   "→ estación de tren", "tren", "Machu Picchu" → el día que viaja a Aguas Calientes / Machu Picchu;
//   una ciudad del recorrido → el día que llega ahí (o el que se va, si es "hotel → aeropuerto");
//   "aeropuerto → hotel" sin ciudad → día 1; "hotel → aeropuerto" → último día.
const TREN_MP = /\b(tren|estacion|machu picchu|aguas calientes|ollantaytambo|poroy)\b/;
const destinoMP = (c) => /aguas calientes|machu picchu/.test(normCiudad(c));
export function diaTraslado(t, tramos, totalDias) {
  if (t.dia) return { dia: Math.min(Math.max(1, t.dia), totalDias), seguro: true };
  // "Avión Lima → Cusco": llega a una ciudad del viaje (día que empieza ahí) o sale de una (día que se va).
  const fl = String(t.que || '').match(/^(.+?)\s*(?:→|->)\s*(.+?)\s*$/);
  if (fl && !/\b(aer[eo]{1,2}puerto|hotel)\b/i.test(t.que)) {
    const en = (txt) => { const q2 = ` ${normCiudad(txt)} `; return tramos.find((x) => q2.includes(` ${normCiudad(x.ciudad)} `)) || null; };
    const llega = en(fl[2]), sale = en(fl[1]);
    if (llega && (!sale || llega !== sale)) return { dia: Math.min(llega.desde, totalDias), seguro: true };
    if (sale && !llega) return { dia: Math.min(sale.hasta, totalDias), seguro: true };
  }
  const q = ` ${normCiudad(t.que)} `;
  const nombra = (c) => q.includes(` ${normCiudad(c)} `);
  const iAero = q.indexOf(' aeropuerto '), iHotel = q.indexOf(' hotel ');
  const aSalida = iAero >= 0 && ((iHotel >= 0 && iHotel < iAero) || /\b(salida|regreso|vuelo de vuelta)\b/.test(q));
  let tr = null;
  if (TREN_MP.test(q)) tr = tramos.find((x) => destinoMP(x.ciudad)) || null;
  if (!tr) tr = tramos.find((x, i) => i > 0 && nombra(x.ciudad)) || tramos.find((x) => nombra(x.ciudad)) || null;
  if (tr) return { dia: Math.min(aSalida ? tr.hasta : tr.desde, totalDias), seguro: true };
  if (iAero >= 0) return { dia: aSalida ? totalDias : 1, seguro: true };
  return { dia: 1, seguro: false };
}

// Líneas de los traslados pedidos. Con el nombre exacto de un servicio del tarifario (traslado o tren) sale con su tarifa;
// si no, una línea manual sin precio (origen "pedido") que bloquea la aprobación hasta que alguien le ponga precio.
export function lineasTraslados({ pedido, catalogo, orden = 0 }) {
  const lista = (pedido.traslados || []).filter((t) => t && t.que);
  if (!lista.length) return { lineas: [], avisos: [] };
  const destinos = (pedido.destinos || []).filter((d) => d && d.ciudad).map((d) => ({ ciudad: d.ciudad, noches: Math.max(0, Number(d.noches) || 0) }));
  const { tramos, totalDias } = tramosDe(destinos);
  const pax = Math.max(1, Number(pedido.pasajeros) || 1);
  const fechaDia = (d) => (pedido.fecha_inicio ? sumarDias(pedido.fecha_inicio, d - 1) : null);
  const servs = (catalogo.servicios || []).filter((s) => s.activo && ['traslado', 'tren'].includes(s.tipo));
  const lineas = [], avisos = [];
  for (const t of lista) {
    const { dia, seguro } = diaTraslado(t, tramos, Math.max(1, Number(pedido.dias) || totalDias));
    const mod = t.modalidad === 'GRU' ? 'GRU' : 'PRI';
    const s = servs.find((x) => normCiudad(x.nombre) === normCiudad(t.que));
    const base = { dia, orden: orden++, fecha: fechaDia(dia), pasajeros: pax, cantidad: 1, modalidad: mod };
    if (s) lineas.push({ ...base, tipo: s.tipo, servicio_id: s.id, descripcion: s.nombre, origen_precio: 'tarifario' });
    else {
      lineas.push({
        ...base, tipo: 'manual', descripcion: `${t.que} (${mod === 'PRI' ? 'privado' : 'compartido'})`.slice(0, 200),
        origen_precio: 'pedido', sin_confirmar: 1, precio_es_venta: 0, neto_cent: 0, venta_cent: 0,
        nota: 'Lo pidió el cliente y no está en el tarifario: poné el precio (Editar) para que se pueda aprobar.',
      });
    }
    if (!seguro) avisos.push(`"${t.que}" quedó en el día ${dia}: no se pudo saber qué día va. Revisalo.`);
  }
  return { lineas, avisos };
}

// ---------- traslados aeropuerto ↔ hotel de cada vuelo ----------
// Regla (Lorenzo, 21/12/2026): cada vuelo lleva sus traslados. Llegada = aeropuerto → hotel en la ciudad a la que llega;
// salida = hotel → aeropuerto en la ciudad de la que sale. Con el servicio del tarifario ("Recojo aeropuerto de X" /
// "Traslado aeropuerto de X") sale con su tarifa; si no está, línea "A confirmar" con precio 0: queda fuera del total y no
// bloquea publicar. No se duplica: ni si ese día ya hay un traslado del aeropuerto de esa ciudad, ni si el paquete o tour
// de ese día ya lo incluye (su "incluye" nombra el aeropuerto).
// vuelos = [{ dia, desde, hasta }]: desde null = llega de afuera (día 1); hasta null = se va (no duerme en destino).
// incluyeDia(dia) = [{ texto, ciudades }] de los tours/paquetes de ese día (ver incluyePorDia). -> { lineas, avisos }
export const nombraAeropuerto = (txt) => /aeropuerto/i.test(String(txt || ''));
// ¿Algún tour/paquete del día ya trae el traslado del aeropuerto de esa ciudad? (Full Aventura por Cusco cubre Cusco, no Lima)
export function cubreAeropuerto(items, ciudad) {
  const c = normCiudad(ciudad);
  return (items || []).some((x) => nombraAeropuerto(x.texto) && ((x.ciudades || []).some((y) => normCiudad(y) === c) || ` ${normCiudad(x.texto)} `.includes(` ${c} `)));
}
// Lo que incluye cada día (los tours de varios días cubren todos sus días): Map dia -> [{ texto, ciudades }].
export function incluyePorDia(lineas, { catalogo, web = [] }) {
  const porDia = new Map();
  const servicio = (id) => (catalogo.servicios || []).find((s) => s.id === id) || null;
  const ficha = (id) => (id ? web.find((p) => p.id === id) || null : null);
  const lista = (v) => (Array.isArray(v) ? v : (() => { try { const x = JSON.parse(v || '[]'); return Array.isArray(x) ? x : [String(v)]; } catch { return [String(v || '')]; } })());
  for (const l of lineas) {
    if (!l || !l.dia || l.tipo === 'hotel') continue;
    const s = l.servicio_id ? servicio(l.servicio_id) : null, p = ficha(l.web_producto_id || (s && s.web_id));
    const texto = [s && s.incluye, ...(p ? lista(p.incluye) : [])].filter(Boolean).join(' · ');
    if (!texto) continue;
    const ciudades = [s && s.ciudad, s && s.termina_en, p && p.ciudad_base, ...(p ? lista(p.ciudades) : [])].filter(Boolean);
    const n = l.web_dia ? 1 : Math.max(1, s ? diasDe(s.duracion) : 1);
    for (let k = 0; k < n; k++) (porDia.get(l.dia + k) || porDia.set(l.dia + k, []).get(l.dia + k)).push({ texto, ciudades });
  }
  return porDia;
}
// Aguas Calientes no tiene aeropuerto: se vuela desde Cusco.
const ciudadDeVuelo = (c) => (destinoMP(c) ? 'Cusco' : String(c || '').trim());
export function nombresTrasladoAeropuerto(ciudad, lado) {
  return lado === 'llega'
    ? [`Recojo aeropuerto de ${ciudad}`, `Traslado aeropuerto de ${ciudad} → hotel`, `Traslado aeropuerto de ${ciudad}`]
    : [`Traslado aeropuerto de ${ciudad}`, `Traslado hotel → aeropuerto de ${ciudad}`];
}
export function trasladosDeVuelos({ vuelos = [], lineas = [], catalogo, pax = 1, fechaDia = () => null, orden = 0, incluyeDia = () => [] }) {
  const servs = (catalogo.servicios || []).filter((s) => s.activo && s.tipo === 'traslado');
  const out = [], avisos = [];
  const todas = () => [...lineas, ...out];
  const yaEsta = (dia, ciudad, lado) => todas().some((l) => {
    if (l.dia !== dia) return false;
    const d = normCiudad(l.descripcion);
    if (!/aeropuerto/.test(d) || !` ${d} `.includes(` ${normCiudad(ciudad)} `)) return false;
    // "Recojo …"/"aeropuerto → hotel" es la llegada; "Traslado aeropuerto de X"/"hotel → aeropuerto", la salida.
    const llega = /^(recojo|recogida)\b/.test(d) || /aeropuerto[^→>]*(→|->)\s*hotel/i.test(String(l.descripcion || ''));
    return lado === 'llega' ? llega : !llega;
  });
  const poner = (dia, ciudad, lado) => {
    ciudad = ciudadDeVuelo(ciudad);
    if (!ciudad || yaEsta(dia, ciudad, lado) || cubreAeropuerto(incluyeDia(dia), ciudad)) return;
    const nombres = nombresTrasladoAeropuerto(ciudad, lado);
    const s = nombres.map((n) => servs.find((x) => normCiudad(x.nombre) === normCiudad(n))).find(Boolean);
    // Al aeropuerto antes del vuelo; del aeropuerto, después (si el vuelo ya está en las líneas).
    const vuelo = todas().find((l) => l.dia === dia && vueloDeTexto(l.descripcion));
    const o = vuelo && Number.isFinite(vuelo.orden) ? vuelo.orden + (lado === 'sale' ? -0.5 : 0.5) : orden++;
    const base = { dia, orden: o, fecha: fechaDia(dia), pasajeros: pax, cantidad: 1, modalidad: 'PRI' };
    if (s) { out.push({ ...base, tipo: 'traslado', servicio_id: s.id, descripcion: s.nombre, origen_precio: 'tarifario' }); return; }
    const desc = lado === 'llega' ? `Traslado aeropuerto de ${ciudad} → hotel` : `Traslado hotel → aeropuerto de ${ciudad}`;
    out.push({ ...base, tipo: 'manual', descripcion: desc, origen_precio: 'pedido', sin_confirmar: 1, precio_es_venta: 0, neto_cent: 0, venta_cent: 0,
      nota: 'No está en el tarifario: sale "A confirmar" y fuera del total. Ponele precio (Editar) o borralo.' });
    avisos.push(`Día ${dia}: ${desc} no está en el tarifario: quedó A confirmar (fuera del total).`);
  };
  for (const v of vuelos) {
    if (!v || !v.dia) continue;
    if (v.desde) poner(v.dia, v.desde, 'sale');
    if (v.hasta) poner(v.dia, v.hasta, 'llega');
  }
  return { lineas: out, avisos };
}

// Los vuelos que ya están en las líneas ("Vuelo Cusco → Lima", "Avión Lima → Cusco (privado)"), más la llegada del día 1 si
// ese día no hay vuelo. El último día no se duerme: solo el traslado de salida. -> [{ dia, desde, hasta }]
export function vuelosDeLineas(lineas, { primera = null, ultimoDia = null } = {}) {
  const out = [];
  for (const l of lineas) {
    const v = l && l.dia ? vueloDeTexto(l.descripcion) : null;
    if (v) out.push({ dia: l.dia, desde: v.desde, hasta: ultimoDia && l.dia >= ultimoDia ? null : v.hasta });
  }
  if (primera && !out.some((v) => v.dia === 1)) out.unshift({ dia: 1, desde: null, hasta: primera });
  return out.sort((a, b) => a.dia - b.dia);
}

// "Avión Lima → Cusco", "Vuelo Cusco → Lima (privado)": { desde, hasta } o null.
export function vueloDeTexto(txt) {
  const m = String(txt || '').trim().match(/^(?:avi[oó]n|vuelo)\b\s*(?:de\s+)?(.+?)\s*(?:→|->)\s*(.+?)\s*(?:\([^)]*\))?\s*$/i);
  if (!m) return null;
  const limpio = (s) => s.replace(/\s*\([^)]*\)\s*$/, '').trim();
  return { desde: limpio(m[1]), hasta: limpio(m[2]) };
}

// ---------- regla: el último día se vuelve a Lima ----------
// Regla general de las propuestas (Lorenzo, 10/12/2026): si el viaje no termina en Lima, el último día lleva el vuelo
// <última ciudad> → Lima (sin precio: lo pone Álvaro). El traslado al aeropuerto lo suma trasladosDeVuelos (devuelve `vuelo`).
const esLima = (c) => /^(lima|callao)$/.test(normCiudad(c));
export function regresoALima({ pedido, destinos, lineas, orden = 0 }) {
  const ult = destinos[destinos.length - 1];
  if (!ult || esLima(ult.ciudad)) return { lineas: [], avisos: [] };
  const yaVuelve = lineas.some((l) => /(?:→|->)\s*(lima|callao)\b/i.test(String(l.descripcion || '')));
  if (yaVuelve) return { lineas: [], avisos: [] };
  const desde = destinoMP(ult.ciudad) ? 'Cusco' : ult.ciudad;
  const dia = Math.max(1, Number(pedido.dias) || tramosDe(destinos).totalDias);
  const fecha = pedido.fecha_inicio ? sumarDias(pedido.fecha_inicio, dia - 1) : null;
  const pax = Math.max(1, Number(pedido.pasajeros) || 1);
  const out = [];
  out.push({
    dia, orden: orden++, fecha, tipo: 'manual', descripcion: `Vuelo ${desde} → Lima`, pasajeros: pax, cantidad: 1,
    origen_precio: 'pedido', sin_confirmar: 1, precio_es_venta: 0, neto_cent: 0, venta_cent: 0,
    nota: 'Regla general: el último día siempre se vuelve a Lima. Poné el precio del vuelo (Editar) para que se pueda aprobar.',
  });
  return { lineas: out, avisos: [`Día ${dia}: se sumó el vuelo ${desde} → Lima (regla: el último día se vuelve a Lima). Falta su precio.`], vuelo: { dia, desde, hasta: null } };
}

// ---------- entrada ----------
// pedido: { pasajeros, dias, fecha_inicio, fecha_fin, destinos:[{ciudad,noches}], categoria_hotel, servicios:[] }
// -> { variantes: [ { variante, titulo, lineas, avisos, precio_modo, paquete_web_id, paquete_web_cent } ] }
export async function armarItinerario({ pedido, catalogo, web, reglas, elegir = null }) {
  let destinos = (pedido.destinos || []).filter((d) => d && d.ciudad).map((d) => ({ ciudad: d.ciudad, noches: Math.max(0, Number(d.noches) || 0) }));
  const noches = destinos.reduce((n, d) => n + d.noches, 0);
  const dias = Number(pedido.dias) || noches + 1;
  const R = reglas.alturas ? reglas : indexarReglas(reglas);
  if (!destinos.length) return { variantes: [] };

  // Paquete o tour elegido a mano en el pedido: manda mientras ciudades y días sigan siendo los suyos (si se editaron, se arma como siempre).
  const pedidas = new Set(destinos.map((d) => normCiudad(d.ciudad)));
  const elegido = pedido.paquete_web_id ? web.find((p) => p.id === pedido.paquete_web_id && (p.tipo === 'paquete' || p.tipo === 'tour')) : null;
  const ciudadesElegido = elegido ? destinosDePaquete(elegido).map((d) => normCiudad(d.ciudad)) : [];
  const vale = elegido && elegido.dias === dias && new Set(ciudadesElegido).size === pedidas.size && ciudadesElegido.every((c) => pedidas.has(c));
  // Tours escritos como destino ("Valle Sagrado 1 noche"): pasan a excursiones de su ciudad. Quien llama guarda el pedido corregido.
  let avisosDest = [], corregido = null;
  if (!vale) {
    const u = ubicarDestinos({ destinos, excursiones: pedido.excursiones || [], candidatos: candidatosDe({ catalogo, web, incluirSinTarifa: true }), esCiudad: ciudadesConocidas({ catalogo, web, reglas: R }) });
    avisosDest = u.avisos;
    if (u.cambio) { destinos = u.destinos; corregido = { destinos: u.destinos, excursiones: u.excursiones }; pedido = { ...pedido, ...corregido }; }
  }
  const r = await armarVariantes({ pedido, destinos, noches, dias, catalogo, web, reglas: R, elegir, elegido: vale ? elegido : null });
  for (const v of r.variantes) v.avisos.unshift(...avisosDest);
  // Con una sola variante, el recorrido real (con la noche en Aguas Calientes) queda en el pedido.
  if (r.variantes.length === 1 && r.variantes[0].destinos) corregido = { destinos: r.variantes[0].destinos, excursiones: pedido.excursiones || [] };
  return { ...r, corregido };
}

async function armarVariantes({ pedido, destinos, noches, dias, catalogo, web, reglas: R, elegir, elegido }) {
  // Un paquete que solo coincide en ciudades y días no reemplaza los tours que el cliente pidió por nombre.
  const pq = elegido || ((pedido.excursiones || []).length ? null : paqueteExacto({ destinos, dias, web }));
  if (pq && !(pedido.servicios || []).length) return { variantes: [armarPaquete({ pedido: { ...pedido, dias }, p: pq, catalogo, reglas: R })] };

  if (noches + 1 > dias) {
    const rec = recortar(destinos, dias);
    const a = await armarMedida({ pedido: { ...pedido, dias }, destinos: rec.destinos, catalogo, web, reglas: R, elegir, titulo: `Entra en ${dias} días (recortado)`, variante: 'A', avisosExtra: [`Respeta los ${dias} días que pidió el cliente y recorta el recorrido.`, ...rec.avisos] });
    const b = await armarMedida({ pedido: { ...pedido, dias: noches + 1 }, destinos, catalogo, web, reglas: R, elegir, titulo: `Lo que pidió (${noches + 1} días)`, variante: 'B',
      avisosExtra: [`Arma todo lo que pidió el cliente, pero no entra en ${dias} días: ${destinos.map((d) => `${d.ciudad} ${d.noches} n`).join(', ')} son ${noches + 1} días (${noches + 1 - dias} más). Hay que ofrecerle más días o sacar algo.`] });
    return { variantes: [a, b] };
  }
  let extra = [];
  let dest = destinos;
  if (noches + 1 < dias) {
    dest = destinos.map((d, i) => (i === destinos.length - 1 ? { ...d, noches: d.noches + (dias - noches - 1) } : d));
    extra = [`El cliente pidió ${dias} días y los destinos suman ${noches + 1}: se sumaron ${dias - noches - 1} noche${dias - noches - 1 === 1 ? '' : 's'} en ${destinos[destinos.length - 1].ciudad}.`];
  }
  return { variantes: [await armarMedida({ pedido: { ...pedido, dias }, destinos: dest, catalogo, web, reglas: R, elegir, titulo: 'A medida', variante: null, avisosExtra: extra })] };
}
