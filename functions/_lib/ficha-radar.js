// El análisis de la persona cuando todavía NO escribió por WhatsApp (14/12/2026, caso de Ale Martinez):
// llenó el formulario que le mandamos por Instagram, así que no hay chat que leer. Las fuentes son dos:
// lo que completó en el formulario (el lead) y el reporte del Radar de ManyChat (radar_reportes).
//
// Devuelve lo mismo que armarReporteWa (wa-radar.js), para que el panel y "Nuevo pedido" lo usen igual,
// con datos.origen = 'ficha'. No hay `cambios`: sin chat no hay nada que corrija al formulario.
// Lo que el formulario ya trae estructurado (días, fecha, personas, orden de ciudades) lo pone el código;
// Claude solo lee el texto libre y lo cruza con Instagram.

import { DESTINOS, SITUACIONES, FRENOS, enPeru } from './radar.js';
import { claudeJson } from './claude.js';
import { armarReporteWa } from './wa-radar.js';
import { norm, AGUAS_CALIENTES, esAguasCalientes, excursionDe, escribirExcursion, hoyLima } from './ct-lugares.js';

const S = { type: 'string' };
const SN = { type: ['string', 'null'] };
const N = { type: ['number', 'null'] };
const B = { type: 'boolean' };
const obj = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const arr = (items) => ({ type: 'array', items });
const TRANSPORTES = ['Transfer', 'Auto privado', 'Van', 'Bus', 'Tren', 'Avión', 'Lancha'];

export const ESQUEMA_FICHA = obj({
  situacion: obj({ nivel: { type: 'string', enum: SITUACIONES }, contexto: S }),
  destinos: arr(S),
  ruta: arr(obj({ ciudad: S, noches: { type: 'integer' } })),
  excursiones: arr(S),
  traslados: arr(obj({ tipo: { type: 'string', enum: TRANSPORTES }, desde: S, hasta: S })),
  alojamiento_propio: B,
  dias: obj({ min: N, max: N }),
  fecha: obj({ precision: { type: 'string', enum: ['exacta', 'mes', 'rango', 'temporada', 'año', 'sin fecha'] }, desde: SN, hasta: SN, texto_original: SN, anio_inferido: B }),
  personas: N,
  desde_donde: SN,
  pasajes: { type: 'string', enum: ['Sí', 'No', 'No dice'] },
  presupuesto: SN,
  senales: obj({ pidio_ayuda: B, acepto_pitch: B, menciona_personas: B }),
  freno: obj({ categoria: { type: 'string', enum: FRENOS }, texto: SN }),
  que_busca: S,
  tipo_cotizacion: { type: 'string', enum: ['Paquete', 'Tour', 'Personalizada', 'No se sabe'] },
  novedades: arr(S),
  sintesis: S,
  proxima_accion: S,
});

export function promptFicha(hoy) {
  return `Eres analista de leads de Luna Llena Travel, agencia de viajes en Perú con oficinas en Cusco y Lima. Una persona llegó por Instagram o por la web y TODAVÍA NO escribió por WhatsApp. Con lo que completó en el formulario y con el reporte de su chat de Instagram (ManyChat), extraes los datos para armarle la cotización.

Fecha de hoy: ${hoy}.

CÓMO LEER
- El formulario manda: es lo que la persona completó para cotizar. Días totales, fecha, personas y ciudades salen de ahí.
- Instagram completa: qué quería de Machu Picchu, con guía o traslado, dónde quiere dormir, dudas. Si en Instagram habló de "2 o 3 días" para una parte del viaje, eso es esa parte, no la duración total.
- El texto libre del formulario ("Lo que nos contó", "Detalles", "Comentario del itinerario") ajusta las ciudades: si pide dormir en Aguas Calientes o dice "una noche en Puno", la ruta lo tiene que reflejar.
- No inventes: lo que no está, null o lista vacía. Las líneas "SCORE", "Acción sugerida", "Desglose" y "Ref" son internas: ignóralas.

CAMPOS
- destinos: lo que quiere conocer. Usa estos nombres cuando correspondan: ${DESTINOS.join(', ')}. Lo que no esté va como "Otro: <nombre>".
- ruta: las ciudades donde DUERME, en orden, con las noches de cada una. La suma de noches es la cantidad de días menos uno (el último día es el regreso). Respeta los días por ciudad del formulario si los puso (4 días en Lima = 4 noches) y cámbialos solo donde el texto libre pide otra cosa; las noches de Aguas Calientes salen de las de Cusco. Solo ciudades (Lima, Cusco, Aguas Calientes, Puno, Arequipa, Ica, Paracas…), nunca una excursión: Machu Picchu, Valle Sagrado y Montaña de Colores se hacen desde Cusco. Aguas Calientes va como parada propia solo si pidió dormir ahí, con las noches que pidió; si después sigue viaje a otra ciudad (Puno, Arequipa, Lima), antes va 1 noche más en Cusco, porque los buses y vuelos salen de ahí. No repitas la misma ciudad dos veces seguidas. No agregues Lima al final con 0 noches. Si no hay días, o solo eligió un paquete de la web y no sabes sus ciudades, lista vacía.
- excursiones: los paseos que pidió o nombró, cortos y sin día ("Machu Picchu", "Laguna Humantay", "Islas de los Uros"). Solo lo que pidió la persona; una ciudad no es una excursión.
- traslados: SOLO los transportes entre ciudades que la persona nombró ("bus turístico a Puno" = Bus, Cusco, Puno; "de Puno un vuelo a Lima" = Avión, Puno, Lima). Los que no nombró, no los pongas.
- alojamiento_propio: true si dijo que ya tiene dónde dormir o que no quiere hotel.
- dias: total del viaje. fecha.precision: "exacta" (YYYY-MM-DD), "mes" (YYYY-MM), "rango", "temporada", "año" o "sin fecha". texto_original = cómo lo dijo.
- presupuesto: en sus palabras, o null. pasajes: si ya compró los vuelos para llegar a Perú.
- situacion.nivel: "En cero", "Investigando", "Organizando" (tiene destino, fechas y días, no compró) o "Con reservas" (ya compró vuelos, alojamiento o entradas). contexto = una línea.
- senales.pidio_ayuda: pidió cotización, precios o ayuda por iniciativa propia. acepto_pitch: aceptó algo que le ofrecimos (completar el formulario cuenta). menciona_personas: dice cuántos viajan o con quién.
- que_busca: en una línea, qué espera de la agencia, juntando formulario e Instagram.
- novedades: lo que hay que tener en cuenta al cotizar y NO entra en los campos de arriba (no repitas personas, días, fecha, presupuesto ni ciudades): preferencias, comidas, movilidad, qué quiere comprar por su cuenta, dudas sin responder, y lo que no coincide entre Instagram y el formulario si cambia la cotización. Son datos de la persona: no expliques cómo repartiste los días ni de qué fuente salió cada cosa. Máximo 5, una línea corta cada uno, en español neutro.
- sintesis: 2 o 3 líneas para quien cotiza. proxima_accion: una línea.`;
}

// Las líneas internas que escribe el formulario en las notas no son de la persona.
const INTERNAS = /^(★|acción sugerida|desglose|visita web|ref\s*:|prueba interna)/i;
const notasDe = (lead) => String((lead && lead.notas) || '').split('\n').filter((l) => l.trim() && !INTERNAS.test(l.trim())).join('\n').slice(0, 3000);
const metaDe = (lead) => { try { return JSON.parse((lead && lead.meta_json) || '{}') || {}; } catch { return {}; } };

// ¿Hay algo para analizar sin chat? El reporte del Radar o un formulario con datos del viaje.
export const hayFicha = (lead, radar) => !!(lead && (radar || notasDe(lead) || metaDe(lead).formulario));

export function mensajeFicha({ lead, radar }) {
  const meta = metaDe(lead);
  const ficha = {
    nombre: lead.nombre, pais: lead.pais, destinos: lead.destinos, fecha_viaje: lead.llegada || lead.fecha_viaje, dias: lead.dias, dias_max: meta.dias_max,
    personas: lead.personas, edades_menores: lead.edades_menores, pasajes: lead.pasajes, presupuesto_por_persona: lead.presupuesto_pp,
    hotel: lead.categoria_hotel, ocasion: lead.ocasion, tipo_cotizacion: lead.tipo_cotizacion,
  };
  if (Array.isArray(meta.orden) && meta.orden.length) ficha.dias_por_ciudad = meta.orden.map((t) => ({ ciudad: t.nombre, dias: t.dias }));
  return [
    `=== FORMULARIO / FICHA DEL LEAD ===\n${JSON.stringify(ficha)}`,
    `=== LO QUE ESCRIBIÓ EN EL FORMULARIO ===\n${notasDe(lead) || '(nada)'}`,
    lead.itinerario ? `=== ITINERARIO CARGADO ===\n${String(lead.itinerario).slice(0, 2500)}` : '',
    `=== REPORTE DE INSTAGRAM (Radar de ManyChat) ===\n${radar ? String(radar.texto).slice(0, 5000) : '(no hay)'}`,
  ].filter(Boolean).join('\n\n');
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
// La fecha como la guarda el formulario: "25/06/2027", "2027-06-25", "2027-05" o "Mayo 2027". null si no se lee sin dudar.
export function fechaDeFicha(lead) {
  for (const v of [lead && lead.llegada, lead && lead.fecha_viaje]) {
    const s = String(v || '').trim();
    let m;
    if ((m = s.match(/^(\d{4}-\d{2}-\d{2})(?:\D+(\d{4}-\d{2}-\d{2}))?/))) return { precision: 'exacta', desde: m[1], hasta: m[2] || m[1] };
    if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) { const f = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; return { precision: 'exacta', desde: f, hasta: f }; }
    if ((m = s.match(/^(\d{4}-\d{2})$/))) return { precision: 'mes', desde: m[1], hasta: m[1] };
    if ((m = norm(s).match(/^([a-z]+) (?:de )?(\d{4})$/)) && MESES.includes(m[1])) { const f = `${m[2]}-${String(MESES.indexOf(m[1]) + 1).padStart(2, '0')}`; return { precision: 'mes', desde: f, hasta: f }; }
  }
  return null;
}

// Ciudades donde duerme, con las noches sumando siempre días - 1. Primero lo que leyó Claude; si no sirve, los días por ciudad del formulario.
export function rutaDeFicha({ ruta = [], orden = [], dias = null } = {}) {
  const limpia = (xs) => {
    const out = [];
    for (const x of Array.isArray(xs) ? xs : []) {
      let ciudad = String((x && x.ciudad) || '').replace(/^\s*otro\s*:\s*/i, '').replace(/\s+/g, ' ').trim().slice(0, 60);
      const noches = Math.max(0, Math.round(Number(x && x.noches) || 0));
      if (!ciudad) continue;
      // Una excursión puesta como ciudad: Machu Picchu es dormir en Aguas Calientes; el resto, su ciudad base.
      const e = esAguasCalientes(ciudad) ? null : excursionDe(ciudad);
      if (e) ciudad = e.nombre === 'Machu Picchu' ? AGUAS_CALIENTES : e.base || ciudad;
      const ult = out[out.length - 1];
      if (ult && norm(ult.ciudad) === norm(ciudad)) ult.noches += noches; else out.push({ ciudad, noches });
    }
    return out;
  };
  const total = Number(dias) > 0 ? Number(dias) - 1 : null;
  // Los días por ciudad del formulario: cada día es una noche, menos el último.
  const delForm = limpia((Array.isArray(orden) ? orden : []).map((t) => ({ ciudad: t && t.nombre, noches: t && t.dias })));
  if (delForm.length) { const u = delForm[delForm.length - 1]; u.noches = Math.max(0, u.noches - 1); }
  let out = limpia(ruta);
  if (!out.length) out = delForm;
  if (!out.length) return null;
  if (total !== null) {
    let falta = total - out.reduce((n, d) => n + d.noches, 0);
    // Lo que sobra o falta se ajusta en la parada más larga que no sea Aguas Calientes (ahí las noches son las que pidió).
    while (falta !== 0) {
      const base = out.filter((d) => !esAguasCalientes(d.ciudad));
      const d = (base.length ? base : out).reduce((a, b) => (b.noches > a.noches ? b : a));
      if (falta < 0 && d.noches === 0) return null;
      const paso = falta > 0 ? falta : -1;
      d.noches += paso; falta -= paso;
    }
  }
  // De Aguas Calientes se vuelve a Cusco: el bus a Puno o el vuelo salen de ahí, casi siempre temprano. Esa noche sale de las de Cusco.
  for (let i = 1; i < out.length - 1; i++) {
    if (!esAguasCalientes(out[i].ciudad) || norm(out[i + 1].ciudad) === 'cusco') continue;
    const antes = out.slice(0, i).reverse().find((d) => norm(d.ciudad) === 'cusco');
    if (antes && antes.noches > 1) { antes.noches -= 1; out.splice(i + 1, 0, { ciudad: antes.ciudad, noches: 1 }); }
  }
  // Una parada de 0 noches no es una parada, salvo que sea la única (un tour de un día).
  return out.length > 1 && out.some((d) => d.noches) ? out.filter((d) => d.noches) : out;
}

// "Bus Cusco → Puno" con el día en que se cambia de ciudad. La vuelta a Lima del último día no va: la agrega sola el armado (regresoALima).
export function trasladosDeFicha(traslados, destinos) {
  const igual = (a, b) => { const x = norm(a), y = norm(b); return !!x && !!y && (x === y || (esAguasCalientes(a) && /^machu ?picchu$/.test(y)) || (esAguasCalientes(b) && /^machu ?picchu$/.test(x))); };
  const inicio = []; let dia = 1;
  for (const d of destinos || []) { inicio.push(dia); dia += d.noches; }
  const ultima = destinos && destinos.length ? destinos[destinos.length - 1].ciudad : '';
  const vistos = new Set(), out = [];
  for (const t of Array.isArray(traslados) ? traslados : []) {
    const desde = String((t && t.desde) || '').trim().slice(0, 50), hasta = String((t && t.hasta) || '').trim().slice(0, 50);
    if (!TRANSPORTES.includes(t && t.tipo) || !desde || !hasta || igual(desde, hasta)) continue;
    if (igual(hasta, 'Lima') && igual(desde, ultima) && !igual(ultima, 'Lima')) continue;
    const i = (destinos || []).findIndex((d, n) => n > 0 && igual(d.ciudad, hasta) && igual(destinos[n - 1].ciudad, desde));
    const que = `${t.tipo} ${desde} → ${hasta}`;
    if (vistos.has(norm(que))) continue;
    vistos.add(norm(que));
    out.push({ que, dia: i > 0 ? inicio[i] : null, modalidad: ['Bus', 'Tren', 'Avión'].includes(t.tipo) ? 'GRU' : 'PRI' });
  }
  return out.slice(0, 15);
}

// Lo que devolvió Claude + lo estructurado del formulario -> el mismo reporte que sale de un chat.
export function armarReporteFicha({ d, lead, radar, modelo, hoy = hoyLima() }) {
  const meta = metaDe(lead);
  const min = Number(lead.dias) || d.dias?.min || null;
  const max = Number(lead.dias) ? Math.max(Number(lead.dias), Number(meta.dias_max) || 0) : d.dias?.max || min;
  const deFicha = fechaDeFicha(lead);
  const junto = {
    ...d,
    dias: { min, max },
    fecha: deFicha ? { ...deFicha, texto_original: null, anio_inferido: false } : d.fecha,
    personas: Number(lead.personas) || d.personas,
    presupuesto: lead.presupuesto_pp || d.presupuesto,
    cambios: [], itinerario: [], historial: [],
  };
  const r = armarReporteWa({ d: junto, lead, conv: null, mensajesN: 0, modelo, hoy });
  const viaje = r.datos.viaje;
  // Con un itinerario ya cargado (lo armó en la web o lo pegó el equipo), mandan sus días y sus ciudades.
  const destinos = lead.itinerario ? null : rutaDeFicha({ ruta: d.ruta, orden: meta.orden, dias: viaje.dias_max });
  const ciudades = new Set((destinos || []).map((x) => norm(x.ciudad)));
  const excursiones = [...new Set((Array.isArray(d.excursiones) ? d.excursiones : [])
    .filter((x) => x && String(x).trim() && !ciudades.has(norm(x)))
    .map((x) => { const e = excursionDe(x); return escribirExcursion(e && e.nombre !== 'City Tour' ? e.nombre : x); }))];
  viaje.ruta = destinos ? { destinos, excursiones } : null;
  viaje.traslados = destinos ? trasladosDeFicha(d.traslados, destinos) : [];
  r.datos.origen = 'ficha';
  r.datos.fuentes = [notasDe(lead) || meta.formulario ? 'formulario' : null, radar ? 'instagram' : null].filter(Boolean);

  const L = [`Perfil: ${lead.nombre || 'Sin nombre'}`, '', `Score de interés: ${r.datos.score}/10 (${r.datos.desglose || 'sin señales'})`, '',
    `Sin chat de WhatsApp todavía. Sale de: ${r.datos.fuentes.map((f) => (f === 'instagram' ? 'reporte de Instagram' : 'formulario')).join(' + ') || 'la ficha del lead'}`, '',
    `Situación: ${r.datos.situacion}${d.situacion?.contexto ? ` — ${d.situacion.contexto}` : ''}`, '',
    'Viaje:', `  Destinos: ${viaje.destinos.join(', ') || 'No dice'}`];
  if (destinos) L.push(`  Ruta: ${destinos.map((x) => `${x.ciudad} (${x.noches} ${x.noches === 1 ? 'noche' : 'noches'})`).join(' → ')}`);
  if (excursiones.length) L.push(`  Excursiones: ${excursiones.join(', ')}`);
  if (viaje.traslados.length) L.push(`  Traslados: ${viaje.traslados.map((t) => t.que).join(', ')}`);
  L.push(`  Días: ${viaje.dias_max || 'No dice'}`, `  Fecha: ${viaje.fecha.desde ? `${viaje.fecha.desde} (${viaje.fecha.precision})` : 'No dice'}`,
    `  Personas: ${viaje.personas || 'No dice'}`, `  Presupuesto: ${r.datos.presupuesto || 'No dice'}`, `  Vuelos a Perú: ${r.datos.pasajes}`, '',
    `Qué busca: ${r.datos.que_busca || 'No dice'}`);
  if (r.datos.novedades.length) { L.push('', 'Para tener en cuenta:'); r.datos.novedades.forEach((x) => L.push(`  ${x}`)); }
  L.push('', `Síntesis: ${r.datos.sintesis}`, `Próxima acción: ${r.datos.proxima_accion}`);
  return { ...r, texto: L.join('\n') };
}

// Último reporte del Radar de este lead (por lead o por contacto de ManyChat).
export async function radarDe(db, lead) {
  if (!lead) return null;
  return db.prepare('SELECT texto, actualizado_en FROM radar_reportes WHERE lead_id = ?1 OR (?2 IS NOT NULL AND manychat_id = ?2) ORDER BY actualizado_en DESC LIMIT 1')
    .bind(lead.id, lead.manychat_id || null).first();
}

export async function analizarFicha(env, { lead, radar }) {
  const { datos: d, modelo } = await claudeJson(env, {
    system: promptFicha(enPeru(new Date().toISOString()).slice(0, 10)),
    user: mensajeFicha({ lead, radar }),
    schema: ESQUEMA_FICHA,
    maxTokens: 4000,
  });
  return { ...armarReporteFicha({ d, lead, radar, modelo }), modelo };
}

// El análisis hecho sin chat queda viejo cuando la persona escribe, o cuando el Radar trae un reporte más nuevo.
export const fichaVieja = (fila, { escribio, radar }) => !!(escribio || (radar && radar.actualizado_en > fila.actualizado_en));
