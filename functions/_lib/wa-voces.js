// La voz de cada vendedor (migración 113). El nombre de quién usa el CRM se elige en el dispositivo y el servidor no lo
// puede comprobar: por eso cada voz tiene un PIN que solo sabe su dueño y que se pide para generar.
import { hablar, clonarVoz, borrarVoz } from './elevenlabs.js';

export const MAX_FALLAS = 5;
const BLOQUEO_MS = 15 * 60e3;
const error = (texto, status, extra = {}) => Object.assign(new Error(texto), { status, ...extra });

export const claveDe = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
async function hashPin(pin, sal) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(sal), iterations: 10000 }, k, 256));
}
const pinOk = (p) => /^\d{4,8}$/.test(String(p || ''));
const salNueva = () => hex(crypto.getRandomValues(new Uint8Array(16)));

export const vozDe = (env, persona) => (claveDe(persona) ? env.DB.prepare(`SELECT * FROM wa_voces WHERE clave = ? AND baja_en IS NULL`).bind(claveDe(persona)).first() : Promise.resolve(null));

// La falla se anota antes de mirar el PIN: varios intentos a la vez no pasan el tope.
export async function vozConPin(env, persona, pin) {
  const v = await vozDe(env, persona);
  if (!v) throw error('No tenés una voz cargada: grabalo vos.', 409, { sin_voz: true });
  if (!pinOk(pin)) throw error('Poné tu PIN de voz.', 403, { pin: true });
  const ahora = new Date().toISOString();
  const r = await env.DB.prepare(`UPDATE wa_voces SET pin_fallas = CASE WHEN pin_bloqueado IS NOT NULL THEN 1 ELSE pin_fallas + 1 END,
      pin_bloqueado = CASE WHEN pin_bloqueado IS NULL AND pin_fallas + 1 >= ? THEN ? ELSE NULL END
    WHERE id = ? AND (pin_bloqueado IS NULL OR pin_bloqueado <= ?)`).bind(MAX_FALLAS, new Date(Date.now() + BLOQUEO_MS).toISOString(), v.id, ahora).run();
  if (!r.meta.changes) throw error('Demasiados PIN equivocados. Probá en 15 minutos o grabalo vos.', 429, { pin: true });
  if ((await hashPin(String(pin), v.pin_sal)) !== v.pin_hash) throw error('Ese no es tu PIN de voz.', 403, { pin: true });
  await env.DB.prepare(`UPDATE wa_voces SET pin_fallas = 0, pin_bloqueado = NULL WHERE id = ?`).bind(v.id).run();
  return v;
}

export const leerConVoz = (env, voz, texto) => hablar(env, { voiceId: voz.voice_id, texto });

export async function listarVoces(env) {
  return (await env.DB.prepare(`SELECT id, persona, permiso_fecha, permiso_texto, registrado_por, creada_en, baja_en, baja_por FROM wa_voces ORDER BY baja_en IS NOT NULL, persona, id DESC`).all()).results;
}

export async function cargarVoz(env, { persona, permiso_fecha, permiso_texto, pin, archivo, por }) {
  const nombre = String(persona || '').replace(/\s+/g, ' ').trim().slice(0, 40), texto = String(permiso_texto || '').trim().slice(0, 2000);
  if (!nombre) throw error('Elegí de quién es la voz', 400);
  if (!por) throw error('Decí quién sos antes de cargar una voz', 400);
  const hoy = new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(permiso_fecha || '')) || Number.isNaN(Date.parse(permiso_fecha)) || permiso_fecha > hoy) throw error('Poné la fecha en que dio el permiso (no puede ser futura)', 400);
  if (texto.length < 20) throw error('Pegá el permiso tal como lo escribió: sin permiso por escrito no se clona la voz', 400);
  if (!pinOk(pin)) throw error('El PIN tiene que tener entre 4 y 8 números', 400);
  if (!archivo || typeof archivo === 'string' || !archivo.size) throw error('Falta el audio con su voz', 400);
  if (!/^(audio|video)\//.test(archivo.type || '')) throw error('Ese archivo no es un audio', 400);
  if (archivo.size > 10 * 1048576) throw error('El audio pasa los 10 MB: alcanza con 1 o 2 minutos', 400);
  if (await vozDe(env, nombre)) throw error(`${nombre} ya tiene una voz cargada: dala de baja antes de cargar otra`, 409);
  const voiceId = await clonarVoz(env, { nombre: `CRM ${nombre}`, archivo });
  const sal = salNueva();
  try {
    await env.DB.prepare(`INSERT INTO wa_voces (persona, clave, voice_id, permiso_fecha, permiso_texto, registrado_por, creada_en, pin_sal, pin_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(nombre, claveDe(nombre), voiceId, permiso_fecha, texto, por, new Date().toISOString(), sal, await hashPin(String(pin), sal)).run();
  } catch (e) { await borrarVoz(env, voiceId).catch(() => {}); throw e; }   // sin registro del permiso no queda ninguna voz clonada
}

export async function cambiarPin(env, id, pin) {
  if (!pinOk(pin)) throw error('El PIN tiene que tener entre 4 y 8 números', 400);
  const sal = salNueva();
  const r = await env.DB.prepare(`UPDATE wa_voces SET pin_sal = ?, pin_hash = ?, pin_fallas = 0, pin_bloqueado = NULL WHERE id = ? AND baja_en IS NULL`).bind(sal, await hashPin(String(pin), sal), Number(id) || 0).run();
  if (!r.meta.changes) throw error('No existe esa voz', 404);
}

// Primero se borra en ElevenLabs: si eso falla, acá sigue activa y se puede volver a intentar.
export async function bajarVoz(env, id, por) {
  const v = await env.DB.prepare(`SELECT id, voice_id FROM wa_voces WHERE id = ? AND baja_en IS NULL`).bind(Number(id) || 0).first();
  if (!v) throw error('No existe esa voz', 404);
  await borrarVoz(env, v.voice_id);
  await env.DB.prepare(`UPDATE wa_voces SET baja_en = ?, baja_por = ? WHERE id = ?`).bind(new Date().toISOString(), por || null, v.id).run();
}
