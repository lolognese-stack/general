// Preguntas numeradas para que la IA pueda armar la propuesta sola (Plan B, parte 2).
//
// Cuando el bot deriva el chat (el lead quiere cotizar) y el interruptor ia_arma_propuestas está en '1',
// el bot pregunta SOLO lo que falta, de a una. Las opciones van numeradas ("Responde 1, 2, 3 o 4")
// porque los botones de WhatsApp no andan con el WhatsApp por QR. La respuesta se lee acá, sin IA.
// Con todo completo, el armado queda en 'completo' y lo toma el CRM (functions/_lib/ia-armado.js).
//
// Datos necesarios: qué quiere ver (destinos), fecha de llegada, cuántos días, cuántos pasajeros,
// nivel de hotel y si viajan menores (con sus edades). Sin todos, no se arma nada.
//
// Textos: nunca "¿" ni "¡" (regla del dueño); igual enviar.js los saca.

export const ORDEN = ['destinos', 'fecha', 'dias', 'personas', 'hotel', 'menores', 'edades'];

export const HOTELES = [
  ['economico', 'Económico'],
  ['confort', 'Confort'],
  ['premium', 'Superior'],
  ['sin_hotel', 'Sin hotel (ya tengo dónde dormir)'],
];

export const PREGUNTAS = {
  destinos: 'Para armarte la propuesta, qué te gustaría conocer? Por ejemplo: Cusco y Machu Picchu, Lago Titicaca, Arequipa.',
  fecha: 'Qué día llegarías a Perú? Escríbeme la fecha, por ejemplo: 14 de marzo.',
  dias: 'Cuántos días tienes para el viaje? Escríbeme solo el número, por ejemplo: 7.',
  personas: 'Cuántas personas viajan en total? Escríbeme solo el número, por ejemplo: 2.',
  hotel: `Qué nivel de hotel prefieres?\n\n${HOTELES.map(([, t], i) => `${i + 1}. ${t}`).join('\n')}\n\nResponde 1, 2, 3 o 4.`,
  menores: 'Viajan menores de 18 años?\n\n1. No\n2. Sí\n\nResponde 1 o 2.',
  edades: 'Qué edades tienen los menores? Por ejemplo: 8 y 12.',
};

export const CIERRE = 'Perfecto, con esto ya tenemos todo para armar tu propuesta. Te la mandamos por aquí.';

const MESES = 'enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre|ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic';
const RE_FECHA = new RegExp(`(\\d{1,2}\\s*(de\\s+)?(${MESES})\\b)|(\\b\\d{1,2}\\s*[/.-]\\s*\\d{1,2}(\\s*[/.-]\\s*\\d{2,4})?\\b)|(\\b\\d{4}-\\d{2}-\\d{2}\\b)`, 'i');

const vacio = (v) => v === null || v === undefined || String(v).trim() === '';

// "1", "1.", "la 2", "opción 3" → 3. Solo números sueltos dentro del rango.
export function opcion(texto, max) {
  const t = String(texto || '').trim().toLowerCase();
  const m = t.match(/^(?:la\s+|opci[oó]n\s+|el\s+)?(\d)\s*[.)]?$/);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 && n <= max ? n : null;
}

// El nivel de hotel que ya está en el lead (texto libre del formulario o del bot) → economico | confort | premium | sin_hotel.
export function nivelDeTexto(v) {
  const t = String(v || '').toLowerCase();
  if (!t.trim()) return null;
  if (/sin hotel|no (necesit|quier)|airbnb|propio|ya tenemos|ya tengo/.test(t)) return 'sin_hotel';
  if (/econ|b[aá]sic|3\s*(★|estrellas?)|tres estrellas|barato|hostal/.test(t)) return 'economico';
  // 4 estrellas = premium, igual que el panel (ibCategoriaHotel) y el CRM (ia-armado.js).
  if (/superior|lujo|premium|[45]\s*(★|\*|estrellas?)|cinco estrellas|cuatro estrellas|boutique/.test(t)) return 'premium';
  if (/confort|intermed|medio|est[aá]ndar/.test(t)) return 'confort';
  if (['economico', 'confort', 'premium', 'sin_hotel'].includes(t.trim())) return t.trim();
  return null;
}

// Edades sueltas de un texto ("8 y 12", "uno de 5") → [8, 12]. Solo 0 a 17. Las cantidades no son edades:
// "2 niños" → [], "2 niños de 8 y 12" → [8, 12]. Los meses pasan a años: "6 meses" → [0].
export function edadesDeTexto(v) {
  const t = String(v || '')
    .replace(/(\d{1,2})\s*mes(es)?(?![a-zñ])/gi, (_, n) => String(Math.floor(Number(n) / 12)))
    .replace(/\d+\s*(?=(niñ|menor|hij|chic|beb|niet|sobrin|adolescent|adult|persona|kid|child|crian))/gi, ' ')
    .replace(/\b\d+\s+de\s+(?=\d)/gi, ' ');   // "1 de 8 y 1 de 12"
  return (t.match(/\b\d{1,2}\b/g) || []).map(Number).filter((n) => n >= 0 && n <= 17);
}

// El lead ya dijo que no viajan menores (texto de leads.edades_menores).
export const SIN_MENORES = 'No viajan menores';
export const sinMenores = (v) => !edadesDeTexto(v).length && /^\s*(no|ning[uú]n[oa]?|sin|s[oó]lo adultos)(?![a-zñ])/i.test(String(v || ''));

// Edades dichas de paso, dentro de otra respuesta: "2 niños de 8 y 12", "una nena, tiene 5 años". Solo si queda claro.
const LISTA = '\\d{1,2}(?:\\s*(?:,|y|e)\\s*\\d{1,2})*';
const RE_EDAD_CLARA = new RegExp(`(${LISTA})\\s*(?:años|añitos|meses)|(?:niñ|hij|beb)[a-zñéá]*\\s+de\\s+(${LISTA})`, 'gi');
function edadesClaras(t) {
  return [...String(t || '').matchAll(RE_EDAD_CLARA)].flatMap((m) => edadesDeTexto(m[1] ? m[0] : m[2]));
}

// ¿El texto dice que viajan menores de 18? "hijos" solo no alcanza (pueden ser adultos): eso lo pregunta Claude.
const NINOS = 'niñ[oa]s?|nen[ea]s?|beb[eé]s?|bab(?:y|ies)|infantes?|adolescentes?|menores|crianças?|kids?|child(?:ren)?|toddlers?|minors?';
const RE_NEGADO = new RegExp(`(?:\\bsin|\\bno)(?:\\s+(?:viajan|viajamos|vamos|van|hay|llevamos|tenemos|somos|son|con|ning[uú]n))*\\s+(?:${NINOS}|menor)(?![a-zñ])`, 'gi');
const RE_MENORES = new RegExp(`(?<![a-zñ])(?:(?:${NINOS})(?![a-zñ])(?!\\s+(?:precio|costo|tarifa|gasto))|menor de edad|(?:un|una|\\d+) menor(?![a-zñ])(?!\\s+(?:precio|costo|tarifa|gasto)))`, 'i');
export const mencionaMenores = (t) => RE_MENORES.test(String(t || '').replace(RE_NEGADO, ' '));

const textoDe = (m) => (m.tipo === 'audio' ? m.transcripcion : m.texto) || '';
// El lead contó en el chat que viajan menores y todavía no tenemos las edades.
export const faltanEdades = (lead = {}, mensajes = []) => !edadesDeTexto(lead.edades_menores).length && !sinMenores(lead.edades_menores) &&
  mensajes.some((m) => m.direccion === 'in' && m.tipo !== 'nota' && mencionaMenores(textoDe(m)));
// Lo que escribió el bot ya pide la edad (para no preguntarla dos veces seguidas).
export const pideEdad = (t) => /(?<![a-zñ])(edad(es)?|cu[aá]ntos años|how old|ages?|idades?)(?![a-zñ])/i.test(String(t || ''));

// Cuántos viajan: "somos 3" → 3, "2 adultos y 2 niños" → 4.
const NUM = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6 };
function cuantos(t) {
  const g = [...t.matchAll(/(?<![a-zñ\d])(\d{1,2}|una?|uno|dos|tres|cuatro|cinco|seis)\s+(adult|niñ|nen[ea]|menor|beb|hij|chic|adolescent)/gi)];
  if (g.some((x) => /adult/i.test(x[2])) && g.length > 1) return g.reduce((s, x) => s + (NUM[x[1].toLowerCase()] || Number(x[1])), 0);
  const m = t.match(/\d{1,3}/);
  return m ? Number(m[0]) : null;
}

// Lee la respuesta a la pregunta `campo`. Devuelve el valor normalizado o null si no se entiende.
export function leerRespuesta(campo, texto) {
  const t = String(texto || '').trim();
  if (!t) return null;
  switch (campo) {
    case 'hotel': { const n = opcion(t, 4); return n ? HOTELES[n - 1][0] : nivelDeTexto(t); }
    case 'menores': {
      const n = opcion(t, 2);
      if (n) return n === 1 ? 'no' : 'si';
      if (/^(no|nop|ninguno|ninguna|no,? solo adultos|solo adultos)\b/i.test(t)) return 'no';
      if (/^(s[ií]|sip|claro)(?![a-z])/i.test(t)) return 'si';
      if (mencionaMenores(t) || edadesClaras(t).length) return 'si';
      return null;
    }
    case 'edades': { const e = edadesDeTexto(t); return e.length ? e : null; }
    case 'dias': {
      const m = t.match(/\d{1,3}/);
      const n = m ? Number(m[0]) : null;
      return n && n >= 1 && n <= 60 && t.length <= 40 ? n : null;
    }
    case 'personas': { const n = cuantos(t); return n && n >= 1 && n <= 40 && t.length <= 60 ? n : null; }
    case 'fecha': return RE_FECHA.test(t) && t.length <= 80 ? t.slice(0, 80) : null;
    case 'destinos': return t.length >= 3 && t.length <= 300 && !/^\d+$/.test(t) ? t.slice(0, 300) : null;
    default: return null;
  }
}

// Qué falta, en orden, mirando lo que contestó (r) y lo que ya tiene el lead.
export function faltantes(lead = {}, r = {}) {
  const tiene = {
    destinos: !vacio(r.destinos) || !vacio(lead.destinos) || !vacio(lead.codigo_web),
    fecha: !vacio(r.fecha) || !vacio(lead.llegada) || (!vacio(lead.fecha_viaje) && RE_FECHA.test(String(lead.fecha_viaje))),
    dias: !vacio(r.dias) || Number(lead.dias) > 0,
    personas: !vacio(r.personas) || Number(lead.personas) > 0,
    hotel: !vacio(r.hotel) || !!nivelDeTexto(lead.categoria_hotel),
    menores: !vacio(r.menores) || edadesDeTexto(lead.edades_menores).length > 0 || sinMenores(lead.edades_menores),
  };
  const out = ORDEN.filter((c) => c !== 'edades' && !tiene[c]);
  // Si dijo que viajan menores, lo primero son las edades.
  if (r.menores === 'si' && !(Array.isArray(r.edades) && r.edades.length) && !edadesDeTexto(lead.edades_menores).length) out.unshift('edades');
  return out;
}

// Lo que se guarda en el lead al contestar (sin pisar lo que ya tenía).
const CAMPO_LEAD = { destinos: 'destinos', fecha: 'fecha_viaje', dias: 'dias', personas: 'personas', hotel: 'categoria_hotel', edades: 'edades_menores' };
const VALOR_LEAD = { hotel: (v) => (HOTELES.find(([k]) => k === v) || [, v])[1], edades: (v) => v.join(', ') };

const parse = (s, d) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };

export async function interruptor(db) {
  const f = await db.prepare(`SELECT valor FROM setter_config WHERE clave = 'ia_arma_propuestas'`).first().catch(() => null);
  return !!f && f.valor === '1';
}

// Días del paquete que pidió desde la web ("Machu Picchu 2D/1N", "Trek Huayhuash 8D/7N", "· 2 Días"): así no se le
// pregunta lo que ya dijo. Solo mira los mensajes del lead que traen la referencia de la web (ref LL-…).
export function diasDePaquete(mensajes = []) {
  for (const m of mensajes) {
    if (m.direccion !== 'in' || m.tipo === 'nota') continue;
    const t = String(m.texto || '');
    if (!/\(ref LL-\d+\)/i.test(t)) continue;
    const x = t.match(/\b(\d{1,2})\s*D\s*\/\s*\d{1,2}\s*N\b/i) || t.match(/\b(\d{1,2})\s*d[ií]as?\b/i);
    const n = x ? Number(x[1]) : 0;
    if (n >= 1 && n <= 60) return n;
  }
  return null;
}

const ES_EQUIPO = (m) => m.autor === 'asesora_web' || m.autor === 'asesora_app';
// Una persona del equipo escribió en el chat (desde `desde`, si se pasa).
export const escribioEquipo = (mensajes = [], desde = '') => mensajes.some((m) => ES_EQUIPO(m) && (!desde || m.creado_en >= desde));

// Con datos para cotizar: sabe qué quiere ver y cuántos viajan.
export const tieneDatosDeViaje = (lead = {}) => !vacio(lead.destinos) && Number(lead.personas) > 0;

// La IA arma sola solo chats que no atiende una persona: si el equipo ya escribió o el lead ya tiene una propuesta,
// no arranca las preguntas (pedido de Lorenzo, 21/12/2026: a Diana y a Xavier, con propuesta, les preguntó el hotel).
export async function puedeArmar(db, mensajes, lead) {
  if (escribioEquipo(mensajes)) return false;
  if (!lead || !lead.id) return false;
  const p = await db.prepare('SELECT 1 AS hay FROM ct_propuestas WHERE lead_id = ? LIMIT 1').bind(lead.id).first().catch(() => null);
  return !p;
}

// El equipo tomó el chat mientras el bot preguntaba: las preguntas se dejan (no las toma el CRM).
export async function descartar(db, arm, ahora) {
  await db.prepare(`UPDATE ia_armados SET estado = 'descartado', campo = NULL, actualizado_en = ? WHERE id = ? AND estado = 'preguntando'`).bind(ahora, arm.id).run();
}

export async function armadoDe(db, convId) {
  try { return await db.prepare('SELECT * FROM ia_armados WHERE conversacion_id = ?').bind(convId).first(); }
  catch { return null; }   // sin la migración 090
}

// Arranca (o retoma) el armado de un chat, mirando si en los mensajes ya contó que viajan menores. Devuelve el texto de la primera pregunta, o null si ya está todo (queda 'completo').
export async function iniciar(db, conv, lead, ahora, mensajes = []) {
  const previo = await armadoDe(db, conv.id);
  if (previo && previo.estado !== 'preguntando') return null;   // ya se armó o se está armando
  const r = parse(previo && previo.respuestas_json, {});
  if (vacio(r.menores)) {
    if (sinMenores(lead.edades_menores)) r.menores = 'no';
    else if (faltanEdades(lead, mensajes)) r.menores = 'si';
  }
  const falta = faltantes(lead, r);
  const campo = falta[0] || null;
  await db.prepare(`INSERT INTO ia_armados (conversacion_id, lead_id, estado, campo, respuestas_json, creado_en, actualizado_en, completo_en)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(conversacion_id) DO UPDATE SET lead_id = excluded.lead_id, estado = excluded.estado, campo = excluded.campo, respuestas_json = excluded.respuestas_json, actualizado_en = excluded.actualizado_en, completo_en = excluded.completo_en`)
    .bind(conv.id, lead.id, campo ? 'preguntando' : 'completo', campo, JSON.stringify(r), ahora, ahora, campo ? null : ahora).run();
  return campo ? PREGUNTAS[campo] : null;
}

// El lead contestó mientras el armado pregunta. Devuelve:
//   { entendida: false }                      no se entendió: que conteste Claude y se repite la pregunta
//   { entendida: true, siguiente: '…' }        guardada; la próxima pregunta
//   { entendida: true, completo: true }        guardada y no falta nada
export async function responder(db, arm, lead, texto, ahora) {
  const valor = leerRespuesta(arm.campo, texto);
  if (valor === null) return { entendida: false, pregunta: PREGUNTAS[arm.campo] };
  const r = { ...parse(arm.respuestas_json, {}), [arm.campo]: valor };
  if (arm.campo === 'menores' && valor === 'no') r.edades = [];
  // Contó de paso que viajan menores ("2 adultos y 2 niños"): las edades se piden enseguida, salvo que ya las haya dicho.
  if (vacio(r.menores) && mencionaMenores(texto)) r.menores = 'si';
  let edadesNuevas = null;
  if (arm.campo !== 'edades' && r.menores === 'si' && !(r.edades && r.edades.length)) {
    const lista = arm.campo === 'menores' && /\d\s*(,|y|e)\s*\d/i.test(texto) ? edadesDeTexto(texto) : [];   // "Sí, 8 y 12"
    const e = edadesClaras(texto).length ? edadesClaras(texto) : lista;
    if (e.length) { r.edades = e; edadesNuevas = e; }
  }
  const falta = faltantes(lead, r);
  const campo = falta[0] || null;
  const sentencias = [
    db.prepare(`UPDATE ia_armados SET respuestas_json = ?, campo = ?, estado = ?, completo_en = ?, actualizado_en = ? WHERE id = ? AND estado = 'preguntando'`)
      .bind(JSON.stringify(r), campo, campo ? 'preguntando' : 'completo', campo ? null : ahora, ahora, arm.id),
  ];
  const guardar = (campo, valor) => {
    const col = CAMPO_LEAD[campo];
    if (!col || !lead || !lead.id) return;
    const v = VALOR_LEAD[campo] ? VALOR_LEAD[campo](valor) : valor;
    // Un "2 niños" guardado antes no es una edad: se reemplaza.
    const pisa = campo === 'edades' && !edadesDeTexto(lead.edades_menores).length ? 1 : 0;
    sentencias.push(db.prepare(`UPDATE leads SET ${col} = CASE WHEN ? = 1 OR ${col} IS NULL OR ${col} = '' THEN ? ELSE ${col} END, actualizado_en = ? WHERE id = ?`).bind(pisa, v, ahora, lead.id));
  };
  guardar(arm.campo, valor);
  if (edadesNuevas) guardar('edades', edadesNuevas);
  await db.batch(sentencias);
  return campo ? { entendida: true, siguiente: PREGUNTAS[campo] } : { entendida: true, completo: true };
}

export const NOTA_PREGUNTANDO = `[Nota del sistema, no la ve la persona: estás juntando los datos para armarle la propuesta y le hiciste una pregunta que todavía no contestó. Si pregunta algo, contéstalo en una o dos líneas, sin preguntas al final: la pregunta pendiente se le repite sola después de tu mensaje. No vuelvas a derivar.]`;
