// Audio que acompaña una propuesta (migración 113). Lo prepara quien atiende el chat; se manda desde enviar.js.
//
// GET  /api/waweb/audio?jid=                                 { propuestas, voz, hay_clave, ultimo, admin }
// POST /api/waweb/audio { jid, accion: 'redactar', propuesta_id?, tipo, cambio? }   el texto, las frases del chat y los puntos
// POST /api/waweb/audio { jid, accion: 'generar', id, texto, pin }                  el MP3 con la voz de quien está usando el CRM

import { checkInbox, esAdmin, json } from '../../_lib/auth.js';
import { usuarioDe, chatPermitido, noDerivado } from '../../_lib/waweb.js';
import { hayElevenlabs } from '../../_lib/elevenlabs.js';
import { vozDe, vozConPin, leerConVoz } from '../../_lib/wa-voces.js';
import { propuestasDelChat, ultimoEnviado, redactar, textoListo } from '../../_lib/audio-propuesta.js';

const chatDeJid = (env, jid) => env.DB.prepare(`SELECT jid, nombre, numero, es_grupo, lead_id FROM waweb_chats WHERE jid = ?`).bind(jid).first();

export async function onRequestGet({ request, env }) {
  if (!checkInbox(request, env)) return json({ error: 'unauthorized' }, 401);
  const jid = new URL(request.url).searchParams.get('jid') || '';
  if (!jid) return json({ error: 'falta jid' }, 400);
  if (!(await chatPermitido(request, env, jid))) return noDerivado();
  const chat = await chatDeJid(env, jid);
  if (!chat || chat.es_grupo) return json({ propuestas: [] });
  try {
    const ps = await propuestasDelChat(env, chat);
    const propuestas = await Promise.all(ps.map(async (p) => {
      const u = await ultimoEnviado(env, p.pedido_id);
      return { id: p.id, pedido_id: p.pedido_id, nombre: p.nombre, version: p.version, mandada: p.mandada, tipo: u || p.version > 1 ? 'cambio' : 'primera', enviado_en: u && u.version === p.version ? u.enviado_en : null };
    }));
    return json({ propuestas, voz: !!(await vozDe(env, usuarioDe(request))), hay_clave: hayElevenlabs(env), admin: esAdmin(request, env) });
  } catch (e) {
    if (/no such table/.test(String(e.message))) return json({ propuestas: [] });   // sin la migración 113 (o sin cotizador)
    throw e;
  }
}

export async function onRequestPost({ request, env }) {
  if (!checkInbox(request, env)) return json({ error: 'unauthorized' }, 401);
  let b; try { b = await request.json(); } catch { b = {}; }
  const jid = typeof b.jid === 'string' ? b.jid : '';
  if (!jid) return json({ error: 'falta jid' }, 400);
  if (!(await chatPermitido(request, env, jid))) return noDerivado();
  const por = usuarioDe(request);
  if (!por) return json({ error: 'Decí quién sos (el botón con tu nombre, abajo en el menú)' }, 400);
  try {
    if (b.accion === 'redactar') {
      const chat = await chatDeJid(env, jid);
      if (!chat || chat.es_grupo) return json({ error: 'no existe el chat' }, 404);
      const ps = await propuestasDelChat(env, chat);
      const propuesta = b.propuesta_id ? ps.find((p) => p.id === Number(b.propuesta_id)) : ps[0];
      if (!propuesta) return json({ error: 'Este chat no tiene una propuesta publicada' }, 404);
      return json(await redactar(env, { chat, propuesta, tipo: b.tipo, cambio: b.cambio, por }));
    }
    if (b.accion === 'generar') {
      const a = await env.DB.prepare(`SELECT id, enviado_en FROM wa_audios WHERE id = ? AND jid = ?`).bind(Number(b.id) || 0, jid).first();
      if (!a) return json({ error: 'no existe ese audio' }, 404);
      if (a.enviado_en) return json({ error: 'Ese audio ya se mandó: prepará otro' }, 409);
      const texto = textoListo(b.texto);
      const voz = await vozConPin(env, por, b.pin);
      const r = await leerConVoz(env, voz, texto);
      await env.DB.prepare(`UPDATE wa_audios SET texto = ?, voz_id = ?, usuario = ?, veces = veces + 1, caracteres = caracteres + ? WHERE id = ?`).bind(texto, voz.id, por, texto.length, a.id).run();
      return new Response(r.body, { headers: { 'content-type': 'audio/mpeg', 'cache-control': 'no-store' } });
    }
    return json({ error: 'acción desconocida' }, 400);
  } catch (e) {
    if (!e.status) throw e;
    return json({ error: e.message, ...(e.pin ? { pin: true } : {}), ...(e.sin_voz ? { sin_voz: true } : {}), ...(e.falta_cambio ? { falta_cambio: true } : {}) }, e.status);
  }
}
