// De día contesta el equipo; con SETTER_ESPERA_EQUIPO_MIN la IA entra si pasan
// esos minutos sin que nadie le conteste al lead (contados desde su primer
// mensaje sin respuesta). Si el equipo contesta antes, la IA no entra.

import { env, exports } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { correrTurno, esperaDelEquipo } from '../src/agente/turno.js';
import { canalDe } from '../src/canal/adapter.js';
import { prepararDb, webhookFirmado, payloadMensaje, payloadEcho } from './ayuda.js';

const uno = (sql, ...b) => env.DB.prepare(sql).bind(...b).first();

beforeEach(async () => {
  await prepararDb();
  const original = globalThis.fetch;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    if (String(url).startsWith('https://graph.facebook.com/')) return Response.json({ messages: [{ id: 'wamid.OUT' + Math.random() }], success: true });
    return original(url, init);
  });
});
afterEach(() => vi.restoreAllMocks());

function claudeFalso(respuestas) {
  const pedidos = [];
  const create = async (p) => { pedidos.push(structuredClone(p)); const r = respuestas.shift(); if (!r) throw new Error('sin respuestas'); return r; };
  return { pedidos, messages: { create }, beta: { messages: { create } } };
}
const texto = (t) => ({ content: [{ type: 'text', text: t }], stop_reason: 'end_turn' });

// Martes 3/11/2026, 12:00 en Argentina.
const MEDIODIA = '2026-11-03T15:00:00.000Z';
const A_LOS = (min) => new Date(Date.parse(MEDIODIA) + min * 60000).toISOString();
const conEspera = { ...env, SETTER_SOLO_NOCHE: '1', SETTER_ESPERA_EQUIPO_MIN: '10' };

async function chatDeMediodia() {
  await webhookFirmado(exports.default, payloadMensaje({ texto: 'Hola! Quiero armar y cotizar mi viaje por Perú', id: 'wamid.L' + Math.random() }));
  const conv = await uno('SELECT * FROM wa_conversaciones');
  await env.DB.prepare(`UPDATE wa_conversaciones SET ventana_hasta = '2099-01-01T00:00:00.000Z' WHERE id = ?`).bind(conv.id).run();
  await env.DB.prepare(`UPDATE wa_mensajes SET creado_en = ? WHERE conversacion_id = ?`).bind(MEDIODIA, conv.id).run();
  return conv;
}

describe('esperaDelEquipo', () => {
  const lead = (min) => ({ direccion: 'in', autor: 'lead', creado_en: A_LOS(min) });
  const ia = (min) => ({ direccion: 'out', autor: 'ia', creado_en: A_LOS(min) });
  const equipo = (min) => ({ direccion: 'out', autor: 'asesora_app', creado_en: A_LOS(min) });

  it('cuenta desde el primer mensaje sin respuesta, no desde el último', () => {
    expect(esperaDelEquipo([lead(0), lead(6)], 10, A_LOS(7))).toBe(3 * 60000);
    expect(esperaDelEquipo([lead(0), lead(6)], 10, A_LOS(10))).toBe(0);
  });

  it('un mensaje que el equipo ya contestó no cuenta', () => {
    expect(esperaDelEquipo([lead(0), equipo(2), lead(30)], 10, A_LOS(35))).toBe(5 * 60000);
  });

  it('si la IA ya viene hablando en el chat (menos de 1 h), contesta sin esperar', () => {
    expect(esperaDelEquipo([lead(0), ia(1), lead(20)], 10, A_LOS(21))).toBe(0);
    expect(esperaDelEquipo([lead(0), ia(1), lead(200)], 10, A_LOS(201))).toBe(9 * 60000);
  });
});

describe('turno de día con espera', () => {
  it('antes de los 10 minutos espera y dice cuánto falta', async () => {
    const conv = await chatDeMediodia();
    const claude = claudeFalso([]);
    expect(await correrTurno(conEspera, canalDe(env), conv.id, { claude, dormir: async () => {}, ahora: () => A_LOS(4) })).toBe('esperando_equipo:360000');
    expect(claude.pedidos).toHaveLength(0);
  });

  it('pasados los 10 minutos sin respuesta del equipo, contesta la IA', async () => {
    const conv = await chatDeMediodia();
    const claude = claudeFalso([texto('Hola, ¿qué tal? Hermoso plan.')]);
    expect(await correrTurno(conEspera, canalDe(env), conv.id, { claude, dormir: async () => {}, ahora: () => A_LOS(11) })).toMatch(/^respondio:/);
    expect(claude.pedidos).toHaveLength(1);
  });

  it('si el equipo contestó desde el celular, la IA no entra', async () => {
    const conv = await chatDeMediodia();
    await webhookFirmado(exports.default, payloadEcho({ texto: 'Hola! Para cuántas personas?' }));
    const claude = claudeFalso([]);
    expect(await correrTurno(conEspera, canalDe(env), conv.id, { claude, dormir: async () => {}, ahora: () => A_LOS(11) })).toBe('pausada');
    expect(claude.pedidos).toHaveLength(0);
  });

  it('sin SETTER_ESPERA_EQUIPO_MIN sigue como antes: de día no contesta', async () => {
    const conv = await chatDeMediodia();
    const claude = claudeFalso([]);
    const soloNoche = { ...env, SETTER_SOLO_NOCHE: '1', SETTER_ESPERA_EQUIPO_MIN: '' };
    expect(await correrTurno(soloNoche, canalDe(env), conv.id, { claude, dormir: async () => {}, ahora: () => A_LOS(30) })).toBe('horario_equipo');
  });
});
