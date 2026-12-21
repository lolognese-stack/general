// Botón general de la web ("Hola Luna Llena, quiero armar mi viaje… (ref LL-…)"):
// no contesta Claude, sale el saludo fijo de Lorenzo con el link a /cotizar/.

import { env, exports } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { correrTurno, esBotonWebGeneral } from '../src/agente/turno.js';
import { canalDe } from '../src/canal/adapter.js';
import { enviar } from '../src/enviar.js';
import { prepararDb, webhookFirmado, payloadMensaje } from './ayuda.js';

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

// Martes 3/11/2026, 23:00 en Argentina: turno de la IA.
const NOCHE = '2026-11-04T02:00:00.000Z';
const deNoche = { ...env, SETTER_SOLO_NOCHE: '1' };

async function chatCon(textoLead) {
  await webhookFirmado(exports.default, payloadMensaje({ texto: textoLead, id: 'wamid.L' + Math.random() }));
  const conv = await uno('SELECT * FROM wa_conversaciones');
  await env.DB.prepare(`UPDATE wa_conversaciones SET ventana_hasta = '2099-01-01T00:00:00.000Z' WHERE id = ?`).bind(conv.id).run();
  return conv;
}

describe('esBotonWebGeneral', () => {
  const lead = (t) => ({ direccion: 'in', tipo: 'text', texto: t });
  it('reconoce los botones generales de la web', () => {
    expect(esBotonWebGeneral([lead('Hola Luna Llena, quiero armar mi viaje por Perú (ref LL-320836)')])).toBe(true);
    expect(esBotonWebGeneral([lead('Hola Luna Llena, quiero armar mi viaje (ref LL-123456)')])).toBe(true);
    expect(esBotonWebGeneral([lead('Hola Luna Llena, leí la guía para viajar a Perú y quiero armar mi viaje (ref LL-123456)')])).toBe(true);
  });
  it('no toca los botones de tours ni los mensajes escritos a mano', () => {
    expect(esBotonWebGeneral([lead('Hola, quiero reservar el tour Parapente (ref LL-123456)')])).toBe(false);
    expect(esBotonWebGeneral([lead('Hola, quiero armar mi viaje por Perú')])).toBe(false);
  });
  it('solo si es lo único del chat', () => {
    const boton = lead('Hola Luna Llena, quiero armar mi viaje por Perú (ref LL-320836)');
    expect(esBotonWebGeneral([boton, lead('somos 4, en marzo')])).toBe(false);
    expect(esBotonWebGeneral([boton, { direccion: 'out', tipo: 'nota', texto: 'aviso' }])).toBe(true);
  });
});

describe('turno con el botón general de la web', () => {
  it('manda el saludo fijo sin llamar a Claude', async () => {
    const conv = await chatCon('Hola Luna Llena, quiero armar mi viaje por Perú (ref LL-320836)');
    const claude = claudeFalso([]);
    expect(await correrTurno(deNoche, canalDe(env), conv.id, { claude, dormir: async () => {}, ahora: () => NOCHE })).toBe('saludo_web');
    expect(claude.pedidos).toHaveLength(0);
    const { results: out } = await env.DB.prepare(`SELECT texto FROM wa_mensajes WHERE conversacion_id = ? AND direccion = 'out' ORDER BY id`).bind(conv.id).all();
    expect(out.map((m) => m.texto)).toEqual([
      'Hola que tal!',
      'Mi nombre es Lorenzo de Luna Llena Travel, un gusto',
      'Buenisimo te comparto este link para que nos cuentes mas de tu viaje y podamos ayudarte a armarlo',
      'https://lunallenatravel.vercel.app/cotizar/',
    ]);
  });

  it('el domingo se presenta como la asistente virtual, no como Lorenzo', async () => {
    const conv = await chatCon('Hola Luna Llena, quiero armar mi viaje por Perú (ref LL-320836)');
    const DOMINGO = '2026-12-20T16:43:00.000Z';   // domingo 20/12, 11:43 en Lima
    const finde = { ...env, SETTER_SOLO_NOCHE: '1', SETTER_FINDE_MARCA: 'Luna Llena', SETTER_FINDE_NOMBRE: 'Sofía' };
    expect(await correrTurno(finde, canalDe(env), conv.id, { claude: claudeFalso([]), dormir: async () => {}, ahora: () => DOMINGO })).toBe('saludo_web');
    const { results: out } = await env.DB.prepare(`SELECT texto FROM wa_mensajes WHERE conversacion_id = ? AND direccion = 'out' ORDER BY id`).bind(conv.id).all();
    expect(out.map((m) => m.texto)).toEqual([
      'Hola que tal!',
      'Soy Sofía, la asistente virtual de Luna Llena. Hasta mañana, que una persona del equipo pueda contestarte, vas a estar hablando conmigo.',
      'Te comparto este link para que nos cuentes mas de tu viaje y podamos ayudarte a armarlo',
      'https://lunallenatravel.vercel.app/cotizar/',
    ]);
    expect(out.some((m) => /Lorenzo/.test(m.texto))).toBe(false);
  });

  it('las noches de semana también se presenta como la asistente virtual', async () => {
    const env2 = { ...env, SETTER_SOLO_NOCHE: '1', SETTER_FINDE_MARCA: 'Luna Llena', SETTER_FINDE_NOMBRE: 'Sofía' };
    const textos = async (ref, iso) => {
      const conv = await chatCon(`Hola Luna Llena, quiero armar mi viaje por Perú (ref LL-${ref})`);
      expect(await correrTurno(env2, canalDe(env), conv.id, { claude: claudeFalso([]), dormir: async () => {}, ahora: () => iso })).toBe('saludo_web');
      return (await env.DB.prepare(`SELECT texto FROM wa_mensajes WHERE conversacion_id = ? AND direccion = 'out' ORDER BY id`).bind(conv.id).all()).results.map((m) => m.texto);
    };
    // martes 22/12, 22:30 en Buenos Aires
    const noche = await textos('111111', '2026-12-23T01:30:00.000Z');
    expect(noche[1]).toBe('Soy Sofía, la asistente virtual de Luna Llena. Hasta mañana, que una persona del equipo pueda contestarte, vas a estar hablando conmigo.');
    expect(noche.some((t) => /Lorenzo/.test(t))).toBe(false);
  });

  it('pasada la medianoche dice "hoy a las 8"', async () => {
    const env2 = { ...env, SETTER_SOLO_NOCHE: '1', SETTER_FINDE_MARCA: 'Luna Llena', SETTER_FINDE_NOMBRE: 'Sofía' };
    const conv = await chatCon('Hola Luna Llena, quiero armar mi viaje por Perú (ref LL-222222)');
    // miércoles 23/12, 2:00 en Buenos Aires
    await correrTurno(env2, canalDe(env), conv.id, { claude: claudeFalso([]), dormir: async () => {}, ahora: () => '2026-12-23T05:00:00.000Z' });
    const t = (await env.DB.prepare(`SELECT texto FROM wa_mensajes WHERE conversacion_id = ? AND direccion = 'out' ORDER BY id`).bind(conv.id).all()).results.map((m) => m.texto);
    expect(t[1]).toBe('Soy Sofía, la asistente virtual de Luna Llena. Hasta hoy a las 8, que una persona del equipo pueda contestarte, vas a estar hablando conmigo.');
  });

  it('de día espera 2 minutos (no los 10 del resto)', async () => {
    const conv = await chatCon('Hola Luna Llena, quiero armar mi viaje por Perú (ref LL-320836)');
    const MEDIODIA = '2026-11-03T15:00:00.000Z';
    await env.DB.prepare('UPDATE wa_mensajes SET creado_en = ? WHERE conversacion_id = ?').bind(MEDIODIA, conv.id).run();
    const deDia = { ...env, SETTER_SOLO_NOCHE: '1', SETTER_ESPERA_EQUIPO_MIN: '10' };
    const a = (min) => new Date(Date.parse(MEDIODIA) + min * 60000).toISOString();
    const claude = claudeFalso([]);
    expect(await correrTurno(deDia, canalDe(env), conv.id, { claude, dormir: async () => {}, ahora: () => a(1) })).toBe('esperando_equipo:60000');
    expect(await correrTurno(deDia, canalDe(env), conv.id, { claude, dormir: async () => {}, ahora: () => a(2) })).toBe('saludo_web');
  });

  it('si después contesta, sigue la IA de siempre', async () => {
    const conv = await chatCon('Hola Luna Llena, quiero armar mi viaje por Perú (ref LL-320836)');
    await correrTurno(deNoche, canalDe(env), conv.id, { claude: claudeFalso([]), dormir: async () => {}, ahora: () => NOCHE });
    await webhookFirmado(exports.default, payloadMensaje({ texto: 'Gracias! una consulta, cuánto sale Machu Picchu?', id: 'wamid.L2' }));
    const claude = claudeFalso([texto('Desde US$ 250 por persona.')]);
    expect(await correrTurno(deNoche, canalDe(env), conv.id, { claude, dormir: async () => {}, ahora: () => '2026-11-04T02:05:00.000Z' })).toMatch(/^respondio:/);
    expect(claude.pedidos).toHaveLength(1);
  });
});

describe('regla del signo de pregunta', () => {
  it('lo que escribe la IA sale sin "¿"; lo que escribe el equipo queda como lo escribió', async () => {
    const conv = await chatCon('Hola');
    await enviar(env, canalDe(env), { conversacionId: conv.id, texto: 'Hola Ana, ¿qué tal? ¿ Para qué fechas?', autor: 'ia', agenteClave: 'luna' });
    await enviar(env, canalDe(env), { conversacionId: conv.id, texto: '¿Todo bien?', autor: 'asesora_web' });
    const { results } = await env.DB.prepare(`SELECT texto FROM wa_mensajes WHERE direccion = 'out' ORDER BY id`).all();
    expect(results.map((r) => r.texto)).toEqual(['Hola Ana, qué tal? Para qué fechas?', '¿Todo bien?']);
  });
});
