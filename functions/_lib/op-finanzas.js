// Finanzas del dueño (solo admin): gastos, equipo con comisiones y resultado del mes. Centavos de USD.
//
// Reglas (decididas por el dueño el 27/12/2026):
//   · El resultado mide SU parte: Mi ganancia de lo vendido en el mes menos los costos. Un costo que paga la agencia le resta la
//     mitad (sale antes de repartir); uno que paga él, entero.
//   · Un viaje cuenta en el mes en que se vendió (ventas.creado_en, como Cómo voy), y su comisión resta en ese mismo mes.
//   · La comisión es un % de Mi ganancia y se cobra recién cuando el cliente terminó de pagar: ahí entra en la liquidación.
//   · El bono cuenta pedidos con fecha: una vez por cliente y mes de viaje, sin pruebas.
//   · Todo arranca en diciembre de 2026.
// Se lee todo una vez (traer) y cada mes se calcula en memoria.
import { json } from './auth.js';
import { config, guardarConfig, listaVentas, hoyLima, esFecha, txt } from './op.js';
import { cuenta } from './op-ganancias.js';
import { tokenNuevo } from './ventas.js';

export const INICIO = '2026-12';
export const TIPOS_GASTO = ['Software', 'Oficina', 'Impuestos', 'Servicios profesionales', 'Otros'];
const PAGADORES = ['agencia', 'yo'];
const CON_PASARELA = /tarjeta|\bpos\b|link|izipay|mercado|paypal|stripe|culqi|niubiz/i;

const esMes = (s) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s || '');
const esDia = (s) => esFecha(s) && !Number.isNaN(Date.parse(s + 'T12:00:00Z')) && new Date(s + 'T12:00:00Z').toISOString().slice(0, 10) === s;
export const masMeses = (m, n) => { const d = new Date(m + '-15T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
const diasDelMes = (m) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).getUTCDate();
const mayor = (a, b) => (a > b ? a : b);
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const positivo = (n) => Number.isInteger(n) && n > 0;
const suma = (l, f) => l.reduce((a, x) => a + (f(x) || 0), 0);
const parte = (cent, pagador) => (pagador === 'yo' ? cent : Math.round(cent / 2));   // lo que le resta al dueño
const leer = (s, d) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
// Las fechas de la base vienen en UTC ("2026-12-31 23:10:00" o ISO); el día que vale es el de Perú.
const diaPeru = (s) => (String(s).length <= 10 ? String(s) : new Date(Date.parse(/[zZ]$|[+-]\d\d:\d\d$/.test(s) ? s : String(s).replace(' ', 'T') + 'Z') - 5 * 3600e3).toISOString().slice(0, 10));
const sha = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((x) => x.toString(16).padStart(2, '0')).join('');

// ---------- lectura ----------
export async function traer(env, hoy = hoyLima()) {
  const [todas, r] = await Promise.all([
    listaVentas(env, { filtro: 'todas' }),
    env.DB.batch([
      'SELECT venta_id, monto_cent FROM venta_ganancias',
      "SELECT id, venta_id, tipo, monto_centavos, proveedor, comision_pasarela_cent, COALESCE(fecha_pago, creado_en) AS fecha FROM venta_pagos WHERE estado = 'aprobado'",
      'SELECT id, lead_id, nombre, fecha_inicio, pasajeros, creado_por, responsable, creado_en FROM ct_pedidos ORDER BY id',
      'SELECT id, nombre, baja, clave_hash IS NOT NULL AS con_clave FROM fin_personas ORDER BY nombre',
      'SELECT * FROM fin_esquemas ORDER BY desde',
      'SELECT * FROM fin_liquidaciones',
      'SELECT * FROM fin_gastos ORDER BY fecha DESC, id DESC',
      'SELECT * FROM fin_fijos WHERE activo = 1 ORDER BY dia, concepto',
      `SELECT mes, SUM(usd) AS usd FROM (SELECT substr(fecha, 1, 7) AS mes, inversion AS usd FROM anuncios_dia
        UNION ALL SELECT substr(fecha, 1, 7), inversion FROM anuncios_mensajes_dia UNION ALL SELECT mes, monto_usd FROM gastos_marketing) GROUP BY mes`,
      "SELECT valor FROM op_config WHERE clave = 'fin_marketing_pagador'",
    ].map((q) => env.DB.prepare(q))),
  ]);
  const [gan, pagos, pedidos, personas, esquemas, liqs, gastos, fijos, mk, cfg] = r.map((x) => x.results);
  const ganancia = new Map(gan.map((x) => [x.venta_id, x.monto_cent]));
  const pagosDe = new Map();
  pagos.forEach((p) => { p.fecha = diaPeru(p.fecha); pagosDe.set(p.venta_id, [...(pagosDe.get(p.venta_id) || []), p]); });
  const ventas = todas.map((v) => ({ id: v.id, nro: v.nro_ver ?? null, nombre: v.nombre, producto: v.producto_nombre, asesor: v.asesor || '', mes: v.creado_en.slice(0, 7), viva: cuenta(v),
    cancelada: v.cancelada_en ? diaPeru(v.cancelada_en).slice(0, 7) : null, ganancia: ganancia.get(v.id) ?? null, pagada_en: pagadaEn(v.plata, pagosDe.get(v.id) || []), pagos: pagosDe.get(v.id) || [] }));
  const liquidaciones = new Map(liqs.map((l) => [`${l.persona_id}|${l.mes}`, { ...l, detalle: leer(l.detalle_json, null) }]));
  return {
    hoy, mesHoy: hoy.slice(0, 7), ventas, ventaDe: new Map(ventas.map((v) => [v.id, v])), personas, liquidaciones, gastos, fijos,
    esquemas: esquemas.map((e) => ({ ...e, escalones: leer(e.escalones_json, null) })),
    pedidos: marcarPedidos(pedidos), liquidadas: yaLiquidadas(liquidaciones),
    marketing: new Map(mk.map((x) => [x.mes, Math.round((x.usd || 0) * 100)])), marketingPagador: leer(cfg[0]?.valor, 'agencia'),
  };
}

// Día en que el cliente terminó de pagar (el último cruce del total), o null si todavía debe.
function pagadaEn(plata, pagos) {
  if (plata.saldo > 0 || !(plata.pagado > 0)) return null;
  let lleva = 0, dia = null;
  for (const p of [...pagos].sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : a.id - b.id))) {
    const antes = lleva;
    lleva += p.tipo === 'reembolso' ? -p.monto_centavos : p.monto_centavos;
    if (lleva >= plata.total && antes < plata.total) dia = p.fecha;
  }
  return dia;
}

// Qué pedidos cuentan para el bono. La clave "cliente + mes de viaje" evita que un viaje cargado dos veces pague doble.
function marcarPedidos(pedidos) {
  const vistos = new Set();
  return pedidos.map((p) => {
    const clave = `${p.lead_id ? 'l' + p.lead_id : 'n' + norm(p.nombre)}|${String(p.fecha_inicio || '').slice(0, 7)}`;
    const motivo = /prueba/i.test(`${p.creado_por || ''} ${p.nombre}`) ? 'prueba' : !p.fecha_inicio ? 'sin fecha' : !(p.pasajeros > 0) ? 'sin personas' : vistos.has(clave) ? 'repetido' : null;
    if (!motivo) vistos.add(clave);
    return { id: p.id, nombre: p.nombre, fecha_inicio: p.fecha_inicio, pasajeros: p.pasajeros, mes: diaPeru(p.creado_en).slice(0, 7), dia: diaPeru(p.creado_en), responsable: p.responsable || p.creado_por || '', motivo };
  });
}

// venta → lo que ya se pagó por ella en liquidaciones cerradas. Una venta se liquida una sola vez, aunque después cambie de asesor.
function yaLiquidadas(liquidaciones) {
  const m = new Map();
  for (const l of [...liquidaciones.values()].filter((x) => x.estado !== 'borrador').sort((a, b) => (a.mes < b.mes ? -1 : 1)))
    for (const c of l.detalle.comisiones) { const x = m.get(c.venta_id) || { persona_id: l.persona_id, mes: l.mes, nombre: c.nombre, pagador: c.pagador, cent: 0 }; x.cent += c.cent; m.set(c.venta_id, x); }
  return m;
}

// ---------- cálculo ----------
const esquemaDe = (d, persona, mes) => (persona.baja && mes > persona.baja ? null : d.esquemas.filter((e) => e.persona_id === persona.id && e.desde <= mes).pop() || null);
const liqDe = (d, persona, mes) => d.liquidaciones.get(`${persona.id}|${mes}`);
const cerrada = (d, persona, mes) => { const l = liqDe(d, persona, mes); return !!l && l.estado !== 'borrador'; };
const mesAbierto = (d, persona, mes) => { let m = mes; while (cerrada(d, persona, m)) m = masMeses(m, 1); return m; };
export const bonoDe = (escalones, n) => (escalones || []).reduce((a, e) => (n >= e.desde && e.desde >= a.desde ? e : a), { desde: 0, monto_cent: 0 });

// Comisiones de una persona que todavía no se liquidaron. `mes` = liquidación en la que entran; null = el cliente no terminó de pagar.
function comisionesAbiertas(d, persona) {
  const l = [];
  for (const v of d.ventas) {
    if (v.mes < INICIO || !v.viva || d.liquidadas.has(v.id) || norm(v.asesor) !== norm(persona.nombre)) continue;
    const e = esquemaDe(d, persona, v.mes);
    if (!e || !(e.comision_pct > 0)) continue;
    l.push({ venta_id: v.id, nro: v.nro, nombre: v.nombre, mes_venta: v.mes, pagador: e.pagador, pct: e.comision_pct,
      cent: v.ganancia === null ? null : Math.round(v.ganancia * e.comision_pct / 100), mes: v.pagada_en && v.ganancia !== null ? mesAbierto(d, persona, mayor(v.mes, v.pagada_en.slice(0, 7))) : null });
  }
  // Una venta que se canceló (o se borró) después de pagar su comisión: se descuenta en la siguiente liquidación abierta.
  for (const [id, q] of d.liquidadas) {
    const v = d.ventaDe.get(id);
    if (q.persona_id !== persona.id || q.cent <= 0 || (v && v.viva)) continue;
    l.push({ venta_id: id, nro: v ? v.nro : null, nombre: q.nombre, mes_venta: v ? v.mes : q.mes, pagador: q.pagador, cent: -q.cent, cancelada: true, mes: mesAbierto(d, persona, mayor(masMeses(q.mes, 1), (v && v.cancelada) || INICIO)) });
  }
  return l;
}

export function liquidar(d, persona, mes) {
  const l = liqDe(d, persona, mes);
  if (l && l.estado !== 'borrador') return { ...l.detalle, estado: l.estado, cerrada_en: l.cerrada_en, pagada_en: l.pagada_en };
  const e = esquemaDe(d, persona, mes);
  const pedidos_n = d.pedidos.filter((p) => !p.motivo && p.mes === mes && norm(p.responsable) === norm(persona.nombre)).length;
  const comisiones = comisionesAbiertas(d, persona).filter((c) => c.mes === mes).map(({ mes: _, ...c }) => c);
  const r = { pagador: (e || d.esquemas.filter((x) => x.persona_id === persona.id).pop() || {}).pagador || 'agencia', fijo_cent: (e && e.fijo_cent) || 0, pedidos_n, bono_cent: e ? bonoDe(e.escalones, pedidos_n).monto_cent : 0,
    comisiones, comision_cent: suma(comisiones, (c) => c.cent), ajuste_cent: l ? l.ajuste_cent : 0, ajuste_motivo: l ? l.ajuste_motivo : null };
  return { ...r, total_cent: r.fijo_cent + r.bono_cent + r.comision_cent + r.ajuste_cent, estado: 'borrador' };
}
const conAlgo = (d, persona, mes, q) => !!(esquemaDe(d, persona, mes) || q.comisiones.length || q.ajuste_cent || q.estado !== 'borrador');

// Lo que el equipo le cuesta al dueño por lo vendido y trabajado en el mes (las comisiones van al mes de la venta).
function costoEquipo(d, mes) {
  let total = 0, mio = 0;
  const sumar = (cent, pagador) => { total += cent; mio += parte(cent, pagador); };
  const vendidas = new Map(d.ventas.filter((v) => v.mes === mes && v.viva).map((v) => [v.id, v]));
  for (const p of d.personas) {
    const q = liquidar(d, p, mes);
    if (conAlgo(d, p, mes, q)) sumar(q.fijo_cent + q.bono_cent + q.ajuste_cent, q.pagador);
    for (const c of comisionesAbiertas(d, p)) if (!c.cancelada && vendidas.has(c.venta_id)) sumar(c.cent || 0, c.pagador);
  }
  for (const id of vendidas.keys()) { const q = d.liquidadas.get(id); if (q && q.cent > 0) sumar(q.cent, q.pagador); }
  return { total, mio };
}

export function resultado(d, mes) {
  const ventas = d.ventas.filter((v) => v.mes === mes && v.viva);
  const cobros = ventas.flatMap((v) => v.pagos.filter((p) => p.tipo !== 'reembolso').map((p) => ({ ...p, venta: v })));
  const gastos = d.gastos.filter((g) => g.fecha.slice(0, 7) === mes);
  const equipo = costoEquipo(d, mes);
  const pasarela = suma(cobros, (p) => p.comision_pasarela_cent), mk = d.marketing.get(mes) || 0;
  const ganancia = suma(ventas, (v) => v.ganancia);
  const costos = [
    { clave: 'equipo', nombre: 'Equipo: fijos, bonos y comisiones', total_cent: equipo.total, mio_cent: equipo.mio },
    { clave: 'pasarela', nombre: 'Lo que se quedaron las pasarelas', total_cent: pasarela, mio_cent: parte(pasarela, 'agencia') },
    { clave: 'marketing', nombre: 'Marketing', total_cent: mk, mio_cent: parte(mk, d.marketingPagador) },
    { clave: 'gastos', nombre: 'Software y otros gastos', total_cent: suma(gastos, (g) => g.monto_cent), mio_cent: suma(gastos, (g) => parte(g.monto_cent, g.pagador)) },
  ];
  const sinPasarela = new Map(cobros.filter((p) => p.comision_pasarela_cent === null && CON_PASARELA.test(p.proveedor || '')).map((p) => [p.venta.id, { id: p.venta.id, nombre: p.venta.nombre }]));
  return {
    mes, ventas_n: ventas.length, ganancia_cent: ganancia, costos, queda_cent: ganancia - suma(costos, (c) => c.mio_cent),
    falta: { ganancia: ventas.filter((v) => v.ganancia === null).map((v) => ({ id: v.id, nombre: v.nombre })), pasarela: [...sinPasarela.values()], fijos: fijosPendientes(d, mes).length },
  };
}
const fijosPendientes = (d, mes) => d.fijos.filter((f) => f.desde <= mes && !d.gastos.some((g) => g.fijo_id === f.id && g.fijo_mes === mes));

// Lo que ve cada persona con su clave: totales, nunca el detalle por venta ni la ganancia del dueño.
export function miPago(d, persona) {
  const mes = d.mesHoy, q = liquidar(d, persona, mes), e = esquemaDe(d, persona, mes);
  const dia = Number(d.hoy.slice(8)), dias = diasDelMes(mes);
  const alRitmo = Math.max(q.pedidos_n, Math.floor(q.pedidos_n / dia * dias));
  const pendientes = comisionesAbiertas(d, persona).filter((c) => c.mes === null);
  const por_cobrar_cent = suma(pendientes, (c) => c.cent);
  const sig = ((e && e.escalones) || []).filter((x) => x.desde > q.pedidos_n).sort((a, b) => a.desde - b.desde)[0];
  const anteriores = [];
  for (let m = masMeses(mes, -1); m >= INICIO && anteriores.length < 12; m = masMeses(m, -1)) { const x = liquidar(d, persona, m); if (conAlgo(d, persona, m, x)) anteriores.push({ mes: m, total_cent: x.total_cent, estado: x.estado }); }
  return {
    nombre: persona.nombre, mes, partes: { fijo: !!(e && e.fijo_cent), bono: !!(e && e.escalones && e.escalones.length), comision: !!(e && e.comision_pct) },
    fijo_cent: q.fijo_cent, pedidos_n: q.pedidos_n, bono_cent: q.bono_cent, comision_cent: q.comision_cent, ajuste_cent: q.ajuste_cent, total_cent: q.total_cent,
    por_cobrar_cent, sin_calcular: pendientes.filter((c) => c.cent === null).length, pedidos_al_ritmo: alRitmo,
    proyeccion_cent: q.total_cent - q.bono_cent + (e ? bonoDe(e.escalones, alRitmo).monto_cent : 0) + por_cobrar_cent,
    proximo: sig ? { faltan: sig.desde - q.pedidos_n, suma_cent: sig.monto_cent - q.bono_cent } : null, anteriores,
  };
}
export async function personaDeClave(env, clave) {
  return clave ? env.DB.prepare('SELECT id, nombre, baja FROM fin_personas WHERE clave_hash = ?').bind(await sha(clave)).first() : null;
}

// ---------- pantallas ----------
const mesValido = (m, d) => (esMes(m) ? m : d.mesHoy);
const verGastos = (d, mes) => json({ mes, inicio: INICIO, tipos: TIPOS_GASTO, gastos: d.gastos.filter((g) => g.fecha.slice(0, 7) === mes), fijos: d.fijos, pendientes: fijosPendientes(d, mes).map((f) => f.id),
  marketing_cent: d.marketing.get(mes) || 0, marketing_pagador: d.marketingPagador });
const verEquipo = (d, mes) => json({
  mes, inicio: INICIO, en_curso: mes >= d.mesHoy,
  personas: d.personas.map((p) => { const q = liquidar(d, p, mes); return { ...p, con_clave: !!p.con_clave, en_el_mes: conAlgo(d, p, mes, q), esquema: esquemaDe(d, p, mes), proximo_esquema: d.esquemas.find((e) => e.persona_id === p.id && e.desde > mes) || null, liquidacion: q,
    por_cobrar: comisionesAbiertas(d, p).filter((c) => c.mes === null).map((c) => ({ venta_id: c.venta_id, nombre: c.nombre, cent: c.cent })) }; }),
  pedidos: d.pedidos.filter((p) => p.mes === mes && p.motivo !== 'prueba').reverse(),
  ventas: d.ventas.filter((v) => v.mes === mes && v.viva).map((v) => ({ id: v.id, nro: v.nro, nombre: v.nombre, asesor: v.asesor, ganancia_cent: v.ganancia, pagada: !!v.pagada_en })),
});
function verAnio(d, anio) {
  const meses = [];
  for (let m = mayor(`${anio}-01`, INICIO); m <= `${anio}-12` && m <= d.mesHoy; m = masMeses(m, 1)) meses.push(resultado(d, m));
  return json({ anio, inicio: INICIO, mes_actual: d.mesHoy, meses });
}

const malo = (error, s = 400) => json({ error }, s);
function leerCosto(b) {
  const o = { concepto: txt(b.concepto, 120), monto_cent: b.monto_cent, tipo: b.tipo, pagador: b.pagador };
  const error = !o.concepto ? 'Escribe qué es el gasto' : !positivo(o.monto_cent) ? 'Escribe el monto' : !TIPOS_GASTO.includes(o.tipo) ? 'Elige el tipo de gasto' : !PAGADORES.includes(o.pagador) ? 'Elige quién lo paga' : null;
  return { o, error };
}

async function guardarGasto(env, d, id, b) {
  const { o, error } = leerCosto(b);
  if (error) return malo(error);
  if (!esDia(b.fecha)) return malo('La fecha no es válida');
  if (b.fecha.slice(0, 7) < INICIO) return malo('Las finanzas arrancan en diciembre de 2026');
  if (!id) await env.DB.prepare('INSERT INTO fin_gastos (fecha, concepto, monto_cent, tipo, pagador, creado_en) VALUES (?, ?, ?, ?, ?, ?)').bind(b.fecha, o.concepto, o.monto_cent, o.tipo, o.pagador, new Date().toISOString()).run();
  else {
    const g = d.gastos.find((x) => x.id === id);
    if (!g) return malo('No existe ese gasto', 404);
    if (g.fijo_id && b.fecha.slice(0, 7) !== g.fijo_mes) return malo('Este gasto es el fijo de ese mes: la fecha tiene que quedar en el mismo mes');
    await env.DB.prepare('UPDATE fin_gastos SET fecha = ?, concepto = ?, monto_cent = ?, tipo = ?, pagador = ? WHERE id = ?').bind(b.fecha, o.concepto, o.monto_cent, o.tipo, o.pagador, id).run();
  }
  return json({ ok: true });
}
async function guardarFijo(env, id, b) {
  const { o, error } = leerCosto(b);
  if (error) return malo(error);
  if (!Number.isInteger(b.dia) || b.dia < 1 || b.dia > 31) return malo('El día de pago va de 1 a 31');
  if (!esMes(b.desde) || b.desde < INICIO) return malo('Elige desde qué mes, a partir de diciembre de 2026');
  const vals = [o.concepto, o.monto_cent, o.tipo, o.pagador, b.dia, b.desde];
  await (id ? env.DB.prepare('UPDATE fin_fijos SET concepto = ?, monto_cent = ?, tipo = ?, pagador = ?, dia = ?, desde = ? WHERE id = ?').bind(...vals, id)
    : env.DB.prepare('INSERT INTO fin_fijos (concepto, monto_cent, tipo, pagador, dia, desde) VALUES (?, ?, ?, ?, ?, ?)').bind(...vals)).run();
  return json({ ok: true });
}
async function confirmarFijo(env, d, id, b) {
  const f = d.fijos.find((x) => x.id === id);
  if (!f || !esMes(b.mes) || b.mes < f.desde) return malo('Ese gasto fijo no corresponde a ese mes', 404);
  const monto = b.monto_cent ?? f.monto_cent;
  if (!positivo(monto)) return malo('Escribe el monto');
  const fecha = `${b.mes}-${String(Math.min(f.dia, diasDelMes(b.mes))).padStart(2, '0')}`;
  await env.DB.prepare('INSERT OR IGNORE INTO fin_gastos (fecha, concepto, monto_cent, tipo, pagador, fijo_id, fijo_mes, creado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(fecha, f.concepto, monto, f.tipo, f.pagador, f.id, b.mes, new Date().toISOString()).run();
  return json({ ok: true });
}

function leerEsquema(b) {
  if (!esMes(b.desde) || b.desde < INICIO) return { error: 'Elige desde qué mes, a partir de diciembre de 2026' };
  if (!PAGADORES.includes(b.pagador)) return { error: 'Elige quién le paga' };
  const fijo = b.fijo_cent ?? null, pct = b.comision_pct ?? null, esc = b.escalones && b.escalones.length ? b.escalones : null;
  if (fijo !== null && !positivo(fijo)) return { error: 'Escribe el pago fijo' };
  if (fijo !== null && !(Number.isInteger(b.fijo_dia) && b.fijo_dia >= 1 && b.fijo_dia <= 31)) return { error: 'El día de pago va de 1 a 31' };
  if (pct !== null && !(typeof pct === 'number' && pct > 0 && pct <= 100)) return { error: 'La comisión va de 0 a 100 %' };
  if (esc && (!Array.isArray(esc) || esc.length > 10 || esc.some((x) => !positivo(x.desde) || !positivo(x.monto_cent)) || new Set(esc.map((x) => x.desde)).size !== esc.length)) return { error: 'Cada escalón lleva una cantidad de pedidos distinta y un monto' };
  const orden = esc && esc.map((x) => ({ desde: x.desde, monto_cent: x.monto_cent })).sort((a, z) => a.desde - z.desde);
  if (orden && orden.some((x, i) => i && x.monto_cent <= orden[i - 1].monto_cent)) return { error: 'Un escalón más alto tiene que pagar más que el anterior' };
  if (fijo === null && pct === null && !orden) return { error: 'Prende al menos una parte: fijo, bono o comisión' };
  return { vals: [b.desde, b.pagador, fijo, fijo === null ? null : b.fijo_dia, orden ? JSON.stringify(orden) : null, pct] };
}
const SQL_ESQUEMA = `INSERT INTO fin_esquemas (persona_id, desde, pagador, fijo_cent, fijo_dia, escalones_json, comision_pct) VALUES (?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT (persona_id, desde) DO UPDATE SET pagador = excluded.pagador, fijo_cent = excluded.fijo_cent, fijo_dia = excluded.fijo_dia, escalones_json = excluded.escalones_json, comision_pct = excluded.comision_pct`;

async function guardarEsquema(env, d, persona, b) {
  const { vals, error } = leerEsquema(b);
  if (error) return malo(error);
  if ([...d.liquidaciones.values()].some((l) => l.persona_id === persona.id && l.estado !== 'borrador' && l.mes >= b.desde)) return malo('Ese mes ya está cerrado: el cambio tiene que empezar en un mes abierto', 409);
  await env.DB.prepare(SQL_ESQUEMA).bind(persona.id, ...vals).run();
  return json({ ok: true });
}
async function crearPersona(env, d, b) {
  const nombre = txt(b.nombre, 60);
  if (!nombre) return malo('Falta el nombre');
  if (d.personas.some((p) => norm(p.nombre) === norm(nombre))) return malo('Ya existe esa persona', 409);
  const { vals, error } = leerEsquema(b);
  if (error) return malo(error);
  const id = (await env.DB.prepare('INSERT INTO fin_personas (nombre, creado_en) VALUES (?, ?)').bind(nombre, new Date().toISOString()).run()).meta.last_row_id;
  await env.DB.prepare(SQL_ESQUEMA).bind(id, ...vals).run();
  // Entra a la lista del equipo, así se la puede elegir como asesor de una venta.
  const equipo = (await config(env)).equipo;
  if (!equipo.some((n) => norm(n) === norm(nombre))) await guardarConfig(env, { equipo: [...equipo, nombre] });
  return json({ ok: true, id }, 201);
}

async function moverLiquidacion(env, d, persona, mes, accion, b) {
  if (!esMes(mes) || mes < INICIO) return malo('Ese mes no se liquida');
  const l = liqDe(d, persona, mes), estado = l ? l.estado : 'borrador', ahora = new Date().toISOString();
  const poner = (cols, vals) => env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO fin_liquidaciones (persona_id, mes) VALUES (?, ?)').bind(persona.id, mes),
    env.DB.prepare(`UPDATE fin_liquidaciones SET ${cols} WHERE persona_id = ? AND mes = ?`).bind(...vals, persona.id, mes),
  ]);
  if (accion === 'ajuste') {
    if (estado !== 'borrador') return malo('El mes ya está cerrado', 409);
    const motivo = txt(b.motivo, 200);
    if (!Number.isInteger(b.ajuste_cent)) return malo('Escribe el ajuste');
    if (b.ajuste_cent && !motivo) return malo('Escribe el motivo del ajuste');
    await poner('ajuste_cent = ?, ajuste_motivo = ?', [b.ajuste_cent, b.ajuste_cent ? motivo : null]);
  } else if (accion === 'cerrar') {
    if (estado !== 'borrador') return malo('El mes ya está cerrado', 409);
    if (mes >= d.mesHoy) return malo('El mes todavía no terminó: se cierra desde el día 1 del siguiente', 409);
    const { estado: _, ...detalle } = liquidar(d, persona, mes);
    await poner("estado = 'cerrada', detalle_json = ?, cerrada_en = ?", [JSON.stringify(detalle), ahora]);
  } else if (accion === 'pagar') {
    if (estado !== 'cerrada') return malo('Primero cierra el mes', 409);
    await poner("estado = 'pagada', pagada_en = ?", [ahora]);
  } else if (accion === 'reabrir') {
    if (estado !== 'cerrada') return malo('Solo se reabre un mes cerrado que todavía no se pagó', 409);
    if ([...d.liquidaciones.values()].some((x) => x.persona_id === persona.id && x.estado !== 'borrador' && x.mes > mes)) return malo('Hay un mes posterior cerrado: reabre primero ese', 409);
    await poner("estado = 'borrador', detalle_json = NULL, cerrada_en = NULL", []);
  } else return malo('No existe esa acción', 404);
  return json({ ok: true });
}

// /api/op/finanzas/* — el router ya verificó que es el administrador.
export async function finanzas(env, metodo, [, que, id, sub, accion], b, q) {
  const d = await traer(env), n = Number(id), M = `${metodo} ${que}`;
  if (M === 'GET resultado') {
    const mes = mesValido(q('mes'), d);
    if (mes < INICIO) return json({ mes, inicio: INICIO, antes_de_empezar: true });
    const previo = masMeses(mes, -1);
    return json({ ...resultado(d, mes), inicio: INICIO, en_curso: mes === d.mesHoy, anterior: previo >= INICIO ? resultado(d, previo) : null });
  }
  if (M === 'GET anio') return verAnio(d, /^\d{4}$/.test(q('anio')) ? q('anio') : d.hoy.slice(0, 4));
  if (M === 'GET gastos') return verGastos(d, mesValido(q('mes'), d));
  if (M === 'POST gastos') return guardarGasto(env, d, null, b);
  if (M === 'PUT gastos') return guardarGasto(env, d, n, b);
  if (M === 'DELETE gastos') { await env.DB.prepare('DELETE FROM fin_gastos WHERE id = ?').bind(n).run(); return json({ ok: true }); }
  if (M === 'POST fijos') return sub === 'confirmar' ? confirmarFijo(env, d, n, b) : guardarFijo(env, null, b);
  if (M === 'PUT fijos') return guardarFijo(env, n, b);
  if (M === 'DELETE fijos') { await env.DB.prepare('UPDATE fin_fijos SET activo = 0 WHERE id = ?').bind(n).run(); return json({ ok: true }); }
  if (M === 'PUT marketing') {
    if (!PAGADORES.includes(b.pagador)) return malo('Elige quién lo paga');
    await env.DB.prepare("INSERT INTO op_config (clave, valor, actualizado_en) VALUES ('fin_marketing_pagador', ?, datetime('now')) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor, actualizado_en = excluded.actualizado_en").bind(JSON.stringify(b.pagador)).run();
    return json({ ok: true });
  }
  if (M === 'GET equipo') return verEquipo(d, mesValido(q('mes'), d));
  if (M === 'PUT pedidos') { const r = await env.DB.prepare('UPDATE ct_pedidos SET responsable = ? WHERE id = ?').bind(txt(b.responsable, 60), n).run(); return r.meta.changes ? json({ ok: true }) : malo('No existe ese pedido', 404); }
  if (M === 'POST personas' && !id) return crearPersona(env, d, b);
  if (que === 'personas') {
    const p = d.personas.find((x) => x.id === n);
    if (!p) return malo('No existe esa persona', 404);
    if (metodo === 'PUT' && sub === 'esquema') return guardarEsquema(env, d, p, b);
    if (metodo === 'POST' && sub === 'clave') {   // se muestra una sola vez; la anterior deja de andar
      const clave = tokenNuevo();
      await env.DB.prepare('UPDATE fin_personas SET clave_hash = ? WHERE id = ?').bind(await sha(clave), n).run();
      return json({ clave });
    }
    if (metodo === 'DELETE' && sub === 'clave') { await env.DB.prepare('UPDATE fin_personas SET clave_hash = NULL WHERE id = ?').bind(n).run(); return json({ ok: true }); }
    if (metodo === 'PUT' && sub === 'baja') {
      if (b.mes !== null && !esMes(b.mes)) return malo('Elige el último mes que trabajó');
      if (b.mes && [...d.liquidaciones.values()].some((l) => l.persona_id === n && l.estado !== 'borrador' && l.mes > b.mes)) return malo('Hay un mes posterior ya cerrado', 409);
      await env.DB.prepare('UPDATE fin_personas SET baja = ? WHERE id = ?').bind(b.mes, n).run();
      return json({ ok: true });
    }
    if (metodo === 'POST' && accion) return moverLiquidacion(env, d, p, sub, accion, b);
  }
  return malo('Ruta desconocida', 404);
}
