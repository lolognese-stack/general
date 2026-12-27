// Un turno del setter: lo corre el Durable Object cuando suena la alarma de
// una conversación (después de la demora humana y del debounce).
//
// Guardas, en orden: kill switch → IA pausada en el chat → lo último no es
// del lead (nunca escribe dos veces seguidas) → ventana de 24 h cerrada →
// tope mensual. Después: transcribe notas de voz, elige quién atiende (jefe,
// especialista activo o reserva_web si vino de la web), corre Claude con las
// herramientas, y antes de mandar vuelve a mirar que el lead no haya escrito
// algo nuevo ni que una asesora haya tomado el chat mientras tanto.

import { ejecutar } from './herramientas.js';
import { modoFinde, turnoDelEquipo } from './contexto.js';
import { correrAgentes, clienteClaude, modeloDe } from './loop.js';
import { enviar } from '../enviar.js';
import { salidaDeRecurso } from '../recursos.js';
import { canalPara, horarioDe } from '../canal/simulado.js';
import { avisarDerivacion, avisarConsulta } from '../avisos.js';
import { PREGUNTAS, interruptor, armadoDe, iniciar, responder, NOTA_PREGUNTANDO, CIERRE, diasDePaquete, escribioEquipo, tieneDatosDeViaje, puedeArmar, descartar, faltanEdades, pideEdad, preguntasDe, sinPreguntas, esperarRespuesta, soloConfirma, NOTA_ARMANDO } from './preguntas.js';
const RE_AVISO_IA = /\b(IA|AI|inteligencia artificial|artificial intelligence|intelig[eê]ncia artificial|asistente virtual|virtual assistant|assistente virtual)\b/i;

// "Hola!\n\nTe cuento…" → ['Hola!', 'Te cuento…']. Máximo 3 burbujas: lo que
// sobra va en la última.
export function partirBurbujas(texto, max = 3) {
  const partes = String(texto || '').split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean);
  if (partes.length <= max) return partes;
  return [...partes.slice(0, max - 1), partes.slice(max - 1).join('\n\n')];
}

// Tiempo de "tipeo" entre burbujas.
export const pausaEntreBurbujas = (texto) => Math.min(6000, 1200 + String(texto).length * 30);

const textoDeLead = (m) => (m.tipo === 'audio' ? m.transcripcion : m.texto);

const dormirReal = (ms) => new Promise((r) => setTimeout(r, ms));

async function config(db) {
  const { results } = await db.prepare('SELECT clave, valor FROM setter_config').all();
  return Object.fromEntries(results.map((r) => [r.clave, r.valor]));
}

async function evento(db, conv, tipo, detalle, ahora) {
  await db.prepare('INSERT INTO setter_eventos (conversacion_id, lead_id, tipo, detalle, creado_en) VALUES (?, ?, ?, ?, ?)')
    .bind(conv.id, conv.lead_id, tipo, detalle ?? null, ahora).run();
}

const NOTA_ESCUCHA = `[Nota del sistema, no la ve la persona: ya derivaste este chat al equipo. Esto es lo que escribió después.
- Si solo agradece, confirma ("ok", "perfecto", un emoji), se despide o es un mensaje automático: no respondas nada (deja la respuesta vacía).
- Si pregunta algo que está en la base de conocimiento o el catálogo, contéstalo en una o dos líneas, sin pregunta al final (salvo la edad de los menores, si dice que viajan menores de 18 y no la sabemos). Si no está, dile que se lo confirman junto con la cotización.
- Si da un dato nuevo del viaje, guárdalo con completar_lead y confírmalo en una línea.
- Si pregunta algo concreto del viaje o da una fecha concreta, usa calificar con "si". No vuelvas a derivar. Es tu último mensaje en este chat.]`;

async function transcribirPendientes(env, canal, mensajes) {
  if (!env.AI) return;
  for (const m of mensajes) {
    if (m.direccion !== 'in' || m.tipo !== 'audio' || m.transcripcion || !m.media_key?.startsWith('meta:')) continue;
    try {
      const archivo = await canal.downloadMedia(m.media_key.slice(5));
      const r = await env.AI.run('@cf/openai/whisper-large-v3-turbo', {
        audio: { body: archivo.body, contentType: 'audio/ogg' },
      });
      const texto = String(r?.text || '').trim();
      if (texto) {
        await env.DB.prepare('UPDATE wa_mensajes SET transcripcion = ? WHERE id = ?').bind(texto, m.id).run();
        m.transcripcion = texto;
      }
    } catch (e) {
      await env.DB.prepare('INSERT INTO setter_eventos (conversacion_id, tipo, detalle, creado_en) VALUES (?, ?, ?, ?)')
        .bind(m.conversacion_id, 'error_transcripcion', String(e.message || e).slice(0, 300), new Date().toISOString()).run();
    }
  }
}

async function promptPublicado(db, agenteId) {
  return db.prepare(`SELECT * FROM setter_prompts WHERE agente_id = ? AND estado = 'publicado' ORDER BY version DESC LIMIT 1`).bind(agenteId).first();
}

function elegirAgente(agentes, conv, lead, yaHabloIa) {
  const activos = agentes.filter((a) => a.activo);
  if (conv.agente_activo) {
    const a = activos.find((x) => x.clave === conv.agente_activo);
    if (a) return a;
  }
  // Viene de un paquete de la web: ya sabe qué quiere, va directo a reserva_web.
  if (!yaHabloIa && lead.codigo_web) {
    const rw = activos.find((x) => x.clave === 'reserva_web' && x.rol === 'especialista');
    if (rw) return rw;
  }
  return activos.find((x) => x.rol === 'jefe') || null;
}

// De día, la IA espera `esperaMin` minutos a que conteste el equipo, contados desde el
// primer mensaje del lead sin respuesta. Si ya viene hablando en este chat (escribió
// hace menos de VENTANA_IA_ACTIVA_MIN) sigue sin esperar. Devuelve los ms que faltan.
const VENTANA_IA_ACTIVA_MIN = 60;
// De noche la IA no retoma un chat si una persona le escribió al lead hace menos de esto.
const PERSONA_RECIENTE_MIN = 120;
export function esperaDelEquipo(mensajes, esperaMin, t0) {
  const ahora = Date.parse(t0);
  const ultimaIa = [...mensajes].reverse().find((m) => m.autor === 'ia');
  if (ultimaIa && ahora - Date.parse(ultimaIa.creado_en) < VENTANA_IA_ACTIVA_MIN * 60000) return 0;
  let i = mensajes.length;
  while (i > 0 && mensajes[i - 1].direccion === 'in') i--;
  if (i === mensajes.length) return 0;
  return Math.max(0, Date.parse(mensajes[i].creado_en) + esperaMin * 60000 - ahora);
}

// Botón general de la web (home, Nosotros, guía): "Hola Luna Llena, quiero armar
// mi viaje… (ref LL-######)". Si es lo único que hay en el chat, no contesta
// Claude: sale el saludo fijo de Lorenzo con el link al formulario. Pedido de
// Lorenzo 11/12/2026. Los botones de tours/paquetes ("quiero reservar…",
// "quiero cotizar…") siguen con la IA.
// Cuatro mensajes separados, con pausa de "tipeo" entre uno y otro.
export const SALUDO_WEB_GENERAL = [
  'Hola que tal!',
  'Mi nombre es Lorenzo de Luna Llena Travel, un gusto',
  'Buenisimo te comparto este link para que nos cuentes mas de tu viaje y podamos ayudarte a armarlo',
  'https://lunallenatravel.vercel.app/cotizar/',
];
// Fuera del horario del equipo (fin de semana y noches de semana) no se presenta como Lorenzo: es la asistente
// virtual, igual que la IA fuera de horario (pedidos de Lorenzo, 21/12/2026: un domingo salió "Mi nombre es Lorenzo";
// después, que las noches de semana también). Pasada la medianoche dice "hoy a las 8".
export function saludoWeb(finde) {
  if (!finde || finde.deDia) return SALUDO_WEB_GENERAL;
  const quien = `${finde.nombre ? finde.nombre + ', ' : ''}la asistente virtual de ${finde.marca}`;
  const c = finde.cuando || (finde.hasta === 'lunes' ? 'el lunes' : 'mañana');
  const cuando = c === 'hoy' ? `hoy a las ${finde.hora || 8}` : c;
  return [
    'Hola que tal!',
    `Soy ${quien}. Hasta ${cuando}, que una persona del equipo pueda contestarte, vas a estar hablando conmigo.`,
    'Te comparto este link para que nos cuentes mas de tu viaje y podamos ayudarte a armarlo',
    SALUDO_WEB_GENERAL[SALUDO_WEB_GENERAL.length - 1],
  ];
}
// De día el saludo espera 2 min a que conteste el equipo (el resto, SETTER_ESPERA_EQUIPO_MIN).
export const ESPERA_SALUDO_WEB_MIN = 2;
const RE_BOTON_WEB_GENERAL = /quiero armar mi viaje[^\n]*\(ref LL-\d{6}\)\s*$/i;
export function esBotonWebGeneral(mensajes) {
  const reales = mensajes.filter((m) => m.tipo !== 'nota');
  return reales.length === 1 && reales[0].direccion === 'in' && RE_BOTON_WEB_GENERAL.test(String(reales[0].texto || '').trim());
}

// Devuelve un string con lo que pasó (para tests y setter_eventos).
export async function correrTurno(env, canal, convId, { claude = null, dormir = dormirReal, ahora = () => new Date().toISOString() } = {}) {
  const db = env.DB;
  const t0 = ahora();
  const conv = await db.prepare('SELECT * FROM wa_conversaciones WHERE id = ?').bind(convId).first();
  if (!conv) return 'sin_conversacion';
  const cfg = await config(db);
  if (cfg.kill_switch === '1') return 'kill_switch';
  canal = canalPara(canal, conv.wa_id);
  const { envH, hora } = horarioDe(env, conv, cfg, t0);   // los chats de prueba eligen su horario
  // De día contesta el equipo; con SETTER_ESPERA_EQUIPO_MIN la IA entra si pasa ese tiempo sin respuesta.
  const diaEquipo = turnoDelEquipo(envH, hora);
  const esperaMin = Number(envH.SETTER_ESPERA_EQUIPO_MIN) || 0;
  if (diaEquipo && !esperaMin) return 'horario_equipo';
  // Con SETTER_SOLO_NOCHE, de noche la IA retoma los chats que de día
  // atendió una persona desde el celular (no los derivados ni los pausados a mano).
  const retoma = !diaEquipo && !conv.ia_activa && !!envH.SETTER_SOLO_NOCHE && conv.ia_pausa_motivo === 'asesora_respondio';
  if (!conv.ia_activa && !retoma) return 'pausada';

  const mensajes = (await db.prepare(
    `SELECT * FROM (SELECT * FROM wa_mensajes WHERE conversacion_id = ? AND tipo <> 'nota' ORDER BY creado_en DESC, id DESC LIMIT 60) ORDER BY creado_en, id`
  ).bind(conv.id).all()).results;
  const ultimo = mensajes[mensajes.length - 1];
  if (!ultimo || ultimo.direccion !== 'in') return 'nada_que_responder';
  // Si una persona del equipo escribió hace poco, está atendiendo ella: de
  // noche la IA no le pisa la charla aunque sea "su" horario.
  if (retoma) {
    const ultimaPersona = [...mensajes].reverse().find((m) => m.autor === 'asesora_web' || m.autor === 'asesora_app');
    if (ultimaPersona && Date.parse(t0) - Date.parse(ultimaPersona.creado_en) < PERSONA_RECIENTE_MIN * 60000) return 'pausada_persona_reciente';
  }
  if (!conv.ventana_hasta || conv.ventana_hasta <= t0) return 'ventana_cerrada';
  // La IA arma la propuesta sola (interruptor ia_arma_propuestas): si el bot le hizo una pregunta numerada y espera
  // respuesta, la contesta sin esperar al equipo. Ver preguntas.js.
  const armaIa = await interruptor(db);
  const arm = armaIa ? await armadoDe(db, conv.id) : null;
  let preguntando = !!(arm && arm.estado === 'preguntando' && arm.campo);
  // Si una persona del equipo escribió después de la pregunta, el chat es suyo: la pregunta queda sin efecto.
  if (preguntando && escribioEquipo(mensajes, arm.creado_en)) {
    await descartar(db, arm, t0);
    await evento(db, conv, 'ia_armado_descartado', 'el equipo escribió en el chat mientras el bot preguntaba', t0);
    preguntando = false;
  }
  if (diaEquipo && !preguntando) {
    const falta = esperaDelEquipo(mensajes, esBotonWebGeneral(mensajes) ? ESPERA_SALUDO_WEB_MIN : esperaMin, t0);
    if (falta > 0) return 'esperando_equipo:' + falta;   // el Durable Object vuelve a sonar entonces
  }
  if (retoma) {
    await db.prepare('UPDATE wa_conversaciones SET ia_activa = 1, ia_pausa_motivo = NULL, actualizado_en = ? WHERE id = ?').bind(t0, conv.id).run();
    await evento(db, conv, 'reanuda', 'fuera del horario del equipo: la IA retoma el chat', t0);
    conv.ia_activa = 1; conv.ia_pausa_motivo = null;
  }

  if (esBotonWebGeneral(mensajes)) {
    if (ultimo.provider_id) canal.markRead(ultimo.provider_id, { escribiendo: true }).catch(() => {});
    const saludo = saludoWeb(modoFinde(envH, hora, mensajes));
    for (let i = 0; i < saludo.length; i++) {
      if (i > 0) await dormir(pausaEntreBurbujas(saludo[i]));
      await enviar(env, canal, { conversacionId: conv.id, texto: saludo[i], autor: 'ia', agenteClave: 'luna' }, ahora());
    }
    await evento(db, conv, 'saludo_web', `botón general de la web: saludo fijo${saludo === SALUDO_WEB_GENERAL ? '' : ' (asistente virtual, fuera de horario)'} con link a /cotizar/`, ahora());
    return 'saludo_web';
  }

  const mes = t0.slice(0, 7);
  const uso = await db.prepare('SELECT respuestas_ia, tope FROM setter_uso WHERE mes = ?').bind(mes).first();
  const tope = uso?.tope ?? (cfg.tope_mensual ? Number(cfg.tope_mensual) : null);
  if (tope && (uso?.respuestas_ia || 0) >= tope) {
    await db.prepare('UPDATE wa_conversaciones SET espera_persona = 1, actualizado_en = ? WHERE id = ?').bind(t0, conv.id).run();
    await evento(db, conv, 'tope_mensual', `${uso?.respuestas_ia || 0}/${tope} respuestas en ${mes}`, t0);
    return 'tope';
  }

  if (!env.ANTHROPIC_API_KEY && !claude) {
    await evento(db, conv, 'sin_api_key', 'falta ANTHROPIC_API_KEY en el Worker', t0);
    return 'sin_api_key';
  }

  const lead = conv.lead_id ? await db.prepare('SELECT * FROM leads WHERE id = ?').bind(conv.lead_id).first() : null;
  if (!lead) return 'sin_lead';
  await transcribirPendientes(env, canal, mensajes);

  // Lo que escribió después de nuestro último mensaje. Por id y no por hora: la de WhatsApp puede venir corrida.
  const ultimoNuestro = Math.max(0, ...mensajes.filter((m) => m.direccion === 'out').map((m) => m.id));
  const sinContestar = mensajes.filter((m) => m.direccion === 'in' && m.id > ultimoNuestro);

  // Respuesta a una pregunta numerada: se lee sin IA. Si no se entiende, contesta Claude y la pregunta se repite al final.
  let notaPreguntas = null, repetir = null;
  if (preguntando) {
    const pendientes = sinContestar.map(textoDeLead);
    const r = await responder(db, arm, lead, pendientes.length ? pendientes : textoDeLead(ultimo), t0);
    const textoLead = pendientes.join(' / ');
    if (r.entendida) {
      if (ultimo.provider_id) canal.markRead(ultimo.provider_id, { escribiendo: true }).catch(() => {});
      await dormir(pausaEntreBurbujas(r.siguiente || CIERRE));
      await enviar(env, canal, { conversacionId: conv.id, texto: r.siguiente || CIERRE, autor: 'ia', agenteClave: conv.agente_activo || 'luna' }, ahora());
      await evento(db, conv, r.completo ? 'ia_armado_completo' : 'ia_armado_respuesta', `${arm.campo}: ${String(textoLead || '').slice(0, 80)}`, ahora());
      return r.completo ? 'armado_completo' : 'pregunta:' + arm.campo;
    }
    notaPreguntas = NOTA_PREGUNTANDO; repetir = r.pregunta;
  }

  // Ya se le dijo que la propuesta va en camino: a un "gracias" no se le contesta, y a lo demás sin volver a cerrar.
  const armando = !!(arm && ['completo', 'armando', 'armada'].includes(arm.estado));
  if (armando) {
    if (sinContestar.length && sinContestar.every((m) => m.tipo === 'reaction' || (['text', 'audio'].includes(m.tipo) && soloConfirma(textoDeLead(m))))) {
      await evento(db, conv, 'sin_respuesta_cortesia', String(textoDeLead(ultimo) || '').slice(0, 80), t0);
      return 'solo_confirma';
    }
    notaPreguntas = NOTA_ARMANDO;
  }

  const [agentes, recursos, conocimiento] = await Promise.all([
    db.prepare('SELECT * FROM setter_agentes ORDER BY id').all().then((r) => r.results),
    db.prepare('SELECT * FROM setter_recursos WHERE activo = 1 ORDER BY etiqueta').all().then((r) => r.results),
    db.prepare('SELECT * FROM setter_conocimiento WHERE activo = 1 ORDER BY titulo').all().then((r) => r.results),
  ]);
  const yaHabloIa = mensajes.some((m) => m.autor === 'ia');
  let agente = elegirAgente(agentes, conv, lead, yaHabloIa);
  if (!agente) {
    await evento(db, conv, 'sin_agente', 'no hay agente jefe activo', t0);
    return 'sin_agente';
  }

  // "Escribiendo…" mientras piensa. Si Meta no lo acepta, sigue igual.
  if (ultimo.provider_id) canal.markRead(ultimo.provider_id, { escribiendo: true }).catch(() => {});

  // Ya derivado: la IA lee el mensaje siguiente del lead, lo contesta solo si
  // hace falta (preguntas o datos nuevos; ante gracias/ok calla) y se calla.
  const escucha = lead.ia_estado === 'derivado' && !preguntando;
  const ctx = { db, conv, lead, agente, agentes, recursos, ahora: t0, salidas: [], estado: {} };
  const res = await correrAgentes({
    cliente: claude || clienteClaude(env), modelo: modeloDe(env, cfg), agente, agentes, recursos, conocimiento,
    conv, lead, mensajes, yaHabloIa, ctx, ejecutar, promptDe: (a) => promptPublicado(db, a.id),
    notaFinal: escucha ? NOTA_ESCUCHA : notaPreguntas, finde: modoFinde(envH, hora, mensajes),
    pedirEdades: !preguntando && faltanEdades(lead, mensajes),   // si está preguntando, la edad la pide preguntas.js
  });
  if (res.agente && res.agente.clave !== conv.agente_activo) {
    await db.prepare('UPDATE wa_conversaciones SET agente_activo = ? WHERE id = ?').bind(res.agente.clave, conv.id).run();
  }
  // Después del turno de escucha la IA se calla, haya salido bien o no.
  const cerrarEscucha = async () => {
    if (!escucha) return;
    await db.prepare(`UPDATE wa_conversaciones SET ia_activa = 0, ia_pausa_motivo = 'handoff', actualizado_en = ? WHERE id = ? AND ia_activa = 1`).bind(ahora(), conv.id).run();
    await evento(db, conv, 'pausa', 'derivado: la IA ya leyó el mensaje siguiente a la derivación', ahora());
  };
  if (res.error) {
    await cerrarEscucha();
    if (res.error !== 'sin_prompt') {
      await db.prepare('UPDATE wa_conversaciones SET espera_persona = 1, actualizado_en = ? WHERE id = ?').bind(t0, conv.id).run();
    }
    await evento(db, conv, res.error === 'rechazo' ? 'rechazo' : res.error, res.detalle, t0);
    return res.error;
  }
  agente = res.agente;
  const texto = res.texto;

  // ¿Cambió algo mientras Claude pensaba? Un mensaje nuevo del lead → el
  // turno siguiente responde todo junto. Una asesora tomó el chat → silencio.
  const nuevo = await db.prepare(`SELECT id FROM wa_mensajes WHERE conversacion_id = ? AND direccion = 'in' AND id > ? LIMIT 1`).bind(conv.id, ultimo.id).first();
  if (nuevo) {
    await evento(db, conv, 'turno_descartado', 'el lead escribió mientras se armaba la respuesta', ahora());
    return 'descartado_mensaje_nuevo';
  }
  const ahoraConv = await db.prepare('SELECT ia_activa, ia_pausa_motivo FROM wa_conversaciones WHERE id = ?').bind(conv.id).first();
  if (!ahoraConv.ia_activa && !ctx.estado.derivado && !ctx.estado.descartado) {
    await evento(db, conv, 'turno_descartado', `la IA se pausó durante el turno (${ahoraConv.ia_pausa_motivo})`, ahora());
    return 'descartado_pausa';
  }

  // ¿Detrás de esta respuesta va una pregunta numerada? Entonces la respuesta sale sin preguntas propias: una por vez.
  // Arranca al derivar, al consultar al equipo o cuando el chat ya dice qué quiere ver y cuántos viajan
  // (el domingo 20/12 la IA consultó disponibilidad o mandó opciones y nunca derivó: no se armó ninguna).
  let motivoArmado = null, fresco = lead;
  if (armaIa && !arm && !escucha) {
    fresco = (await db.prepare('SELECT * FROM leads WHERE id = ?').bind(lead.id).first()) || lead;
    motivoArmado = ctx.estado.derivado ? 'derivó' : ctx.estado.consulta ? 'consultó al equipo' : tieneDatosDeViaje(fresco) ? 'tiene destino y personas' : null;
    // Preguntó si trae itinerario o si le gusta lo que le ofreció: esa respuesta se espera (una vez).
    if (motivoArmado === 'tiene destino y personas' && esperarRespuesta(texto, mensajes)) motivoArmado = null;
    if (motivoArmado && !(await puedeArmar(db, mensajes, fresco))) motivoArmado = null;
  }
  // La edad de los menores la pide Claude dentro de su respuesta: esa pregunta queda.
  const quitar = (repetir || motivoArmado) && !pideEdad(preguntasDe(texto).join(' '));
  const soloPreguntaba = quitar && !sinPreguntas(texto);

  let burbujas = partirBurbujas(quitar ? sinPreguntas(texto) : texto);
  if (agente.aviso_ia_marca && !yaHabloIa && burbujas.length && !RE_AVISO_IA.test(burbujas[0])) {
    burbujas = [`Hola, soy el asistente virtual con IA de ${agente.aviso_ia_marca}.`, ...burbujas];
  }

  let enviados = 0;
  // Entre burbuja y burbuja se fija si alguien tocó "Pausar IA" o escribió a
  // mano: en ese caso corta ahí y no manda el resto.
  const sigueActiva = async () => ctx.estado.derivado || ctx.estado.descartado ||
    !!(await db.prepare('SELECT ia_activa FROM wa_conversaciones WHERE id = ?').bind(conv.id).first())?.ia_activa;
  let cortada = false;
  for (let i = 0; i < burbujas.length; i++) {
    if (i > 0) {
      await dormir(pausaEntreBurbujas(burbujas[i]));
      if (!(await sigueActiva())) { cortada = true; break; }
    }
    await enviar(env, canal, { conversacionId: conv.id, texto: burbujas[i], autor: 'ia', agenteClave: agente.clave }, ahora());
    enviados++;
  }
  if (cortada) await evento(db, conv, 'turno_cortado', `pausada a mitad de respuesta: se mandaron ${enviados} de ${burbujas.length} mensajes`, ahora());
  for (const { recurso: rec } of cortada ? [] : ctx.salidas) {
    await dormir(1500);
    if (!(await sigueActiva())) break;
    try {
      const salida = await salidaDeRecurso(env, canal, rec);
      await enviar(env, canal, { conversacionId: conv.id, autor: 'ia', agenteClave: agente.clave, recursoId: rec.id, ...salida }, ahora());
    } catch (e) {
      await evento(db, conv, 'error_recurso', `@${rec.etiqueta}: ${String(e.message || e).slice(0, 300)}`, ahora());
      continue;
    }
    enviados++;
  }
  // La IA arma la propuesta: repite la pregunta que quedó sin contestar, o al derivar arranca las preguntas de lo que falta.
  if (!cortada && armaIa) {
    let pregunta = null;
    // Claude pudo haber guardado la respuesta o el lead haber contado algo (viajan niños): se vuelve a mirar qué falta.
    if (repetir) pregunta = (await iniciar(db, conv, lead, ahora(), mensajes)) || CIERRE;
    if (!pregunta && motivoArmado) {
      const dias = Number(fresco.dias) > 0 ? null : diasDePaquete(mensajes);
      if (dias) {
        await db.prepare('UPDATE leads SET dias = ?, actualizado_en = ? WHERE id = ?').bind(dias, ahora(), fresco.id).run();
        fresco = { ...fresco, dias };
      }
      pregunta = await iniciar(db, conv, fresco, ahora(), mensajes).catch(() => null);
      await evento(db, conv, 'ia_armado_inicio', `${motivoArmado}: ${pregunta ? 'pregunta lo que falta' : 'tiene todos los datos'}`, ahora());
      // Ya estaba todo y la respuesta era solo una pregunta: se cierra, para no dejarlo sin respuesta.
      if (!pregunta && soloPreguntaba) pregunta = CIERRE;
      // Si la respuesta de recién ya pidió la edad, no se repite: queda esperando esa respuesta.
      if (pregunta === PREGUNTAS.edades && pideEdad(texto)) pregunta = null;
    }
    if (pregunta && (await sigueActiva())) {
      await dormir(pausaEntreBurbujas(pregunta));
      await enviar(env, canal, { conversacionId: conv.id, texto: pregunta, autor: 'ia', agenteClave: agente.clave }, ahora());
      enviados++;
    }
  }

  if (ctx.estado.derivado) {
    const r = await avisarDerivacion(env, conv, lead).catch((e) => 'mail_error: ' + e.message);
    if (r !== 'sin_mail') await evento(db, conv, 'aviso_derivacion', r, ahora());
  }
  await cerrarEscucha();
  if (ctx.estado.consulta) {
    const r = await avisarConsulta(env, conv, lead, ctx.estado.consulta).catch((e) => 'mail_error: ' + e.message);
    if (r !== 'sin_mail') await evento(db, conv, 'aviso_consulta', r, ahora());
  }
  if (enviados) {
    await db.prepare(
      `INSERT INTO setter_uso (mes, respuestas_ia) VALUES (?, 1) ON CONFLICT(mes) DO UPDATE SET respuestas_ia = respuestas_ia + 1`
    ).bind(mes).run();
  }
  return enviados ? `respondio:${agente.clave}:${enviados}` : `sin_texto:${agente.clave}`;
}
