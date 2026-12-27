// Web Push para la app del celular, sin librerías: VAPID (JWT ES256 firmado con WebCrypto) y
// notificaciones SIN datos, así no hace falta cifrar nada. El celular, al recibir una, pide sus
// avisos a /api/app/pendientes con su endpoint (sw.js).
//
// Secret en Pages: VAPID_PRIVATE_JWK = JWK de la clave privada P-256 ({kty, crv, x, y, d}).
// La clave pública sale de x e y. El "sub" del JWT es la URL del CRM (no hace falta un mail).
import { json } from './auth.js';

const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const deB64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const txt = (v, max = 300) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s ? s.slice(0, max) : null; };
export const TIPOS = ['inbox', 'propuesta', 'cobros', 'servicios', 'chat', 'operacion'];

function jwk(env) {
  try { const k = JSON.parse(env.VAPID_PRIVATE_JWK || ''); return k && k.d && k.x && k.y ? k : null; } catch { return null; }
}
export function clavePublica(env) {
  const k = jwk(env);
  if (!k) return null;
  const x = deB64u(k.x), y = deB64u(k.y);
  const raw = new Uint8Array(65); raw[0] = 4; raw.set(x, 1); raw.set(y, 33);
  return b64u(raw);
}

async function firmaVapid(env, endpoint) {
  const k = jwk(env);
  const aud = new URL(endpoint).origin;
  const sub = (env.CRM_PUBLICO_URL || 'https://crm-plantilla.pages.dev').replace(/\/$/, '');
  const enc = (o) => b64u(new TextEncoder().encode(JSON.stringify(o)));
  const cuerpo = `${enc({ typ: 'JWT', alg: 'ES256' })}.${enc({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub })}`;
  const clave = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: k.x, y: k.y, d: k.d, ext: true }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const firma = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, clave, new TextEncoder().encode(cuerpo));
  return `vapid t=${cuerpo}.${b64u(firma)}, k=${clavePublica(env)}`;
}

// Un "toque" al celular. 404/410 = la suscripción ya no existe: se borra.
export async function tocar(env, sub, fetchImpl = fetch) {
  if (!jwk(env)) return { ok: false, error: 'sin_vapid' };
  let r;
  try {
    r = await fetchImpl(sub.endpoint, { method: 'POST', headers: { Authorization: await firmaVapid(env, sub.endpoint), TTL: '86400', Urgency: 'high', 'Content-Length': '0' } });
  } catch (e) { r = { status: 0, ok: false }; }
  if (r.status === 404 || r.status === 410) { await env.DB.prepare('DELETE FROM app_suscripciones WHERE id = ?').bind(sub.id).run(); return { ok: false, borrada: true }; }
  if (r.ok || r.status === 201) { await env.DB.prepare(`UPDATE app_suscripciones SET ultimo_ok_en = datetime('now'), fallos = 0 WHERE id = ?`).bind(sub.id).run(); return { ok: true }; }
  await env.DB.prepare('UPDATE app_suscripciones SET fallos = fallos + 1 WHERE id = ?').bind(sub.id).run();
  return { ok: false, status: r.status };
}

// Quién recibe cada tipo. Guías y choferes (operativo) solo "servicios", y solo los suyos.
const PUEDE = { inbox: ['admin', 'cliente', 'cotizador'], propuesta: ['admin', 'cliente', 'cotizador'], cobros: ['admin', 'cliente'], servicios: ['admin', 'cliente', 'cotizador', 'operativo'], chat: ['admin', 'cliente', 'cotizador', 'operativo'], operacion: ['admin', 'cotizador'], prueba: ['admin', 'cliente', 'cotizador', 'operativo'] };
export async function destinatarios(env, tipo, { usuario = null, soloId = null, roles = null } = {}) {
  const { results } = await env.DB.prepare('SELECT * FROM app_suscripciones').all();
  return results.filter((s) => {
    if (soloId) return s.id === soloId;
    if (!(PUEDE[tipo] || []).includes(s.rol)) return false;
    if (roles && !roles.includes(s.rol)) return false;
    let t = []; try { t = JSON.parse(s.tipos || '[]'); } catch {}
    if (tipo !== 'prueba' && !t.includes(tipo)) return false;
    if (usuario && String(s.usuario || '').trim().toLowerCase() !== usuario.trim().toLowerCase()) return false;
    return true;
  });
}

// Deja los avisos y toca una vez a cada celular. avisos = [{ tipo, titulo, texto, url, tag, usuario? }]
export async function avisar(env, avisos, fetchImpl = fetch) {
  const porSub = new Map();
  for (const a of avisos) {
    for (const s of await destinatarios(env, a.tipo, { usuario: a.usuario, soloId: a.soloId, roles: a.roles })) {
      if (!porSub.has(s.id)) porSub.set(s.id, { sub: s, lista: [] });
      porSub.get(s.id).lista.push(a);
    }
  }
  const st = [];
  for (const { sub, lista } of porSub.values()) for (const a of lista) {
    st.push(env.DB.prepare('INSERT INTO app_avisos (suscripcion_id, tipo, titulo, texto, url, tag) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(sub.id, a.tipo, txt(a.titulo, 80) || 'Luna Llena', txt(a.texto, 300), txt(a.url, 300), txt(a.tag, 60)));
  }
  for (let i = 0; i < st.length; i += 50) await env.DB.batch(st.slice(i, i + 50));
  let ok = 0;
  for (const { sub } of porSub.values()) if ((await tocar(env, sub, fetchImpl)).ok) ok++;
  return { celulares: porSub.size, avisos: st.length, tocados: ok };
}

// ---------- endpoints ----------
export async function suscribir(env, b, rol, por) {
  const s = b.subscription || {};
  const endpoint = txt(s.endpoint, 1000);
  if (!endpoint || !/^https:\/\//.test(endpoint)) return json({ error: 'Suscripción inválida' }, 400);
  const tipos = (Array.isArray(b.tipos) ? b.tipos : TIPOS).filter((t) => TIPOS.includes(t));
  const usuario = txt(b.usuario, 40) || por;
  await env.DB.prepare(`INSERT INTO app_suscripciones (endpoint, p256dh, auth, usuario, rol, tipos, dispositivo) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, usuario = excluded.usuario, rol = excluded.rol, tipos = excluded.tipos,
      dispositivo = excluded.dispositivo, actualizado_en = datetime('now'), fallos = 0`)
    .bind(endpoint, txt(s.keys && s.keys.p256dh, 200), txt(s.keys && s.keys.auth, 100), usuario, rol, JSON.stringify(tipos), txt(b.dispositivo, 120)).run();
  const fila = await env.DB.prepare('SELECT id FROM app_suscripciones WHERE endpoint = ?').bind(endpoint).first();
  if (b.probar) await avisar(env, [{ tipo: 'prueba', soloId: fila.id, titulo: 'Notificaciones activadas', texto: `Listo ${usuario}: te aviso desde aquí.`, url: '/panel-4c1f6a?app=1' }]);
  return json({ ok: true, id: fila.id, usuario, tipos });
}

export async function desuscribir(env, b) {
  const endpoint = txt(b.endpoint, 1000);
  if (endpoint) await env.DB.prepare('DELETE FROM app_suscripciones WHERE endpoint = ?').bind(endpoint).run();
  return json({ ok: true });
}

// La llama el service worker al recibir el toque: el endpoint es la llave (solo lo conoce ese celular).
export async function pendientes(env, b) {
  const endpoint = txt(b.endpoint, 1000);
  const sub = endpoint ? await env.DB.prepare('SELECT id FROM app_suscripciones WHERE endpoint = ?').bind(endpoint).first() : null;
  if (!sub) return json({ avisos: [] });
  const { results } = await env.DB.prepare(`SELECT id, tipo, titulo, texto, url, tag FROM app_avisos WHERE suscripcion_id = ? AND entregado_en IS NULL AND creado_en > datetime('now', '-2 days') ORDER BY id LIMIT 20`).bind(sub.id).all();
  if (results.length) await env.DB.prepare(`UPDATE app_avisos SET entregado_en = datetime('now') WHERE suscripcion_id = ? AND entregado_en IS NULL`).bind(sub.id).run();
  await env.DB.prepare(`DELETE FROM app_avisos WHERE creado_en < datetime('now', '-7 days')`).run();
  return json({ avisos: results });
}
