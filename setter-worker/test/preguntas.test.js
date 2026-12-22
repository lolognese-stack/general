// La IA arma la propuesta sola: preguntas numeradas de lo que falta, leídas sin IA (Plan B, parte 2).
import { env, exports } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { correrTurno } from '../src/agente/turno.js';
import { canalDe } from '../src/canal/adapter.js';
import { leerRespuesta, faltantes, nivelDeTexto, diasDePaquete, PREGUNTAS, CIERRE, edadesDeTexto, mencionaMenores, faltanEdades } from '../src/agente/preguntas.js';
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
  it('días del paquete pedido desde la web', () => {
    const m = (texto) => [{ direccion: 'in', tipo: 'text', texto }];
    expect(diasDePaquete(m('Hola Luna Llena, quiero cotizar: Trek Huayhuash 8D/7N · 8D/7N / Fecha aproximada: 20 de julio (ref LL-301802)'))).toBe(8);
    expect(diasDePaquete(m('quiero cotizar: Machu Picchu Experiencia Total · 2 Días (ref LL-273688)'))).toBe(2);
    expect(diasDePaquete(m('Voy 8D/7N a Cusco'))).toBe(null);   // sin la referencia de la web, no
  });
  it('una cantidad de niños no es una edad', () => {
    expect(edadesDeTexto('2 niños')).toEqual([]);
    expect(edadesDeTexto('2 niños de 8 y 12 años')).toEqual([8, 12]);
    expect(edadesDeTexto('1 de 8 y 1 de 12')).toEqual([8, 12]);
    expect(edadesDeTexto('uno de 6 meses y otro de 18 meses')).toEqual([0, 1]);
    expect(faltantes({ destinos: 'Cusco', dias: 5, personas: 4, fecha_viaje: '10 de abril', categoria_hotel: 'confort', edades_menores: '2 niños' }, { menores: 'si' })).toEqual(['edades']);
    expect(leerRespuesta('personas', '2 adultos y 2 niños')).toBe(4);
    expect(leerRespuesta('personas', 'dos adultos y un niño')).toBe(3);
    expect(leerRespuesta('menores', '2 niños')).toBe('si');
    expect(leerRespuesta('menores', 'no, sin niños')).toBe('no');
  });
  it('detecta si cuenta que viajan menores', () => {
    for (const t of ['Somos 2 adultos y 2 niños', 'voy con un bebé', 'viajan menores', 'Soy menor de edad', 'un menor', 'we have 2 kids', 'con mi niña']) expect(mencionaMenores(t), t).toBe(true);
    for (const t of ['Somos 2 adultos', 'vamos sin niños', 'no viajan menores', 'no hay niños', 'busco el menor precio', 'hay menores precios?', 'con menor costo']) expect(mencionaMenores(t), t).toBe(false);
    const m = [{ direccion: 'in', tipo: 'text', texto: 'vamos con 2 niños' }];
    expect(faltanEdades({}, m)).toBe(true);
    expect(faltanEdades({ edades_menores: '2 niños' }, m)).toBe(true);
    expect(faltanEdades({ edades_menores: '8, 12' }, m)).toBe(false);
    expect(faltanEdades({ edades_menores: 'No viajan menores' }, m)).toBe(false);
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

  it('sin derivar: con destino y personas arranca las preguntas después de la respuesta', async () => {
    await escribe('Hola, somos 4 y queremos ir a Cusco');
    const conv = await uno('SELECT * FROM wa_conversaciones');
    await env.DB.prepare('UPDATE leads SET destinos = ?, personas = ? WHERE id = ?').bind('Cusco', 4, conv.lead_id).run();
    await correr(conv, claudeFalso([resp(texto('Te paso dos opciones del catálogo.'))]));
    expect(enviados.slice(-2)).toEqual(['Te paso dos opciones del catálogo.', PREGUNTAS.fecha]);
    expect((await uno('SELECT estado, campo FROM ia_armados')).campo).toBe('fecha');
  });

  const edadObligatoria = (claude) => claude.pedidos[0].system[1].text.includes('# Edad de los menores (obligatorio)');

  it('cuenta que van niños: Claude recibe la orden de pedir la edad y "2 niños" no se guarda como edad', async () => {
    await env.DB.prepare(`UPDATE setter_config SET valor = '0' WHERE clave = 'ia_arma_propuestas'`).run();
    await escribe('Hola, somos 2 adultos y 2 niños');
    const conv = await uno('SELECT * FROM wa_conversaciones');
    const claude = claudeFalso([resp(usar('completar_lead', { personas: 4, edades_menores: '2 niños' })), resp(texto('Qué lindo! Qué edades tienen los niños?'))]);
    await correr(conv, claude);
    expect(edadObligatoria(claude)).toBe(true);
    expect(JSON.stringify(claude.pedidos[1].messages.at(-1))).toContain('falta la edad exacta');
    expect(await uno('SELECT personas, edades_menores FROM leads')).toEqual({ personas: 4, edades_menores: null });
    await escribe('8 y 12');
    const otro = claudeFalso([resp(usar('completar_lead', { edades_menores: '8 y 12 años' })), resp(texto('Gracias!'))]);
    await correr(conv, otro);
    expect((await uno('SELECT edades_menores FROM leads')).edades_menores).toBe('8, 12');
    await escribe('Gracias');
    const fin = claudeFalso([resp(texto('De nada'))]);
    await correr(conv, fin);
    expect(edadObligatoria(fin)).toBe(false);
  });

  it('si solo viajan adultos no se pide la edad', async () => {
    await escribe('Hola, somos 2 adultos, sin niños');
    const claude = claudeFalso([resp(texto('Genial'))]);
    await correr(await uno('SELECT * FROM wa_conversaciones'), claude);
    expect(edadObligatoria(claude)).toBe(false);
  });

  it('con niños ya contados, las edades van primero y no se piden dos veces en el mismo turno', async () => {
    await escribe('Queremos ir a Cusco, 2 adultos y 2 niños');
    const conv = await uno('SELECT * FROM wa_conversaciones');
    await env.DB.prepare('UPDATE leads SET destinos = ?, personas = ? WHERE id = ?').bind('Cusco', 4, conv.lead_id).run();
    await correr(conv, claudeFalso([resp(texto('Qué lindo viaje! Qué edades tienen los niños?'))]));
    expect(enviados.at(-1)).toBe('Qué lindo viaje! Qué edades tienen los niños?');
    expect((await uno('SELECT campo FROM ia_armados')).campo).toBe('edades');
    await escribe('8 y 12');
    expect(await correr(conv, claudeFalso([]))).toBe('pregunta:edades');
    expect(enviados.at(-1)).toBe(PREGUNTAS.fecha);
    expect((await uno('SELECT edades_menores FROM leads')).edades_menores).toBe('8, 12');
  });

  it('si al decir cuántos son cuenta que van niños, pide las edades enseguida', async () => {
    const { conv } = await derivar({ destinos: 'Cusco', fecha_viaje: '3 de mayo', dias: 5 });
    expect(enviados.at(-1)).toBe(PREGUNTAS.personas);
    await escribe('2 adultos y 2 niños');
    await correr(conv, claudeFalso([]));
    expect(enviados.at(-1)).toBe(PREGUNTAS.edades);
    expect((await uno('SELECT personas FROM leads')).personas).toBe(4);
  });

  it('si ya dijo las edades de paso, no las vuelve a pedir', async () => {
    const { conv } = await derivar({ destinos: 'Cusco', fecha_viaje: '3 de mayo', dias: 5 });
    await escribe('2 adultos y 2 niños de 8 y 12');
    await correr(conv, claudeFalso([]));
    expect(enviados.at(-1)).toBe(PREGUNTAS.hotel);
    expect(await uno('SELECT personas, edades_menores FROM leads')).toEqual({ personas: 4, edades_menores: '8, 12' });
  });

  it('si la edad la entiende Claude ("ocho"), no se repite la pregunta', async () => {
    const { conv } = await derivar({ destinos: 'Cusco', personas: 3, fecha_viaje: '3 de mayo', dias: 5, categoria_hotel: 'confort' });
    await escribe('2');
    await correr(conv, claudeFalso([]));
    expect(enviados.at(-1)).toBe(PREGUNTAS.edades);
    await escribe('tiene ocho');
    await correr(conv, claudeFalso([resp(usar('completar_lead', { edades_menores: '8' })), resp(texto('Anotado.'))]));
    expect(enviados.slice(-2)).toEqual(['Anotado.', CIERRE]);
    expect((await uno('SELECT estado FROM ia_armados')).estado).toBe('completo');
  });

  it('al consultar al equipo también arranca', async () => {
    await escribe('Quiero el Camino Inka, hay entradas?');
    const conv = await uno('SELECT * FROM wa_conversaciones');
    await correr(conv, claudeFalso([
      resp(usar('consultar_al_equipo', { pregunta: 'entradas Camino Inka' })),
      resp(texto('Lo consulto con el equipo y te confirmo.')),
    ]));
    expect(enviados.at(-1)).toBe(PREGUNTAS.destinos);
  });

  it('con días del paquete de la web no pregunta los días', async () => {
    await escribe('Hola Luna Llena, quiero cotizar: Trek Huayhuash 8D/7N · 8D/7N / Fecha aproximada: 20 de julio de 2027 / Viajeros: 1 adulto (ref LL-301802)');
    const conv = await uno('SELECT * FROM wa_conversaciones');
    await env.DB.prepare('UPDATE leads SET destinos = ?, personas = 1, fecha_viaje = ? WHERE id = ?').bind('Trek Huayhuash', '20 de julio de 2027', conv.lead_id).run();
    await correr(conv, claudeFalso([resp(texto('Ya tenemos tu pedido del Trek Huayhuash.'))]));
    expect(enviados.at(-1)).toBe(PREGUNTAS.hotel);
    expect((await uno('SELECT dias FROM leads')).dias).toBe(8);
  });

  it('si el equipo ya escribió en el chat, no arranca', async () => {
    await escribe('Hola, quiero ir a Machu Picchu');
    const conv = await uno('SELECT * FROM wa_conversaciones');
    await env.DB.prepare(`INSERT INTO wa_mensajes (conversacion_id, direccion, autor, tipo, texto, creado_en) VALUES (?, 'out', 'asesora_app', 'text', 'Hola, soy Lorenzo', ?)`)
      .bind(conv.id, new Date(Date.now() - 60000).toISOString()).run();
    await correr(conv, claudeFalso([
      resp(usar('derivar_a_asesora', { motivo: 'quiere cotizar', resumen: 'Machu Picchu' })),
      resp(texto('Genial, ya te ayudamos con la propuesta.')),
    ]));
    expect(enviados.at(-1)).toBe('Genial, ya te ayudamos con la propuesta.');
    expect(await todos('SELECT * FROM ia_armados')).toEqual([]);
  });

  it('si el equipo escribe mientras el bot pregunta, la pregunta queda sin efecto', async () => {
    const { conv } = await derivar({ destinos: 'Cusco', personas: 2 });
    expect(enviados.at(-1)).toBe(PREGUNTAS.fecha);
    await env.DB.prepare(`INSERT INTO wa_mensajes (conversacion_id, direccion, autor, tipo, texto, creado_en) VALUES (?, 'out', 'asesora_app', 'text', 'Hola, te escribe Lorenzo', ?)`)
      .bind(conv.id, new Date(Date.now() + ++seg * 5000).toISOString()).run();
    await escribe('14 de marzo');
    await correr(conv, claudeFalso([resp(texto('Perfecto, anotado.'))]));
    expect(enviados.at(-1)).toBe('Perfecto, anotado.');
    expect((await uno('SELECT estado FROM ia_armados')).estado).toBe('descartado');
  });

  it('con la IA pausada (tomar control) no lee la respuesta', async () => {
    const { conv } = await derivar({ destinos: 'Cusco', personas: 2 });
    await env.DB.prepare(`UPDATE wa_conversaciones SET ia_activa = 0, ia_pausa_motivo = 'manual'`).run();
    await escribe('14 de marzo');
    expect(await correr(conv, claudeFalso([]))).toBe('pausada');
    expect((await uno('SELECT campo FROM ia_armados')).campo).toBe('fecha');
  });
});
