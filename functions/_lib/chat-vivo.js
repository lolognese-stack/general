// Chat del equipo, fase 3: conexión en vivo. El CRM (Pages) habla con la Sala, que vive en el Worker app-avisos
// (el mismo del reloj). Usa los dos secrets que ya existen: APP_RELOJ_URL (dónde está el Worker) y APP_TICK_SECRET.
//
//   paseNuevo   → un pase firmado para que la pantalla abra su WebSocket (vence en 30 s, un solo uso).
//   repartir    → le avisa a la Sala que el chat cambió. La Sala les dice a las pantallas "hay algo nuevo" y cada
//                 una le pide los cambios a /api/chat/sync, que es donde se decide qué puede ver cada quien.
//
// Si falta algún secret, o CHAT_VIVO = 0, no hay conexión en vivo y el chat sigue preguntando cada tanto.
import { json } from './auth.js';
import { revActual } from './chat.js';

const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const base = (env) => String(env.APP_RELOJ_URL || '').replace(/\/+$/, '');
export const vivoActivo = (env) => !!(base(env) && env.APP_TICK_SECRET && String(env.CHAT_VIVO || '1') !== '0');

export async function firmarPase(secreto, datos) {
  const cuerpo = b64u(new TextEncoder().encode(JSON.stringify(datos)));
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode('chat-pase:' + secreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return `${cuerpo}.${b64u(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(cuerpo)))}`;
}

export async function paseNuevo(env, rol, persona) {
  if (!vivoActivo(env)) return json({ vivo: false });
  const n = b64u(crypto.getRandomValues(new Uint8Array(16)));
  const pase = await firmarPase(env.APP_TICK_SECRET, { p: persona.id, r: rol, e: Date.now() + 30_000, n });
  return json({ vivo: true, url: base(env).replace(/^http/, 'ws') + '/sala', pase });
}

// Nunca frena ni rompe lo que se estaba haciendo: si la Sala no contesta, las pantallas se enteran igual al preguntar.
export async function repartir(env, fetchImpl = fetch) {
  if (!vivoActivo(env)) return { ok: false, motivo: 'apagado' };
  try {
    const rev = await revActual(env);
    const r = await fetchImpl(base(env) + '/repartir', { method: 'POST', headers: { 'x-app-secret': env.APP_TICK_SECRET, 'content-type': 'application/json' }, body: JSON.stringify({ rev }) });
    return { ok: r.ok, rev };
  } catch (e) { return { ok: false, motivo: String((e && e.message) || e) }; }
}
