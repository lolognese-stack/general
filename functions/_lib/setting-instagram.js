// Setting › Instagram: qué puntuación traen las personas de Instagram, cuándo quieren viajar y cuántos días.
//
// Una fila por persona. Sale de su reporte del Radar (radar_reportes) y de su lead; si todavía no tiene reporte, queda
// el lead solo, sin puntuación. La puntuación es SIEMPRE la del reporte de Instagram: leads.score es la del formulario
// de la web, que se calcula distinto, y no se mezclan en el promedio.
// Fecha y días: manda el lead (lo que completó en el formulario o corrigió el equipo) y el reporte completa.

import { enPeru, entero, tramoDias } from './radar.js';
import { fechaDeFicha } from './ficha-radar.js';
import { hoyLima } from './ct-lugares.js';

const CAMPOS = ['score', 'score_desglose', 'primera_interaccion', 'entro_manychat', 'dias_min', 'dias_max',
  'fecha_precision', 'fecha_desde', 'fecha_hasta', 'nombre', 'ig', 'gatillo'];
const LEAD = 'l.id, l.nombre, l.ig_username, l.manychat_id, l.fecha_viaje, l.llegada, l.dias, l.etiqueta_manychat, l.creado_en';
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const DIA = 86400000;
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const uno = (n) => Math.round(n * 10) / 10;

// "2027-03" -> del 1 al 31 de marzo; "2027-03-12" -> ese día. null si no es una fecha de verdad.
function ventana(s) {
  const m = String(s || '').match(/^(\d{4})-(\d{2})(?:-(\d{2}))?(?!\d)/);
  if (!m || +m[2] < 1 || +m[2] > 12) return null;
  const y = +m[1], mes = +m[2] - 1;
  if (!m[3]) return { mes: true, ini: Date.UTC(y, mes, 1), fin: Date.UTC(y, mes + 1, 0) };
  const t = Date.UTC(y, mes, +m[3]);
  return iso(t) === m[0] ? { mes: false, ini: t, fin: t } : null;
}

// { texto, dia, fin }: cómo se muestra, el día que entra al promedio y hasta cuándo sigue vigente.
// Un día concreto cuenta como la llegada; un mes o un rango, por su mitad. "En 2027", sin mes, no entra al promedio.
export function fechaDeViaje(f) {
  const a = f && ventana(f.desde);
  if (!a || f.precision === 'año' || f.precision === 'sin fecha') {
    const anio = f && f.precision === 'año' && String(f.desde || '').match(/^\d{4}/);
    return anio ? { texto: anio[0], dia: null, fin: null } : null;
  }
  const v = ventana(f.hasta), b = v && v.fin >= a.fin ? v : a;
  const d1 = new Date(a.ini), d2 = new Date(b.fin);
  const nom = (d) => `${MESES[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  if (!a.mes) return { texto: `${d1.getUTCDate()} ${nom(d1)}`, dia: iso(a.ini), fin: iso(a.ini) };
  const mismoMes = nom(d1) === nom(d2);
  const texto = mismoMes ? nom(d1) : d1.getUTCFullYear() === d2.getUTCFullYear() ? `${MESES[d1.getUTCMonth()]} a ${nom(d2)}` : `${nom(d1)} a ${nom(d2)}`;
  return { texto, dia: iso(a.ini + Math.floor((b.fin - a.ini) / 2 / DIA) * DIA), fin: iso(b.fin) };
}

export function filaDe({ rep, lead }) {
  const r = rep || {}, l = lead || {};
  const max = entero(r.dias_max), min = entero(r.dias_min) || max, delLead = entero(l.dias);
  // El Radar guarda en el lead solo el máximo ("5 a 7" -> 7): si coincide, vale el rango del reporte.
  const dias = delLead && delLead !== max ? [delLead, delLead] : max ? [min, max] : null;
  const fecha = fechaDeViaje(l.id ? fechaDeFicha(l) : null) || fechaDeViaje({ precision: r.fecha_precision, desde: r.fecha_desde, hasta: r.fecha_hasta });
  const entro = [r.primera_interaccion, r.entro_manychat].find((x) => ventana(x)) || (l.creado_en ? enPeru(l.creado_en) : '');
  return {
    lead_id: l.id || null, nombre: l.nombre || r.nombre || '', ig: String(l.ig_username || r.ig || '').replace(/^@/, ''),
    score: entero(r.score), desglose: r.score_desglose || '',
    viaje: fecha ? fecha.texto : '', viaje_dia: fecha ? fecha.dia : null, viaje_fin: fecha ? fecha.fin : null,
    dias_min: dias ? dias[0] : null, dias_max: dias ? dias[1] : null,
    etiqueta: l.etiqueta_manychat || (l.id ? '' : r.gatillo || ''),
    entro: String(entro || '').slice(0, 10),
  };
}

// "pidió ayuda +3, fecha mes +2, freno −1" -> [['pidió ayuda', 3], ['fecha', 2], ['freno', -1]]
export function senalesDe(desglose) {
  return String(desglose || '').split(',').map((x) => x.trim().match(/^(.+?)\s*([+\-−])\s*(\d+)$/)).filter(Boolean)
    .map((m) => [/^fecha\b/.test(m[1]) ? 'fecha' : m[1], (m[2] === '+' ? 1 : -1) * Number(m[3])]);
}

export function resumir(filas, hoy = hoyLima()) {
  const media = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
  const con = filas.filter((f) => f.score), senales = new Map();
  for (const f of con) for (const [nombre, puntos] of senalesDe(f.desglose)) {
    const s = senales.get(nombre) || { nombre, personas: 0, puntos: 0 };
    s.personas++; s.puntos += puntos; senales.set(nombre, s);
  }
  // Un viaje que ya pasó no dice cuándo quieren viajar los que siguen en juego: se cuenta aparte.
  const conFecha = filas.filter((f) => f.viaje_dia), futuras = conFecha.filter((f) => f.viaje_fin >= hoy);
  const meses = new Map();
  for (const f of futuras) meses.set(f.viaje_dia.slice(0, 7), (meses.get(f.viaje_dia.slice(0, 7)) || 0) + 1);
  const conDias = filas.filter((f) => f.dias_max), tramos = new Map();
  for (const f of conDias) { const t = tramoDias(f.dias_min, f.dias_max); tramos.set(t, (tramos.get(t) || 0) + 1); }
  const pd = media(futuras.map((f) => Date.parse(f.viaje_dia))), ps = media(con.map((f) => f.score)), pn = media(conDias.map((f) => (f.dias_min + f.dias_max) / 2));
  return {
    personas: filas.length,
    score: { promedio: ps === null ? null : uno(ps), personas: con.length,
      altos: con.filter((f) => f.score >= 7).length, medios: con.filter((f) => f.score >= 5 && f.score < 7).length, bajos: con.filter((f) => f.score < 5).length,
      senales: [...senales.values()].map((s) => ({ nombre: s.nombre, personas: s.personas, aporte: Math.round(s.puntos / con.length * 100) / 100 })).sort((a, b) => b.aporte - a.aporte) },
    fecha: { promedio: pd === null ? null : iso(pd), personas: futuras.length, pasadas: conFecha.length - futuras.length,
      meses: [...meses].map(([mes, personas]) => ({ mes, personas })).sort((a, b) => (a.mes < b.mes ? -1 : 1)) },
    dias: { promedio: pn === null ? null : uno(pn), personas: conDias.length,
      tramos: ['Full day', '2-4 días', '5-7 días', '8-10 días', '11+ días'].map((tramo) => ({ tramo, personas: tramos.get(tramo) || 0 })) },
  };
}

export async function personasDeInstagram(db) {
  // `unido_a`: el lead duplicado que se unió a otro cuenta como ese otro.
  const [reps, leads] = await db.batch([
    db.prepare(`SELECT r.manychat_id AS mc, json_extract(r.datos_json, ${CAMPOS.map((c) => `'$.fila.${c}'`).join(', ')}) AS rep, ${LEAD}
      FROM radar_reportes r LEFT JOIN leads o ON o.id = r.lead_id LEFT JOIN leads l ON l.id = coalesce(o.unido_a, o.id)
      ORDER BY r.actualizado_en DESC`),
    db.prepare(`SELECT ${LEAD} FROM leads l
      WHERE l.unido_a IS NULL AND (l.fuente = 'Instagram' OR coalesce(l.manychat_id, '') <> '' OR coalesce(l.ig_username, '') <> '')
        AND coalesce(l.notas, '') NOT LIKE '%prueba interna%'
      ORDER BY l.id DESC`),
  ]);
  const vistos = new Set(), mcs = new Set(), filas = [];
  for (const x of reps.results) {
    mcs.add(String(x.mc));
    if (x.id && vistos.has(x.id)) continue;
    if (x.id) vistos.add(x.id);
    const v = JSON.parse(x.rep);
    filas.push(filaDe({ rep: Object.fromEntries(CAMPOS.map((c, i) => [c, v[i]])), lead: x.id ? x : null }));
  }
  for (const l of leads.results) {
    if (vistos.has(l.id) || (l.manychat_id && mcs.has(String(l.manychat_id)))) continue;
    if (l.manychat_id) mcs.add(String(l.manychat_id));
    filas.push(filaDe({ lead: l }));
  }
  return filas;
}
