// La IA arma pedidos y propuestas sola (Plan B, parte 2). Interruptor: setter_config.ia_arma_propuestas ('0' = apagado).
//
// El bot (setter-worker/src/agente/preguntas.js) pregunta lo que falta con opciones numeradas y deja el chat en
// ia_armados.estado = 'completo'. Acá se arma, UN PASO POR LLAMADA (D1 gratis: 50 consultas por invocación). Lo llama
// el Worker app-avisos cada minuto (POST /api/app/ia-armado), aparte del tick de avisos:
//   datos      lee el chat con Haiku (wa-radar.js) y junta todo: respuestas numeradas > formulario/lead > chat. Plan del Pre-pedido.
//   pedido     pedido + cotización desde el plan (crearPedido, sin IA).
//   propuesta  propuesta con textos de Sonnet 5.5, esfuerzo medio (las del equipo siguen en bajo). Queda ia_pendiente = 1.
//   envio      noche (lun a sáb 21:00-22:00 y 00:01-8:00, domingo todo el día, hora de Perú): publica y la manda con el aviso.
//              De 22 a 24 espera al equipo (decisión del dueño, 18/12: antes era de 21 a 24).
//              De día, o si algo quedó sin definir (cerrarPlan): no publica ni manda nada; avisa al equipo para que la revise.
// Si falta un dato o algo da error, no arma: el chat queda en rojo para una persona y se avisa al celular.
//
// Aprobación: aprobarPropuestaIa() saca el aviso y el "Precio estimado" (la página se dibuja en vivo con ia_pendiente) y,
// si ya se le había mandado, le avisa al cliente con el mismo link.

import { claudeJson, registrarTokens, MODELO_RADAR } from './claude.js';
import { ESQUEMA, promptSistema, mensajeUsuario, chatComoTexto, armarReporteWa, HOTEL_A_COTIZADOR } from './wa-radar.js';
import { enPeru } from './radar.js';
import { precargarPlan, leerPlan, revisarPlan, trasladoDelDia, coberturaDe, NIVELES } from './ct-plan.js';
import { candidatosDe, buscarTour, esMapiConNoche } from './ct-armado.js';
import { cargarCatalogo, cargarWeb, cargarRutas, crearPedido } from './ct-cotizaciones.js';
import { generarPropuesta, publicarPropuesta, enviarPropuesta } from './ct-propuestas.js';
import { avisar } from './push.js';
import { proximaFecha, excursionDe, esAguasCalientes, norm } from './ct-lugares.js';

export const POR = 'IA';
const APP = '/panel-4c1f6a?app=1';
const MAX_INTENTOS = 3;
const DIAS_LIBRES_MAX = 2;   // con más días vacíos la propuesta se arma, pero la completa una persona antes de mandarla
const parse = (s, d) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
const vacio = (v) => v === null || v === undefined || String(v).trim() === '';

export async function interruptor(env) {
  const f = await env.DB.prepare(`SELECT valor FROM setter_config WHERE clave = 'ia_arma_propuestas'`).first().catch(() => null);
  return !!f && f.valor === '1';
}

// ---------- hora de Perú ----------
// { dow: 0 domingo … 6 sábado, min: minutos desde las 00:00 } en Lima (UTC-5, sin horario de verano).
export function horaPeru(fecha = new Date()) {
  const x = new Date(fecha.getTime() - 5 * 3600e3);
  return { dow: x.getUTCDay(), min: x.getUTCHours() * 60 + x.getUTCMinutes(), iso: x.toISOString().slice(0, 10) };
}
// Se manda solo: lunes a sábado de 21:00 a 22:00 y de 00:01 a 8:00, y domingo todo el día. De 22 a 24 espera al equipo.
export function esMadrugada(fecha = new Date()) {
  const { dow, min } = horaPeru(fecha);
  return dow === 0 || (min >= 1 && min < 8 * 60) || (min >= 21 * 60 && min < 22 * 60);
}
// Cuándo la aprueba un agente: madrugada de lunes a sábado, ese día a las 9; de 21 a 22, al día siguiente;
// domingo o sábado a la noche, el lunes a las 9.
export function cuandoSeAprueba(fecha = new Date()) {
  const { dow, min } = horaPeru(fecha);
  if (dow === 0 || (dow === 6 && min >= 21 * 60)) return 'el lunes a las 9';
  return min >= 21 * 60 ? 'mañana a las 9' : 'hoy a las 9';
}

// ---------- textos al cliente (sin "¿" ni "¡") ----------
export function mensajeMadrugada(nombre, link, fecha = new Date()) {
  return `Hola ${nombre}! Te armamos una primera propuesta de tu viaje 🌕\n\n${link}\n\nOjo: la preparó nuestra IA, así que es una maqueta y puede tener algún error. Un agente la revisa y la aprueba ${cuandoSeAprueba(fecha)}; ahí te confirmamos el precio y ya puedes reservar.`;
}
export function mensajeAprobada(nombre, link) {
  return `Hola ${nombre}! Ya revisamos tu propuesta y quedó aprobada ✅\n\n${link}\n\nYa puedes reservar desde el mismo link. Cualquier duda o cambio, me escribes por aquí.`;
}

// ---------- datos ----------
const MESES = { ene: 1, enero: 1, feb: 2, febrero: 2, mar: 3, marzo: 3, abr: 4, abril: 4, may: 5, mayo: 5, jun: 6, junio: 6, jul: 7, julio: 7, ago: 8, agosto: 8, sep: 9, set: 9, septiembre: 9, setiembre: 9, oct: 10, octubre: 10, nov: 11, noviembre: 11, dic: 12, diciembre: 12 };
const dos = (n) => String(n).padStart(2, '0');
// "14 de marzo", "14 marzo 2027", "14/3", "14/03/27", "2027-03-14" → YYYY-MM-DD (la próxima vez que ocurra). null si no hay día y mes.
export function fechaDeTexto(t, hoy) {
  const s = String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  let m = s.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (m) return proximaFecha(`${m[1]}-${m[2]}-${m[3]}`, hoy).fecha;
  let d, mes, anio = null;
  const conMes = (re, iMes, iDia, iAnio) => [...s.matchAll(re)].map((x) => ({ d: Number(x[iDia]), mes: MESES[x[iMes]], anio: x[iAnio] ? Number(x[iAnio]) : null })).filter((x) => x.mes);
  // "11 al 15 de enero", "23 o 24 de enero", "14 de marzo" → el primer día. Si no, "Enero 04-10" (pero no "abril 5 días").
  const hallado = conMes(/\b(\d{1,2})(?:\s*(?:-|–|al?|y|o|hasta)\s*(?:el\s+)?\d{1,2})?\s*(?:de\s+)?([a-z]{3,10})\b(?:\s*(?:de|del)?\s*(\d{4}))?/g, 2, 1, 3)[0]
    || conMes(/\b([a-z]{3,10})\s*:?\s+(?:del?\s+)?(\d{1,2})\b(?!\s*(?:dias?|noches?|personas?|pax|adultos?|pasajeros?))(?:\s*(?:-|–|al?|y|o|hasta)\s*(?:el\s+)?\d{1,2}\b)?(?:\s*(?:de|del|,)?\s*(\d{4}))?/g, 1, 2, 3)[0];
  if (hallado) ({ d, mes, anio } = hallado);
  else {
    m = s.match(/\b(\d{1,2})\s*[/.-]\s*(\d{1,2})(?:\s*[/.-]\s*(\d{2,4}))?\b/);
    if (!m) return null;
    d = Number(m[1]); mes = Number(m[2]); anio = m[3] ? Number(m[3].length === 2 ? '20' + m[3] : m[3]) : null;
  }
  if (!(d >= 1 && d <= 31 && mes >= 1 && mes <= 12)) return null;
  const base = hoy || horaPeru().iso;
  const iso = `${anio || base.slice(0, 4)}-${dos(mes)}-${dos(d)}`;
  if (Number.isNaN(Date.parse(iso + 'T12:00:00Z'))) return null;
  return anio ? iso : proximaFecha(iso, base).fecha;
}

// El nivel de hotel que ya está en el lead (texto libre) → del cotizador. Mismo criterio que el panel (ibCategoriaHotel).
export function nivelDeLead(v) {
  const s = String(v || '').toLowerCase();
  if (!s.trim()) return null;
  if (/sin hotel|sin_hotel|airbnb|propio|ya tengo|ya tenemos/.test(s)) return 'sin_hotel';
  if (/econ|b[aá]sic|hostal|3\s*(\*|★|estrellas?)|barat/.test(s)) return 'economico';
  if (/prem|lujo|superior|5\s*(\*|★|estrellas?)|4\s*(\*|★|estrellas?)/.test(s)) return 'premium';
  if (/confort|intermed|medio/.test(s)) return 'confort';
  return null;
}
const edades = (v) => (Array.isArray(v) ? v : String(v || '').match(/\d{1,2}/g) || []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 17);

// Destinos [{ciudad, noches}] desde un texto ("Cusco y Machu Picchu"): mismo reparto que el panel (ibDestinosPedido).
export function destinosDeTexto(texto, dias) {
  // "Puno (Ruta del Sol 6D/5N)": sin lo que va entre paréntesis ni la duración.
  const nombres = String(texto || '').replace(/\([^)]*\)/g, ' ').replace(/\b\d{1,2}\s*D\s*[/-]?\s*\d{1,2}\s*N\b/gi, ' ').split(/[,;·/+>→]|\s+y\s+|\s+-\s+/).map((x) => x.replace(/^otro:\s*/i, '').trim()).filter(Boolean).slice(0, 8);
  if (!nombres.length) return [];
  const noches = dias ? Math.max(0, dias - 1) : nombres.length;
  const base = Math.floor(noches / nombres.length), resto = noches % nombres.length;
  return nombres.map((c, i) => ({ ciudad: c, noches: base + (i < resto ? 1 : 0) }));
}

// Junta todo. Manda: lo que contestó con número (r) > lo que dice el chat (v, Haiku) > el lead (formulario).
// Devuelve { faltan: [...], datos } con los datos que pide el pedido.
// `paquete`: la ficha de la web que pidió (paqueteDelChat): trae los días y qué se conoce.
export function combinar({ r = {}, lead = {}, v = null, hoy, paquete = null }) {
  const viaje = v || {};
  const dias = Number(r.dias) || Number(viaje.dias_max) || Number(lead.dias) || (paquete && Number(paquete.dias)) || null;
  const personas = Number(r.personas) || Number(viaje.personas) || Number(lead.personas) || null;
  const fechaChat = viaje.fecha && viaje.fecha.precision === 'exacta' && /^\d{4}-\d{2}-\d{2}$/.test(viaje.fecha.desde || '') ? viaje.fecha.desde : null;
  const fecha = fechaDeTexto(r.fecha, hoy) || fechaChat || fechaDeTexto(lead.llegada, hoy) || fechaDeTexto(lead.fecha_viaje, hoy);
  let nivel = r.hotel || null;
  if (!nivel && viaje.alojamiento_propio) nivel = 'sin_hotel';
  if (!nivel && viaje.hotel && HOTEL_A_COTIZADOR[viaje.hotel]) nivel = HOTEL_A_COTIZADOR[viaje.hotel];
  if (!nivel) nivel = nivelDeLead(lead.categoria_hotel);
  let menores = null;
  if (r.menores === 'no') menores = [];
  else if (Array.isArray(r.edades) && r.edades.length) menores = edades(r.edades);
  else if (edades(lead.edades_menores).length) menores = edades(lead.edades_menores);
  else if (viaje.menores && viaje.menores.viajan === 'No') menores = [];
  else if (viaje.menores && viaje.menores.viajan === 'Sí' && viaje.menores.edades && viaje.menores.edades.length) menores = edades(viaje.menores.edades);
  // Destinos: el día por día que contó en el chat manda; si no, lo que contestó; si no, el chat; si no, el lead.
  const ruta = viaje.ruta && viaje.ruta.destinos && viaje.ruta.destinos.length ? viaje.ruta : null;
  const textoDest = !vacio(r.destinos) ? r.destinos : (viaje.destinos && viaje.destinos.length ? viaje.destinos.join(', ') : lead.destinos);
  const destinos = ruta && vacio(r.destinos) ? ruta.destinos : destinosDeTexto(textoDest, dias);
  const excursiones = ruta && vacio(r.destinos) ? ruta.excursiones || [] : [];

  const faltan = [];
  if (!destinos.length && !paquete) faltan.push('qué quiere conocer');
  if (!fecha) faltan.push('fecha de llegada');
  if (!dias) faltan.push('cuántos días');
  if (!personas) faltan.push('cuántos pasajeros');
  if (!nivel || ![...NIVELES, 'sin_hotel'].includes(nivel)) faltan.push('nivel de hotel');
  if (menores === null) faltan.push('si viajan menores');
  if (personas && menores && menores.length >= personas) faltan.push('cuántos adultos viajan');
  return {
    faltan,
    datos: { destinos, excursiones, dias, personas, fecha_inicio: fecha, categoria_hotel: nivel, menores: menores || [], adultos: personas && menores ? personas - menores.length : null },
  };
}

// ---------- el plan sin una persona que lo complete ----------
// Lo que el cliente nombra como destino muchas veces es un tour ("Machu Picchu", "Titicaca", "Montaña de Colores"), no una
// ciudad donde dormir. En el panel lo acomoda una persona; acá pasa a excursión y sus noches van a la ciudad de donde sale.
// Entre el 20 y el 27/12/2026 los 7 armados con datos completos fallaron por esto ("elegí cómo va de Cusco a Machu Picchu").
export function ubicarLugares({ destinos = [], excursiones = [], dias = null, sinHotel = false }, candidatos = []) {
  const out = [], nuevas = [], revisar = [];
  const sumar = (ciudad, noches) => {
    const ya = out.find((x) => norm(x.ciudad) === norm(ciudad));
    if (ya) ya.noches += noches; else out.push({ ciudad, noches });
  };
  for (const d of destinos) {
    const e = esAguasCalientes(d.ciudad) ? null : excursionDe(d.ciudad);
    if (e && e.base) { nuevas.push(e.nombre); sumar(e.base, d.noches); continue; }
    // Un trek de varios días escrito como destino ("Trek Huayhuash"): el más largo que entra en el viaje, desde su ciudad.
    const treks = e || !/\btrek|\bcamino\b|\bcaminata\b/.test(norm(d.ciudad)) ? [] : buscarTour(d.ciudad, candidatos, { soloNombre: true }).filter((c) => c.dias > 1 && (!dias || c.dias < dias));
    if (treks.length) {
      const t = treks.reduce((a, b) => (b.dias > a.dias ? b : a));
      nuevas.push(t.nombre); sumar(t.ciudad, d.noches);
      revisar.push(`"${d.ciudad}": la IA eligió ${t.nombre}`);
      continue;
    }
    // El día por día puede volver a una ciudad (Cusco, Aguas Calientes, Cusco): ese orden se respeta.
    const u = out[out.length - 1];
    if (u && norm(u.ciudad) === norm(d.ciudad)) u.noches += d.noches; else out.push({ ...d });
  }
  let lista = [...new Set(nuevas)];
  // "Valle Sagrado Maras Moray" ya trae Valle Sagrado.
  if (lista.includes('Valle Sagrado Maras Moray')) lista = lista.filter((x) => x !== 'Valle Sagrado');
  // Dos días y solo Machu Picchu: el full day no entra entre la llegada y la vuelta; es el 2D/1N con noche en Aguas Calientes.
  if (dias === 2 && !sinHotel && lista.length === 1 && lista[0] === 'Machu Picchu') {
    const c = candidatos.find(esMapiConNoche);
    if (c) { lista = [c.nombre]; revisar.push(`viaje de 2 días a Machu Picchu: la IA eligió ${c.nombre}`); }
  }
  const pedidas = excursiones.map((x) => norm(x));
  return { destinos: out, excursiones: [...excursiones, ...lista.filter((x) => !pedidas.some((p) => p.includes(norm(x))))], revisar };
}

// ---------- el paquete de la web que pidió ----------
// "Cusco Completo · 9D / 8N", "Trek Huayhuash 8D/7N" → sin duración ni signos, para comparar nombres.
const nombreWeb = (t) => norm(String(t || '').replace(/\b\d{1,2}\s*D\s*[/-]?\s*\d{1,2}\s*[ND]\b/gi, ' ').replace(/\b\d{1,2}\s*d[ií]as?\b/gi, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ')).replace(/\s+/g, ' ').trim();
const diasDeNombre = (t) => { const x = String(t || '').match(/\b(\d{1,2})\s*D\s*[/-]?\s*\d{1,2}\s*[ND]\b/i) || String(t || '').match(/\b(\d{1,2})\s*d[ií]as?\b/i); return x ? Number(x[1]) : null; };
// Los textos que arman los botones de la web: "quiero cotizar: X ·…", "quiero reservar el tour X (ref…", "el programa del paquete X (ref…".
const RE_PEDIDO_WEB = /(?:quiero cotizar:|quiero reservar el (?:tour|paquete)|(?:programa|precio) del (?:tour|paquete))\s*([^\n]+)/i;
const RE_FICHA = /\/(?:paquetes|tours)\/([a-z0-9-]+)/gi;

// El paquete (o tour) de la web que pidió el cliente, o null: por el texto del botón, por el link que pegó, o porque habló de un
// paquete y el bot le contestó con el link de uno solo. Vale el último que nombró.
export function paqueteDelChat(mensajes = [], web = []) {
  const fichas = web.filter((p) => p.tipo === 'paquete' || p.tipo === 'tour');
  const porSlug = (t) => [...new Set([...String(t || '').matchAll(RE_FICHA)].map((m) => m[1].toLowerCase()))].map((x) => fichas.find((p) => p.id === x || String(p.url || '').includes(`/${x}/`))).filter(Boolean);
  let elegido = null;
  mensajes.forEach((m, i) => {
    if (m.direccion !== 'in' || !m.texto) return;
    const t = String(m.texto);
    const boton = t.match(RE_PEDIDO_WEB);
    if (boton) {
      const crudo = boton[1].split(/\(ref|\bpara\b|\bcon llegada\b/i)[0];
      const nombre = nombreWeb(crudo), dias = diasDeNombre(crudo);
      const iguales = fichas.filter((p) => nombreWeb(p.nombre) === nombre);
      const hit = iguales.find((p) => Number(p.dias) === dias) || iguales[0];
      if (hit) { elegido = hit; return; }
    }
    const pegados = porSlug(t);
    if (pegados.length === 1) { elegido = pegados[0]; return; }
    if (!/\bpaquete\b/i.test(t)) return;
    const respuesta = [];
    for (let k = i + 1; k < mensajes.length && mensajes[k].direccion !== 'in'; k++) respuesta.push(mensajes[k].texto || '');
    const ofrecidos = porSlug(respuesta.join('\n'));
    if (ofrecidos.length === 1) elegido = ofrecidos[0];
  });
  return elegido;
}

// Cómo entra ese paquete en el viaje: tal cual ({ id }), como un tour dentro de un viaje más largo ({ tour }), y qué revisar.
export function usarPaquete(p, { dias = null, destinos = [] } = {}) {
  const suyos = Number(p.dias) || 1;
  if (p.tipo === 'tour' && dias && dias > suyos) return { tour: p, revisar: [] };
  const revisar = [];
  if (dias && dias !== suyos) revisar.push(`pidió ${p.nombre}, que es de ${suyos} día${suyos === 1 ? '' : 's'}, y dijo ${dias}`);
  // Una ciudad que nombró y el paquete no recorre ("también Lima"): la suma una persona.
  const texto = norm([p.nombre, p.resumen, ...(p.ciudades || []), ...(p.dias_detalle || []).flatMap((d) => [d.ciudad, d.titulo, d.relato])].join(' '));
  for (const d of destinos) {
    const ciudad = String(d.ciudad || '').replace(/^\s*otro\s*:\s*/i, '');
    if (!excursionDe(ciudad) && !texto.includes(norm(ciudad))) revisar.push(`nombró ${ciudad} y ${p.nombre} no pasa por ahí`);
  }
  return { id: p.id, dias: suyos, revisar };
}

// Deja el plan listo para crear el pedido. Lo que en el panel elige una persona (cómo se va de una ciudad a otra, un tour que
// no se reconoce) queda "A confirmar" y anotado en `revisar`: con algo anotado la propuesta se arma, pero no se manda sola.
export function cerrarPlan(plan, ctx) {
  const revisar = [];
  const dias = plan.dias.map((d) => ({ ...d, tours: d.tours.map((t) => {
    if (!t.pendiente) return t;
    revisar.push(`"${t.texto}" no está en el tarifario ni en la web`);
    const { pendiente, ...resto } = t;
    return resto;
  }) }));
  // Un tour sin ficha cayó en el primer día libre, que puede ser de otra ciudad: va a uno de la suya.
  const en = (d, c) => norm(d.desde) === norm(c) && norm(d.hasta) === norm(c);
  for (const d of dias) for (const t of [...d.tours]) {
    const base = t.texto && !t.servicio_id && !t.web_id ? (excursionDe(t.texto) || {}).base : null;
    const otro = base && !en(d, base) ? dias.find((x) => !x.tours.length && en(x, base)) || dias.find((x) => !x.tours.length && norm(x.hasta) === norm(base)) : null;
    if (otro) { d.tours = d.tours.filter((x) => x !== t); otro.tours.push(t); }
  }
  const cob = coberturaDe(dias, ctx);
  dias.forEach((d, i) => {
    const tr = trasladoDelDia(d, cob[i]);
    if (!tr || d.medio) return;
    d.medio = 'auto';
    revisar.push(`día ${d.dia}: falta cómo va de ${tr.desde || 'la llegada'} a ${tr.hasta || 'la salida'}`);
  });
  const n = dias.length;
  dias.forEach((d, i) => {
    if (n > 2 && (i === 0 || i === n - 1) && d.tours.some((t) => !t.parte)) revisar.push(`día ${d.dia}: quedó un tour el día de ${i ? 'la vuelta' : 'llegada'}`);
  });
  const libres = dias.filter((d, i) => i > 0 && i < n - 1 && !d.tours.length && norm(d.desde) === norm(d.hasta));
  if (libres.length > DIAS_LIBRES_MAX) revisar.push(`quedaron ${libres.length} días libres (${libres.map((d) => d.dia).join(', ')}): sumar tours`);
  return { plan: { ...plan, dias }, revisar };
}

// ---------- estado ----------
async function guardarPaso(env, id, campos) {
  const cols = Object.keys(campos);
  await env.DB.prepare(`UPDATE ia_armados SET ${cols.map((c) => `${c} = ?`).join(', ')}, actualizado_en = ? WHERE id = ?`)
    .bind(...cols.map((c) => campos[c]), new Date().toISOString(), id).run();
}

// No se pudo: el chat queda para una persona (en rojo) y se avisa al celular.
async function fallar(env, arm, motivo, { lead = null } = {}) {
  const ahora = new Date().toISOString();
  const seg = Math.floor(Date.now() / 1000);
  await env.DB.batch([
    env.DB.prepare(`UPDATE ia_armados SET estado = 'error', error = ?, actualizado_en = ? WHERE id = ?`).bind(String(motivo).slice(0, 500), ahora, arm.id),
    env.DB.prepare(`UPDATE wa_conversaciones SET espera_persona = 1, actualizado_en = ? WHERE id = ?`).bind(ahora, arm.conversacion_id),
    env.DB.prepare(`INSERT INTO setter_eventos (conversacion_id, lead_id, tipo, detalle, creado_en) VALUES (?, ?, 'ia_armado_error', ?, ?)`).bind(arm.conversacion_id, arm.lead_id, String(motivo).slice(0, 300), ahora),
  ]).catch(() => {});
  // El mismo chat en la pestaña WhatsApp (QR), en rojo: necesita una persona.
  if (arm.lead_id) await env.DB.prepare(`UPDATE waweb_chats SET espera_desde = coalesce(espera_desde, ?), necesita = 'humano', actualizado_en = ? WHERE lead_id = ?`).bind(seg, Date.now(), arm.lead_id).run().catch(() => {});
  const quien = (lead && lead.nombre) || 'Un cliente';
  await avisar(env, [{ tipo: 'propuesta', titulo: 'La IA no pudo armar la propuesta', texto: `${quien}: ${String(motivo).slice(0, 160)}. Lo sigue una persona.`, url: `${APP}#/inbox?c=${arm.conversacion_id}`, tag: `ia-armado-${arm.id}` }]).catch(() => {});
  return { id: arm.id, paso: arm.paso, error: motivo };
}

// ---------- pasos ----------
async function pasoDatos(env, arm) {
  const conv = await env.DB.prepare('SELECT * FROM wa_conversaciones WHERE id = ?').bind(arm.conversacion_id).first();
  if (!conv) return fallar(env, arm, 'el chat ya no existe');
  const lead = conv.lead_id ? await env.DB.prepare('SELECT * FROM leads WHERE id = ?').bind(conv.lead_id).first() : null;
  if (!lead) return fallar(env, arm, 'el chat no tiene lead');
  const mensajes = (await env.DB.prepare(`SELECT * FROM (SELECT direccion, autor, tipo, texto, transcripcion, creado_en, id FROM wa_mensajes WHERE conversacion_id = ? AND tipo <> 'nota' ORDER BY creado_en DESC, id DESC LIMIT 150) ORDER BY creado_en, id`).bind(conv.id).all()).results;
  const hoy = enPeru(new Date().toISOString()).slice(0, 10);
  // Haiku lee el chat: lo que no entró en las preguntas (destinos del día por día, menores, hotel…).
  let v = null;
  try {
    const { datos: d, modelo, usage } = await claudeJson(env, {
      system: promptSistema(hoy), user: mensajeUsuario({ chat: chatComoTexto(mensajes).slice(-100000), lead, radar: null, nombrePerfil: conv.nombre_perfil }),
      schema: ESQUEMA, maxTokens: 4000, modelo: MODELO_RADAR,
    });
    await registrarTokens(env, { leadId: lead.id, conversacionId: conv.id, uso: 'lectura_chat', modelo, usage });
    v = armarReporteWa({ d, lead, conv, mensajesN: mensajes.length, modelo, hoy }).datos.viaje;
  } catch (e) {
    // Se reintenta en la vuelta siguiente. En el último intento se sigue sin la lectura, con lo que contestó y el formulario:
    // si falta algo, combinar() lo dice.
    if (arm.intentos + 1 < MAX_INTENTOS) throw e;
    v = null;
  }
  const [catalogo, web, rutas] = [await cargarCatalogo(env), await cargarWeb(env), await cargarRutas(env)];
  const pedidoWeb = paqueteDelChat(mensajes, web);
  const { faltan, datos } = combinar({ r: parse(arm.respuestas_json, {}), lead, v, hoy, paquete: pedidoWeb });
  if (faltan.length) return fallar(env, arm, `faltan datos: ${faltan.join(', ')}`, { lead });
  const candidatos = candidatosDe({ catalogo, web, incluirSinTarifa: true });
  const paq = pedidoWeb ? usarPaquete(pedidoWeb, datos) : null;
  if (paq && paq.id) datos.dias = paq.dias;
  let lugares = { destinos: [], excursiones: [], revisar: [] };
  if (paq && paq.tour) {
    // El tour que pidió, dentro de un viaje más largo: lo demás que nombró se acomoda alrededor.
    const otros = datos.destinos.filter((d) => !norm(paq.tour.nombre).includes(norm(d.ciudad)));
    lugares = ubicarLugares({ destinos: otros.length ? otros : [{ ciudad: paq.tour.ciudad_base, noches: datos.dias - 1 }], excursiones: [paq.tour.nombre], dias: datos.dias, sinHotel: datos.categoria_hotel === 'sin_hotel' }, candidatos);
  } else if (!paq) lugares = ubicarLugares({ destinos: datos.destinos, excursiones: datos.excursiones, dias: datos.dias, sinHotel: datos.categoria_hotel === 'sin_hotel' }, candidatos);
  const ctx = { catalogo, web, rutas };
  const cerrado = cerrarPlan(precargarPlan({ destinos: lugares.destinos, excursiones: lugares.excursiones, dias: datos.dias, paquete_web_id: paq && paq.id ? paq.id : null, categoria_hotel: datos.categoria_hotel }, ctx), ctx);
  // El paquete tal cual ya viene resuelto (sus traslados y sus días sin tour): solo se revisa lo que no coincide con lo que pidió.
  const plan = cerrado.plan, revisar = paq && paq.id ? paq.revisar : [...lugares.revisar, ...cerrado.revisar];
  const mal = [...leerPlan(plan).errores, ...revisarPlan(plan, { catalogo, web, rutas })];
  if (mal.length) return fallar(env, arm, mal.join('; '), { lead });
  const pedido = {
    plan, nombre: lead.nombre || conv.nombre_perfil || 'Cliente', pais: lead.pais || (v && v.desde_donde) || null,
    fecha_inicio: datos.fecha_inicio, adultos: datos.adultos, menores: datos.menores, pasajeros: datos.personas,
    lead_id: lead.id, conversacion_id: conv.id, origen: 'chat',
    pedidos_especiales: ['Armado por la IA a partir del chat. Revisar antes de aprobar.', ...revisar.map((x) => `- ${x}`)].join('\n').slice(0, 1000),
  };
  await guardarPaso(env, arm.id, { datos_json: JSON.stringify({ ...datos, revisar, pedido }), lead_id: lead.id, paso: 'pedido' });
  return { id: arm.id, paso: 'datos', ok: true };
}

async function pasoPedido(env, arm) {
  const d = parse(arm.datos_json, null);
  if (!d || !d.pedido) return fallar(env, arm, 'se perdieron los datos del armado');
  const res = await crearPedido(env, d.pedido, POR);
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.id) return fallar(env, arm, `no se pudo crear el pedido: ${j.error || res.status}`);
  // Una línea sin precio dejaría el total por debajo de lo que cuesta: la completa una persona antes de mandarla.
  // El vuelo no cuenta: siempre se cotiza el día de la reserva y en la propuesta sale A confirmar.
  const sinPrecio = (await env.DB.prepare(`SELECT descripcion FROM ct_lineas WHERE cotizacion_id = ? AND problema IS NOT NULL AND descripcion NOT LIKE 'Vuelo %' ORDER BY dia, orden`).bind(j.cotizacion_id).all()).results;
  const revisar = [...(d.revisar || []), ...(sinPrecio.length ? [`sin precio: ${sinPrecio.map((l) => l.descripcion).join(', ')}`] : [])];
  await guardarPaso(env, arm.id, { pedido_id: j.id, paso: 'propuesta', datos_json: JSON.stringify({ ...d, revisar }) });
  return { id: arm.id, paso: 'pedido', ok: true, pedido_id: j.id };
}

async function pasoPropuesta(env, arm) {
  const alUsar = (usage, modelo) => registrarTokens(env, { leadId: arm.lead_id, conversacionId: arm.conversacion_id, uso: 'textos_propuesta', modelo, usage });
  const res = await generarPropuesta(env, arm.pedido_id, POR, { conIA: true, effort: 'medium', alUsar });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.id) return fallar(env, arm, `no se pudo armar la propuesta: ${j.error || res.status}`);
  const ahora = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare(`UPDATE ct_propuestas SET ia_pendiente = 1, ia_armada_en = ? WHERE id = ?`).bind(ahora, j.id),
    env.DB.prepare(`UPDATE ia_tokens SET propuesta_id = ? WHERE lead_id = ? AND propuesta_id IS NULL`).bind(j.id, arm.lead_id),
  ]);
  await guardarPaso(env, arm.id, { propuesta_id: j.id, paso: 'envio' });
  return { id: arm.id, paso: 'propuesta', ok: true, propuesta_id: j.id, textos: j.textos };
}

async function pasoEnvio(env, arm, ahora = new Date()) {
  const prop = await env.DB.prepare(`SELECT p.id, p.slug, ped.nombre FROM ct_propuestas p JOIN ct_pedidos ped ON ped.id = p.pedido_id WHERE p.id = ?`).bind(arm.propuesta_id).first();
  if (!prop) return fallar(env, arm, 'la propuesta ya no existe');
  const nombre = String(prop.nombre || '').trim().split(/\s+/)[0] || 'hola';
  const revisar = (parse(arm.datos_json, {}) || {}).revisar || [];
  if (!esMadrugada(ahora) || revisar.length) {
    // De día no sale nada, y de madrugada tampoco si algo quedó sin definir: la revisa el equipo y la manda como siempre.
    await guardarPaso(env, arm.id, { estado: 'armada', paso: 'lista', armada_en: ahora.toISOString() });
    await avisar(env, [{ tipo: 'propuesta', titulo: 'Propuesta de IA para revisar', texto: `${prop.nombre}: la IA armó la propuesta. ${revisar.length ? `Falta definir: ${revisar.join('; ').slice(0, 160)}` : 'Revísala y mándala desde Propuestas'}.`, url: `${APP}#/propuestas`, tag: `ia-prop-${prop.id}` }]).catch(() => {});
    return { id: arm.id, paso: 'envio', ok: true, enviada: false };
  }
  const pub = await publicarPropuesta(env, prop.id, {}, POR);
  const jp = await pub.json().catch(() => ({}));
  if (!pub.ok) return fallar(env, arm, `no se pudo publicar: ${jp.error || pub.status}`);
  const env2 = await enviarPropuesta(env, prop.id, { texto: mensajeMadrugada(nombre, jp.link, ahora) }, POR);
  const je = await env2.json().catch(() => ({}));
  if (!env2.ok) return fallar(env, arm, `publicada pero no se pudo mandar: ${je.error || env2.status}`);
  await env.DB.prepare(`UPDATE ct_propuestas SET ia_enviada_en = ? WHERE id = ?`).bind(ahora.toISOString(), prop.id).run();
  await guardarPaso(env, arm.id, { estado: 'armada', paso: 'enviada', armada_en: ahora.toISOString() });
  return { id: arm.id, paso: 'envio', ok: true, enviada: true, modo: je.modo };
}

// Una vuelta: toma UN armado y avanza UN paso. Devuelve qué hizo (o null si no había nada).
export async function correrArmado(env, { ahora = new Date() } = {}) {
  if (!(await interruptor(env))) return { apagado: true };
  let arm;
  try {
    // Uno que se cortó a mitad en su último intento (se cayó la llamada): queda para una persona.
    const trabado = await env.DB.prepare(`SELECT * FROM ia_armados WHERE estado = 'armando' AND intentos >= ? AND actualizado_en < ? LIMIT 1`).bind(MAX_INTENTOS, new Date(Date.now() - 10 * 60000).toISOString()).first();
    if (trabado) return fallar(env, trabado, `se cortó en el paso ${trabado.paso || 'datos'}`);
    arm = await env.DB.prepare(`SELECT * FROM ia_armados WHERE (estado = 'completo' OR estado = 'armando') AND intentos < ? ORDER BY actualizado_en LIMIT 1`).bind(MAX_INTENTOS).first();
  } catch (e) { if (/no such table/.test(String(e.message))) return { sin_migracion: true }; throw e; }
  if (!arm) return null;
  // Lo toma esta vuelta: suma un intento (si se corta a mitad, la vuelta siguiente reintenta el mismo paso, hasta 3).
  const tomado = await env.DB.prepare(`UPDATE ia_armados SET estado = 'armando', paso = coalesce(paso, 'datos'), intentos = intentos + 1, actualizado_en = ? WHERE id = ? AND actualizado_en = ?`)
    .bind(new Date().toISOString(), arm.id, arm.actualizado_en).run();
  if (!tomado.meta || !tomado.meta.changes) return null;   // otra vuelta lo tomó
  arm = { ...arm, estado: 'armando', paso: arm.paso || 'datos' };
  // Una persona tomó el chat (Pausar IA / tomar control) o le escribió después de las preguntas: lo sigue ella, no se arma nada.
  if (arm.paso === 'datos' || arm.paso === 'pedido') {
    const conv = await env.DB.prepare(`SELECT ia_activa, ia_pausa_motivo FROM wa_conversaciones WHERE id = ?`).bind(arm.conversacion_id).first();
    const persona = await env.DB.prepare(`SELECT 1 AS si FROM wa_mensajes WHERE conversacion_id = ? AND autor IN ('asesora_web', 'asesora_app') AND creado_en > ? LIMIT 1`).bind(arm.conversacion_id, arm.creado_en).first();
    if ((conv && !conv.ia_activa && conv.ia_pausa_motivo === 'manual') || persona) {
      await guardarPaso(env, arm.id, { estado: 'cancelado', error: 'lo atiende una persona' });
      return { id: arm.id, cancelado: true };
    }
  }
  try {
    let r;
    if (arm.paso === 'datos') r = await pasoDatos(env, arm);
    else if (arm.paso === 'pedido') r = await pasoPedido(env, arm);
    else if (arm.paso === 'propuesta') r = await pasoPropuesta(env, arm);
    else if (arm.paso === 'envio') r = await pasoEnvio(env, arm, ahora);
    else r = await fallar(env, arm, `paso desconocido: ${arm.paso}`);
    // Un paso que salió bien reinicia los intentos del siguiente.
    if (r && r.ok) await env.DB.prepare(`UPDATE ia_armados SET intentos = 0 WHERE id = ?`).bind(arm.id).run();
    return r;
  } catch (e) {
    const msg = String((e && e.message) || e);
    if (arm.intentos + 1 >= MAX_INTENTOS) return fallar(env, arm, `error en ${arm.paso}: ${msg}`);
    await guardarPaso(env, arm.id, { error: msg.slice(0, 500) });
    return { id: arm.id, paso: arm.paso, reintenta: true, error: msg };
  }
}

// ---------- aprobación ----------
// El agente la corrigió en la misma propuesta y la aprueba: sale el aviso de IA y el "Precio estimado", y se habilita Reservar.
// Si ya se le había mandado de madrugada, el cliente recibe "Ya revisamos tu propuesta" con el mismo link.
export async function aprobarPropuestaIa(env, id, por, { avisarCliente = true } = {}) {
  const r = await env.DB.prepare(`SELECT p.*, ped.nombre FROM ct_propuestas p JOIN ct_pedidos ped ON ped.id = p.pedido_id WHERE p.id = ?`).bind(id).first();
  if (!r) return { status: 404, error: 'No existe' };
  if (!r.ia_pendiente) return { status: 409, error: 'Esta propuesta no está esperando aprobación' };
  const ahora = new Date().toISOString();
  await env.DB.prepare(`UPDATE ct_propuestas SET ia_pendiente = 0, aprobada_por = ?, aprobada_en = ?, actualizada_en = ? WHERE id = ?`).bind(por, ahora, ahora, id).run();
  let aviso = null;
  if (avisarCliente && r.ia_enviada_en && r.estado === 'publicada') {
    const nombre = String(r.nombre || '').trim().split(/\s+/)[0] || 'hola';
    const { PROPUESTAS_URL } = await import('./propuestas.js');
    const link = `${PROPUESTAS_URL(env)}/${r.slug}/`;
    const res = await enviarPropuesta(env, id, { texto: mensajeAprobada(nombre, link) }, por);
    const j = await res.json().catch(() => ({}));
    aviso = res.ok ? { ok: true, modo: j.modo } : { ok: false, error: j.error || 'no se pudo avisar al cliente' };
  }
  return { ok: true, aviso_cliente: aviso, publicada: r.estado === 'publicada' };
}

// Aviso de las 9 (lunes a sábado): "N propuestas de IA por aprobar". Una vez por día.
export async function avisoNueve(env, { leer, guardar, ahora = new Date() }) {
  const { dow, min, iso } = horaPeru(ahora);
  if (dow === 0 || min < 9 * 60) return [];
  if ((await leer(env, 'ultimo_aviso_ia9')) === iso) return [];
  await guardar(env, 'ultimo_aviso_ia9', iso);
  const f = await env.DB.prepare(`SELECT count(*) AS n FROM ct_propuestas WHERE ia_pendiente = 1 AND estado <> 'retirada'`).first().catch(() => null);
  const n = f ? f.n : 0;
  if (!n) return [];
  return [{ tipo: 'propuesta', titulo: `${n} propuesta${n === 1 ? '' : 's'} de IA por aprobar`, texto: 'Revísalas en Propuestas › De IA por aprobar.', url: `${APP}#/propuestas?ia=1`, tag: 'ia9-' + iso }];
}
