// Guarda lo que escribió Opus como BORRADOR de la propuesta del pedido. Lo usan la llave del Proyecto (PUT /api/ia/pedidos/:id/propuesta)
// y el plan B del equipo ("Pegar de Opus": PUT /api/ct/pedidos/:id/propuesta-ia, cuando el Proyecto no llega al CRM por red).
// Si no hay propuesta, la arma sin IA (código) y aplica encima. Nunca publica: si estaba publicada, el cliente sigue viendo lo publicado.
import { json } from './auth.js';
import { aplicarTextosIA } from './propuesta-ia.js';
import { listarPagos, conPagosDestino } from './pagos-destino.js';
import { generarPropuesta } from './ct-propuestas.js';

const parse = (v, d) => { try { return v ? JSON.parse(v) : d; } catch { return d; } };
const propuestaDe = (env, pedidoId) => env.DB.prepare(`SELECT * FROM ct_propuestas WHERE pedido_id = ? ORDER BY id DESC LIMIT 1`).bind(pedidoId).first();
export const vistaPrevia = (origen, pedidoId) => `${origen}/panel-4c1f6a#/cotizaciones/pedido/${pedidoId}`;

export async function guardarTextosIA(env, pedidoId, body, { por, origen }) {
  if (!body || typeof body !== 'object') return json({ error: 'Falta el cuerpo (JSON)' }, 400);
  if (!(await env.DB.prepare(`SELECT id FROM ct_pedidos WHERE id = ?`).bind(pedidoId).first())) return json({ error: `No existe el pedido #${pedidoId}` }, 404);
  let r = await propuestaDe(env, pedidoId);
  if (!r) {
    const g = await generarPropuesta(env, pedidoId, por, { conIA: false });
    if (g.status >= 400) return g;
    r = await propuestaDe(env, pedidoId);
  }
  const base = parse(r.borrador_json, null);
  if (!base || !Array.isArray(base.flujo)) return json({ error: 'La propuesta no tiene datos' }, 409);
  const { datos, errores, avisos } = aplicarTextosIA(base, body);
  if (errores.length) return json({ error: 'No se guardó nada: corregí y volvé a mandar', errores, avisos }, 400);
  const final = conPagosDestino(datos, await listarPagos(env));
  const modelo = String(body.modelo || 'claude-opus').replace(/[^\w.:-]/g, '').slice(0, 60);
  const ahora = new Date().toISOString(), txt = JSON.stringify(final);
  await env.DB.prepare(`UPDATE ct_propuestas SET borrador_json = ?, textos = 'ia', modelo = ?, datos_ia_json = ?, ia_modelo = ?, ia_en = ?, actualizada_en = ? WHERE id = ?`)
    .bind(txt, modelo, txt, modelo, ahora, ahora, r.id).run();
  return json({ ok: true, propuesta_id: r.id, estado: r.estado === 'publicada' ? 'publicada (con cambios sin publicar)' : 'borrador', vista_previa: vistaPrevia(origen, pedidoId), avisos, se_paga_alla: final.pagosDestino });
}
