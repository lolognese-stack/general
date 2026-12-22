import { checkInbox, checkToken, json } from '../../_lib/auth.js';
import { vincularLeads, calificarLeadDeChat, crearLeadDeChat, usuarioDe, chatPermitido, noDerivado } from '../../_lib/waweb.js';
import { probabilidadPedido } from '../../_lib/ct-cotizaciones.js';
// POST /api/waweb/lead { jid }                                        → vuelve a buscar el lead del CRM con el número de este chat.
// POST /api/waweb/lead { jid, accion: 'calificacion', ia_calificacion } → cambia la etiqueta del lead (la misma del Inbox).
// POST /api/waweb/lead { jid, accion: 'probabilidad', probabilidad } → Probabilidad del último pedido del lead del chat
//   (muy | probable | poco | no | null). Solo con la primera propuesta enviada; la pone una persona, nunca la IA.
// POST /api/waweb/lead { jid, accion: 'crear', nombre?, whatsapp? }    → crea el lead del chat (solo el equipo; si ya hay uno con ese número, lo une).
//   whatsapp sirve para los chats sin número a la vista (usuarios de WhatsApp, @lid); si no se sabe, el lead queda sin número.

export async function onRequestPost({ request, env }) {
  if (!checkInbox(request, env)) return json({ error: 'unauthorized' }, 401);
  let b; try { b = await request.json(); } catch { b = {}; }
  if (typeof b.jid !== 'string') return json({ error: 'falta jid' }, 400);
  if (!(await chatPermitido(request, env, b.jid))) return noDerivado();
  try {
    if (b.accion === 'calificacion') return json(await calificarLeadDeChat(env, b.jid, b.ia_calificacion, usuarioDe(request)));
    if (b.accion === 'probabilidad') {
      const c = await env.DB.prepare(`SELECT (SELECT max(id) FROM ct_pedidos p WHERE p.lead_id = c.lead_id) AS pid FROM waweb_chats c WHERE c.jid = ?`).bind(b.jid).first();
      if (!c || !c.pid) return json({ error: 'el chat no tiene pedido' }, 400);
      return probabilidadPedido(env, c.pid, b.probabilidad, usuarioDe(request));
    }
    if (b.accion === 'crear') {
      if (!checkToken(request, env)) return json({ error: 'solo el equipo puede crear leads' }, 403);
      return json(await crearLeadDeChat(env, b.jid, b.nombre, b.whatsapp));
    }
  } catch (e) { return json({ error: e.message }, e.status || 500); }
  const id = await vincularLeads(env, b.jid);
  return json({ lead_id: id || null });
}
