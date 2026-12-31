// API de Operación (posventa y plata). Detrás del token del CRM; el rol 'operativo' (guías y
// choferes) entra solo a lo suyo y nunca recibe montos.
//   GET  hoy | ventas?filtro=&q= | ventas/:id | calendario?mes= | hoja?fecha= | tareas | config
//   POST ventas/desde-cotizacion { cotizacion_id, modalidad, sena_pct, saldo_limite, cuotas_n, primera_cuota }
//   PATCH ventas/:id                 datos, modalidad, fechas (reprogramar), factura, operativo…
//   POST ventas/:id/estado {estado} | /cuotas | /servicios | /pagos | /cargos | /cancelar | /link {accion}
//        /archivos | /viajeros | /complementaria
//   PATCH|DELETE servicios/:sid       DELETE cargos/:cid        POST pagos/:pid/anular|conforme
//   GET archivos/:aid                 POST ia/pasaporte | ia/factura
//   proveedores, gastos, fijos, tareas, clientes, duplicados, unir, cumples, numeros, revisar-pagos, export/:tipo
//   GET ics?k=<token>  (público con llave: feed para Google Calendar)
//   ganancias (solo admin) · PUT ganancias/:venta {general_cent, monto_cent} · GET|PUT ganancias/:venta/detalle · POST recojos · DELETE recojos/:id
//   finanzas/… (solo admin): resultado, anio, gastos, fijos, marketing, equipo, personas, pedidos · PATCH pagos/:pid {comision_pasarela_cent}
//   operacion/… (admin y cotizador): hoy, calendario, viajes, servicios, problemas, ideas, ics
//   propuestas (extras: opcionales y hoteles) · clientes/:id (ficha) · clientes/importar · ventas/:id/whatsapp | saldo-favor | comprobante
//   biblioteca/avisos · biblioteca/tarifario.csv · fotos · reportes?por=&desde=&hasta=
import { rolDeOperacion, json } from '../../_lib/auth.js';
import {
  leerJson, config, guardarConfig, ficha, sinMontos, sinCostos, listaVentas, ventaDesdeCotizacion, editarVenta, guardarCuotas,
  agregarServicio, editarServicio, borrarServicio, subirArchivo, bajarArchivo, registrarPago, anularPago, pagoConforme, anotarPasarela,
  agregarCargo, borrarCargo, cancelarVenta, estadoVenta, accionLink, guardarViajeros, crearComplementaria, leerConIA, hoyLima,
} from '../../_lib/op.js';
import {
  listarProveedores, guardarProveedor, listarGastos, guardarGasto, borrarGasto, pagarGasto, guardarFijos, registrarFijos,
  listarTareas, crearTarea, cerrarTarea, hoy, calendario, icsToken, feedIcs, hojaDelDia, clientes, duplicados, unirLeads,
  cumpleanos, marcarSaludo, guardarCliente, numeros, pagosPorRevisar, exportar,
} from '../../_lib/op-gestion.js';
import {
  listarPropuestasExtras, guardarExtras, saldoAFavor, fichaCliente, importarClientes, mandarWhatsApp, avisosBiblioteca, exportarTarifario,
  listarFotos, guardarFoto, borrarFoto, reportes, extrasHoy, emitirComprobante, saldoDe, serviciosDeEleccion, chatDeVenta,
} from '../../_lib/op-mas.js';
import { misGanancias, guardarGanancia, registrarRecojo, borrarRecojo, verDetalle, guardarDetalle, recalcularDetalles } from '../../_lib/op-ganancias.js';
import { finanzas } from '../../_lib/op-finanzas.js';
import { operacion } from '../../_lib/operacion.js';
import { borrarVenta } from '../../_lib/ventas.js';
import { tareaCerradaEnOperacion } from '../../_lib/chat-extras.js';

function quien(request, rol) {
  let u = request.headers.get('x-crm-usuario') || '';
  try { u = decodeURIComponent(u); } catch {}
  u = u.replace(/[^\p{L}\p{N} .'-]/gu, '').trim().slice(0, 40);
  return u || ({ admin: 'admin', operativo: 'operativo', cotizador: 'cotizador' }[rol] || 'equipo');
}

// Lo que puede hacer el operativo (todo lo demás le da 403).
const OPERATIVO = [
  ['GET', /^hoy$/], ['GET', /^ventas$/], ['GET', /^ventas\/[^/]+$/], ['GET', /^calendario$/], ['GET', /^hoja$/], ['GET', /^tareas$/],
  ['POST', /^tareas\/\d+\/cerrar$/], ['PATCH', /^servicios\/\d+$/], ['POST', /^ventas\/[^/]+\/archivos$/], ['GET', /^archivos\/\d+$/],
  ['POST', /^ventas\/[^/]+\/viajeros$/], ['POST', /^ia\/pasaporte$/], ['GET', /^config$/],
];
// El cotizador (Álvaro) además de su sección ve Operación completa salvo finanzas de la agencia.
const SOLO_EQUIPO = /^(gastos|fijos|numeros|revisar-pagos|export|unir|config$|reportes|clientes\/importar|biblioteca\/tarifario)/;

export async function onRequest(ctx) {
  const r = await atender(ctx);
  // Lo que recibe Álvaro sale sin costos ni ganancias, sea cual sea la ruta (los archivos pasan como están).
  if (rolDeOperacion(ctx.request, ctx.env) !== 'cotizador' || !/json/.test(r.headers.get('content-type') || '')) return r;
  return json(sinCostos(await r.json()), r.status);
}
async function atender({ request, env, params }) {
  const partes = [].concat(params.ruta || []);
  const ruta = partes.join('/');
  const metodo = request.method;
  const url = new URL(request.url);
  if (ruta === 'ics' && metodo === 'GET') return feedIcs(env, url.searchParams.get('k'));

  const rol = rolDeOperacion(request, env);
  if (!rol) return json({ error: 'unauthorized' }, 401);
  if (rol === 'operativo' && !OPERATIVO.some(([m, re]) => m === metodo && re.test(ruta))) return json({ error: 'Esto lo ve el equipo de ventas' }, 403);
  if (rol === 'cotizador' && SOLO_EQUIPO.test(ruta) && !(ruta === 'config' && metodo === 'GET')) return json({ error: 'Esto lo ve el equipo de Luna Llena' }, 403);
  if (rol !== 'admin' && /^(gastos|fijos)(\/|$)/.test(ruta)) return json({ error: 'Esto lo ve solo el administrador' }, 403);
  const por = quien(request, rol);
  const b = ['POST', 'PATCH', 'PUT'].includes(metodo) ? await leerJson(request) : {};
  if (rol === 'cotizador') { delete b.costo_cent; delete b.pagar_antes; }
  const q = (k) => url.searchParams.get(k) || '';
  const [a, id, sub, sub2] = partes;

  try {
    // ----- tablero -----
    if (ruta === 'hoy' && metodo === 'GET') {
      const r = await hoy(env, por, rol);
      if (rol === 'operativo') return r;
      const base = await r.json();
      return json({ ...base, ...(await extrasHoy(env)) });
    }
    if (ruta === 'config' && metodo === 'GET') {
      const conToken = rol === 'admin' || rol === 'cliente';
      const [c, ics] = await Promise.all([config(env), conToken ? icsToken(env) : undefined]);
      if (rol === 'operativo') return json({ equipo: c.equipo, guias: c.guias || [], choferes: c.choferes || [], asistencia: c.asistencia });
      return json({ ...c, ics_token: ics });
    }
    if (ruta === 'config' && metodo === 'PUT') { if (b.renovar_ics) await icsToken(env, true); return guardarConfig(env, b); }

    // ----- ventas -----
    if (a === 'ventas' && !id && metodo === 'GET') {
      const l = await listaVentas(env, { filtro: q('filtro'), q: q('q') });
      if (rol !== 'operativo') return json(l);
      return json(l.map((v) => { const s = sinMontos({ venta: v, que_sigue: v.que_sigue }); return { ...s.venta, plata: undefined, que_sigue: s.que_sigue }; }));
    }
    if (a === 'ventas' && id === 'desde-cotizacion' && metodo === 'POST') return ventaDesdeCotizacion(env, b, por);
    if (ruta === 'cotizaciones' && metodo === 'GET') {
      // Cotizaciones que se pueden convertir en venta: aprobadas primero, después las vigentes sin aprobar.
      const { results } = await env.DB.prepare(`SELECT c.id, c.variante, c.estado, c.total_venta_cent, c.version, p.id AS pedido_id, p.nombre, p.fecha_inicio, p.pasajeros
        FROM ct_cotizaciones c JOIN ct_pedidos p ON p.id = c.pedido_id
        WHERE c.estado <> 'reemplazada' AND p.estado NOT IN ('perdida') AND c.total_venta_cent > 0
          AND NOT EXISTS (SELECT 1 FROM ventas v WHERE v.ct_cotizacion_id = c.id AND v.estado <> 'cancelada')
          AND (c.estado = 'aprobada' OR c.actualizado_en > datetime('now', '-60 days'))
        ORDER BY (c.estado = 'aprobada') DESC, c.actualizado_en DESC LIMIT 80`).all();
      // Lo que el cliente eligió en la propuesta (hotel y opcionales) también suma al precio que se propone.
      const { results: props } = await env.DB.prepare(`SELECT pr.id, pr.cotizacion_id, pr.pedido_id, pr.eleccion_json, CASE WHEN pr.eleccion_json IS NOT NULL THEN pr.extras_json END AS extras_json
        FROM ct_propuestas pr ORDER BY pr.id DESC`).all();
      return json(results.map((c) => {
        const p = props.find((x) => x.cotizacion_id === c.id) || props.find((x) => x.pedido_id === c.pedido_id);
        let extra = 0;
        try { if (p && p.eleccion_json) extra = serviciosDeEleccion(JSON.parse(p.extras_json || 'null'), JSON.parse(p.eleccion_json), Number(c.pasajeros) || 1, c.fecha_inicio).extra; } catch {}
        return { ...c, eleccion_extra_cent: extra };
      }));
    }
    if (a === 'ventas' && id && sub === 'chat' && metodo === 'GET') return chatDeVenta(env, id);
    if (a === 'ventas' && id && !sub) {
      if (metodo === 'GET') { const f = await ficha(env, id); if (!f) return json({ error: 'No existe esa venta' }, 404); return json(rol === 'operativo' ? sinMontos(f) : f); }
      if (metodo === 'PATCH') return editarVenta(env, id, b, por);
      if (metodo === 'DELETE') {
        if (rol !== 'admin' && rol !== 'cliente') return json({ error: 'Solo el equipo puede borrar ventas.' }, 403);
        const r = await borrarVenta(env, id, (await leerJson(request)).confirmar);
        return r.error ? json({ error: r.error }, r.status) : json({ ok: true });
      }
    }
    if (a === 'ventas' && id && metodo === 'POST') {
      if (sub === 'estado') return estadoVenta(env, id, b.estado, por);
      if (sub === 'cuotas') return guardarCuotas(env, id, b, por);
      if (sub === 'servicios') return agregarServicio(env, id, b, por);
      if (sub === 'pagos') return registrarPago(env, id, b, por);
      if (sub === 'cargos') return agregarCargo(env, id, b, por);
      if (sub === 'cancelar') return cancelarVenta(env, id, b, por);
      if (sub === 'link') return accionLink(env, id, b.accion, por);
      if (sub === 'archivos') {
        if (rol === 'operativo' && !['viaje', 'identidad'].includes(b.categoria)) return json({ error: 'Solo documentos del viaje' }, 403);
        const r = await subirArchivo(env, id, b, por);
        if (rol === 'operativo' && r.status < 300) return json(sinMontos(await r.json()), r.status);
        return r;
      }
      if (sub === 'viajeros') { const r = await guardarViajeros(env, id, b, por); return rol === 'operativo' && r.status < 300 ? json(sinMontos(await r.json())) : r; }
      if (sub === 'complementaria') return crearComplementaria(env, id, b, por);
      if (sub === 'whatsapp') return mandarWhatsApp(env, id, b, por);
      if (sub === 'saldo-favor') return saldoAFavor(env, id, b, por);
      if (sub === 'comprobante') return emitirComprobante(env, id, b, por);
    }
    if (a === 'servicios' && id) {
      if (metodo === 'PATCH') { const r = await editarServicio(env, Number(id), b, por, rol); if (r.status < 300 && ('estado' in b || 'del_pasajero' in b)) await recalcularDetalles(env); return rol === 'operativo' && r.status < 300 ? json(sinMontos(await r.json())) : r; }
      if (metodo === 'DELETE') { const r = await borrarServicio(env, Number(id), por); if (r.status < 300) await recalcularDetalles(env); return r; }
    }
    if (a === 'cargos' && id && metodo === 'DELETE') return borrarCargo(env, Number(id), por);
    if (a === 'pagos' && id && metodo === 'PATCH') return anotarPasarela(env, Number(id), b.comision_pasarela_cent);
    if (a === 'pagos' && id && metodo === 'POST') {
      if (sub === 'anular') return anularPago(env, Number(id), por);
      if (sub === 'conforme') return pagoConforme(env, Number(id), por, b.valor !== false);
    }
    if (a === 'archivos' && id && metodo === 'GET') return bajarArchivo(env, Number(id), rol);
    if (a === 'archivos' && id && metodo === 'DELETE') { await env.DB.prepare('DELETE FROM op_archivos WHERE id = ?').bind(Number(id)).run(); return json({ ok: true }); }
    if (a === 'ia' && (id === 'pasaporte' || id === 'factura') && metodo === 'POST') return leerConIA(env, b, id);

    // ----- agenda -----
    if (ruta === 'calendario' && metodo === 'GET') return calendario(env, /^\d{4}-\d{2}$/.test(q('mes')) ? q('mes') : hoyLima().slice(0, 7), rol);
    if (ruta === 'hoja' && metodo === 'GET') return hojaDelDia(env, q('fecha') || hoyLima());
    if (a === 'tareas' && !id) { if (metodo === 'GET') return listarTareas(env, por, rol); if (metodo === 'POST') return crearTarea(env, b, por); }
    if (a === 'tareas' && id && sub === 'cerrar' && metodo === 'POST') { const r = await cerrarTarea(env, Number(id), b, por); if (r.status < 400) await tareaCerradaEnOperacion(env, Number(id)); return r; }

    // ----- proveedores y gastos -----
    if (a === 'proveedores') { if (metodo === 'GET') return listarProveedores(env); if (metodo === 'POST') return guardarProveedor(env, null, b); if (metodo === 'PATCH' && id) return guardarProveedor(env, Number(id), b); }
    if (a === 'gastos' && !id) { if (metodo === 'GET') return listarGastos(env, { mes: q('mes'), venta_id: q('venta_id'), pendientes: q('pendientes') }); if (metodo === 'POST') return guardarGasto(env, null, b, por); }
    if (a === 'gastos' && id) {
      if (metodo === 'PATCH') return guardarGasto(env, Number(id), b, por);
      if (metodo === 'DELETE') return borrarGasto(env, Number(id));
      if (metodo === 'POST' && sub === 'pagar') return pagarGasto(env, Number(id), b);
    }
    if (a === 'fijos') { if (metodo === 'PUT') return guardarFijos(env, b); if (metodo === 'POST' && id === 'registrar') return registrarFijos(env, b, por); }

    // ----- propuestas: opcionales y hoteles a elegir -----
    if (a === 'propuestas' && !id && metodo === 'GET') return listarPropuestasExtras(env);
    if (a === 'propuestas' && id && sub === 'extras' && metodo === 'PUT') return guardarExtras(env, Number(id), b, por);

    // ----- biblioteca y fotos -----
    if (ruta === 'biblioteca/avisos' && metodo === 'GET') return json(await avisosBiblioteca(env));
    if (ruta === 'biblioteca/tarifario.csv' && metodo === 'GET') return exportarTarifario(env);
    if (a === 'fotos' && !id) { if (metodo === 'GET') return listarFotos(env); if (metodo === 'POST') return guardarFoto(env, b, por); }
    if (a === 'fotos' && id && metodo === 'DELETE') return borrarFoto(env, Number(id));
    if (ruta === 'reportes' && metodo === 'GET') return reportes(env, { desde: q('desde'), hasta: q('hasta'), por: q('por') }, rol);

    // ----- clientes -----
    if (ruta === 'clientes/importar' && metodo === 'POST') return importarClientes(env, b, por);
    if (a === 'clientes' && id && !sub && metodo === 'GET') return fichaCliente(env, Number(id));
    if (a === 'clientes' && id && sub === 'saldo' && metodo === 'GET') return json(await saldoDe(env, Number(id)));
    if (a === 'clientes' && !id && metodo === 'GET') return clientes(env, q('q'));
    if (a === 'clientes' && id && metodo === 'PATCH') return guardarCliente(env, Number(id), b);
    if (a === 'clientes' && id && sub === 'saludado' && metodo === 'POST') return marcarSaludo(env, Number(id));
    if (ruta === 'duplicados' && metodo === 'GET') return duplicados(env);
    if (ruta === 'unir' && metodo === 'POST') return unirLeads(env, b.de, b.a, por);
    if (ruta === 'cumples' && metodo === 'GET') return json(await cumpleanos(env, Number(q('dias')) || 30));

    // ----- mis ganancias: personales del dueño, ni el equipo las ve -----
    if (a === 'ganancias' || a === 'recojos') {
      if (rol !== 'admin') return json({ error: 'Esto lo ve solo el administrador' }, 403);
      if (a === 'ganancias' && !id && metodo === 'GET') return misGanancias(env);
      if (a === 'ganancias' && id && sub === 'detalle' && metodo === 'GET') return verDetalle(env, id);
      if (a === 'ganancias' && id && sub === 'detalle' && metodo === 'PUT') return guardarDetalle(env, id, b);
      if (a === 'ganancias' && id && !sub && metodo === 'PUT') return guardarGanancia(env, id, b);
      if (a === 'recojos' && !id && metodo === 'POST') return registrarRecojo(env, b, por);
      if (a === 'recojos' && id && metodo === 'DELETE') return borrarRecojo(env, Number(id));
    }

    if (a === 'operacion') return rol === 'admin' || rol === 'cotizador' ? operacion(env, metodo, partes, b, q, por, rol, icsToken) : json({ error: 'Esto lo ven Goat y Álvaro' }, 403);
    if (a === 'finanzas') return rol === 'admin' ? finanzas(env, metodo, partes, b, q) : json({ error: 'Esto lo ve solo el administrador' }, 403);

    // ----- números -----
    if (ruta === 'numeros' && metodo === 'GET') return numeros(env, /^\d{4}-\d{2}$/.test(q('mes')) ? q('mes') : hoyLima().slice(0, 7), rol);
    if (ruta === 'revisar-pagos' && metodo === 'GET') return pagosPorRevisar(env);
    if (a === 'export' && id && metodo === 'GET') return exportar(env, id);

    return json({ error: 'Ruta desconocida: ' + metodo + ' ' + ruta }, 404);
  } catch (e) {
    return json({ error: String(e && e.message || e) }, 500);
  }
}
