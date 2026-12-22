// node --test crm/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { escalera, fraccionMes, filasEmbudo, cuelloDeBotella, pronostico, inversion, partidaDesdeConteos, indiceMes, sumarMeses, validarMeta, META_DEFECTO } from '../../functions/_lib/proyeccion.js';

const partida = { consultas: 200, pct_pedido: 0.2, pct_calificado: 0.5, pct_reserva: 0.2, reservas: 4, costo_consulta: 2 };
const meta = { reservas_mes4: 20, ganancia_reserva: 100, pct_pedido: 0.25, pct_calificado: 0.6, pct_reserva: 0.25, cac_max: 40 };

test('escalera: 4 escalones parejos y el mes 4 es la meta', () => {
  const e = escalera(partida, meta);
  assert.equal(e.length, 4);
  assert.deepEqual(e.map((x) => x.reservas), [8, 12, 16, 20]);
  const m4 = e[3];
  assert.equal(m4.pct_reserva, 0.25);
  assert.equal(m4.calificados, 80);   // 20 / 0.25
  assert.equal(m4.pedidos, 134);      // ceil(80 / 0.6)
  assert.equal(m4.consultas, 536);    // ceil(134 / 0.25)
  assert.equal(m4.ganancia, 2000);
  assert.equal(m4.presupuesto, 1072); // 536 × 2
  assert.equal(m4.tope_cac, 800);     // 20 × 40
  // Mes 1: tasas a un cuarto del camino.
  assert.ok(Math.abs(e[0].pct_pedido - 0.2125) < 1e-9);
});

test('escalera: con tasa 0 no inventa consultas', () => {
  const e = escalera({ ...partida, pct_reserva: 0 }, { ...meta, pct_reserva: 0 });
  assert.equal(e[0].calificados, null);
  assert.equal(e[0].consultas, null);
});

test('escalera: tasa de partida en 0 = sin dato, arranca en la de la meta', () => {
  const e = escalera({ ...partida, pct_reserva: 0 }, meta);
  assert.equal(e[0].pct_reserva, 0.25);
  assert.equal(e[0].calificados, 32);   // 8 / 0.25
});

test('partida desde conteos', () => {
  const p = partidaDesdeConteos({ consultas: 100, pedidos: 20, calificados: 10, reservas: 2, gasto: 300 });
  assert.equal(p.pct_pedido, 0.2); assert.equal(p.pct_calificado, 0.5); assert.equal(p.pct_reserva, 0.2); assert.equal(p.costo_consulta, 3);
  assert.equal(partidaDesdeConteos({ consultas: 0, pedidos: 0 }).pct_pedido, null);
});

test('fracción del mes y semáforo prorrateado a mitad de mes', () => {
  const { f } = fraccionMes('2027-02-14');
  assert.equal(f, 0.5);
  const planMes = { consultas: 400, pedidos: 80, calificados: 40, reservas: 10, pct_pedido: 0.2, pct_calificado: 0.5, pct_reserva: 0.25 };
  const r = filasEmbudo({ consultas: 210, pedidos: 35, calificados: 20, reservas: 3 }, planMes, f);
  const est = Object.fromEntries(r.etapas.map((x) => [x.k, x.estado]));
  assert.equal(est.consultas, 'bien');      // 210 / 200
  assert.equal(est.pedidos, 'ajustar');     // 35 / 40
  assert.equal(est.calificados, 'bien');    // 20 / 20
  assert.equal(est.reservas, 'critico');    // 3 / 5
  const tasa = Object.fromEntries(r.tasas.map((x) => [x.k, x.estado]));
  assert.equal(tasa.pct_reserva, 'critico'); // 0.15 / 0.25
});

test('cuello de botella: la palanca que más reservas suma', () => {
  const planMes = { consultas: 400, pct_pedido: 0.2, pct_calificado: 0.5, pct_reserva: 0.25 };
  const c = cuelloDeBotella({ consultas: 200, pedidos: 40, calificados: 20, reservas: 2 }, planMes, 0.5, 100);
  assert.equal(c.k, 'pct_reserva');          // 0.10 vs 0.25: 200×.2×.5×.15 = 3 a hoy → 6 al mes
  assert.equal(c.reservas_extra, 6);
  assert.equal(c.ganancia_extra, 600);
  assert.equal(cuelloDeBotella({ consultas: 250, pedidos: 60, calificados: 30, reservas: 9 }, planMes, 0.5), null);
  assert.equal(cuelloDeBotella({}, null, 0.5), null);
});

test('pronóstico: ritmo y propuestas en juego por Probabilidad', () => {
  const ab = [...Array(5).fill({ probabilidad: 'muy' }), ...Array(10).fill({ probabilidad: 'probable' }), { probabilidad: null }];
  const p = pronostico({ reservas: 5 }, 0.5, ab);
  assert.equal(p.ritmo, 10);
  assert.equal(p.en_juego, 6);        // 5×.6 + 10×.3
  assert.equal(p.ganancia_en_juego, 600);
  assert.equal(p.por_nivel.sin, 1);
});

test('inversión: CAC y retorno', () => {
  const i = inversion({ gasto_ads: 300, gasto_otros: 100, consultas: 200, reservas: 8 }, 100);
  assert.equal(i.gasto, 400); assert.equal(i.costo_consulta, 2); assert.equal(i.cac, 50); assert.equal(i.retorno, 2);
  assert.equal(inversion({}).cac, null);
});

test('meses del plan', () => {
  assert.equal(indiceMes('2026-12', '2026-12'), 1);
  assert.equal(indiceMes('2026-12', '2027-03'), 4);
  assert.equal(sumarMeses('2026-11', 3), '2027-02');
});

test('validar meta', () => {
  assert.deepEqual(validarMeta(META_DEFECTO), []);
  assert.ok(validarMeta({ ...META_DEFECTO, pct_reserva: 2 }).length);
});

test('escalera: un ajuste a mano pisa solo su mes', () => {
  const base = escalera(partida, meta);
  const e = escalera(partida, { ...meta, ajustes: [null, { reservas: 15, pct_reserva: 0.5 }] });
  assert.equal(e[1].reservas, 15);
  assert.equal(e[1].pct_reserva, 0.5);
  assert.equal(e[1].calificados, 30);
  assert.deepEqual(e[1].a_mano, ['reservas', 'pct_reserva']);
  assert.deepEqual(e[0], { ...base[0] });
  assert.deepEqual(e[2], { ...base[2] });
  assert.equal(e[1].pct_pedido, base[1].pct_pedido);
});

test('validarMeta: ajustes', () => {
  assert.deepEqual(validarMeta({ ...META_DEFECTO, ajustes: [null, { reservas: 3 }, {}, { pct_pedido: 0.3 }] }), []);
  assert.ok(validarMeta({ ...META_DEFECTO, ajustes: [{ pct_reserva: 1.5 }] }).length);
  assert.ok(validarMeta({ ...META_DEFECTO, ajustes: [{ reservas: -1 }] }).length);
  assert.ok(validarMeta({ ...META_DEFECTO, ajustes: [1, 2, 3, 4, 5] }).length);
});

test('filasEmbudo: falta y por día en los días que quedan', () => {
  const plan = { consultas: 310, pedidos: 62, calificados: 31, reservas: 6, pct_pedido: 0.2, pct_calificado: 0.5, pct_reserva: 0.2 };
  const r = filasEmbudo({ consultas: 200, pedidos: 70, calificados: 10, reservas: 2 }, plan, 21 / 31, { dia: 21, dias: 31 });
  const c = r.etapas.find((x) => x.k === 'consultas');
  assert.equal(c.falta, 110);
  assert.equal(c.por_dia, 10);
  assert.equal(r.etapas.find((x) => x.k === 'pedidos').falta, 0);
  assert.equal(r.etapas.find((x) => x.k === 'reservas').por_dia, 0.4);
});
