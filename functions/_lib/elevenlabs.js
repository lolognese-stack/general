// ElevenLabs: clonar la voz de un vendedor y leer un texto con esa voz. Secret ELEVENLABS_API_KEY de Pages.
// Documentación leída el 31/12/2026: /docs/api-reference/text-to-speech/convert y /docs/api-reference/voices/ivc/create.
// El puente (repo/wa-puente) pasa el MP3 a ogg/opus, igual que lo que graba el navegador.

const API = 'https://api.elevenlabs.io/v1';
export const MODELO_VOZ = 'eleven_multilingual_v2';   // el clonado instantáneo soporta este y Flash v2.5; este es el de más calidad
const FORMATO = 'mp3_44100_128';

export const hayElevenlabs = (env) => Boolean(env.ELEVENLABS_API_KEY);

async function llamar(env, ruta, init, ms) {
  if (!env.ELEVENLABS_API_KEY) throw Object.assign(new Error('Falta cargar la clave de ElevenLabs (secret ELEVENLABS_API_KEY).'), { status: 503 });
  let r;
  try {
    r = await fetch(API + ruta, { ...init, headers: { 'xi-api-key': env.ELEVENLABS_API_KEY, ...(init.headers || {}) }, signal: AbortSignal.timeout(ms) });
  } catch { throw Object.assign(new Error('ElevenLabs no contestó. Probá de nuevo en un minuto.'), { status: 502 }); }
  if (r.ok) return r;
  const d = await r.json().catch(() => ({}));
  const det = d && d.detail, cod = String((det && (det.status || det.code)) || ''), msj = String((det && det.message) || (typeof det === 'string' ? det : '')).slice(0, 200);
  const texto = /quota/.test(cod) ? 'Se terminó el cupo del mes en ElevenLabs. Grabalo a mano o subí el plan.'
    : r.status === 401 || r.status === 403 ? `ElevenLabs no aceptó la clave o el plan no alcanza${msj ? `: ${msj}` : '.'}`
    : r.status === 429 ? 'ElevenLabs está recibiendo muchos pedidos. Probá de nuevo en un minuto.'
    : `ElevenLabs respondió ${r.status}${msj ? `: ${msj}` : ''}`;
  throw Object.assign(new Error(texto), { status: 502, upstream: r.status });
}

// Devuelve la Response con el MP3.
export function hablar(env, { voiceId, texto }) {
  return llamar(env, `/text-to-speech/${encodeURIComponent(voiceId)}?output_format=${FORMATO}`, {
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'audio/mpeg' }, body: JSON.stringify({ text: texto, model_id: MODELO_VOZ }),
  }, 90000);
}

export async function clonarVoz(env, { nombre, archivo }) {
  const f = new FormData();
  f.append('name', nombre);
  f.append('files', archivo, archivo.name || 'voz.mp3');
  const d = await (await llamar(env, '/voices/add', { method: 'POST', body: f }, 120000)).json();
  if (!d.voice_id) throw Object.assign(new Error('ElevenLabs no devolvió la voz.'), { status: 502 });
  if (d.requires_verification) {
    await borrarVoz(env, d.voice_id).catch(() => {});
    throw Object.assign(new Error('ElevenLabs pide verificar esa voz antes de usarla. Hay que verla con ElevenLabs: no se cargó.'), { status: 409 });
  }
  return d.voice_id;
}

// Si allá ya no existe, cuenta como borrada.
export async function borrarVoz(env, voiceId) {
  try { await llamar(env, `/voices/${encodeURIComponent(voiceId)}`, { method: 'DELETE' }, 30000); }
  catch (e) { if (e.upstream !== 404) throw e; }
}
