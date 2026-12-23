// Buscador de trenes del cotizador: lee lo que una persona copió de la lista de trenes de https://book.perurail.com/.
//   POST /api/ct/cotizaciones/:id/trenes/:lid { texto, tramo?, fecha? }
// tramo y fecha vienen cuando la línea es un paquete con tren adentro: ahí la línea no dice cuál de los dos viajes es.
// Solo lee y muestra: elegir un tren guarda la línea con el PUT de siempre. No reserva ni compra.
//
// A propósito no consulta PeruRail: su sitio rechaza los navegadores automáticos y no hay que disfrazarse para entrar.
// La búsqueda la hace la persona en la web oficial; acá se ordena lo que pega o lo que trae crm/extension-perurail.
import { json } from './auth.js';
import { REGLAS_EDAD, categoriaDe, viajerosDe } from './edades.js';

export const WEB_PERURAIL = 'https://book.perurail.com/';
const MAX_TEXTO = 60000;
// [clave, nombre en la cotización, nombre en el buscador de PeruRail, cómo aparece escrito]
const ESTACIONES = [
  ['ollantaytambo', 'Ollantaytambo', 'Ollantaytambo', /ollanta/],
  ['machupicchu', 'Aguas Calientes', 'MachuPicchu', /machu ?picchu|aguas ?calientes/],
  ['urubamba', 'Urubamba', 'Urubamba', /urubamba/],
  ['hidroelectrica', 'Hidroeléctrica', 'Hidroelectrica', /hidroelectrica/],
  ['cusco', 'Cusco', 'Ciudad de Cusco', /cusco|cuzco|wanchaq|san pedro|poroy/],
];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'];
const DIAS = ['dom', 'lun', 'mar', 'mie', 'jue', 'vie', 'sab'];

const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const mesDe = (m) => MESES.indexOf(norm(m).slice(0, 3).replace('sep', 'set')) + 1;
const estacion = (t) => { const e = ESTACIONES.find(([, , , re]) => re.test(norm(t))); return e ? { clave: e[0], nombre: e[1], perurail: e[2] } : null; };
const falla = (error, codigo) => Object.assign(new Error(error), { codigo });

// Tramo de la línea: "Tren Ollantaytambo → Aguas Calientes", "Tren PeruRail Vistadome · Aguas Calientes → Ollantaytambo".
// Con "↔" sirven los dos sentidos. null = la línea no dice el tramo.
export function tramoDeTexto(descripcion) {
  const m = String(descripcion || '').replace(/\s*\([^)]*\)\s*$/, '').split(' · ').pop().match(/^(.+?)\s*(→|->|↔|<->)\s*(.+)$/);
  const desde = m && estacion(m[1]), hasta = m && estacion(m[3]);
  return desde && hasta && desde.clave !== hasta.clave ? { desde, hasta, ambos: m[2] === '↔' || m[2] === '<->' } : null;
}

// Texto copiado -> { sentido, fecha: { dia, mes, semana }, personas, trenes, sin_leer }.
export function leerPeruRail(texto) {
  const ls = String(texto || '').slice(0, MAX_TEXTO).replace(/\u00a0/g, ' ').replace(/\bUSD\s+(?=\d)/g, 'USD ').split(/\r?\n/).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const t = ls.join('\n');
  if (!/seleccionar (ida|retorno)/i.test(t)) {
    throw /perurail|comprar boletos de tren/i.test(t)
      ? falla('Eso es de PeruRail pero no es la lista de trenes. Tocá Buscar allá, con la página en español, y copiá cuando aparezcan los trenes.', 'otra_pagina')
      : falla('No reconozco la lista de trenes de PeruRail. Copiá la página entera: Ctrl+A y después Ctrl+C.', 'formato');
  }
  const sentido = /seleccionar retorno/i.test(t) ? 'vuelta' : 'ida';
  // Encabezado: "mié 10 feb - jue 11 feb" (ida - retorno). Cambia solo al tocar otro día en la barra.
  const f = t.match(/^(\S+) (\d{1,2}) ([^\s\d]{3,})\.? - (\S+) (\d{1,2}) ([^\s\d]{3,})\.?(?:\n(\d{1,2})(?=\n))?/m);
  const [sem, dia, mes] = f ? (sentido === 'ida' ? [f[1], f[2], f[3]] : [f[4], f[5], f[6]]) : [];
  const fecha = f && mesDe(mes) ? { dia: Number(dia), mes: mesDe(mes), semana: DIAS.indexOf(norm(sem).slice(0, 3)) } : null;
  if (!fecha) throw falla('No encontré la fecha en lo que pegaste. Copiá la página entera: Ctrl+A y después Ctrl+C.', 'fecha');

  const HORA = /^\d{2}:\d{2}$/, trenes = [];
  let viaje = null;
  for (let i = 0; i < ls.length; i++) {
    if (HORA.test(ls[i])) {
      // Hora, estación, duración, hora, estación, "Tren" o "Bus + Tren". A veces dice "Estación" antes del nombre.
      const j = ls.findIndex((x, k) => k > i && k <= i + 5 && HORA.test(x));
      const lugar = (a, b) => ls.slice(a, b).filter((x) => !/^estaci[oó]n$/i.test(x)).map(estacion).find(Boolean) || null;
      const desde = j > 0 && lugar(i + 1, j), hasta = j > 0 && lugar(j + 1, j + 4);
      viaje = desde && hasta ? { sale: ls[i], llega: ls[j], otro_dia: ls[j] < ls[i], desde, hasta, con_bus: ls.slice(j + 1, j + 5).some((x) => /^(bus \+ tren|tren \+ bus|bus)$/i.test(x)) } : null;
      if (j > 0) i = j;
      continue;
    }
    const p = viaje && ls[i].match(/^USD ([\d.,]+)$/), s = p && ls[i - 1].match(/^(.{3,40}?) (\d{1,4})\.?$/);
    const precio = p ? Number(p[1].replace(/,(?=\d{3})/g, '')) : 0;
    if (s && precio > 0) trenes.push({ ...viaje, clase: s[1], numero: s[2], precio_pp: precio });
  }
  const precios = (t.match(/\bUSD \d/g) || []).length;
  if (!trenes.length) {
    if (/cargando/i.test(t)) throw falla('PeruRail todavía estaba cargando. Esperá a que aparezcan los trenes y copiá de nuevo.', 'cargando');
    if (precios) throw falla('No pude leer los trenes: puede haber cambiado la página de PeruRail. Cargalos a mano.', 'formato');
  }
  return { sentido, fecha, personas: f[7] ? Number(f[7]) : null, trenes, sin_leer: precios - trenes.length };
}

// Total del grupo en centavos, con la regla pública de PeruRail: 0 a 2 gratis, 3 a 11 el 75 %, desde 12 adulto.
const REGLA = REGLAS_EDAD.find((r) => r.id === 'perurail');
export function totalTren(precioPp, viajeros) {
  const cent = Math.round(precioPp * 100);
  return viajeros.edades.reduce((a, e) => { const c = categoriaDe(e, REGLA); return a + (c === 'gratis' ? 0 : c === 'menor' ? Math.round((cent * REGLA.pct_menor) / 100) : cent); }, cent * viajeros.adultos);
}

const dmTxt = (d, m) => `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;

export async function trenesDeLinea(env, cotId, lid, body) {
  const l = await env.DB.prepare(`SELECT l.descripcion, l.tipo, l.fecha, l.pasajeros, p.pasajeros AS p_pasajeros, p.adultos, p.menores FROM ct_lineas l
    JOIN ct_cotizaciones c ON c.id = l.cotizacion_id JOIN ct_pedidos p ON p.id = c.pedido_id WHERE l.id = ? AND l.cotizacion_id = ?`).bind(lid, cotId).first();
  if (!l) return json({ error: 'No existe la línea' }, 404);
  let r;
  try { r = leerPeruRail(body && body.texto); }
  catch (e) { if (!e.codigo) throw e; return json({ error: e.message, codigo: e.codigo }, 400); }

  // Las edades del pedido valen si en la línea viajan todos; si no, todos pagan como adultos.
  let menores = []; try { menores = JSON.parse(l.menores || '[]'); } catch { /* pedido viejo */ }
  const delPedido = viajerosDe({ pasajeros: l.p_pasajeros, adultos: l.adultos, menores });
  const pax = Number(l.pasajeros) || 1;
  const viajeros = delPedido.total === pax ? delPedido : { adultos: pax, edades: [], total: pax };
  const asientos = viajeros.adultos + viajeros.edades.filter((e) => categoriaDe(e, REGLA) !== 'gratis').length;

  // Otra fecha u otro tramo que los de la línea: se muestra, pero no se puede elegir.
  const no = [], avisos = [];
  const pedido = tramoDeTexto(body.tramo), fecha = /^\d{4}-\d{2}-\d{2}$/.test(body.fecha || '') ? body.fecha : l.fecha;
  const es = pedido ? 'acá pusiste' : 'la línea es';
  if (fecha) {
    const [a, m, d] = fecha.split('-').map(Number), semana = new Date(Date.UTC(a, m - 1, d)).getUTCDay();
    if (r.fecha.dia !== d || r.fecha.mes !== m) no.push(`Buscaste el ${dmTxt(r.fecha.dia, r.fecha.mes)} y ${es} ${pedido ? 'el' : 'del'} ${dmTxt(d, m)}.`);
    else if (r.fecha.semana >= 0 && r.fecha.semana !== semana) no.push(`Buscaste el ${dmTxt(d, m)} de otro año: ${es} ${pedido ? 'el' : 'de'} ${a}.`);
  } else avisos.push('La línea no tiene fecha: revisá que sea la del viaje.');
  const tramo = pedido || tramoDeTexto(l.descripcion), x = r.trenes[0];
  if (tramo && x) {
    const igual = (a, b) => x.desde.clave === a.clave && x.hasta.clave === b.clave;
    if (!igual(tramo.desde, tramo.hasta) && !(tramo.ambos && igual(tramo.hasta, tramo.desde))) no.push(`Buscaste ${x.desde.nombre} → ${x.hasta.nombre} y ${es} ${tramo.desde.nombre} → ${tramo.hasta.nombre}.`);
  }
  if (r.personas && r.personas < asientos) avisos.push(`Buscaste para ${r.personas} y viajan ${asientos}: puede no haber lugar para todos.`);
  if (r.sin_leer > 0) avisos.push(`Hay ${r.sin_leer === 1 ? 'un precio' : r.sin_leer + ' precios'} que no pude leer: mirá también la lista de PeruRail.`);
  if (viajeros.edades.some((e) => categoriaDe(e, REGLA) !== 'adulto')) avisos.push('Total con la regla de PeruRail para menores: 0 a 2 gratis, 3 a 11 pagan el 75 %.');
  const trenes = r.trenes.map(({ desde, hasta, ...v }) => ({ ...v, desde: desde.nombre, hasta: hasta.nombre, total: totalTren(v.precio_pp, viajeros) / 100,
    descripcion: `Tren ${desde.nombre} → ${hasta.nombre} (PeruRail ${v.clase} ${v.numero}${v.con_bus ? ', bus y tren' : ''})` }));
  return json({ fecha: r.fecha, trenes, no, avisos, pasajeros: pax });
}
