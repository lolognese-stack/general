// API del Proyecto Claude "Propuestas Luna Llena" (Opus). Solo con la llave CRM_PROPUESTAS_IA_TOKEN (rolDePropuestasIA):
//   GET  /api/ia/pedidos/:id/contexto     { markdown, json }: todo lo del pedido, armado por código (ia-contexto.js)
//   GET  /api/ia/pedidos/:id/propuesta    el borrador actual (datos) + link de la vista previa
//   PUT  /api/ia/pedidos/:id/propuesta    textos y aclaraciones (propuesta-ia.js) -> BORRADOR. Si no hay propuesta, la arma sin IA.
//   GET  /api/ia/pagos-destino            lo cargado en "Se paga en destino"
//   POST /api/ia/pagos-destino            alta o edición (con id) de un pago, con su fuente
// Nunca: publicar, mandar, tocar precios o líneas de la cotización, leads ni nada más. Todo lo demás da 401 o 404.
// La llave tampoco entra en el resto de la API (no está en rolDe ni en rolDeCotizaciones).
import { rolDePropuestasIA, json } from '../../_lib/auth.js';
import { contextoPedido } from '../../_lib/ia-contexto.js';
import { aplicarTextosIA } from '../../_lib/propuesta-ia.js';
import { listarPagos, guardarPago, conPagosDestino } from '../../_lib/pagos-destino.js';
import { generarPropuesta } from '../../_lib/ct-propuestas.js';

const POR = 'Opus (Proyecto Propuestas)';
const parse = (v, d) => { try { return v ? JSON.parse(v) : d; } catch { return d; } };
const leerJson = async (request) => { try { return await request.json(); } catch { return null; } };
const vistaPrevia = (request, pedidoId) => `${new URL(request.url).origin}/panel-4c1f6a#/cotizaciones/pedido/${pedidoId}`;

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
      return json({ propuesta: { id: r.id, slug: r.slug, estado: r.estado, version: r.version, textos: r.textos, ia_modelo: r.ia_modelo, ia_en: r.ia_en }, datos: parse(r.borrador_json, {}), vista_previa: vistaPrevia(request, id) });
    }
    if (recurso === 'pedidos' && id && sub === 'propuesta' && m === 'PUT') {
      const body = await leerJson(request);
      if (!body || typeof body !== 'object') return json({ error: 'Falta el cuerpo (JSON)' }, 400);
      if (!(await env.DB.prepare(`SELECT id FROM ct_pedidos WHERE id = ?`).bind(id).first())) return json({ error: `No existe el pedido #${id}` }, 404);
      let r = await propuestaDe(env, id);
      if (!r) {
        // Sin propuesta: se arma sin IA (código) y sobre eso se aplican los textos de Opus.
        const g = await generarPropuesta(env, id, POR, { conIA: false });
        if (g.status >= 400) return g;
        r = await propuestaDe(env, id);
      }
      const base = parse(r.borrador_json, null);
      if (!base || !Array.isArray(base.flujo)) return json({ error: 'La propuesta no tiene datos' }, 409);
      const { datos, errores, avisos } = aplicarTextosIA(base, body);
      if (errores.length) return json({ error: 'No se guardó nada: corregí y volvé a mandar', errores, avisos }, 400);
      const final = conPagosDestino(datos, await listarPagos(env));
      const modelo = String(body.modelo || 'claude-opus').replace(/[^\w.:-]/g, '').slice(0, 60);
      const ahora = new Date().toISOString(), txt = JSON.stringify(final);
      // Queda como borrador (si estaba publicada, el cliente sigue viendo lo publicado hasta que Lorenzo publique).
      await env.DB.prepare(`UPDATE ct_propuestas SET borrador_json = ?, textos = 'ia', modelo = ?, datos_ia_json = ?, ia_modelo = ?, ia_en = ?, actualizada_en = ? WHERE id = ?`)
        .bind(txt, modelo, txt, modelo, ahora, ahora, r.id).run();
      return json({ ok: true, propuesta_id: r.id, estado: r.estado === 'publicada' ? 'publicada (con cambios sin publicar)' : 'borrador', vista_previa: vistaPrevia(request, id), avisos,
        se_paga_alla: final.pagosDestino });
    }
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
