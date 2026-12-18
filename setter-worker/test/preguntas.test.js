// La IA arma la propuesta sola: preguntas numeradas de lo que falta, leídas sin IA (Plan B, parte 2).
import { env, exports } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { correrTurno } from '../src/agente/turno.js';
import { canalDe } from '../src/canal/adapter.js';
import { leerRespuesta, faltantes, nivelDeTexto, PREGUNTAS, CIERRE } from '../src/agente/preguntas.js';
import { prepararDb, webhookFirmado, payloadMensaje } from './ayuda.js';

const uno = (sql, ...b) => env.DB.prepare(sql).bind(...b).first();
const todos = async (sql, ...b) => (await env.DB.prepare(sql).bind(...b).all()).results;

let enviados;
beforeEach(async () => {
  await prepararDb();
  await env.DB.prepare('DELETE FROM setter_uso').run();
  await env.DB.prepare(`UPDATE setter_config SET valor = '0' WHERE clave = 'kill_switch'`).run();
  await env.DB.prepare(`UPDATE setter_config SET valor = '1' WHERE clave = 'ia_arma_propuestas'`).run();
  enviados = [];
  const original = globalThis.fetch;
  let n = 0;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    if (String(url).startsWith('https://graph.facebook.com/')) {
      const body = JSON.parse(init.body);
      if (body.status === 'read') return Response.json({ success: true });
      enviados.push(body.text ? body.text.body : body);
      return Response.json({ messages: [{ id: 'wamid.OUT' + ++n }] });
    }
    return original(url, init);
  });
});
afterEach(() => vi.restoreAllMocks());

function claudeFalso(respuestas) {
  const pedidos = [];
  return { pedidos, beta: { messages: { create: async (p) => { pedidos.push(structuredClone(p)); const r = respuestas.shift(); if (!r) throw new Error('sin respuestas'); return r; } } } };
}
let idTool = 0;
const usar = (name, input) => ({ type: 'tool_use', id: 'tu_' + ++idTool, name, input });
const resp = (...content) => ({ content, stop_reason: content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn' });
const texto = (t) => ({ type: 'text', text: t });
const correr = (conv, claude) => correrTurno(env, canalDe(env), conv.id, { claude, dormir: async () => {} });
let seg = 0;
const escribe = (t) => webhookFirmado(exports.default, payloadMensaje({ texto: t, id: 'wamid.P' + Math.random(), en: new Date(Date.now() + ++seg * 5000).toISOString() }));

async function derivar(lead = {}) {
  await escribe('Hola, quiero ir a Machu Picchu');
  const conv = await uno('SELECT * FROM wa_conversaciones');
  const cols = Object.keys(lead);
  if (cols.length) await env.DB.prepare(`UPDATE leads SET ${cols.map((c) => c + ' = ?').join(', ')} WHERE id = ?`).bind(...Object.values(lead), conv.lead_id).run();
  const r = await correr(conv, claudeFalso([
    resp(usar('derivar_a_asesora', { motivo: 'quiere cotizar', resumen: 'Machu Picchu' })),
    resp(texto('Genial, ya te ayudamos con la propuesta.')),
  ]));
  return { conv, r };
}

describe('lectura sin IA', () => {
  it('opciones numeradas y textos cortos', () => {
    expect(leerRespuesta('hotel', '2')).toBe('confort');
    expect(leerRespuesta('hotel', 'la 3')).toBe('premium');
    expect(leerRespuesta('hotel', '4.')).toBe('sin_hotel');
    expect(leerRespuesta('hotel', '7')).toBe(null);
    expect(leerRespuesta('menores', '1')).toBe('no');
    expect(leerRespuesta('menores', 'Sí, dos')).toBe('si');
    expect(leerRespuesta('edades', '8 y 12')).toEqual([8, 12]);
    expect(leerRespuesta('dias', '7')).toBe(7);
    expect(leerRespuesta('dias', 'cuánto sale?')).toBe(null);
    expect(leerRespuesta('personas', 'somos 3')).toBe(3);
    expect(leerRespuesta('fecha', '14 de marzo')).toBe('14 de marzo');
    expect(leerRespuesta('fecha', '14/3')).toBe('14/3');
    expect(leerRespuesta('fecha', 'no sé todavía')).toBe(null);
    expect(nivelDeTexto('Hotel 4 estrellas')).toBe('premium');
    expect(nivelDeTexto('intermedio')).toBe('confort');
  });
  it('pide solo lo que falta', () => {
    expect(faltantes({}, {})).toEqual(['destinos', 'fecha', 'dias', 'personas', 'hotel', 'menores']);
    expect(faltantes({ destinos: 'Cusco', dias: 5, personas: 2, fecha_viaje: '10 de abril', categoria_hotel: 'confort', edades_menores: '6' }, {})).toEqual([]);
    expect(faltantes({ destinos: 'Cusco', dias: 5, personas: 2, fecha_viaje: '10 de abril', categoria_hotel: 'confort' }, { menores: 'si' })).toEqual(['edades']);
    // "en abril" no alcanza: hace falta el día de llegada
    expect(faltantes({ destinos: 'Cusco', fecha_viaje: 'abril' }, {})[0]).toBe('fecha');
  });
  it('ninguna pregunta usa signos de apertura', () => {
    for (const t of [...Object.values(PREGUNTAS), CIERRE]) expect(t).not.toMatch(/[¿¡]/);
  });
});

describe('en el chat', () => {
  it('apagado: derivar no pregunta nada', async () => {
    await env.DB.prepare(`UPDATE setter_config SET valor = '0' WHERE clave = 'ia_arma_propuestas'`).run();
    await derivar();
    expect(enviados.slice(1)).toEqual(['Genial, ya te ayudamos con la propuesta.']);
    expect(await todos('SELECT * FROM ia_armados')).toEqual([]);
  });

  it('al derivar pregunta lo que falta, de a una, y guarda las respuestas en el lead', async () => {
    const { conv } = await derivar({ destinos: 'Cusco y Machu Picchu', personas: 2 });
    expect(enviados.at(-1)).toBe(PREGUNTAS.fecha);
    await escribe('14 de marzo');
    expect(await correr(conv, claudeFalso([]))).toBe('pregunta:fecha');
    expect(enviados.at(-1)).toBe(PREGUNTAS.dias);
    await escribe('6');
    await correr(conv, claudeFalso([]));
    expect(enviados.at(-1)).toBe(PREGUNTAS.hotel);
    await escribe('2');
    await correr(conv, claudeFalso([]));
    expect(enviados.at(-1)).toBe(PREGUNTAS.menores);
    await escribe('2');
    await correr(conv, claudeFalso([]));
    expect(enviados.at(-1)).toBe(PREGUNTAS.edades);
    await escribe('8 y 12');
    expect(await correr(conv, claudeFalso([]))).toBe('armado_completo');
    expect(enviados.at(-1)).toBe(CIERRE);
    const a = await uno('SELECT estado, campo, respuestas_json FROM ia_armados');
    expect(a.estado).toBe('completo');
    expect(JSON.parse(a.respuestas_json)).toEqual({ fecha: '14 de marzo', dias: 6, hotel: 'confort', menores: 'si', edades: [8, 12] });
    expect(await uno('SELECT fecha_viaje, dias, categoria_hotel, edades_menores FROM leads')).toEqual({ fecha_viaje: '14 de marzo', dias: 6, categoria_hotel: 'Confort', edades_menores: '8, 12' });
    // La IA sigue activa: el mensaje siguiente es el de "escucha" de siempre.
    expect((await uno('SELECT ia_activa FROM wa_conversaciones')).ia_activa).toBe(1);
  });

  it('si contesta otra cosa, responde Claude y repite la pregunta', async () => {
    const { conv } = await derivar({ destinos: 'Cusco', personas: 2, fecha_viaje: '3 de mayo', dias: 5, edades_menores: '' });
    expect(enviados.at(-1)).toBe(PREGUNTAS.hotel);
    await escribe('Incluye el tren?');
    const claude = claudeFalso([resp(texto('Sí, el tren va incluido.'))]);
    await correr(conv, claude);
    expect(claude.pedidos[0].messages.at(-1).content).toContain('juntando los datos');
    expect(enviados.slice(-2)).toEqual(['Sí, el tren va incluido.', PREGUNTAS.hotel]);
    expect((await uno('SELECT estado, campo FROM ia_armados'))).toEqual({ estado: 'preguntando', campo: 'hotel' });
  });

  it('con todos los datos no pregunta y queda listo para armar', async () => {
    await derivar({ destinos: 'Cusco', personas: 2, fecha_viaje: '3 de mayo', dias: 5, categoria_hotel: 'económico', edades_menores: '10' });
    expect(enviados.slice(1)).toEqual(['Genial, ya te ayudamos con la propuesta.']);
    expect((await uno('SELECT estado FROM ia_armados')).estado).toBe('completo');
  });

  it('con la IA pausada (tomar control) no lee la respuesta', async () => {
    const { conv } = await derivar({ destinos: 'Cusco', personas: 2 });
    await env.DB.prepare(`UPDATE wa_conversaciones SET ia_activa = 0, ia_pausa_motivo = 'manual'`).run();
    await escribe('14 de marzo');
    expect(await correr(conv, claudeFalso([]))).toBe('pausada');
    expect((await uno('SELECT campo FROM ia_armados')).campo).toBe('fecha');
  });
});
