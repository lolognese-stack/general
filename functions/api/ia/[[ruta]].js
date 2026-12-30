// API del Proyecto Claude "Propuestas Luna Llena" (Opus). Solo con la llave CRM_PROPUESTAS_IA_TOKEN (rolDePropuestasIA):
//   GET  /api/ia/pedidos/:id/contexto     { markdown, json }: todo lo del pedido, armado por código (ia-contexto.js)
//   GET  /api/ia/pedidos/:id/propuesta    el borrador actual (datos) + link de la vista previa
//   PUT  /api/ia/pedidos/:id/propuesta    textos y aclaraciones (propuesta-ia.js) -> se guardan y se PUBLICAN solos (sube la versión);
//                                         si algo bloquea (sin precio, versión vieja…) queda en borrador con `publicada: false, motivo`.
//                                         Si no hay propuesta, la arma sin IA.
//   GET  /api/ia/pagos-destino            lo cargado en "Se paga en destino"
//   POST /api/ia/pagos-destino            alta o edición (con id) de un pago, con su fuente
// Publica solo lo que ella misma acaba de guardar (publicada_por = "Opus (Proyecto Propuestas)"). Nunca: mandar al cliente,
// tocar precios o líneas de la cotización, leads ni nada más. Todo lo demás da 401 o 404.
// La llave tampoco entra en el resto de la API (no está en rolDe ni en rolDeCotizaciones).
import { rolDePropuestasIA, json } from '../../_lib/auth.js';
import { contextoPedido } from '../../_lib/ia-contexto.js';
import { listarPagos, guardarPago } from '../../_lib/pagos-destino.js';
import { guardarTextosIA, vistaPrevia as linkVista } from '../../_lib/propuesta-ia-guardar.js';

const POR = 'Opus (Proyecto Propuestas)';
const parse = (v, d) => { try { return v ? JSON.parse(v) : d; } catch { return d; } };
const leerJson = async (request) => { try { return await request.json(); } catch { return null; } };
const vistaPrevia = (request, pedidoId) => linkVista(new URL(request.url).origin, pedidoId);

async function propuestaDe(env, pedidoId) {
  return env.DB.prepare(`SELECT * FROM ct_propuestas WHERE pedido_id = ? ORDER BY id DESC LIMIT 1`).bind(pedidoId).first();
}

export async function onRequest({ request, env, params }) {
  if (!rolDePropuestasIA(request, env)) return json({ error: 'unauthorized' }, 401);
  const [recurso, idTxt, sub] = [].concat(params.ruta || []);
  const m = request.method;
  const id = /^\d+$/.test(idTxt || '') ? Number(idTxt) : null;
  try {
    if (recurso === 'pedidos' && id && sub === 'contexto' && m === 'GET') {
      const c = await contextoPedido(env, id);
      if (!c) return json({ error: `No existe el pedido #${id}` }, 404);
      const formato = new URL(request.url).searchParams.get('formato');
      if (formato === 'md') return new Response(c.markdown, { headers: { 'content-type': 'text/markdown; charset=utf-8' } });
      return json(c);
    }
    if (recurso === 'pedidos' && id && sub === 'propuesta' && m === 'GET') {
      const r = await propuestaDe(env, id);
      if (!r) return json({ propuesta: null, vista_previa: vistaPrevia(request, id) });
      return json({ propuesta: { id: r.id, slug: r.slug, estado: r.estado, version: r.version, textos: r.textos, ia_modelo: r.ia_modelo, ia_en: r.ia_en }, datos: { ...parse(r.borrador_json, {}), armado: undefined }, vista_previa: vistaPrevia(request, id) });
    }
    if (recurso === 'pedidos' && id && sub === 'propuesta' && m === 'PUT') return guardarTextosIA(env, id, await leerJson(request), { por: POR, origen: new URL(request.url).origin });
    if (recurso === 'pagos-destino' && !idTxt && m === 'GET') return json({ pagos: await listarPagos(env, { todos: true }) });
    if (recurso === 'pagos-destino' && !idTxt && m === 'POST') {
      const body = await leerJson(request);
      const g = await guardarPago(env, body || {}, POR);
      return g.errores ? json({ error: g.errores.join('; '), errores: g.errores }, 400) : json({ ok: true, id: g.id });
    }
    return json({ error: 'No existe (con esta llave solo: contexto, propuesta y pagos-destino)' }, 404);
  } catch (e) {
    return json({ error: String(e.message || e).slice(0, 300) }, 500);
  }
}
