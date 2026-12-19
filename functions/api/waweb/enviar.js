import { checkInbox, json } from '../../_lib/auth.js';
import { enviarWaweb, usuarioDe, chatPermitido, noDerivado } from '../../_lib/waweb.js';
// POST /api/waweb/enviar { jid, texto?, cita_id?, archivo?: { nombre, mime, base64 } }
// Manda por el puente (WhatsApp Web del número de Luna Llena, sin ventana de 24 h) y guarda el
// mensaje al toque; el eco del puente después le actualiza las tildes.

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
  try {
    const mensaje = await enviarWaweb(env, { jid, texto, cita_id: b.cita_id || null, archivo: b.archivo || null, por: usuarioDe(request) });
    return json({ ok: true, mensaje });
  } catch (e) {
    return json({ error: e.message }, e.status || 502);
  }
}
