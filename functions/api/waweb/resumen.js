// "Resumen para Álvaro" de la pestaña WhatsApp (QR). Solo el equipo.
//
// POST /api/waweb/resumen { jid }                              → Claude lee el chat y arma el resumen
//                                                               { texto, cotizador: { nombre, numero } | null }
// POST /api/waweb/resumen { jid, accion: 'enviar', texto }     → se lo manda a Álvaro a su WhatsApp por el
//                                                               puente (sin ventana de 24 h). Álvaro = el chat
//                                                               marcado "Es el cotizador" en el Inbox (wa_conversaciones.rol).

import { rolDe, json } from '../../_lib/auth.js';
import { claudeJson } from '../../_lib/claude.js';
import { enPeru } from '../../_lib/radar.js';
import { chatComoTexto, sabiamos } from '../../_lib/wa-radar.js';
import { radarDe } from '../../_lib/ficha-radar.js';
import { chatDeNumero, enviarWaweb, usuarioDe } from '../../_lib/waweb.js';

const MAX_MENSAJES = 250;
const MAX_CHAT = 100000;

const ESQUEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['resumen', 'datos', 'conversado', 'pendiente'],
  properties: {
    resumen: { type: 'string', description: 'Dos o tres frases: quién es y qué quiere.' },
    datos: {
      type: 'array',
      description: 'Datos del viaje que se saben, cada uno "Dato: valor" (Destinos, Fechas, Días, Personas, Edades, Desde dónde viaja, Presupuesto, Hotel, Vuelos, Ocasión). Solo los que se saben.',
      items: { type: 'string' },
    },
    conversado: {
      type: 'array',
      description: 'Lo que ya se le dijo, mandó u ofreció (tours, precios, links, propuesta) y cómo reaccionó. Máximo 5.',
      items: { type: 'string' },
    },
    pendiente: {
      type: 'array',
      description: 'Lo que la persona espera de nosotros o preguntó sin respuesta, y lo que falta saber para cotizar. Máximo 5.',
      items: { type: 'string' },
    },
  },
};

const sistema = (hoy) => `Sos parte del equipo de Luna Llena Travel, agencia de viajes en Perú. Hoy es ${hoy} (hora de Perú).
Vas a leer un chat de WhatsApp entre un cliente ("Persona") y la agencia ("Asesora": incluye al bot y al equipo) y lo resumís para Álvaro, el cotizador, que va a seguir la conversación sin haberla leído.
- Escribí en español neutro, directo, sin saludos ni relleno. Frases cortas.
- Lo que dice el chat manda sobre lo que sabíamos antes (formulario, Instagram). Si algo cambió, poné el valor nuevo.
- No inventes: si un dato no aparece, no lo pongas en datos; si hace falta para cotizar, va en pendiente.
- Nunca uses el signo de apertura de pregunta.
- Nada de pasaportes, documentos ni fechas de nacimiento.`;

const lista = (titulo, xs) => (xs && xs.length ? [`*${titulo}*`, ...xs.map((x) => '• ' + String(x).trim())] : []);

function armarTexto({ d, chat, lead, origen }) {
  const nombre = (lead && lead.nombre) || chat.nombre || (chat.numero ? '+' + chat.numero : 'Cliente');
  const L = [`*Resumen para cotizar: ${nombre}*`];
  if (chat.numero) L.push(`+${chat.numero} · https://wa.me/${chat.numero}`);
  if (chat.numero) L.push(`En el CRM: ${origen}/panel-4c1f6a#/whatsapp?numero=${chat.numero}`);
  L.push('', d.resumen.trim());
  for (const [t, xs] of [['Viaje', d.datos], ['Ya conversado', d.conversado], ['Pendiente', d.pendiente]]) {
    const b = lista(t, xs);
    if (b.length) L.push('', ...b);
  }
  return L.join('\n').slice(0, 3900);
}

async function cotizador(db) {
  const c = await db.prepare(`SELECT wa_id, alias, nombre_perfil FROM wa_conversaciones WHERE rol = 'cotizador' ORDER BY id LIMIT 1`).first().catch(() => null);
  return c && c.wa_id ? { numero: String(c.wa_id), nombre: c.alias || c.nombre_perfil || 'Álvaro' } : null;
}

export async function onRequestPost({ request, env }) {
  if (!rolDe(request, env)) return json({ error: 'unauthorized' }, 401);
  let b; try { b = await request.json(); } catch { b = {}; }
  const jid = typeof b.jid === 'string' ? b.jid : '';
  const db = env.DB;
  const chat = jid ? await db.prepare('SELECT jid, nombre, numero, es_grupo, lead_id FROM waweb_chats WHERE jid = ?').bind(jid).first() : null;
  if (!chat) return json({ error: 'no existe el chat' }, 404);
  if (chat.es_grupo) return json({ error: 'Los grupos no se resumen.' }, 400);
  const cot = await cotizador(db);

  if (b.accion === 'enviar') {
    const texto = typeof b.texto === 'string' ? b.texto.trim() : '';
    if (!texto) return json({ error: 'mensaje vacío' }, 400);
    if (texto.length > 4000) return json({ error: 'máximo 4000 caracteres' }, 400);
    if (!cot) return json({ error: 'Todavía no hay cotizador marcado (Inbox › su chat › Es el cotizador). Copiá el resumen y pegalo a mano.' }, 400);
    try {
      const { chat: destino } = await chatDeNumero(env, cot.numero, cot.nombre);
      if (destino.jid === chat.jid) return json({ error: 'Este es el chat de Álvaro.' }, 400);
      await enviarWaweb(env, { jid: destino.jid, texto, por: usuarioDe(request) });
      return json({ ok: true, a: cot.nombre });
    } catch (e) {
      return json({ error: e.message }, e.status || 502);
    }
  }

  const filas = (await db.prepare(
    `SELECT * FROM (SELECT de_mi, tipo, texto, ts FROM waweb_mensajes WHERE jid = ? ORDER BY ts DESC LIMIT ?) ORDER BY ts`
  ).bind(chat.jid, MAX_MENSAJES).all()).results;
  const mensajes = filas.map((m) => ({ autor: m.de_mi ? 'asesora_app' : 'lead', tipo: m.tipo, texto: m.texto, transcripcion: null, creado_en: new Date(m.ts * 1000).toISOString() }));
  if (!mensajes.some((m) => m.autor === 'lead')) return json({ error: 'La persona todavía no escribió: no hay nada para resumir.' }, 400);
  const lead = chat.lead_id > 0 ? await db.prepare('SELECT * FROM leads WHERE id = ?').bind(chat.lead_id).first() : null;
  const radar = await radarDe(db, lead).catch(() => null);

  let d;
  try {
    ({ datos: d } = await claudeJson(env, {
      system: sistema(enPeru(new Date().toISOString()).slice(0, 10)),
      user: `=== PERSONA ===\nNombre en WhatsApp: ${chat.nombre || 'Desconocido'}\n\n=== LO QUE SABÍAMOS ===\n${sabiamos(lead, radar)}\n\n=== CHAT DE WHATSAPP ===\n${chatComoTexto(mensajes).slice(-MAX_CHAT)}`,
      schema: ESQUEMA,
      maxTokens: 2500,
    }));
  } catch (e) {
    return json({ error: e.message }, 502);
  }
  return json({ texto: armarTexto({ d, chat, lead, origen: new URL(request.url).origin }), cotizador: cot });
}
