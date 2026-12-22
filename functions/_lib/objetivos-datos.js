// Datos reales para Objetivos (proyección a 4 meses). Las reglas de cálculo están en proyeccion.js.
//
// Qué cuenta en cada etapa (decidido el 21/12/2026):
//   Consulta   = chat 1 a 1 de WhatsApp (puente QR) cuyo PRIMER mensaje cae en el período (waweb_chats.primer_ts).
//                Los DM de Instagram y los leads de la web no cuentan.
//   Pedido     = fila de ct_pedidos creada en el período (sin los de prueba).
//   Calificado = pedido cuya primera propuesta se envió en el período (ct_pedidos.propuesta_en).
//   Reserva    = venta principal con seña (sena_pagada en adelante), fechada por el primer pago de seña aprobado.
// Los meses son de hora de Perú (UTC-5).
import {
  escalera, fraccionMes, filasEmbudo, cuelloDeBotella, pronostico, inversion, partidaDesdeConteos,
  indiceMes, sumarMeses, PESOS_DEFECTO, META_DEFECTO,
} from './proyeccion.js';

const OFFSET_H = 5; // Perú = UTC-5, sin horario de verano
const VENDIDA = "v.estado IN ('sena_pagada', 'confirmada', 'pagada', 'finalizada') AND v.venta_padre_id IS NULL";
const FECHA_RESERVA = `coalesce((SELECT min(p.creado_en) FROM venta_pagos p WHERE p.venta_id = v.id AND p.tipo = 'sena' AND p.estado = 'aprobado'), v.creado_en)`;
const SIN_PRUEBA = `coalesce(lower(creado_por), '') NOT LIKE '%prueba%'`;
// Una propuesta deja de estar "en juego" a los 60 días de enviada.
const DIAS_EN_JUEGO = 60;

export const hoyPeru = (ahora = new Date()) => new Date(ahora.getTime() - OFFSET_H * 3600e3).toISOString().slice(0, 10);

// [desde, hasta) en ms UTC para un mes YYYY-MM de Perú.
function limitesMes(ym) {
  const [y, m] = ym.split('-').map(Number);
  return [Date.UTC(y, m - 1, 1, OFFSET_H), Date.UTC(y, m, 1, OFFSET_H)];
}
const iso = (ms) => new Date(ms).toISOString().replace('T', ' ').slice(0, 19); // como datetime() de SQLite
const ymd = (ms) => new Date(ms - OFFSET_H * 3600e3).toISOString().slice(0, 10);

// Conteos del embudo y gasto de anuncios en [desde, hasta).
export async function conteos(db, desde, hasta) {
  const [a, b, c, d, e] = await db.batch([
    db.prepare(`SELECT count(*) AS n FROM waweb_chats WHERE es_grupo = 0 AND primer_ts >= ? AND primer_ts < ?`).bind(Math.floor(desde / 1000), Math.floor(hasta / 1000)),
    db.prepare(`SELECT count(*) AS n FROM ct_pedidos WHERE datetime(creado_en) >= ? AND datetime(creado_en) < ? AND ${SIN_PRUEBA}`).bind(iso(desde), iso(hasta)),
    db.prepare(`SELECT count(*) AS n FROM ct_pedidos WHERE propuesta_en IS NOT NULL AND datetime(propuesta_en) >= ? AND datetime(propuesta_en) < ? AND ${SIN_PRUEBA}`).bind(iso(desde), iso(hasta)),
    db.prepare(`SELECT count(*) AS n FROM ventas v WHERE ${VENDIDA} AND datetime(${FECHA_RESERVA}) >= ? AND datetime(${FECHA_RESERVA}) < ?`).bind(iso(desde), iso(hasta)),
    db.prepare(`SELECT coalesce(sum(inversion), 0) AS n FROM anuncios_dia WHERE fecha >= ? AND fecha < ?`).bind(ymd(desde), ymd(hasta)),
  ]);
  const v = (r) => (r.results[0] || {}).n || 0;
  return { consultas: v(a), pedidos: v(b), calificados: v(c), reservas: v(d), gasto_ads: v(e) };
}

async function gastosOtros(db, meses) {
  if (!meses.length) return {};
  const r = await db.prepare(`SELECT mes, sum(monto_usd) AS n FROM gastos_marketing WHERE mes IN (${meses.map(() => '?').join(',')}) GROUP BY mes`).bind(...meses).all();
  return Object.fromEntries(r.results.map((x) => [x.mes, x.n || 0]));
}

// Punto de partida sugerido: los últimos 30 días. Gasto = anuncios de esos días + otros gastos del mes anterior.
export async function partidaSugerida(db, ahora = Date.now()) {
  const c = await conteos(db, ahora - 30 * 86400e3, ahora);
  const mesAnt = sumarMeses(hoyPeru(new Date(ahora)).slice(0, 7), -1);
  const otros = (await gastosOtros(db, [mesAnt]))[mesAnt] || 0;
  return { ...partidaDesdeConteos({ ...c, gasto: c.gasto_ads + otros }), conteos: { ...c, gasto_otros: otros } };
}

export async function planVigente(db) {
  const r = await db.prepare(`SELECT * FROM proyecciones WHERE vigente = 1 ORDER BY id DESC LIMIT 1`).first();
  return r ? hidratarPlan(r) : null;
}
export function hidratarPlan(r) {
  const meta = { ...META_DEFECTO, ...JSON.parse(r.meta_json) };
  meta.pesos = { ...PESOS_DEFECTO, ...(meta.pesos || {}) };
  return { id: r.id, inicio: r.inicio, partida: JSON.parse(r.partida_json), meta, escalera: JSON.parse(r.escalera_json), nota: r.nota, creada_por: r.creada_por, creada_en: r.creada_en, vigente: !!r.vigente };
}

export async function historial(db) {
  const r = await db.prepare(`SELECT * FROM proyecciones ORDER BY id DESC LIMIT 30`).all();
  return r.results.map(hidratarPlan);
}

export async function guardarPlan(db, { inicio, partida, meta, nota }, por) {
  const esc = escalera(partida, meta);
  const ahora = new Date().toISOString();
  await db.batch([
    db.prepare(`UPDATE proyecciones SET vigente = 0 WHERE vigente = 1`),
    db.prepare(`INSERT INTO proyecciones (inicio, partida_json, meta_json, escalera_json, nota, vigente, creada_por, creada_en) VALUES (?, ?, ?, ?, ?, 1, ?, ?)`)
      .bind(inicio, JSON.stringify(partida), JSON.stringify(meta), JSON.stringify(esc), nota || null, por || null, ahora),
  ]);
  return planVigente(db);
}

export async function activarPlan(db, id) {
  const r = await db.prepare(`SELECT id FROM proyecciones WHERE id = ?`).bind(id).first();
  if (!r) return null;
  await db.batch([
    db.prepare(`UPDATE proyecciones SET vigente = 0 WHERE vigente = 1`),
    db.prepare(`UPDATE proyecciones SET vigente = 1 WHERE id = ?`).bind(id),
  ]);
  return planVigente(db);
}

// Por persona en el mes: pedidos que creó, primeras propuestas que envió, reservas que vendió (ventas.asesor).
async function equipo(db, desde, hasta) {
  const [p, q, r] = await db.batch([
    db.prepare(`SELECT coalesce(creado_por, 'Sin dato') AS quien, count(*) AS n FROM ct_pedidos WHERE datetime(creado_en) >= ? AND datetime(creado_en) < ? AND ${SIN_PRUEBA} GROUP BY quien`).bind(iso(desde), iso(hasta)),
    db.prepare(`SELECT coalesce((SELECT e.por FROM ct_pedido_estados e WHERE e.pedido_id = ct_pedidos.id AND e.estado = 'enviada' ORDER BY e.id LIMIT 1), 'Sin dato') AS quien, count(*) AS n
      FROM ct_pedidos WHERE propuesta_en IS NOT NULL AND datetime(propuesta_en) >= ? AND datetime(propuesta_en) < ? AND ${SIN_PRUEBA} GROUP BY quien`).bind(iso(desde), iso(hasta)),
    db.prepare(`SELECT coalesce(v.asesor, 'Sin dato') AS quien, count(*) AS n FROM ventas v WHERE ${VENDIDA} AND datetime(${FECHA_RESERVA}) >= ? AND datetime(${FECHA_RESERVA}) < ? GROUP BY quien`).bind(iso(desde), iso(hasta)),
  ]);
  const t = new Map();
  const sumar = (res, k) => res.results.forEach((x) => { const o = t.get(x.quien) || { quien: x.quien, pedidos: 0, propuestas: 0, reservas: 0 }; o[k] = x.n; t.set(x.quien, o); });
  sumar(p, 'pedidos'); sumar(q, 'propuestas'); sumar(r, 'reservas');
  return [...t.values()].map((o) => ({ ...o, cierre: o.propuestas ? o.reservas / o.propuestas : null }))
    .sort((a, b) => b.reservas - a.reservas || b.propuestas - a.propuestas || b.pedidos - a.pedidos);
}

// Propuestas abiertas (enviadas en los últimos 60 días, pedido no cerrado ni perdido, sin venta).
async function abiertas(db, ahora) {
  const r = await db.prepare(`SELECT p.id, p.nombre, p.probabilidad, p.propuesta_en FROM ct_pedidos p
    WHERE p.propuesta_en IS NOT NULL AND datetime(p.propuesta_en) >= ? AND p.estado NOT IN ('cerrada', 'perdida') AND ${SIN_PRUEBA.replace('creado_por', 'p.creado_por')}
      AND NOT EXISTS (SELECT 1 FROM ventas v WHERE ${VENDIDA} AND (v.ct_pedido_id = p.id OR (p.lead_id IS NOT NULL AND v.lead_id = p.lead_id AND datetime(v.creado_en) >= datetime(p.propuesta_en))))
    ORDER BY p.propuesta_en DESC LIMIT 200`).bind(iso(ahora - DIAS_EN_JUEGO * 86400e3)).all();
  return r.results;
}

// Todo lo que pinta Objetivos.
export async function resumen(db, ahora = Date.now()) {
  const hoy = hoyPeru(new Date(ahora));
  const mesHoy = hoy.slice(0, 7);
  const { dia, dias, f } = fraccionMes(hoy);
  const plan = await planVigente(db);
  const pesos = plan ? plan.meta.pesos : PESOS_DEFECTO;
  const gan = plan ? plan.meta.ganancia_reserva : META_DEFECTO.ganancia_reserva;

  // Meses que se muestran: los 4 del plan (los futuros sin real) o, sin plan, el mes en curso.
  const lista = plan ? [0, 1, 2, 3].map((k) => sumarMeses(plan.inicio, k)) : [mesHoy];
  const pasados = lista.filter((m) => m <= mesHoy);
  const otros = await gastosOtros(db, pasados);
  const meses = [];
  for (const m of lista) {
    const idx = plan ? indiceMes(plan.inicio, m) : null;
    const planMes = plan ? plan.escalera[idx - 1] : null;
    let real = null;
    if (m <= mesHoy) {
      const [d, h] = limitesMes(m);
      real = { ...(await conteos(db, d, Math.min(h, ahora))), gasto_otros: otros[m] || 0 };
    }
    meses.push({ mes: m, idx, plan: planMes, real, en_curso: m === mesHoy, inversion: real ? inversion(real, gan) : null });
  }

  const actual = meses.find((x) => x.en_curso) || null;
  const [d0, h0] = limitesMes(mesHoy);
  const realHoy = actual ? actual.real : { ...(await conteos(db, d0, ahora)), gasto_otros: (await gastosOtros(db, [mesHoy]))[mesHoy] || 0 };
  const planHoy = actual ? actual.plan : null;
  const ab = await abiertas(db, ahora);

  return {
    hoy, mes: mesHoy, dia, dias, f,
    plan,
    estado_plan: !plan ? 'sin_plan' : mesHoy < plan.inicio ? 'no_empezo' : indiceMes(plan.inicio, mesHoy) > 4 ? 'terminado' : 'en_curso',
    meses,
    este_mes: {
      real: realHoy,
      plan: planHoy,
      ...filasEmbudo(realHoy, planHoy, f, { dia, dias }),
      ganancia: (realHoy.reservas || 0) * gan,
      ganancia_esperada: planHoy ? Math.round(planHoy.ganancia * f) : null,
      cuello: cuelloDeBotella(realHoy, planHoy, f, gan),
      pronostico: pronostico(realHoy, f, ab, pesos, gan),
      inversion: inversion(realHoy, gan),
    },
    abiertas: ab,
    equipo: await equipo(db, d0, h0),
    ganancia_reserva: gan,
  };
}

export async function listarGastos(db) {
  const r = await db.prepare(`SELECT * FROM gastos_marketing ORDER BY mes DESC, id DESC LIMIT 200`).all();
  return r.results;
}
