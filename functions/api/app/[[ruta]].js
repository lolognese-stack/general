// API de la app del celular (notificaciones).
//   GET  /api/app/vapid          clave pública para suscribirse (pública)
//   POST /api/app/suscribir      { subscription, usuario, tipos, probar }   con el token del CRM
//   POST /api/app/desuscribir    { endpoint }
//   POST /api/app/pendientes     { endpoint }   lo llama el service worker al recibir el toque
//   POST /api/app/tick           header x-app-secret = APP_TICK_SECRET      lo llama el Worker app-avisos cada minuto
//   POST /api/app/probar         con el token del CRM: corre la revisión ya (admin) o manda una prueba a este celular
import { rolDeOperacion, json } from '../../_lib/auth.js';
import { clavePublica, suscribir, desuscribir, pendientes, avisar } from '../../_lib/push.js';
import { revisar } from '../../_lib/app-avisos.js';

const leer = async (request) => { try { return await request.json(); } catch { return {}; } };
function iguales(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0;
}
function quien(request, rol) {
  let u = request.headers.get('x-crm-usuario') || '';
  try { u = decodeURIComponent(u); } catch {}
  return u.replace(/[^\p{L}\p{N} .'-]/gu, '').trim().slice(0, 40) || rol;
}

export async function onRequest({ request, env, params }) {
  const ruta = [].concat(params.ruta || []).join('/');
  const m = request.method;
  try {
    if (ruta === 'vapid' && m === 'GET') { const k = clavePublica(env); return k ? json({ clave: k }) : json({ error: 'Las notificaciones todavía no están configuradas en el CRM' }, 503); }
    if (ruta === 'pendientes' && m === 'POST') return pendientes(env, await leer(request));
    if (ruta === 'desuscribir' && m === 'POST') return desuscribir(env, await leer(request));
    if (ruta === 'tick' && m === 'POST') {
      if (!iguales(request.headers.get('x-app-secret') || '', env.APP_TICK_SECRET || '')) return json({ error: 'unauthorized' }, 401);
      return json(await revisar(env));
    }
    const rol = rolDeOperacion(request, env);
    if (!rol) return json({ error: 'unauthorized' }, 401);
    const b = await leer(request);
    if (ruta === 'suscribir' && m === 'POST') return suscribir(env, b, rol, quien(request, rol));
    if (ruta === 'probar' && m === 'POST') {
      if (b.revisar && rol === 'admin') return json(await revisar(env, { forzarDiario: !!b.diario }));
      const s = b.endpoint ? await env.DB.prepare('SELECT id FROM app_suscripciones WHERE endpoint = ?').bind(String(b.endpoint)).first() : null;
      if (!s) return json({ error: 'Este celular no tiene las notificaciones activadas' }, 404);
      return json(await avisar(env, [{ tipo: 'prueba', soloId: s.id, titulo: 'Prueba de Luna Llena', texto: 'Si ves esto, las notificaciones andan.', url: '/panel-4c1f6a?app=1' }]));
    }
    return json({ error: 'Ruta desconocida' }, 404);
  } catch (e) {
    return json({ error: String(e && e.message || e) }, 500);
  }
}
