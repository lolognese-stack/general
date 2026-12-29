import { checkInbox, checkToken, json } from '../../_lib/auth.js';
import { alPuenteJson, estadoGuardado } from '../../_lib/waweb.js';
import { puenteActivo } from '../../_lib/puente.js';
// GET  /api/waweb/estado → { puente, conectado, numero, qr_png, ultima_senal, ... } para la pestaña WhatsApp.
// POST /api/waweb/estado { accion: 'salir' | 'reconectar' } → desvincula o pide un QR nuevo. (el panel ya no muestra Desvincular: 28/12/2026)

export async function onRequestGet({ request, env }) {
  if (!checkInbox(request, env)) return json({ error: 'unauthorized' }, 401);
  const guardado = await estadoGuardado(env);
  if (!env.PUENTE_SECRET) return json({ puente: false, motivo: 'sin_secreto' });
  if (!(await puenteActivo(env))) return json({ puente: false, motivo: 'sin_url', ultima_senal: guardado && guardado.en });
  try {
    const e = await alPuenteJson(env, '/estado?qr=1', { timeout: 8000 });
    return json({ puente: true, ...e, ultima_senal: new Date().toISOString() });
  } catch (e) {
    return json({ puente: false, motivo: 'pc_apagada', error: e.message, ultima_senal: guardado && guardado.en });
  }
}

export async function onRequestPost({ request, env }) {
  if (!checkToken(request, env)) return json({ error: 'unauthorized' }, 401);   // desvincular o reconectar: solo el equipo
  let b; try { b = await request.json(); } catch { b = {}; }
  const ruta = b.accion === 'salir' ? '/salir' : b.accion === 'reconectar' ? '/wa/reconectar' : null;
  if (!ruta) return json({ error: 'acción inválida' }, 400);
  try { return json(await alPuenteJson(env, ruta, { method: 'POST', body: '{}' })); }
  catch (e) { return json({ error: e.message }, e.status || 502); }
}
