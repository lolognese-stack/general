import { checkInbox, json } from '../../_lib/auth.js';
import { enviarWaweb, usuarioDe, chatPermitido, noDerivado } from '../../_lib/waweb.js';
// POST /api/waweb/enviar { jid, texto?, cita_id?, archivo?: { nombre, mime, base64 } }
// Manda por el puente (WhatsApp Web del número de Luna Llena, sin ventana de 24 h) y guarda el
// mensaje al toque; el eco del puente después le actualiza las tildes.
// Con audio_propuesta: { id, origen: 'voz' | 'mano', aviso } es la nota de voz de una propuesta (audio.js): sale una sola
// vez y queda anotado quién la mandó.

export async function onRequestPost({ request, env }) {
  if (!checkInbox(request, env)) return json({ error: 'unauthorized' }, 401);
  let b; try { b = await request.json(); } catch { return json({ error: 'body no es json' }, 400); }
  const jid = typeof b.jid === 'string' ? b.jid : '';
  const texto = typeof b.texto === 'string' ? b.texto.trim() : '';
  if (!jid) return json({ error: 'falta el chat' }, 400);
  if (!(await chatPermitido(request, env, jid))) return noDerivado();
  if (!texto && !b.archivo) return json({ error: 'mensaje vacío' }, 400);
  if (texto.length > 4000) return json({ error: 'máximo 4000 caracteres' }, 400);
  if (b.archivo && (typeof b.archivo.base64 !== 'string' || b.archivo.base64.length > 22e6)) return json({ error: 'archivo inválido o de más de 16 MB' }, 400);
  const por = usuarioDe(request), ap = b.audio_propuesta || null;
  if (ap) {
    if (!b.archivo || !b.archivo.nota_voz) return json({ error: 'falta el audio' }, 400);
    const a = await env.DB.prepare(`SELECT enviado_en, voz_id FROM wa_audios WHERE id = ? AND jid = ?`).bind(Number(ap.id) || 0, jid).first();
    if (!a) return json({ error: 'no existe ese audio' }, 404);
    if (a.enviado_en) return json({ error: 'Ese audio ya se mandó' }, 409);
    if (ap.origen !== 'mano' && !a.voz_id) return json({ error: 'Primero generá el audio' }, 409);
  }
  try {
    const mensaje = await enviarWaweb(env, { jid, texto, cita_id: b.cita_id || null, archivo: b.archivo || null, por });
    if (ap) {
      await env.DB.prepare(`UPDATE wa_audios SET enviado_en = ?, enviado_por = ?, origen = ?, aviso = ?, mensaje_id = ? WHERE id = ?`)
        .bind(new Date().toISOString(), por, ap.origen === 'mano' ? 'mano' : 'voz', ap.aviso ? 1 : 0, (mensaje && mensaje.id) || null, Number(ap.id)).run().catch((e) => console.error('audio de propuesta sin anotar', e));   // ya salió: no se dice que falló
    }
    return json({ ok: true, mensaje });
  } catch (e) {
    return json({ error: e.message, ...(e.sin_respuesta ? { dudoso: true } : {}) }, e.status || 502);
  }
}
