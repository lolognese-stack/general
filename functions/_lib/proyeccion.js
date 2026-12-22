// Proyección a 4 meses ("matemática inversa"): cálculo puro, sin base. Lo usan /api/objetivos y el simulador del
// panel (que repite escalera() para recalcular en vivo; si cambia algo acá, cambiarlo también en el panel, bloque
// Objetivos, función obEscalera).
//
// Embudo de Luna Llena:
//   Consulta (chat nuevo de WhatsApp) → Pedido (ct_pedidos) → Calificado (primera propuesta enviada) → Reserva (seña)
// Tasas, siempre en fracción 0-1:
//   pct_pedido     = pedidos / consultas
//   pct_calificado = calificados / pedidos
//   pct_reserva    = reservas / calificados
// La ganancia es un supuesto: reservas × ganancia_reserva (USD 100 por defecto, se ajusta en el simulador).

export const ETAPAS = ['consultas', 'pedidos', 'calificados', 'reservas'];
export const TASAS = ['pct_pedido', 'pct_calificado', 'pct_reserva'];
export const PESOS_DEFECTO = { muy: 0.6, probable: 0.3, poco: 0.1, no: 0 };
export const PROBABILIDADES = [['muy', 'Muy probable'], ['probable', 'Probable'], ['poco', 'Poco probable'], ['no', 'No va']];
export const META_DEFECTO = { reservas_mes4: 20, ganancia_reserva: 100, pct_pedido: 0.2, pct_calificado: 0.6, pct_reserva: 0.2, cac_max: 50, pesos: PESOS_DEFECTO };
// Umbrales del semáforo, contra lo esperado a hoy: Bien >= 100 %, Ajustar >= 80 %, Crítico debajo.
export const UMBRAL_BIEN = 1;
export const UMBRAL_AJUSTAR = 0.8;

const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const div = (a, b) => (n(a) != null && n(b) ? a / b : null);

// Reservas por mes que da un punto del embudo.
export function reservasDe(p) {
  const r = n(p.consultas) != null ? p.consultas * (p.pct_pedido || 0) * (p.pct_calificado || 0) * (p.pct_reserva || 0) : null;
  return r == null ? null : r;
}

// Punto de partida a partir de conteos de un período (los últimos 30 días).
export function partidaDesdeConteos(c) {
  return {
    consultas: c.consultas || 0,
    pct_pedido: div(c.pedidos, c.consultas),
    pct_calificado: div(c.calificados, c.pedidos),
    pct_reserva: div(c.reservas, c.calificados),
    costo_consulta: div(c.gasto, c.consultas),
    reservas: c.reservas || 0,
  };
}

// Escalera de 4 meses: reservas y tasas van parejo de la partida a la meta (mes 4 = meta).
// Para cada mes: cuántas consultas hacen falta con las tasas de ese mes, y de ahí pedidos y calificados.
// meta.ajustes[i] (opcional) pisa a mano las reservas o las tasas del mes i+1; lo que no trae queda automático.
// Los demás meses no se mueven: cada ajuste es solo de su mes.
export function escalera(partida, meta, meses = 4) {
  const r0 = n(partida.reservas) ?? reservasDe(partida) ?? 0;
  const rT = n(meta.reservas_mes4) ?? 0;
  // Una tasa de partida en 0 o vacía es "sin dato" (pocos casos en 30 días): se arranca desde la de la meta.
  const tasa0 = (k) => (n(partida[k]) > 0 ? partida[k] : n(meta[k]) ?? 0);
  const ajustes = Array.isArray(meta.ajustes) ? meta.ajustes : [];
  const out = [];
  for (let i = 1; i <= meses; i++) {
    const t = i / meses;
    const a = ajustes[i - 1] || {};
    const tasas = Object.fromEntries(TASAS.map((k) => [k, n(a[k]) > 0 ? a[k] : tasa0(k) + ((n(meta[k]) ?? tasa0(k)) - tasa0(k)) * t]));
    const reservas = n(a.reservas) != null && a.reservas >= 0 ? Math.round(a.reservas) : Math.round(r0 + (rT - r0) * t);
    const a_mano = ['reservas', ...TASAS].filter((k) => n(a[k]) != null && (k === 'reservas' ? a[k] >= 0 : a[k] > 0));
    const calificados = tasas.pct_reserva > 0 ? Math.ceil(reservas / tasas.pct_reserva) : null;
    const pedidos = calificados != null && tasas.pct_calificado > 0 ? Math.ceil(calificados / tasas.pct_calificado) : null;
    const consultas = pedidos != null && tasas.pct_pedido > 0 ? Math.ceil(pedidos / tasas.pct_pedido) : null;
    const costo = n(meta.costo_consulta) ?? n(partida.costo_consulta);
    out.push({
      mes: i, ...tasas, consultas, pedidos, calificados, reservas, a_mano,
      ganancia: Math.round(reservas * (meta.ganancia_reserva ?? 100)),
      // Presupuesto de marketing que piden esas consultas al costo actual por consulta; y el tope que permite el CAC máximo.
      presupuesto: consultas != null && costo != null ? Math.round(consultas * costo) : null,
      tope_cac: n(meta.cac_max) != null ? Math.round(reservas * meta.cac_max) : null,
    });
  }
  return out;
}

// Mes del plan (1..4) para un YYYY-MM; 0 = todavía no empezó, > meses = terminado.
export function indiceMes(inicio, mes) {
  const [ay, am] = inicio.split('-').map(Number);
  const [by, bm] = mes.split('-').map(Number);
  return (by - ay) * 12 + (bm - am) + 1;
}
export function sumarMeses(ym, k) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + k, 1));
  return d.toISOString().slice(0, 7);
}

// Qué fracción del mes pasó (día de hoy incluido), en hora de Perú. hoy = 'YYYY-MM-DD'.
export function fraccionMes(hoy) {
  const [y, m, d] = hoy.split('-').map(Number);
  const dias = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { dia: d, dias, f: d / dias };
}

export function estado(real, esperado) {
  if (n(esperado) == null || esperado <= 0) return null;
  if (n(real) == null) return 'sin_datos';
  const r = real / esperado;
  return r >= UMBRAL_BIEN ? 'bien' : r >= UMBRAL_AJUSTAR ? 'ajustar' : 'critico';
}

export function tasasReales(r) {
  return { pct_pedido: div(r.pedidos, r.consultas), pct_calificado: div(r.calificados, r.pedidos), pct_reserva: div(r.reservas, r.calificados) };
}

// Filas del embudo del mes en curso: real a hoy contra lo que el plan pide a hoy (prorrateado por día).
// Con { dia, dias }: falta = lo que queda para llegar al mes y por_dia = eso repartido en los días que quedan (hoy incluido).
export function filasEmbudo(real, planMes, f, cal = null) {
  const resto = cal && cal.dias >= cal.dia ? cal.dias - cal.dia + 1 : null;
  const etapas = ETAPAS.map((k) => {
    const esperado = planMes && planMes[k] != null ? planMes[k] * f : null;
    const falta = planMes && planMes[k] != null ? Math.max(0, planMes[k] - (real[k] ?? 0)) : null;
    return { k, real: real[k] ?? 0, plan_mes: planMes ? planMes[k] : null, esperado: esperado == null ? null : Math.round(esperado * 10) / 10, estado: estado(real[k] ?? 0, esperado),
      falta, por_dia: falta != null && resto ? Math.round((falta / resto) * 10) / 10 : null };
  });
  const tr = tasasReales(real);
  const tasas = TASAS.map((k) => ({ k, real: tr[k], plan: planMes ? planMes[k] : null, estado: tr[k] == null ? null : estado(tr[k], planMes ? planMes[k] : null) }));
  return { etapas, tasas };
}

// Cuello de botella: la palanca que más reservas suma si llega al plan, dejando las demás como están.
// Se proyecta al cierre del mes (dividido por f). Devuelve null si todo está en plan o no hay plan.
export function cuelloDeBotella(real, planMes, f, gananciaReserva = 100) {
  if (!planMes || !(f > 0)) return null;
  const tr = tasasReales(real);
  const t = (k) => tr[k] ?? planMes[k] ?? 0;
  const c = real.consultas || 0;
  const cands = [
    { k: 'consultas', real: c, plan: Math.round(planMes.consultas * f), extra: (planMes.consultas * f - c) * t('pct_pedido') * t('pct_calificado') * t('pct_reserva') },
    { k: 'pct_pedido', real: tr.pct_pedido, plan: planMes.pct_pedido, extra: c * (planMes.pct_pedido - t('pct_pedido')) * t('pct_calificado') * t('pct_reserva') },
    { k: 'pct_calificado', real: tr.pct_calificado, plan: planMes.pct_calificado, extra: c * t('pct_pedido') * (planMes.pct_calificado - t('pct_calificado')) * t('pct_reserva') },
    { k: 'pct_reserva', real: tr.pct_reserva, plan: planMes.pct_reserva, extra: c * t('pct_pedido') * t('pct_calificado') * (planMes.pct_reserva - t('pct_reserva')) },
  ];
  // Una tasa sin dato (denominador 0) no se puede señalar: el problema está antes.
  const validos = cands.filter((x) => x.real != null && x.extra > 0);
  if (!validos.length) return null;
  const top = validos.sort((a, b) => b.extra - a.extra)[0];
  const reservas = Math.max(1, Math.round(top.extra / f));
  return { k: top.k, real: top.real, plan: top.plan, reservas_extra: reservas, ganancia_extra: reservas * gananciaReserva };
}

// Pronóstico del mes: a este ritmo + propuestas abiertas ponderadas por Probabilidad.
export function pronostico(real, f, abiertas, pesos = PESOS_DEFECTO, gananciaReserva = 100) {
  const ritmo = f > 0 ? Math.round((real.reservas || 0) / f) : null;
  const porNivel = { muy: 0, probable: 0, poco: 0, no: 0, sin: 0 };
  for (const a of abiertas) porNivel[a.probabilidad && porNivel[a.probabilidad] != null ? a.probabilidad : 'sin']++;
  const enJuego = ['muy', 'probable', 'poco', 'no'].reduce((s, k) => s + porNivel[k] * (pesos[k] ?? PESOS_DEFECTO[k]), 0);
  return {
    ritmo, ganancia_ritmo: ritmo == null ? null : ritmo * gananciaReserva,
    en_juego: Math.round(enJuego * 10) / 10, ganancia_en_juego: Math.round(enJuego * gananciaReserva),
    por_nivel: porNivel, abiertas: abiertas.length,
  };
}

// Inversión de un mes: gasto total, costo por consulta, CAC y retorno (ganancia / gasto).
export function inversion(real, gananciaReserva = 100) {
  const gasto = (real.gasto_ads || 0) + (real.gasto_otros || 0);
  return {
    gasto, gasto_ads: real.gasto_ads || 0, gasto_otros: real.gasto_otros || 0,
    costo_consulta: div(gasto, real.consultas), cac: div(gasto, real.reservas),
    retorno: gasto > 0 ? ((real.reservas || 0) * gananciaReserva) / gasto : null,
  };
}

// Validación de lo que manda el simulador al guardar.
export function validarMeta(m) {
  const e = [];
  const frac = (k) => { if (!(typeof m[k] === 'number' && m[k] > 0 && m[k] <= 1)) e.push(`${k}: entre 0 y 1`); };
  if (!(Number.isFinite(m.reservas_mes4) && m.reservas_mes4 >= 0)) e.push('reservas_mes4: número >= 0');
  if (!(Number.isFinite(m.ganancia_reserva) && m.ganancia_reserva > 0)) e.push('ganancia_reserva: número > 0');
  TASAS.forEach(frac);
  if (m.cac_max != null && !(Number.isFinite(m.cac_max) && m.cac_max >= 0)) e.push('cac_max: número >= 0');
  if (m.pesos) for (const [k] of PROBABILIDADES) if (!(m.pesos[k] >= 0 && m.pesos[k] <= 1)) e.push(`pesos.${k}: entre 0 y 1`);
  if (m.ajustes != null) {
    if (!Array.isArray(m.ajustes) || m.ajustes.length > 4) e.push('ajustes: lista de hasta 4 meses');
    else m.ajustes.forEach((a, i) => {
      if (a == null) return;
      if (typeof a !== 'object') { e.push(`ajustes[${i}]: objeto`); return; }
      if (a.reservas != null && !(Number.isFinite(a.reservas) && a.reservas >= 0)) e.push(`ajustes[${i}].reservas: número >= 0`);
      for (const k of TASAS) if (a[k] != null && !(typeof a[k] === 'number' && a[k] > 0 && a[k] <= 1)) e.push(`ajustes[${i}].${k}: entre 0 y 1`);
    });
  }
  return e;
}
