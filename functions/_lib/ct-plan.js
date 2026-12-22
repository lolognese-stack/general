// Pre-pedido día por día -> líneas de la versión 1 de la cotización. Funciones puras: no tocan la base, se prueban solas
// (crm/probar-plan.mjs). Por qué existe: docs/adr/0001-pre-pedido-explicito.md.
//
// El Pre-pedido dice todo: cada día va de Desde a Hasta (la noche es en Hasta) con sus tours. Lo único que agrega el
// sistema es lo lógico: los traslados de cada cambio de ciudad (tabla ct_rutas) y los hoteles del Nivel elegido.
// No adivina nada más: no llena días libres, no suma el vuelo a Lima, no mueve tours entre ciudades.
//
// plan = { hoteles: bool, nivel: 'economico'|'confort'|'premium', paquete_web_id, dias: [
//   { dia, desde, hasta, medio, tours: [{ servicio_id } | { web_id } | { web_id, web_dia } | { texto, sin_confirmar } | { parte, de }] } ] }
//   - desde del día 1 puede ser "Llegada"; hasta del último, "Salida".
//   - un tour de varios días va en su primer día; los siguientes llevan { parte: 2, de: 2 } (solo para mostrarlo).
//   - { texto, pendiente: true } = lo que el cliente pidió y no se reconoció (ámbar): no se puede crear el pedido así.
import { armarBorrador, sumarDias, descontarNochesIncluidas, diasDe } from './cotizar.js';
import { nochesDePaquete } from './ct-noches.js';
import { normCiudad, armarPaquete, lineaDeCandidato, llenarHuecos, candidatosDe, buscarTour, cubreAeropuerto } from './ct-armado.js';
import { leerExcursion, esAguasCalientes } from './ct-lugares.js';

export const NIVELES = ['economico', 'confort', 'premium'];
export const NIVEL_TXT = { economico: 'Básico', confort: 'Intermedio', premium: 'Lujo' };
export const MEDIOS = { avion: 'Avión', bus: 'Bus', bus_turistico: 'Bus turístico', tren: 'Tren', auto: 'Auto/Van', propio: 'Por su cuenta', incluido: 'Lo lleva el tour' };
export const LLEGADA = 'Llegada', SALIDA = 'Salida';
export const esLlegada = (c) => normCiudad(c) === 'llegada';
export const esSalida = (c) => normCiudad(c) === 'salida';
// Mismo lugar, distinta escritura.
export const claveCiudad = (c) => (esAguasCalientes(c) ? 'aguas calientes' : normCiudad(c).replace(/^cuzco$/, 'cusco'));
const misma = (a, b) => !!a && !!b && claveCiudad(a) === claveCiudad(b);
const esLima = (c) => /^(lima|callao)$/.test(normCiudad(c));
const texto = (v, max) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s ? s.slice(0, max) : ''; };

// ---------- rutas ----------
// filas de ct_rutas -> buscar(a, b) = { fila, invertida, medio, servicio_id, punto(a), punto(b) } | null
export function indexarRutas(filas = []) {
  const activas = filas.filter((r) => r && (r.activo === undefined || r.activo));
  const buscar = (a, b) => {
    for (const r of activas) {
      if (misma(r.desde, a) && misma(r.hasta, b)) return vistaRuta(r, false);
      if (misma(r.desde, b) && misma(r.hasta, a)) return vistaRuta(r, true);
    }
    return null;
  };
  // Estación o aeropuerto de una ciudad para un medio (Puno vuela por Juliaca), mirando todas las rutas que la tocan.
  const puntoDe = (ciudad, medio) => {
    for (const r of activas) {
      if (r.medio !== medio) continue;
      if (misma(r.desde, ciudad) && r.punto_desde) return r.punto_desde;
      if (misma(r.hasta, ciudad) && r.punto_hasta) return r.punto_hasta;
    }
    return null;
  };
  return { buscar, puntoDe, filas: activas };
}
function vistaRuta(r, invertida) {
  return {
    id: r.id, medio: r.medio, servicio_id: r.servicio_id || null, nota: r.nota || null, invertida,
    puntoA: (invertida ? r.punto_hasta : r.punto_desde) || null, puntoB: (invertida ? r.punto_desde : r.punto_hasta) || null,
    trasladoA: (invertida ? r.traslado_hasta_id : r.traslado_desde_id) || null, trasladoB: (invertida ? r.traslado_desde_id : r.traslado_hasta_id) || null,
  };
}

// ---------- tours ----------
// Qué es cada tour del plan: { nombre, ciudad, dias, termina, pasos (texto de la ficha para ver por dónde pasa) } o null.
export function infoTour(t, { catalogo, web }) {
  if (!t || t.parte) return null;
  const ficha = (id) => web.find((p) => p.id === id) || null;
  const textoFicha = (p, dia) => (p ? (p.dias_detalle || []).filter((d) => !dia || d.dia === dia).map((d) => `${d.titulo || ''} ${d.pasos || ''} ${d.relato || ''}`).join(' ') : '');
  if (t.servicio_id) {
    const s = (catalogo.servicios || []).find((x) => x.id === Number(t.servicio_id));
    if (!s) return null;
    const p = s.web_id ? ficha(s.web_id) : null;
    return { nombre: s.nombre, ciudad: s.ciudad, dias: s.web_dia ? 1 : diasDe(s.duracion), termina: s.termina_en || s.ciudad, pasos: textoFicha(p, s.web_dia), servicio: s, ficha: p };
  }
  if (t.web_id) {
    const p = ficha(t.web_id);
    if (!p) return null;
    if (t.web_dia) {
      const d = (p.dias_detalle || []).find((x) => x.dia === Number(t.web_dia));
      return { nombre: `${p.nombre} · día ${t.web_dia}${d && d.titulo ? `: ${d.titulo}` : ''}`.slice(0, 200), ciudad: (d && d.ciudad) || p.ciudad_base, dias: 1, termina: null, pasos: textoFicha(p, Number(t.web_dia)), ficha: p };
    }
    return { nombre: p.nombre, ciudad: p.ciudad_base, dias: Math.max(1, Number(p.dias) || 1), termina: p.ciudad_base, pasos: textoFicha(p), ficha: p };
  }
  if (t.texto) return { nombre: t.texto, ciudad: null, dias: 1, termina: null, pasos: '' };
  return null;
}

// ¿El tour es el servicio de la ruta de ese día? (la Ruta del Sol elegida como tour, en cualquier sentido): es el viaje.
export function rutaDelTour(x, d, ctx) {
  if (!x || !x.servicio || !ctx.rutas || misma(d.desde, d.hasta)) return null;
  const rutas = ctx.rutas.buscar ? ctx.rutas : indexarRutas(ctx.rutas);
  const r = rutas.buscar(d.desde, d.hasta);
  return r && r.servicio_id === x.servicio.id ? r : null;
}

// Por día: { continua (un tour de varios días sigue mañana: el traslado lo hace el tour), fin (dónde deja el último tour), pasos,
// incluye: [{ texto, ciudades }] de los tours que cubren ese día (si nombra el aeropuerto, el traslado ya va en el tour) }.
const listaDe = (v) => (Array.isArray(v) ? v : (() => { try { const x = JSON.parse(v || '[]'); return Array.isArray(x) ? x : [String(v)]; } catch { return [String(v || '')]; } })());
export function coberturaDe(dias, ctx) {
  const out = dias.map(() => ({ continua: false, fin: null, pasos: '', incluye: [] }));
  dias.forEach((d, i) => {
    for (const t of d.tours || []) {
      const x = infoTour(t, ctx);
      if (!x) continue;
      out[i].pasos += ` ${x.nombre} ${x.pasos}`;
      const ult = Math.min(dias.length - 1, i + x.dias - 1);
      for (let k = i; k < ult; k++) out[k].continua = true;
      if (rutaDelTour(x, d, ctx)) out[ult].fin = d.hasta;
      else if (x.termina) out[ult].fin = x.termina;
      for (let k = i + 1; k <= ult; k++) out[k].pasos += ` ${x.pasos}`;
      const s = x.servicio, f = x.ficha;
      const texto = [s && s.incluye, ...(f ? listaDe(f.incluye) : [])].filter(Boolean).join(' · ');
      const ciudades = [s && s.ciudad, s && s.termina_en, f && f.ciudad_base, ...(f ? listaDe(f.ciudades) : [])].filter(Boolean);
      if (texto) for (let k = i; k <= ult; k++) out[k].incluye.push({ texto, ciudades });
    }
  });
  return out;
}
const pasaPor = (pasos, punto) => !!punto && ` ${normCiudad(pasos)} `.includes(` ${normCiudad(punto)} `);

// ¿Hace falta un traslado ese día y desde dónde? -> { desde, hasta, llegada, salida } o null.
export function trasladoDelDia(d, cob) {
  if (esLlegada(d.desde)) return { desde: null, hasta: d.hasta, llegada: true };
  if (cob.continua) return null;
  const inicio = cob.fin || d.desde;
  if (esSalida(d.hasta)) return { desde: inicio, hasta: null, salida: true };
  if (misma(inicio, d.hasta)) return null;
  return { desde: inicio, hasta: d.hasta };
}

// ---------- validación ----------
// Devuelve { errores, plan } con el plan limpio (días numerados de 1 en adelante).
export function leerPlan(b) {
  const errores = [];
  const crudo = Array.isArray(b && b.dias) ? b.dias.slice(0, 90) : [];
  if (!crudo.length) errores.push('el Pre-pedido no tiene días');
  const dias = crudo.map((d, i) => {
    const tours = (Array.isArray(d && d.tours) ? d.tours : []).slice(0, 12).map((t) => {
      if (t && t.parte) return { parte: Number(t.parte) || 2, de: Number(t.de) || Number(t.parte) || 2 };
      const o = {};
      if (t && Number.isInteger(Number(t.servicio_id)) && Number(t.servicio_id) > 0) o.servicio_id = Number(t.servicio_id);
      else if (t && texto(t.web_id, 80)) { o.web_id = texto(t.web_id, 80); if (Number.isInteger(Number(t.web_dia)) && Number(t.web_dia) > 0) o.web_dia = Number(t.web_dia); }
      const tx = texto(t && t.texto, 160);
      if (tx) o.texto = tx;
      if (t && t.pendiente && !o.servicio_id && !o.web_id) o.pendiente = true;
      if (!o.servicio_id && !o.web_id && o.texto && !o.pendiente) o.sin_confirmar = true;
      return o;
    }).filter((o) => o.parte || o.servicio_id || o.web_id || o.texto);
    const medio = MEDIOS[d && d.medio] ? d.medio : null;
    const out = { dia: i + 1, desde: texto(d && d.desde, 60), hasta: texto(d && d.hasta, 60), medio, tours };
    // Vuelo del día (aerolínea, número, hora): pasa a la línea del vuelo o al traslado del aeropuerto. Opcional.
    const v = d && d.vuelo;
    if (medio === 'avion' && v && (texto(v.aerolinea, 40) || texto(v.numero, 12) || HORA.test(String(v.hora || '')))) {
      out.vuelo = { aerolinea: texto(v.aerolinea, 40), numero: texto(v.numero, 12), hora: HORA.test(String(v.hora || '')) ? String(v.hora) : '' };
    }
    return out;
  });
  dias.forEach((d, i) => {
    const n = d.dia;
    if (!d.desde || !d.hasta) errores.push(`día ${n}: falta ${!d.desde ? 'desde dónde sale' : 'dónde duerme'}`);
    if (i > 0 && d.desde && dias[i - 1].hasta && !misma(d.desde, dias[i - 1].hasta)) errores.push(`día ${n}: sale de ${d.desde} pero el día ${n - 1} termina en ${dias[i - 1].hasta}`);
    if (esLlegada(d.desde) && i > 0) errores.push(`día ${n}: "Llegada" va solo en el día 1`);
    if (esSalida(d.hasta) && i < dias.length - 1) errores.push(`día ${n}: "Salida" va solo en el último día`);
    if (esLlegada(d.hasta) || esSalida(d.desde)) errores.push(`día ${n}: Llegada y Salida van solo al principio y al final`);
    for (const t of d.tours) if (t.pendiente) errores.push(`día ${n}: elegí un tour para "${t.texto}" o dejalo A confirmar`);
  });
  const nivel = NIVELES.includes(b && b.nivel) ? b.nivel : 'confort';
  const plan = { hoteles: b && b.hoteles !== undefined ? !!b.hoteles : true, nivel, paquete_web_id: texto(b && b.paquete_web_id, 80) || null, dias };
  const mano = leerTrasladosMano(b && b.traslados_mano);
  if (mano.length) plan.traslados_mano = mano;
  return { errores, plan };
}

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

// Traslados que la persona cambió a mano en el Itinerario ("Cambiar traslado", mantener apretado).
// Cada uno: { dia, original: descripción que puso el armado, sacar, servicio_id, descripcion }. "Rearmar" los respeta.
export function leerTrasladosMano(xs, nDias = 120) {
  if (!Array.isArray(xs)) return [];
  return xs.slice(0, 40).map((o) => {
    const dia = Number(o && o.dia), original = texto(o && o.original, 200);
    if (!Number.isInteger(dia) || dia < 1 || dia > nDias || !original) return null;
    if (o.sacar) return { dia, original, sacar: true };
    const sid = Number(o.servicio_id);
    const descripcion = texto(o.descripcion, 200);
    if (!descripcion && !(Number.isInteger(sid) && sid > 0)) return null;
    return { dia, original, sacar: false, servicio_id: Number.isInteger(sid) && sid > 0 ? sid : null, descripcion: descripcion || null };
  }).filter(Boolean);
}

// Aplica los traslados cambiados a mano sobre las líneas de transporte que armó el sistema.
// Devuelve { lineas, avisos }: si el día o el traslado original ya no están, avisa que ese cambio se perdió.
export function aplicarTrasladosMano(lineas, mano, { catalogo, nDias }) {
  const avisos = [];
  let out = lineas.slice();
  for (const o of mano || []) {
    if (o.dia > nDias) { avisos.push(`El traslado que cambiaste a mano en el día ${o.dia} (${o.original}) se perdió: el viaje ahora tiene ${nDias} días.`); continue; }
    const i = out.findIndex((l) => l.dia === o.dia && normCiudad(l.descripcion) === normCiudad(o.original));
    if (i === -1) { avisos.push(`El traslado que cambiaste a mano en el día ${o.dia} (${o.original}) se perdió: el armado ya no lo pone ese día.`); continue; }
    if (o.sacar) { out.splice(i, 1); continue; }
    const base = out[i];
    const s = o.servicio_id ? (catalogo.servicios || []).find((x) => x.id === o.servicio_id && x.activo) : null;
    const desc = o.descripcion || (s && s.nombre) || base.descripcion;
    out[i] = s
      ? { dia: base.dia, fecha: base.fecha, pasajeros: base.pasajeros, cantidad: 1, modalidad: base.modalidad, orden: base.orden, tipo: s.tipo, servicio_id: s.id, descripcion: desc, origen_precio: 'tarifario', nota: 'Traslado cambiado a mano.' }
      : { ...base, descripcion: desc, nota: 'Traslado cambiado a mano.' };
  }
  return { lineas: out, avisos };
}

// Lo que falta del plan que depende del catálogo: tours que no existen, días de un tour largo que no entran, medio sin elegir.
export function revisarPlan(plan, ctx) {
  const errores = [];
  const cob = coberturaDe(plan.dias, ctx);
  plan.dias.forEach((d, i) => {
    for (const t of d.tours) {
      if (t.parte || t.pendiente || (!t.servicio_id && !t.web_id)) continue;
      const x = infoTour(t, ctx);
      if (!x) { errores.push(`día ${d.dia}: el tour elegido ya no está en el tarifario ni en la web`); continue; }
      if (i + x.dias > plan.dias.length) errores.push(`día ${d.dia}: ${x.nombre} dura ${x.dias} días y el viaje termina antes`);
    }
    const tr = trasladoDelDia(d, cob[i]);
    if (tr && !d.medio) errores.push(`día ${d.dia}: elegí cómo va de ${tr.desde || 'la llegada'} a ${tr.hasta || 'la salida'}`);
  });
  return errores;
}

// ---------- lo que se deriva del plan ----------
// Noches por ciudad, en orden: la noche de cada día es en su Hasta (el último día no tiene noche).
export function destinosDePlan(plan) {
  const out = [];
  plan.dias.forEach((d, i) => {
    const ultimo = i === plan.dias.length - 1;
    if (ultimo) {
      // El último día termina en una ciudad nueva (no Lima de conexión ni Salida): queda en el recorrido, sin noche.
      const u = out[out.length - 1];
      if (!esSalida(d.hasta) && !esLima(d.hasta) && !(u && misma(u.ciudad, d.hasta))) out.push({ ciudad: d.hasta, noches: 0 });
      return;
    }
    const u = out[out.length - 1];
    if (u && misma(u.ciudad, d.hasta)) u.noches += 1; else out.push({ ciudad: d.hasta, noches: 1 });
  });
  if (!out.length && plan.dias.length) out.push({ ciudad: esLlegada(plan.dias[0].desde) ? plan.dias[0].hasta : plan.dias[0].desde, noches: 0 });
  return out;
}
// Los tours como "Nombre (día N)", para lo que todavía lee `excursiones` (análisis, listas).
export function excursionesDePlan(plan, ctx) {
  const out = [];
  for (const d of plan.dias) for (const t of d.tours) { const x = infoTour(t, ctx); if (x) out.push(`${x.nombre} (día ${d.dia})`.slice(0, 80)); }
  return out.slice(0, 20);
}

// ---------- paquete de la web ----------
// El Pre-pedido que sale de un paquete: sus días con la ciudad de cada uno y el día de la ficha como tour.
export function planDePaquete(p, { rutas = null } = {}) {
  const det = [...(p.dias_detalle || [])].sort((a, b) => a.dia - b.dia);
  const n = Math.max(1, Number(p.dias) || 0, det.length);
  const ciudad = [];
  for (let k = 1; k <= n; k++) ciudad[k] = (det.find((d) => d.dia === k) || {}).ciudad || ciudad[k - 1] || p.ciudad_base;
  const dias = [];
  for (let k = 1; k <= n; k++) {
    const desde = k === 1 ? LLEGADA : ciudad[k - 1];
    const hasta = k < n ? ciudad[k] : (misma(ciudad[n], ciudad[n - 1] || ciudad[n]) ? SALIDA : ciudad[n]);
    const medio = k === 1 || (k === n && esSalida(hasta)) ? 'avion' : misma(desde, hasta) ? null : 'incluido';
    dias.push({ dia: k, desde, hasta, medio, tours: [{ web_id: p.id, web_dia: k }] });
  }
  return { hoteles: true, nivel: 'confort', paquete_web_id: p.id, dias };
}
// ¿El plan sigue siendo el paquete tal cual? (mismos días, ciudades y tours; el medio no cuenta)
export function planEsPaquete(plan, p) {
  if (!p || plan.paquete_web_id !== p.id) return false;
  const base = planDePaquete(p).dias;
  if (base.length !== plan.dias.length) return false;
  return base.every((b, i) => {
    const d = plan.dias[i];
    const t = d.tours.filter((x) => !x.parte);
    return misma(b.desde, d.desde) && misma(b.hasta, d.hasta) && t.length === 1 && t[0].web_id === p.id && Number(t[0].web_dia) === b.dia;
  });
}

// ---------- "+ Paquete desde este día" ----------
// Un paquete del tarifario (tipo 'paquete', 2 días o más) visto como días: dónde duerme cada noche y dónde termina.
// Las noches salen de sus hoteles (ct_servicio_hoteles, en orden); si no tiene, de la ficha de la web (la ciudad del día
// siguiente); si tampoco, de la ciudad donde termina. -> { servicio_id, nombre, dias, inicio, hastas: [una por día] }
export function paqueteDeServicio(s, { catalogo, web = [] }) {
  if (!s) return null;
  const n = Math.max(1, diasDe(s.duracion));
  const termina = s.termina_en || s.ciudad;
  const ficha = s.web_id ? web.find((p) => p.id === s.web_id) : null;
  // Qué noche va en cada hotel lo dice la ficha (la de Aguas Calientes de Cusco Completo es la 2, no la última).
  const noches = nochesDePaquete(s, { catalogo, ficha, dias: n }).noches.map((x) => (x.hotel ? x.hotel.ciudad : null));
  const ciudadFicha = (dia) => { const d = ficha && (ficha.dias_detalle || []).find((x) => Number(x.dia) === dia); return (d && d.ciudad) || null; };
  const hastas = [];
  for (let k = 1; k <= n; k++) {
    if (k === n) { hastas.push(termina); break; }
    hastas.push(noches[k - 1] || ciudadFicha(k + 1) || termina);
  }
  return { servicio_id: s.id, nombre: s.nombre, dias: n, inicio: s.ciudad, termina, hastas, noches_incluidas: Number(s.noches_incluidas) || 0 };
}

// Los paquetes que se pueden poner desde un día: del tarifario, activos y de 2 días o más.
export function paquetesDelTarifario(ctx) {
  return (ctx.catalogo.servicios || []).filter((s) => s.activo && s.tipo === 'paquete' && diasDe(s.duracion) >= 2)
    .map((s) => ({ ...paqueteDeServicio(s, ctx), con_precio: (s.tarifas || []).some((t) => !t.es_ilustrativa) }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

// Pone el paquete desde el día `dia` (1 en adelante): ese día y los siguientes pasan a ser los del paquete, con sus
// ciudades, y el paquete va como un solo tour (el primer día) con sus partes. El último día del viaje siempre sigue
// siendo el último: si el paquete llega hasta él, el viaje se alarga y ese día queda después del paquete.
// No pregunta nada: devuelve qué días tenían tours (`ocupados`) para que la pantalla pregunte antes de usarlo.
// -> { error } | { plan, ocupados: [n.º de día], de, a, avisos }
export function ponerPaqueteEnPlan(plan, dia, paq) {
  const dias = plan.dias.map((d) => ({ ...d, tours: (d.tours || []).map((t) => ({ ...t })) }));
  const N = dias.length, i = Number(dia) - 1, n = Math.max(1, Number(paq && paq.dias) || 1);
  if (!paq || !Number.isInteger(i) || i < 0 || i >= N) return { error: 'Día no válido' };
  if (dias[i].tours.some((t) => t.parte)) return { error: `El día ${i + 1} es parte de un tour de varios días: quitá ese tour primero.` };
  const ultimo = N - 1, fin = i + n - 1;
  const alarga = fin >= ultimo;
  // Días que el paquete pisa: desde i hasta su último día, sin contar el último del viaje (ese se corre).
  const hastaPisa = alarga ? ultimo - 1 : fin;
  const pisados = []; for (let k = i; k <= hastaPisa; k++) pisados.push(k);
  const ocupados = pisados.filter((k) => dias[k].tours.length).map((k) => k + 1);
  const tour = paq.servicio_id ? { servicio_id: paq.servicio_id } : { web_id: paq.web_id };
  const nuevos = [];
  for (let k = 0; k < n; k++) nuevos.push({ desde: '', hasta: paq.hastas[k] || paq.termina || paq.inicio, medio: null, tours: k === 0 ? [tour] : [{ parte: k + 1, de: n }], _paq: true });
  // Los días que quedan después: los que siguen al paquete (o el último del viaje). Sin partes de tours que se pisaron.
  const despuesIdx = alarga ? [ultimo] : dias.map((_, k) => k).filter((k) => k > fin);
  const despues = despuesIdx.map((k) => ({ ...dias[k], _de: k, tours: dias[k].tours.filter((t) => !(t.parte && pisados.includes(k - (t.parte - 1)))) }));
  const out = [...dias.slice(0, i), ...nuevos, ...despues];
  const avisos = [];
  out.forEach((d, k) => {
    if (k === 0) { if (d._paq) d.desde = dias[0].desde || LLEGADA; }
    else {
      const desde = out[k - 1].hasta;
      if (!d._paq && !misma(d.desde, desde)) d.medio = null;
      d.desde = desde;
    }
    if (d._paq) d.medio = esLlegada(d.desde) ? (dias[i].medio || 'avion') : misma(d.desde, d.hasta) ? null : 'incluido';
  });
  const primero = out[i];
  if (!esLlegada(primero.desde) && primero.desde && !misma(primero.desde, paq.inicio)) avisos.push(`${paq.nombre} sale de ${paq.inicio} y el día ${i + 1} arranca en ${primero.desde}: revisá cómo llega.`);
  // Traslados cambiados a mano: los de días pisados se van; los de días que se corrieron, se corren con su día.
  let mano = plan.traslados_mano;
  if (Array.isArray(mano)) {
    const corrido = new Map(); out.forEach((d, k) => { if (d._de !== undefined) corrido.set(d._de + 1, k + 1); });
    mano = mano.filter((o) => !pisados.includes(o.dia - 1)).map((o) => (o.dia - 1 < i ? o : corrido.has(o.dia) ? { ...o, dia: corrido.get(o.dia) } : null)).filter(Boolean);
  }
  const limpio = out.map((d, k) => { const { _paq, _de, ...x } = d; return { ...x, dia: k + 1 }; });
  return { plan: { ...plan, dias: limpio, ...(mano ? { traslados_mano: mano } : {}) }, ocupados, de: N, a: limpio.length, avisos };
}

// ---------- armado ----------
const fechaDe = (pedido, dia) => (pedido.fecha_inicio ? sumarDias(pedido.fecha_inicio, dia - 1) : null);

function lineaDeTour(t, x, { dia, fecha, pax, ctx }) {
  const base = { dia, fecha, pasajeros: pax, cantidad: 1 };
  const aConfirmar = (nota) => ({ ...base, tipo: 'manual', origen_precio: 'pedido', sin_confirmar: 1, precio_es_venta: 0, neto_cent: 0, venta_cent: 0, nota });
  if (t.servicio_id) {
    const s = x.servicio;
    const conTarifa = (s.tarifas || []).some((y) => !y.es_ilustrativa);
    if (s.activo && conTarifa) return { ...base, tipo: s.tipo, servicio_id: s.id, descripcion: s.nombre, origen_precio: 'tarifario', web_producto_id: s.web_id || null };
    return { ...aConfirmar('Sin tarifa en el tarifario: A confirmar. Poné el precio (Editar) o cargalo en el tarifario.'), descripcion: s.nombre, servicio_id: s.id, web_producto_id: s.web_id || null, web_dia: s.web_dia || null };
  }
  if (t.web_id && t.web_dia) return { ...aConfirmar('Un día de la ficha de la web, sin precio propio: A confirmar.'), descripcion: x.nombre, web_producto_id: t.web_id, web_dia: Number(t.web_dia) };
  if (t.web_id) {
    const cand = candidatosDe({ catalogo: { servicios: [] }, web: [x.ficha] })[0] || { origen: 'web', producto: x.ficha, servicio: null };
    return lineaDeCandidato(cand, { dia, fecha, pax, orden: 0 });
  }
  return { ...aConfirmar('Lo pidió el cliente y no está en el tarifario ni en la web: A confirmar.'), descripcion: t.texto };
}

// Líneas de transporte de un día. tr = trasladoDelDia; medio = el del plan.
function lineasTransporte(tr, d, { rutas, catalogo, pax, fecha, ultimo, pasos, incluye = [] }) {
  const out = [];
  const medio = d.medio;
  if (!medio || medio === 'propio' || medio === 'incluido') return out;
  const servs = (catalogo.servicios || []).filter((s) => s.activo && ['traslado', 'tren'].includes(s.tipo));
  const porNombre = (n) => servs.find((s) => normCiudad(s.nombre) === normCiudad(n));
  const porId = (id) => (id ? (catalogo.servicios || []).find((s) => s.id === Number(id)) : null);
  const base = { dia: d.dia, fecha, pasajeros: pax, cantidad: 1, modalidad: 'PRI' };
  const deServicio = (s, desc) => ({ ...base, tipo: s.tipo, servicio_id: s.id, descripcion: desc || s.nombre, origen_precio: 'tarifario' });
  const aConfirmar = (desc, nota = 'Sin precio en el tarifario: A confirmar. Ponelo con Editar.') => ({ ...base, tipo: 'manual', descripcion: desc.slice(0, 200), origen_precio: 'pedido', sin_confirmar: 1, precio_es_venta: 0, neto_cent: 0, venta_cent: 0, nota });
  const r = tr.desde && tr.hasta ? rutas.buscar(tr.desde, tr.hasta) : null;
  const vale = r && r.medio === medio;
  const puntoA = tr.desde ? (vale ? r.puntoA : rutas.puntoDe(tr.desde, medio)) : null;
  const puntoB = tr.hasta ? (vale ? r.puntoB : rutas.puntoDe(tr.hasta, medio)) : null;
  // Traslado entre el hotel y la estación/aeropuerto/terminal de una punta. lado: 'sale' | 'llega'.
  const traslado = (ciudad, punto, lado, fijo) => {
    // Auto y bus turístico (Ruta del Sol) van de hotel a hotel; en Aguas Calientes la estación está en el pueblo.
    if (medio === 'auto' || medio === 'bus_turistico' || esAguasCalientes(ciudad)) return;
    const f = porId(fijo);
    if (f) { out.push(deServicio(f)); return; }
    if (medio === 'tren') {
      if (!punto || misma(punto, ciudad)) return;
      if (lado === 'sale' && pasaPor(pasos, punto)) return;   // el tour del día pasa por la estación: sube ahí
      const n = lado === 'sale' ? `Traslado ${ciudad} → ${punto}` : `Traslado ${punto} → ${ciudad}`;
      const s = porNombre(n); out.push(s ? deServicio(s) : aConfirmar(n)); return;
    }
    // El paquete o tour del día ya trae el traslado del aeropuerto de esa ciudad: no se duplica.
    if (medio === 'avion' && (cubreAeropuerto(incluye, ciudad) || (punto && cubreAeropuerto(incluye, punto)))) return;
    const lugar = medio === 'avion' ? `aeropuerto de ${punto || ciudad}` : `terminal de ${punto || ciudad}`;
    const nombres = lado === 'sale' ? [`Traslado ${lugar}`, `Traslado hotel → ${lugar}`] : [`Recojo ${lugar}`, `Traslado ${lugar} → hotel`];
    const s = nombres.map(porNombre).find(Boolean);
    out.push(s ? deServicio(s) : aConfirmar(lado === 'sale' ? `Traslado hotel → ${lugar}` : `Traslado ${lugar} → hotel`));
  };
  // Vuelo del día: en la llegada la hora es la de aterrizaje (va al recojo); si no, la de salida.
  const v = medio === 'avion' ? d.vuelo : null;
  const vueloTxt = v ? [v.aerolinea, v.numero].filter(Boolean).join(' ') : '';
  const conVuelo = (l, lado) => {
    if (!l || !v) return;
    if (l.tipo === 'traslado' || /^(traslado|recojo)/i.test(l.descripcion || '')) {
      if (v.hora) l.horario = lado === 'llega' ? v.hora : null;
      if (v.numero) l.numero_vuelo = String(v.numero).toUpperCase().replace(/\s+/g, '');
      l.nota = [vueloTxt ? `Vuelo ${vueloTxt}` : 'Vuelo', v.hora ? `${lado === 'llega' ? 'llega' : 'sale'} ${v.hora}` : ''].filter(Boolean).join(' ') + '.';
    }
  };
  if (tr.llegada) { traslado(tr.hasta, puntoB, 'llega'); conVuelo(out[out.length - 1], 'llega'); return out; }
  if (tr.salida) { traslado(tr.desde, puntoA, 'sale'); conVuelo(out[out.length - 1], 'sale'); return out; }
  traslado(tr.desde, puntoA, 'sale', vale && r.trasladoA);
  const lugar = (c, p) => (medio === 'tren' ? p || c : p ? `${c} (${p})` : c);
  const desc = `${{ avion: 'Vuelo', bus: 'Bus', bus_turistico: 'Bus turístico', tren: 'Tren', auto: 'Auto privado' }[medio]} ${lugar(tr.desde, puntoA)} → ${lugar(tr.hasta, puntoB)}${vale && r.nota ? ` (${r.nota})` : ''}`;
  const s = vale && r.servicio_id ? porId(r.servicio_id) : null;
  const conTarifa = s && s.activo && (s.tarifas || []).some((y) => !y.es_ilustrativa);
  const tramo = conTarifa ? deServicio(s, desc) : aConfirmar(desc, vale ? 'Sin precio en el tarifario: A confirmar. Ponelo con Editar.' : 'Esta ruta no está en la tabla de Rutas con ese medio: A confirmar.');
  if (v) { if (v.aerolinea) tramo.aerolinea = v.aerolinea; if (v.numero) tramo.numero_vuelo = String(v.numero).toUpperCase().replace(/\s+/g, ''); if (v.hora) { tramo.hora_salida = v.hora; tramo.horario = `Sale ${v.hora}`; } }
  out.push(tramo);
  if (!ultimo) traslado(tr.hasta, puntoB, 'llega', vale && r.trasladoB);   // el último día no duerme: no va al hotel
  // El recojo al aterrizar lleva el número del vuelo (la hora guardada es la de salida: esa no se copia).
  const recojo = !ultimo && out[out.length - 1];
  if (v && v.numero && recojo && recojo !== tramo && /aeropuerto/i.test(recojo.descripcion || '')) recojo.numero_vuelo = String(v.numero).toUpperCase().replace(/\s+/g, '');
  return out;
}

// pedido = { pasajeros, fecha_inicio, ... }, plan ya leído. -> { lineas, avisos, precio_modo, paquete_web_cent, destinos }
export function armarDesdePlan({ pedido, plan, catalogo, web, rutas: filasRutas = [], reglas = null }) {
  const ctx = { catalogo, web };
  const rutas = filasRutas.buscar ? filasRutas : indexarRutas(filasRutas);
  const pax = Math.max(1, Number(pedido.pasajeros) || 1);
  const destinos = destinosDePlan(plan);
  const categoria = plan.hoteles ? plan.nivel : 'sin_hotel';
  const avisos = [];

  // Paquete de la web sin tocar: se cotiza con su precio.
  const p = plan.paquete_web_id ? web.find((x) => x.id === plan.paquete_web_id) : null;
  if (p && planEsPaquete(plan, p)) {
    // Los vuelos del Pre-pedido (días en avión): sus traslados al aeropuerto, salvo los que ya trae el paquete.
    const vuelos = plan.dias.filter((d) => d.medio === 'avion').map((d) => ({ dia: d.dia, desde: esLlegada(d.desde) ? null : d.desde, hasta: esSalida(d.hasta) || d.dia === plan.dias.length ? null : d.hasta }));
    const r = armarPaquete({ pedido: { ...pedido, categoria_hotel: categoria, traslados: [], dias: plan.dias.length }, p, catalogo, reglas: reglas || { alturas: new Map(), conexiones: new Map(), aclimatacion: {}, hayPrueba: false }, sinVuelta: true, vuelos });
    const m = aplicarTrasladosMano(r.lineas, plan.traslados_mano, { catalogo, nDias: plan.dias.length });
    return { lineas: m.lineas, avisos: [...r.avisos.filter((a) => !/^(No hay altura|No hay regla de traslado)/.test(a)), ...m.avisos], precio_modo: r.precio_modo, paquete_web_cent: r.paquete_web_cent, paquete_web_id: p.id, destinos };
  }
  if (p) avisos.push(`Se cambió el paquete "${p.nombre}": se cotiza por componentes. Los días del paquete sin precio propio quedan A confirmar.`);

  const ctxR = { ...ctx, rutas };
  const cob = coberturaDe(plan.dias, ctxR);
  const tours = [], transporte = [];
  plan.dias.forEach((d, i) => {
    const fecha = fechaDe(pedido, d.dia);
    let o = 0;
    const antes = [], despues = [];
    for (const t of d.tours) {
      if (t.parte) continue;
      const x = infoTour(t, ctx);
      if (!x) { avisos.push(`Día ${d.dia}: un tour del Pre-pedido ya no está en el catálogo.`); continue; }
      const l = lineaDeTour(t, x, { dia: d.dia, fecha, pax, ctx });
      const rt = rutaDelTour(x, d, ctxR);
      if (rt) {   // es el viaje: con el sentido del día y sin noches de hotel propias
        l.descripcion = `${{ avion: 'Vuelo', bus: 'Bus', bus_turistico: 'Bus turístico', tren: 'Tren', auto: 'Auto privado' }[rt.medio] || 'Traslado'} ${d.desde} → ${d.hasta}${rt.nota ? ` (${rt.nota})` : ''}`;
        l.es_viaje = true;
      }
      // Un tour de la ciudad a la que se llega va después del viaje; el resto, antes.
      (x.ciudad && misma(x.ciudad, d.hasta) && !misma(x.ciudad, d.desde) && !esLlegada(d.desde) ? despues : antes).push(l);
    }
    const tr = trasladoDelDia(d, cob[i]);
    const mov = tr ? lineasTransporte(tr, d, { rutas, catalogo, pax, fecha, ultimo: i === plan.dias.length - 1, pasos: cob[i].pasos, incluye: cob[i].incluye }) : [];
    const enOrden = esLlegada(d.desde) ? [...mov, ...antes, ...despues] : [...antes, ...mov, ...despues];
    for (const l of enOrden) { l.orden = d.dia * 100 + o++; (mov.includes(l) ? transporte : tours).push(l); }
  });

  // Hoteles del Nivel en cada noche; las que ya trae un tour (2D/1N) se sacan.
  const { lineas: hoteles, avisos: avH } = armarBorrador({ ...pedido, destinos, categoria_hotel: categoria, servicios: [] }, catalogo);
  hoteles.forEach((h) => { h.orden = h.dia * 100 + 90 + (h.orden % 10); h.origen_precio = 'tarifario'; });
  // Un día 2 de una ficha "2D/1N" no trae otra noche: solo cuentan el tour entero o su primer día.
  const conNoches = [...hoteles, ...tours.filter((l) => !(l.web_dia > 1) && !l.es_viaje)];
  const avN = descontarNochesIncluidas(conNoches, catalogo, []);
  tours.forEach((l) => { delete l.es_viaje; });
  const mano = aplicarTrasladosMano(transporte, plan.traslados_mano, { catalogo, nDias: plan.dias.length });
  const lineas = [...conNoches.filter((l) => l.tipo === 'hotel'), ...tours, ...mano.lineas].sort((a, b) => (a.dia - b.dia) || (a.orden - b.orden));
  lineas.forEach((l, k) => { l.orden = k; });
  return {
    lineas, precio_modo: 'componentes', paquete_web_cent: null, paquete_web_id: p ? p.id : null, destinos,
    avisos: [...avisos, ...mano.avisos, ...avN, ...avH.filter((a) => !/fechas dan/.test(a))],
  };
}

// ---------- precarga desde el chat ----------
// datos = { destinos: [{ciudad, noches}], excursiones: ['City Tour Cusco (día 1)', …], dias, paquete_web_id, categoria_hotel }
// -> plan con los tours reconocidos elegidos y lo dudoso en ámbar ({ texto, pendiente: true }).
export function precargarPlan(datos, { catalogo, web, rutas: filasRutas = [] }) {
  const rutas = filasRutas.buscar ? filasRutas : indexarRutas(filasRutas);
  const ctx = { catalogo, web };
  const cat = datos.categoria_hotel;
  const hoteles = cat !== 'sin_hotel', nivel = NIVELES.includes(cat) ? cat : 'confort';
  const p = datos.paquete_web_id ? web.find((x) => x.id === datos.paquete_web_id) : null;
  if (p && !(datos.excursiones || []).length) {
    const plan = planDePaquete(p);
    return { ...plan, hoteles, nivel };
  }
  const destinos = (datos.destinos || []).filter((d) => d && d.ciudad && !esLlegada(d.ciudad) && !esSalida(d.ciudad))
    .map((d) => ({ ciudad: String(d.ciudad).replace(/^otro:\s*/i, '').trim(), noches: Math.max(0, Number(d.noches) || 0) }));
  if (!destinos.length) return { hoteles, nivel, paquete_web_id: null, dias: [{ dia: 1, desde: LLEGADA, hasta: '', medio: 'avion', tours: [] }] };
  const noches = [];
  for (const d of destinos) for (let k = 0; k < d.noches; k++) noches.push(d.ciudad);
  const total = Math.max(noches.length + 1, Number(datos.dias) || 0, 1);
  const ultima = destinos[destinos.length - 1].ciudad;
  while (noches.length < total - 1) noches.push(ultima);
  const dias = [];
  for (let k = 1; k <= total; k++) {
    const desde = k === 1 ? LLEGADA : noches[k - 2];
    const hasta = k < total ? noches[k - 1] : esLima(desde) ? SALIDA : 'Lima';
    dias.push({ dia: k, desde, hasta, medio: null, tours: [] });
  }
  if (total === 1) dias[0].hasta = destinos[0].ciudad;

  // Excursiones: cada una en su día; sin día, en el primer día libre de su ciudad.
  const cands = candidatosDe({ catalogo, web, incluirSinTarifa: true });
  const ocupado = (i) => dias[i].tours.length > 0;
  const comoTour = (c) => (c.servicio ? { servicio_id: c.servicio.id } : { web_id: c.producto.id });
  const sinDia = [];
  for (const e of datos.excursiones || []) {
    const { texto: txt, dia } = leerExcursion(e);
    if (!txt) continue;
    if (!dia || dia > dias.length) { sinDia.push(txt); continue; }
    poner(dia - 1, txt);
  }
  for (const txt of sinDia) {
    const hit = buscarTour(txt, cands, { soloNombre: true })[0];
    let i = hit ? dias.findIndex((d, k) => !ocupado(k) && misma(d.desde, hit.ciudad) && misma(d.hasta, hit.ciudad)) : -1;
    if (i < 0) i = hit ? dias.findIndex((d, k) => !ocupado(k) && (misma(d.hasta, hit.ciudad) || misma(d.desde, hit.ciudad))) : -1;
    if (i < 0) i = dias.findIndex((d, k) => !ocupado(k) && k > 0 && misma(d.desde, d.hasta));
    poner(i < 0 ? 0 : i, txt);
  }
  function poner(i, txt) {
    const d = dias[i];
    const ciudades = [esLlegada(d.desde) ? d.hasta : d.desde];
    const hit = buscarTour(txt, cands, { ciudades, soloNombre: true })[0];
    if (!hit || dias.slice(i + 1, i + hit.dias).some((x) => x.tours.some((t) => !t.parte))) { d.tours.push({ texto: txt, pendiente: true }); return; }
    d.tours.push(comoTour(hit));
    for (let k = 1; k < hit.dias && i + k < dias.length; k++) dias[i + k].tours.push({ parte: k + 1, de: hit.dias });
  }

  const plan = { hoteles, nivel, paquete_web_id: p ? p.id : null, dias };
  completarMedios(plan, { ...ctx, rutas });
  return plan;
}

// Pone el medio de cada día que lo necesita y no lo tiene: el de la tabla de Rutas, "avión" en la llegada y la salida.
export function completarMedios(plan, { catalogo, web, rutas: filasRutas }) {
  const rutas = filasRutas.buscar ? filasRutas : indexarRutas(filasRutas);
  const cob = coberturaDe(plan.dias, { catalogo, web, rutas });
  plan.dias.forEach((d, i) => {
    const tr = trasladoDelDia(d, cob[i]);
    if (!tr) { if (!misma(d.desde, d.hasta) && !d.medio) d.medio = 'incluido'; return; }
    if (d.medio) return;
    if (tr.llegada || tr.salida) d.medio = 'avion';
    else { const r = rutas.buscar(tr.desde, tr.hasta); d.medio = r ? r.medio : null; }
  });
  return plan;
}

// ---------- "Sugerir tours para los días libres" ----------
// Días del plan sin tour, que no son de viaje ni de llegada/salida y que en la cotización no tienen actividad.
// -> { lineas (a agregar), avisos }. elegir = la IA (opcional), como en llenarHuecos.
export async function sugerirParaLibres({ plan, lineasActuales = [], pedido, catalogo, web, elegir = null }) {
  const ctx = { catalogo, web };
  const cob = coberturaDe(plan.dias, ctx);
  const conActividad = new Set(lineasActuales.filter((l) => l.tipo !== 'hotel' && l.tipo !== 'traslado' && l.tipo !== 'tren' && !/(→|->)/.test(l.descripcion || '')).map((l) => l.dia));
  const libre = plan.dias.map((d, i) => !d.tours.length && !cob[i].continua && !esLlegada(d.desde) && !esSalida(d.hasta) && misma(d.desde, d.hasta) && i < plan.dias.length - 1 && !conActividad.has(d.dia));
  const tramos = [];
  plan.dias.forEach((d, i) => {
    if (!libre[i]) return;
    const u = tramos[tramos.length - 1];
    if (u && misma(u.ciudad, d.hasta) && u.hasta === d.dia) { u.hasta = d.dia + 1; u.noches += 1; }
    else tramos.push({ ciudad: d.hasta, desde: d.dia - 1, hasta: d.dia + 1, noches: 2 });
  });
  if (!tramos.length) return { lineas: [], avisos: ['No hay días libres para sugerir.'] };
  const ocupados = new Set(plan.dias.filter((d, i) => !libre[i]).map((d) => d.dia));
  const usados = new Set(lineasActuales.map((l) => l.servicio_id).filter(Boolean));
  const candidatos = candidatosDe({ catalogo, web }).filter((c) => !c.servicio || !usados.has(c.servicio.id));
  const { elegidas, avisoIA } = await llenarHuecos({ tramos, candidatos, ocupados, pedido, elegir });
  const pax = Math.max(1, Number(pedido.pasajeros) || 1);
  const lineas = elegidas.map(({ c, slot }) => lineaDeCandidato(c, { dia: slot.dia, fecha: fechaDe(pedido, slot.dia), pax, orden: 0 }));
  const sin = tramos.filter((t) => !elegidas.some((e) => misma(e.slot.ciudad, t.ciudad))).map((t) => t.ciudad);
  return { lineas, avisos: [...(avisoIA ? [avisoIA] : []), ...(sin.length ? [`Sin tours cargados para sugerir en ${[...new Set(sin)].join(', ')}.`] : [])] };
}
