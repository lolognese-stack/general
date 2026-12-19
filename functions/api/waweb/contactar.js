import { checkInbox, json } from '../../_lib/auth.js';
import { porContactar, soloDerivados } from '../../_lib/waweb.js';
// GET /api/waweb/contactar → { leads: [{ lead_id, nombre, numero, creado_en, destinos, personas, a_medias, mensaje }] }
// Los que llenaron el formulario de la web y todavía nadie les escribió, con el mensaje que se
// precarga al abrirles el chat. La pestaña WhatsApp los muestra arriba de la lista ("Por contactar").

export async function onRequestGet({ request, env }) {
  if (!checkInbox(request, env)) return json({ error: 'unauthorized' }, 401);
  if (soloDerivados(request, env)) return json({ leads: [] });   // Álvaro ve solo los chats que le derivaron
  try { return json({ leads: await porContactar(env) }); }
  catch (e) { return json({ error: e.message }, 500); }
}
