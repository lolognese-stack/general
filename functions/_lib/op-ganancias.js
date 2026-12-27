// Operación › Mi parte (solo admin): cuánto ganó el dueño en cada venta, qué recogió y cuánto le queda.
// Ganancia general = precio menos costo. Mi ganancia (monto_cent) = la mitad, salvo que el dueño escriba otra. Centavos de USD.
import { json } from './auth.js';
import { listaVentas, hoyLima } from './op.js';

const esFecha = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !Number.isNaN(Date.parse(s + 'T12:00:00Z')) && new Date(s + 'T12:00:00Z').toISOString().slice(0, 10) === s;
const texto = (s, n) => String(s ?? '').trim().slice(0, n) || null;
// Una reserva de la web o de la propuesta que nunca pagó no es una venta todavía. Las canceladas tampoco cuentan.
export const cuenta = (v) => v.estado !== 'cancelada' && !(['web', 'propuesta'].includes(v.origen) && v.estado === 'pendiente_pago');

const mitad = (general) => (general === null ? null : Math.round(general / 2));
const entera = (x) => x === null || Number.isInteger(x);

export async function misGanancias(env) {
  const [todas, g, r, det] = await Promise.all([
    listaVentas(env, { filtro: 'todas' }),
    env.DB.prepare('SELECT venta_id, monto_cent, general_cent FROM venta_ganancias').all(),
    env.DB.prepare('SELECT * FROM ganancia_recojos ORDER BY fecha DESC, id DESC').all(),
    env.DB.prepare('SELECT DISTINCT venta_id FROM venta_servicio_ganancias').all(),
  ]);
  const de = new Map(g.results.map((x) => [x.venta_id, x]));
  const conDetalle = new Set(det.results.map((x) => x.venta_id));
  const ventas = todas.filter(cuenta).sort((a, b) => (a.creado_en < b.creado_en ? 1 : -1)).map((v) => ({
    id: v.id, nro: v.nro_ver ?? v.nro ?? null, nombre: v.nombre, producto: v.producto_nombre, fecha_inicio: v.fecha_inicio, moneda: v.moneda,
    total_cent: v.plata.total, saldo_cent: Math.max(0, v.plata.saldo), ganancia_cent: de.get(v.id)?.monto_cent ?? null, general_cent: de.get(v.id)?.general_cent ?? null,
    servicios_n: v.servicios_n, con_detalle: conDetalle.has(v.id),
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

// { general_cent, monto_cent }: los dos null = todavía sin cargar. Con la general sola, la del dueño es la mitad.
export async function guardarGanancia(env, ventaId, b) {
  const v = (await listaVentas(env, { filtro: 'todas' })).find((x) => x.id === ventaId);
  if (!v) return json({ error: 'No existe esa venta' }, 404);
  if (await env.DB.prepare('SELECT 1 FROM venta_servicio_ganancias WHERE venta_id = ? LIMIT 1').bind(ventaId).first()) return json({ error: 'Esta ganancia sale del Excel de la venta: corrígela ahí' }, 409);
  const general = b.general_cent ?? null, monto = b.monto_cent ?? mitad(general);
  if (general === null && b.monto_cent === null) {
    await env.DB.prepare('DELETE FROM venta_ganancias WHERE venta_id = ?').bind(ventaId).run();
    return misGanancias(env);
  }
  if (!Number.isInteger(monto) || monto < 0 || !entera(general) || general < 0) return json({ error: 'Escribe la ganancia como un número' }, 400);
  if ((v.moneda || 'USD') === 'USD' && Math.max(monto, general) > v.plata.total) return json({ error: 'La ganancia no puede ser mayor que el total de la venta' }, 400);
  if (general !== null && monto > general) return json({ error: 'Tu ganancia no puede ser mayor que la ganancia general' }, 400);
  await escribirTotal(env, ventaId, monto, general).run();
  return misGanancias(env);
}

const escribirTotal = (env, ventaId, monto, general) => env.DB.prepare(`INSERT INTO venta_ganancias (venta_id, monto_cent, general_cent, actualizado_en) VALUES (?, ?, ?, ?)
  ON CONFLICT(venta_id) DO UPDATE SET monto_cent = excluded.monto_cent, general_cent = excluded.general_cent, actualizado_en = excluded.actualizado_en`).bind(ventaId, monto, general, new Date().toISOString());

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

// ---------- el Excel de la venta: ganancia servicio por servicio ----------
const DIFERENCIA = 0;   // servicio_id de la fila "diferencia con el total de la venta"

// Ganancia general sugerida: precio menos costo de la cotización. Sin costo, o con costo igual al precio (tarifa de venta sin
// ganancia cargada), no se sabe: null, para que se complete a mano.
const sugerida = (s) => (s.venta_cent > 0 && s.costo_cent > 0 && s.costo_cent !== s.venta_cent ? s.venta_cent - s.costo_cent : null);

async function armarDetalle(env, ventaId) {
  const v = (await listaVentas(env, { filtro: 'todas' })).find((x) => x.id === ventaId);
  if (!v) return null;
  const [ss, gs] = await env.DB.batch([
    env.DB.prepare(`SELECT id, dia, fecha, fecha_fin, tipo, descripcion, detalle, pasajeros, costo_cent, venta_cent FROM venta_servicios
      WHERE venta_id = ? AND estado <> 'cancelado' AND del_pasajero = 0 ORDER BY (tipo = 'hotel'), COALESCE(dia, 999), orden, id`).bind(ventaId),
    env.DB.prepare('SELECT servicio_id, monto_cent, general_cent FROM venta_servicio_ganancias WHERE venta_id = ?').bind(ventaId),
  ]);
  const escrita = new Map(gs.results.map((x) => [x.servicio_id, x]));
  const guardado = gs.results.length > 0;
  // Una vez guardado manda lo escrito: lo que quedó en blanco sigue en blanco.
  // Lo guardado antes de que existiera la ganancia general no la tiene: ahí se muestra la de la cotización.
  const sinGeneral = !gs.results.some((x) => x.general_cent !== null);
  const valor = (id, sug) => ({ general_cent: sinGeneral ? sug : escrita.get(id)?.general_cent ?? null, ganancia_cent: guardado ? escrita.get(id)?.monto_cent ?? null : mitad(sug) });
  const lineas = ss.results.map((s) => ({ id: s.id, dia: s.dia, fecha: s.fecha, fecha_fin: s.fecha_fin, tipo: s.tipo, descripcion: s.descripcion, detalle: s.detalle, pasajeros: s.pasajeros,
    precio_cent: s.venta_cent || 0, ...valor(s.id, sugerida(s)) }));
  const dif = v.plata.total - lineas.reduce((a, l) => a + l.precio_cent, 0);
  // Un descuento sale de la ganancia. Si el total es mayor puede ser recargo de tarjeta u otra cosa: que lo diga el dueño.
  if (dif) lineas.push({ id: DIFERENCIA, tipo: 'diferencia', precio_cent: dif, ...valor(DIFERENCIA, dif < 0 ? dif : null) });
  return { venta: { id: v.id, nro: v.nro_ver ?? v.nro ?? null, nombre: v.nombre, producto: v.producto_nombre, total_cent: v.plata.total, moneda: v.moneda }, guardado, lineas };
}

export async function verDetalle(env, ventaId) {
  const d = await armarDetalle(env, ventaId);
  return d ? json(d) : json({ error: 'No existe esa venta' }, 404);
}

// Guarda la planilla entera: { lineas: [{ id, general_cent | null, monto_cent | null }] }. La ganancia de la venta pasa a ser la suma.
export async function guardarDetalle(env, ventaId, b) {
  const d = await armarDetalle(env, ventaId);
  if (!d) return json({ error: 'No existe esa venta' }, 404);
  const de = new Map(d.lineas.map((l) => [l.id, l]));
  const filas = [];
  for (const x of Array.isArray(b.lineas) ? b.lineas : []) {
    const l = de.get(x.id);
    if (!l) return json({ error: 'Los servicios de la venta cambiaron: vuelve a abrir el Excel' }, 409);
    const general = x.general_cent ?? null, monto = x.monto_cent ?? mitad(general);
    if (monto === null) continue;
    if (!Number.isInteger(monto) || !entera(general)) return json({ error: 'Escribe los montos como números' }, 400);
    const nombre = l.descripcion || 'la diferencia con la cotización';
    if (Math.max(monto, general ?? monto) > Math.max(0, l.precio_cent)) return json({ error: `La ganancia de "${nombre}" no puede ser mayor que su precio` }, 400);
    if (general !== null && general >= 0 && monto > general) return json({ error: `Tu ganancia en "${nombre}" no puede ser mayor que la ganancia general` }, 400);
    filas.push([l.id, monto, general]);
  }
  if (!filas.length) return json({ error: 'Escribe al menos una ganancia' }, 400);
  const total = filas.reduce((a, [, m]) => a + m, 0);
  const generales = filas.map((f) => f[2]).filter((x) => x !== null);
  if (total < 0) return json({ error: 'La ganancia total de la venta no puede quedar en negativo' }, 400);
  if ((d.venta.moneda || 'USD') === 'USD' && total > d.venta.total_cent) return json({ error: 'La ganancia no puede ser mayor que el total de la venta' }, 400);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM venta_servicio_ganancias WHERE venta_id = ?').bind(ventaId),
    ...filas.map(([id, m, g]) => env.DB.prepare('INSERT INTO venta_servicio_ganancias (venta_id, servicio_id, monto_cent, general_cent) VALUES (?, ?, ?, ?)').bind(ventaId, id, m, g)),
    escribirTotal(env, ventaId, total, generales.length ? generales.reduce((a, g) => a + g, 0) : null),
  ]);
  return misGanancias(env);
}

// Al cancelar o quitar un servicio, su ganancia deja de sumar.
export async function recalcularDetalles(env) {
  const suma = (col) => `(SELECT SUM(g.${col}) FROM venta_servicio_ganancias g
      WHERE g.venta_id = venta_ganancias.venta_id AND (g.servicio_id = 0 OR EXISTS (SELECT 1 FROM venta_servicios s
        WHERE s.id = g.servicio_id AND s.estado <> 'cancelado' AND s.del_pasajero = 0)))`;
  await env.DB.prepare(`UPDATE venta_ganancias SET monto_cent = MAX(0, COALESCE(${suma('monto_cent')}, 0)), general_cent = ${suma('general_cent')}
    WHERE venta_id IN (SELECT venta_id FROM venta_servicio_ganancias)`).run();
}
