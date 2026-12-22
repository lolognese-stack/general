// Objetivos: proyección a 4 meses. Solo admin (Lorenzo); el resto del equipo recibe 403.
//
//   GET    /api/objetivos                       todo lo de la pantalla (mes en curso, plan vigente, meses, equipo)
//   GET    /api/objetivos/partida               punto de partida sugerido (últimos 30 días)
//   GET    /api/objetivos/proyecciones          historial de planes guardados
//   POST   /api/objetivos/proyecciones          guardar plan { inicio:'YYYY-MM', partida, meta, nota } → queda vigente
//   POST   /api/objetivos/proyecciones/:id/activar   volver a un plan anterior
//   GET    /api/objetivos/gastos                otros gastos de marketing
//   POST   /api/objetivos/gastos                { mes:'YYYY-MM', concepto, monto_usd }
//   DELETE /api/objetivos/gastos/:id
import { esAdmin, json } from '../../_lib/auth.js';
import { usuarioDe } from '../../_lib/waweb.js';
import { resumen, partidaSugerida, historial, guardarPlan, activarPlan, listarGastos } from '../../_lib/objetivos-datos.js';
import { validarMeta, TASAS } from '../../_lib/proyeccion.js';

const YM = /^\d{4}-(0[1-9]|1[0-2])$/;
const numOk = (v) => typeof v === 'number' && Number.isFinite(v);

export async function onRequest({ request, env, params }) {
  if (!esAdmin(request, env)) return json({ error: 'forbidden' }, 403);
  const db = env.DB;
  const [recurso, id, accion] = params.ruta || [];
  const m = request.method;
  const body = m === 'POST' ? await request.json().catch(() => ({})) : {};

  if (!recurso && m === 'GET') return json(await resumen(db));
  if (recurso === 'partida' && m === 'GET') return json(await partidaSugerida(db));

  if (recurso === 'proyecciones') {
    if (!id && m === 'GET') return json({ planes: await historial(db) });
    if (!id && m === 'POST') {
      const { inicio, partida = {}, meta = {}, nota } = body;
      if (!YM.test(String(inicio || ''))) return json({ error: 'inicio: YYYY-MM' }, 400);
      const errores = validarMeta(meta);
      if (!numOk(partida.consultas) || partida.consultas < 0) errores.push('partida.consultas: número >= 0');
      if (!numOk(partida.reservas) || partida.reservas < 0) errores.push('partida.reservas: número >= 0');
      for (const k of TASAS) if (partida[k] != null && !(numOk(partida[k]) && partida[k] >= 0 && partida[k] <= 1)) errores.push(`partida.${k}: entre 0 y 1`);
      if (errores.length) return json({ error: errores.join('; '), errores }, 400);
      const limpio = (o, ks) => Object.fromEntries(ks.filter((k) => o[k] != null).map((k) => [k, o[k]]));
      const plan = await guardarPlan(db, {
        inicio,
        partida: limpio(partida, ['consultas', 'reservas', 'costo_consulta', ...TASAS]),
        meta: {
          ...limpio(meta, ['reservas_mes4', 'ganancia_reserva', 'cac_max', 'costo_consulta', ...TASAS]), pesos: meta.pesos,
          // Ajustes a mano por mes: solo las claves conocidas; un mes sin nada queda null (automático).
          ...(Array.isArray(meta.ajustes) ? { ajustes: meta.ajustes.map((a) => { const x = a ? limpio(a, ['reservas', ...TASAS]) : {}; return Object.keys(x).length ? x : null; }) } : {}),
        },
        nota: typeof nota === 'string' ? nota.slice(0, 500) : null,
      }, usuarioDe(request) || 'admin');
      return json({ ok: true, plan });
    }
    if (id && accion === 'activar' && m === 'POST') {
      const plan = await activarPlan(db, Number(id));
      return plan ? json({ ok: true, plan }) : json({ error: 'No existe' }, 404);
    }
  }

  if (recurso === 'gastos') {
    if (!id && m === 'GET') return json({ gastos: await listarGastos(db) });
    if (!id && m === 'POST') {
      const mes = String(body.mes || ''), concepto = String(body.concepto || '').trim().slice(0, 120), monto = Number(body.monto_usd);
      if (!YM.test(mes) || !concepto || !(monto >= 0)) return json({ error: 'Falta mes (YYYY-MM), concepto o monto' }, 400);
      await db.prepare(`INSERT INTO gastos_marketing (mes, concepto, monto_usd, creado_en) VALUES (?, ?, ?, ?)`).bind(mes, concepto, monto, new Date().toISOString()).run();
      return json({ ok: true });
    }
    if (id && m === 'DELETE') {
      await db.prepare(`DELETE FROM gastos_marketing WHERE id = ?`).bind(Number(id)).run();
      return json({ ok: true });
    }
  }
  return json({ error: 'no encontrado' }, 404);
}
