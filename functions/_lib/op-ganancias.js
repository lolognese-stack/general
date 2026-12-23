// Finanzas › Mis ganancias (solo admin): cuánto ganó el dueño en cada venta, qué recogió y cuánto le queda.
// La ganancia se escribe a mano por venta (no hay costos de donde sacarla). Montos en centavos de USD.
import { json } from './auth.js';
import { listaVentas, hoyLima } from './op.js';

const esFecha = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !Number.isNaN(Date.parse(s + 'T12:00:00Z')) && new Date(s + 'T12:00:00Z').toISOString().slice(0, 10) === s;
const texto = (s, n) => String(s ?? '').trim().slice(0, n) || null;
// Una reserva de la web o de la propuesta que nunca pagó no es una venta todavía. Las canceladas tampoco cuentan.
const cuenta = (v) => v.estado !== 'cancelada' && !(['web', 'propuesta'].includes(v.origen) && v.estado === 'pendiente_pago');

export async function misGanancias(env) {
  const [todas, g, r] = await Promise.all([
    listaVentas(env, { filtro: 'todas' }),
    env.DB.prepare('SELECT venta_id, monto_cent FROM venta_ganancias').all(),
    env.DB.prepare('SELECT * FROM ganancia_recojos ORDER BY fecha DESC, id DESC').all(),
  ]);
  const de = new Map(g.results.map((x) => [x.venta_id, x.monto_cent]));
  const ventas = todas.filter(cuenta).sort((a, b) => (a.creado_en < b.creado_en ? 1 : -1)).map((v) => ({
    id: v.id, nro: v.nro_ver ?? v.nro ?? null, nombre: v.nombre, producto: v.producto_nombre, fecha_inicio: v.fecha_inicio, moneda: v.moneda,
    total_cent: v.plata.total, saldo_cent: Math.max(0, v.plata.saldo), ganancia_cent: de.has(v.id) ? de.get(v.id) : null,
  }));
  const suma = (l, k) => l.reduce((a, x) => a + (x[k] || 0), 0);
  const mes = hoyLima().slice(0, 7);
  const ganado = suma(ventas, 'ganancia_cent'), recogido = suma(r.results, 'monto_cent');
  return json({
    ventas, recojos: r.results,
    resumen: {
      ganado, recogido, por_recoger: ganado - recogido,
      recogido_mes: suma(r.results.filter((x) => x.fecha.slice(0, 7) === mes), 'monto_cent'),
      sin_cobrar: suma(ventas.filter((v) => v.saldo_cent > 0), 'ganancia_cent'),   // ganancia de ventas que el cliente no terminó de pagar
      sin_ganancia: ventas.filter((v) => v.ganancia_cent === null).length,
    },
  });
}

// monto_cent null = todavía sin cargar.
export async function guardarGanancia(env, ventaId, b) {
  const v = (await listaVentas(env, { filtro: 'todas' })).find((x) => x.id === ventaId);
  if (!v) return json({ error: 'No existe esa venta' }, 404);
  if (b.monto_cent === null) {
    await env.DB.prepare('DELETE FROM venta_ganancias WHERE venta_id = ?').bind(ventaId).run();
    return misGanancias(env);
  }
  if (!Number.isInteger(b.monto_cent) || b.monto_cent < 0) return json({ error: 'Escribe la ganancia como un número' }, 400);
  if ((v.moneda || 'USD') === 'USD' && b.monto_cent > v.plata.total) return json({ error: 'La ganancia no puede ser mayor que el total de la venta' }, 400);
  await env.DB.prepare(`INSERT INTO venta_ganancias (venta_id, monto_cent, actualizado_en) VALUES (?, ?, ?)
    ON CONFLICT(venta_id) DO UPDATE SET monto_cent = excluded.monto_cent, actualizado_en = excluded.actualizado_en`).bind(ventaId, b.monto_cent, new Date().toISOString()).run();
  return misGanancias(env);
}

export async function registrarRecojo(env, b, por) {
  if (!Number.isInteger(b.monto_cent) || b.monto_cent <= 0) return json({ error: 'Escribe cuánto recogiste' }, 400);
  if (!esFecha(b.fecha)) return json({ error: 'La fecha no es válida' }, 400);
  await env.DB.prepare('INSERT INTO ganancia_recojos (fecha, monto_cent, medio, nota, creado_por, creado_en) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(b.fecha, b.monto_cent, texto(b.medio, 60), texto(b.nota, 300), por, new Date().toISOString()).run();
  return misGanancias(env);
}

export async function borrarRecojo(env, id) {
  await env.DB.prepare('DELETE FROM ganancia_recojos WHERE id = ?').bind(id).run();
  return misGanancias(env);
}
