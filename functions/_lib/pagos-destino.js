// "Se paga en destino": tasas de ingreso y boletos que el cliente paga allá (no van en el precio de la propuesta).
// Tabla ct_pagos_destino (migración 086). Cada pago se une a un día de la propuesta por su servicio o por el lugar del banco
// de fotos (ct-mapa.js) que nombra ese día. La propuesta lo muestra en el día ("Se paga allá") y en un bloque final
// ("Lo que pagas allá") con el total aproximado por persona. Los montos salen SOLO de esta tabla, nunca de un texto libre.
import { lugaresDe, lugar } from './ct-mapa.js';

const num = (v) => (v === '' || v == null ? null : Number.isFinite(Number(v)) ? Math.round(Number(v) * 100) / 100 : NaN);
const txt = (v, max) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s ? s.slice(0, max) : null; };

export async function listarPagos(env, { todos = false } = {}) {
  const r = await env.DB.prepare(`SELECT * FROM ct_pagos_destino ${todos ? '' : 'WHERE activo = 1'} ORDER BY lugar, id`).all().catch(() => ({ results: [] }));
  return r.results;
}

// Valida un alta o edición. Devuelve { errores, d }.
export function leerPago(body = {}) {
  const errores = [];
  const d = {
    servicio_id: body.servicio_id == null || body.servicio_id === '' ? null : Number(body.servicio_id),
    lugar: txt(body.lugar, 40),
    concepto: txt(body.concepto, 120),
    monto_pen: num(body.monto_pen),
    usd_aprox: num(body.usd_aprox),
    nota: txt(body.nota, 160),
    en_total: body.en_total === 0 || body.en_total === false || body.en_total === '0' ? 0 : 1,
    fuente: txt(body.fuente, 300),
    verificado_en: txt(body.verificado_en, 10),
    activo: body.activo === 0 || body.activo === false ? 0 : 1,
  };
  if (d.servicio_id != null && !Number.isInteger(d.servicio_id)) errores.push('servicio_id no válido');
  if (d.lugar && !lugar(d.lugar)) errores.push(`El lugar "${d.lugar}" no está en el banco (ct-mapa.js)`);
  if (d.servicio_id == null && !d.lugar) errores.push('Falta servicio_id o lugar');
  if (!d.concepto) errores.push('Falta el concepto');
  if (Number.isNaN(d.monto_pen) || (d.monto_pen != null && (d.monto_pen < 0 || d.monto_pen > 5000))) errores.push('monto_pen no válido');
  if (Number.isNaN(d.usd_aprox) || (d.usd_aprox != null && (d.usd_aprox < 0 || d.usd_aprox > 1500))) errores.push('usd_aprox no válido');
  if (d.monto_pen == null && d.usd_aprox == null) errores.push('Falta el monto (monto_pen o usd_aprox)');
  if (!d.fuente) errores.push('Falta la fuente (de dónde sale el dato)');
  if (d.verificado_en && !/^\d{4}-\d{2}-\d{2}$/.test(d.verificado_en)) errores.push('verificado_en va como YYYY-MM-DD');
  return { errores, d };
}

// Alta (sin id) o edición (con id). por = quién lo cargó.
export async function guardarPago(env, body, por) {
  const { errores, d } = leerPago(body);
  if (errores.length) return { errores };
  const id = body.id == null ? null : Number(body.id);
  if (id) {
    const r = await env.DB.prepare(`UPDATE ct_pagos_destino SET servicio_id = ?, lugar = ?, concepto = ?, monto_pen = ?, usd_aprox = ?, nota = ?, en_total = ?, fuente = ?, verificado_en = ?, activo = ?, cargado_por = ?, actualizado_en = datetime('now') WHERE id = ?`)
      .bind(d.servicio_id, d.lugar, d.concepto, d.monto_pen, d.usd_aprox, d.nota, d.en_total, d.fuente, d.verificado_en, d.activo, por, id).run();
    if (!r.meta.changes) return { errores: [`No existe el pago ${id}`] };
    return { id };
  }
  const r = await env.DB.prepare(`INSERT INTO ct_pagos_destino (servicio_id, lugar, concepto, monto_pen, usd_aprox, nota, en_total, fuente, verificado_en, activo, cargado_por) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(d.servicio_id, d.lugar, d.concepto, d.monto_pen, d.usd_aprox, d.nota, d.en_total, d.fuente, d.verificado_en, d.activo, por).run();
  return { id: r.meta.last_row_id };
}

const fmt = (n, dec = 2) => new Intl.NumberFormat('es-PE', { minimumFractionDigits: dec, maximumFractionDigits: dec }).format(n);
// "S/ 75,00 (~USD 20,10)" o "~USD 2,30".
export function montoTxt(p) {
  const pen = Number(p.monto_pen) > 0 ? `S/ ${fmt(Number(p.monto_pen))}` : '';
  const usd = Number(p.usd_aprox) > 0 ? `~USD ${fmt(Number(p.usd_aprox))}` : '';
  return pen && usd ? `${pen} (${usd})` : pen || usd;
}

// Los lugares que toca un día (con su contexto): de las paradas, la ruta, el título original y los pasos del cronograma.
function lugaresDelDia(x) {
  const ids = new Set([...(x.lugares || []), ...(x.ruta || [])]);
  const ctx = `${x.ciudad || ''} ${x.empieza_en || ''}`;
  const textos = [...(x.se_hace || []), x.titulo || '', ...((x.momentos || []).map((m) => `${m.title || ''}. ${m.text || ''}`))];
  for (const t of textos) for (const l of lugaresDe(t, ctx)) ids.add(l.id);
  // Una parada que forma parte de otra (Maras es del Valle Sagrado) también cuenta para la de arriba.
  for (const id of [...ids]) { const l = lugar(id); if (l && l.de) ids.add(l.de); }
  return ids;
}

// Pone en cada día lo que se paga allá y arma el bloque final. Puro: devuelve una copia. Un pago va una sola vez en el
// viaje (el día que primero lo toca): el boleto del Valle Sagrado no se cobra dos veces si hay dos tours en el valle.
export function conPagosDestino(datos, pagos) {
  const d = JSON.parse(JSON.stringify(datos || {}));
  // Los que la cotización ya incluye (pagos_incluidos, lo marca Opus por propuesta) no se cobran allá.
  const incluidos = new Set((d.pagos_incluidos || []).map(Number));
  const activos = (pagos || []).filter((p) => p && p.activo !== 0 && !incluidos.has(Number(p.id)));
  const usados = new Set();
  const lista = [];
  for (const x of d.flujo || []) {
    if (x.t !== 'dia') continue;
    if (x.kind === 'libre') { x.pagos = []; continue; }
    const ids = lugaresDelDia(x), servs = new Set(x.servicios || []);
    x.pagos = [];
    for (const p of activos) {
      if (usados.has(p.id)) continue;
      if (!((p.servicio_id && servs.has(p.servicio_id)) || (p.lugar && ids.has(p.lugar)))) continue;
      usados.add(p.id);
      const item = { id: p.id, concepto: p.concepto, monto: montoTxt(p), nota: p.nota || '', usd: Number(p.usd_aprox) || 0, pen: Number(p.monto_pen) || 0, en_total: p.en_total !== 0, dia: x.dia };
      x.pagos.push(item);
      lista.push(item);
    }
  }
  const suma = (k) => Math.round(lista.filter((p) => p.en_total).reduce((s, p) => s + p[k], 0) * 100) / 100;
  // Un total en soles solo si todos los que suman tienen su monto en soles (si no, sería un total a medias).
  const suman = lista.filter((p) => p.en_total);
  d.pagosDestino = lista.length ? { items: lista, totalUsd: suman.every((p) => p.usd > 0) ? suma('usd') : null, totalPen: suman.every((p) => p.pen > 0) ? suma('pen') : null } : null;
  return d;
}
