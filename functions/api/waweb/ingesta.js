import { json } from '../../_lib/auth.js';
import { esElPuente } from '../../_lib/puente.js';
import { ingerir } from '../../_lib/waweb.js';
import { avisarEntrantes } from '../../_lib/app-avisos.js';
// POST /api/waweb/ingesta (x-puente-secret): el puente manda en lotes lo que pasa en el WhatsApp
// vinculado por QR: { chats, mensajes, cambios, chats_borrados, estado }. Ver _lib/waweb.js.
// Los mensajes entrantes en vivo de chats 1 a 1 se avisan ahí mismo (notificación de la app).

export async function onRequestPost({ request, env, waitUntil }) {
  if (!esElPuente(request, env)) return json({ error: 'unauthorized' }, 401);
  let b;
  try { b = await request.json(); } catch { return json({ error: 'body no es json' }, 400); }
  try {
    const { entrantes, ...r } = await ingerir(env, b || {});
    if (entrantes && entrantes.length) {
      const p = avisarEntrantes(env, entrantes).catch(() => {});
      if (typeof waitUntil === 'function') waitUntil(p); else await p;
    }
    return json(r);
  }
  catch (e) { return json({ error: e.message }, 500); }
}
