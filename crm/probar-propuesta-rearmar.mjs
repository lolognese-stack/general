// "Volver a armar" cambia solo lo que cambió en la cotización (functions/_lib/propuesta-rearmar.js). Claude es de mentira.
// Uso: node crm/probar-propuesta-rearmar.mjs
import assert from 'node:assert/strict';
import { pedidoIA } from './banco/pedido-ia.mjs';
import { clave } from '../functions/_lib/ct-fotos.js';
import { renderPagina } from '../functions/_lib/propuesta-pagina.js';

let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e); process.exit(1); } };

// Claude falso: contesta TODO lo que se le ocurra (también lo que no se le pidió), marcado con el número de llamada.
const llamadas = [];
let caido = false;
globalThis.fetch = async (url, o) => {
  assert.match(String(url), /api\.anthropic\.com/);
  const b = JSON.parse(o.body), u = JSON.parse(b.messages[0].content);
  llamadas.push({ ...u, sistema: b.system });
  if (caido) return new Response(JSON.stringify({ error: { message: 'caido' } }), { status: 529 });
  const v = `v${llamadas.length}`;
  const datos = { recorrido: `Recorrido ${v}`, ciudades: u.ciudades.map((c) => ({ tramo: c.tramo, nombre: c.nombre, titulo: `Ciudad ${v}`, linea: `Frase ${v}`, copy: `Copy ${v}` })),
    dias: u.dias.map((x) => ({ dia: x.dia, kicker: `K ${v}`, titulo: `Titulo ${v} d${x.dia}`, relato: `Relato ${v} d${x.dia}` })), final: { titulo: `Final ${v}`, nota: '' } };
  return new Response(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(datos) }], model: b.model, usage: { input_tokens: 1, output_tokens: 1 } }));
};

async function armada() {
  const b = pedidoIA();
  b.env.ANTHROPIC_API_KEY = 'x';
  llamadas.length = 0; caido = false;
  const fila = () => b.s.prepare(`SELECT * FROM ct_propuestas WHERE pedido_id = ?`).get(b.pedido);
  const datos = () => JSON.parse(fila().borrador_json);
  const dia = (k) => datos().flujo.find((x) => x.t === 'dia' && x.dia === k);
  const rearmar = async (body = {}) => { const r = await b.ct('POST', `pedidos/${b.pedido}/propuesta`, { body }); assert.equal(r.status, 200, JSON.stringify(r.j)); return r.j; };
  const editar = async (k, campo, valor) => {
    const i = datos().flujo.findIndex((x) => x.t === 'dia' && x.dia === k);
    assert.equal((await b.ct('PUT', `propuestas/${fila().id}`, { body: { cambios: [{ ruta: `flujo.${i}.${campo}`, valor }] } })).status, 200);
  };
  const serv = (nombre) => b.s.prepare(`SELECT id FROM ct_servicios WHERE nombre = ?`).get(nombre).id;
  const r = await rearmar();
  assert.equal(r.cambios, undefined, 'la primera vez no hay con qué comparar');
  assert.equal(llamadas.length, 1);
  assert.equal(llamadas[0].escribir, undefined);
  return { ...b, fila, datos, dia, rearmar, editar, serv };
}
const sinRepetidas = (d) => {
  const us = d.flujo.flatMap((x) => (x.t === 'cap' ? [x.foto] : x.t === 'dia' ? [x.foto, ...(x.galeria || []).map((g) => g.src), ...(x.momentos || []).map((m) => m.image)] : [])).filter((u) => /p-assets\/fotos/.test(u || '')).map(clave);
  assert.deepEqual(us.filter((x, i) => us.indexOf(x) !== i), [], 'fotos repetidas');
};

await test('sin cambios: queda idéntica, con lo editado, y no llama a la IA', async () => {
  const b = await armada();
  await b.editar(2, 'relato', 'Texto mío.');
  await b.editar(2, 'foto', 'https://ejemplo.com/mia.jpg');
  const antes = b.fila().borrador_json, r = await b.rearmar();
  assert.deepEqual(r.cambios, []);
  assert.deepEqual(r.revisar, []);
  assert.equal(llamadas.length, 1);
  assert.deepEqual(JSON.parse(b.fila().borrador_json), JSON.parse(antes));
  assert.equal(b.fila().textos, 'ia');
});

await test('cambia solo el precio: precio nuevo, textos iguales, sin IA', async () => {
  const b = await armada(), antes = b.datos();
  b.s.prepare(`UPDATE ct_lineas SET venta_cent = venta_cent + 4000 WHERE dia = 2`).run();
  b.s.prepare(`UPDATE ct_cotizaciones SET total_venta_cent = total_venta_cent + 4000`).run();
  const r = await b.rearmar(), d = b.datos();
  assert.equal(llamadas.length, 1);
  assert.deepEqual(r.cambios, ['Precio por persona: USD 500 → USD 520']);
  assert.equal(d.precio.totalPP, 520);
  assert.deepEqual(d.flujo, antes.flujo);
});

await test('cambia el tour de un día: la IA escribe solo ese día; lo demás queda, también lo editado', async () => {
  const b = await armada();
  await b.editar(1, 'relato', 'Relato mío del día 1.');
  const antes = b.datos();
  b.s.prepare(`UPDATE ct_lineas SET servicio_id = ?, descripcion = 'Laguna Humantay' WHERE dia = 2`).run(b.serv('Laguna Humantay'));
  const r = await b.rearmar(), d = b.datos();
  assert.equal(llamadas.length, 2);
  assert.deepEqual(llamadas[1].escribir, { recorrido: false, final: false, tramos: [], dias: [2] });
  assert.match(llamadas[1].sistema, /SOLO CAMBIÓ UNA PARTE/);
  assert.equal(b.dia(2).relato, 'Relato v2 d2');
  assert.equal(b.dia(1).relato, 'Relato mío del día 1.');
  for (const k of [1, 3, 4]) assert.deepEqual(b.dia(k), antes.flujo.find((x) => x.t === 'dia' && x.dia === k), `día ${k} intacto`);
  assert.equal(d.recorrido.copy, 'Recorrido v1');
  assert.ok(r.cambios.some((c) => /^Día 2: ahora Laguna Humantay \(antes Montaña de 7 Colores\)$/.test(c)), r.cambios.join(' | '));
  sinRepetidas(d);
  assert.ok(!renderPagina(d, { slug: 'x', vista: true }).includes('"armado"'));
});

await test('un día más en el medio: los de después conservan su texto con el número nuevo', async () => {
  const b = await armada();
  await b.editar(3, 'relato', 'Mi relato del Valle.');
  b.s.prepare(`UPDATE ct_pedidos SET destinos = ?, fecha_fin = '2027-04-14'`).run(JSON.stringify([{ ciudad: 'Cusco', noches: 4 }]));
  b.s.prepare(`UPDATE ct_lineas SET dia = 4 WHERE dia = 3`).run();
  const cot = b.cot;
  b.s.prepare(`INSERT INTO ct_lineas (cotizacion_id, dia, tipo, servicio_id, descripcion, pasajeros, venta_cent, neto_cent) VALUES (?, 3, 'tour', ?, 'Laguna Humantay', 2, 5000, 100)`).run(cot, b.serv('Laguna Humantay'));
  const r = await b.rearmar(), d = b.datos();
  assert.equal(b.dia(4).relato, 'Mi relato del Valle.');
  assert.match(b.dia(4).label, /DÍA 04 · MAR 13 ABR/);
  assert.equal(b.dia(5).relato, 'Relato v1 d4');
  assert.deepEqual(llamadas[1].escribir, { recorrido: true, final: true, tramos: [], dias: [3] });
  assert.equal(b.dia(3).relato, 'Relato v2 d3');
  assert.equal(d.recorrido.copy, 'Recorrido v2');
  assert.ok(r.cambios.includes('Día 3: nuevo · Laguna Humantay') || r.cambios.some((c) => /Día 3: nuevo/.test(c)), r.cambios.join(' | '));
  assert.ok(r.cambios.some((c) => /pasa del día 3 al día 4/.test(c)));
  sinRepetidas(d);
});

await test('dos días intercambiados: cada uno se lleva su texto, sin IA', async () => {
  const b = await armada();
  b.s.prepare(`UPDATE ct_lineas SET servicio_id = ?, descripcion = 'Laguna Humantay', tipo = 'tour' WHERE dia = 3`).run(b.serv('Laguna Humantay'));
  await b.rearmar();
  const d2 = b.dia(2).relato, d3 = b.dia(3).relato, antes = llamadas.length;
  b.s.exec(`UPDATE ct_lineas SET dia = 9 WHERE dia = 2; UPDATE ct_lineas SET dia = 2 WHERE dia = 3; UPDATE ct_lineas SET dia = 3 WHERE dia = 9`);
  await b.rearmar();
  assert.equal(llamadas.length, antes);
  assert.equal(b.dia(2).relato, d3);
  assert.equal(b.dia(3).relato, d2);
});

await test('un hotel nuevo no toca los textos; si el texto nombra uno que ya no está, se reescribe ese día', async () => {
  const b = await armada();
  const [h1, h2] = b.s.prepare(`SELECT id, nombre FROM ct_hoteles WHERE ciudad = 'Cusco' LIMIT 2`).all();
  assert.ok(h2, 'el banco tiene dos hoteles en Cusco');
  const id = Number(b.s.prepare(`INSERT INTO ct_lineas (cotizacion_id, dia, tipo, hotel_id, habitacion, cantidad, unidades, descripcion, pasajeros, venta_cent, neto_cent) VALUES (?, 1, 'hotel', ?, 'DBL', 3, 1, ?, 2, 30000, 100)`).run(b.cot, h1.id, `${h1.nombre} · 1 hab. doble × 3 noches`).lastInsertRowid);
  const r1 = await b.rearmar();
  assert.equal(llamadas.length, 1);
  assert.ok(r1.cambios.includes(`Hotel nuevo: ${h1.nombre}`), r1.cambios.join(' | '));
  await b.editar(1, 'relato', `Duermes en ${h1.nombre}.`);
  b.s.prepare(`UPDATE ct_lineas SET hotel_id = ?, descripcion = ? WHERE id = ?`).run(h2.id, `${h2.nombre} · 1 hab. doble × 3 noches`, id);
  const r2 = await b.rearmar();
  assert.deepEqual(llamadas[1].escribir.dias, [1]);
  assert.ok(!JSON.stringify(b.datos().flujo).includes(h1.nombre));
  assert.ok(r2.cambios.includes(`Hotel: ${h1.nombre} → ${h2.nombre}`), r2.cambios.join(' | '));
});

await test('cambia solo la hora de un traslado: se corrige en el cronograma que ya estaba', async () => {
  const b = await armada();
  const id = Number(b.s.prepare(`INSERT INTO ct_lineas (cotizacion_id, dia, tipo, descripcion, horario, orden, pasajeros, venta_cent, neto_cent) VALUES (?, 1, 'traslado', 'Aeropuerto → Hotel', '10:00', -1, 2, 1000, 100)`).run(b.cot).lastInsertRowid);
  await b.rearmar();
  const k = b.dia(1).momentos.findIndex((m) => m.time === '10:00');
  assert.ok(k >= 0);
  await b.editar(1, `momentos.${k}.text`, 'Te esperamos con un cartel.');
  await b.editar(1, 'relato', 'Llegas a las 10:00.');
  const antes = llamadas.length;
  b.s.prepare(`UPDATE ct_lineas SET horario = '12:30' WHERE id = ?`).run(id);
  const r = await b.rearmar();
  assert.equal(llamadas.length, antes);
  assert.equal(b.dia(1).momentos[k].time, '12:30');
  assert.equal(b.dia(1).momentos[k].text, 'Te esperamos con un cartel.');
  assert.ok(r.cambios.includes('Día 1: cambió el horario'));
  assert.ok(r.revisar.some((x) => /nombra una hora/.test(x)));
});

await test('propuesta de antes de este cambio, escrita por Opus: conserva cronograma, aclaraciones y fotos', async () => {
  const b = await armada();
  await b.ia('PUT', `pedidos/${b.pedido}/propuesta`, { body: { dias: [{ dia: 2, relato: 'De Opus.', cronograma: [{ hora: '04:00', titulo: 'Recojo en tu hotel', texto: '' }], aclaraciones: [{ tipo: 'altura', texto: 'Se llega a 5036 m.' }], fotos: ['montana-colores-3'] }], pagos_incluidos: [1] } });
  assert.equal((await b.ia('GET', `pedidos/${b.pedido}/propuesta`)).j.datos.armado, undefined);
  const d = b.datos(); delete d.armado;
  b.s.prepare(`UPDATE ct_propuestas SET borrador_json = ?`).run(JSON.stringify(d));
  b.s.prepare(`UPDATE ct_lineas SET servicio_id = ?, descripcion = 'Laguna Humantay' WHERE dia = 1`).run(b.serv('Laguna Humantay'));
  const r = await b.rearmar();
  assert.deepEqual(b.dia(2), d.flujo.find((x) => x.t === 'dia' && x.dia === 2));
  assert.deepEqual(b.datos().pagos_incluidos, [1]);
  assert.deepEqual(llamadas.at(-1).escribir.dias, [1]);
  assert.ok(r.revisar.some((x) => /escrito por Claude/.test(x)));
  // La segunda vez ya sabe con qué comparar.
  assert.ok(!(await b.rearmar()).revisar.length);
});

await test('si la IA falla, lo que no cambió no se pierde y la próxima vez se piden solo las partes que faltaron', async () => {
  const b = await armada();
  await b.editar(1, 'relato', 'Relato mío.');
  b.s.prepare(`UPDATE ct_lineas SET servicio_id = ?, descripcion = 'Laguna Humantay' WHERE dia = 2`).run(b.serv('Laguna Humantay'));
  caido = true;
  const r = await b.rearmar();
  assert.match(r.aviso, /el resto sigue igual/);
  assert.equal(b.dia(1).relato, 'Relato mío.');
  assert.equal(b.dia(3).relato, 'Relato v1 d3');
  assert.equal(b.fila().textos, 'base');
  caido = false;
  const r2 = await b.rearmar();
  assert.deepEqual(llamadas.at(-1).escribir.dias, [2]);
  assert.match(b.dia(2).relato, /^Relato v3 d2$/);
  assert.equal(b.dia(1).relato, 'Relato mío.');
  assert.equal(b.fila().textos, 'ia');
  assert.equal(r2.aviso, null);
  assert.deepEqual(r2.cambios, ['Se redactó lo que había quedado con el texto de la ficha']);
});

await test('publicada y sin cambios: volver a armar no dice que hay algo sin publicar', async () => {
  const b = await armada();
  b.s.prepare(`INSERT INTO setter_config (clave, valor, actualizado_en) VALUES ('numeros_prueba', '51999888777', '') ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`).run();
  assert.equal((await b.ct('POST', `propuestas/${b.fila().id}/publicar`, { body: {} })).status, 200);
  await b.rearmar();
  assert.equal((await b.ct('GET', `propuestas/${b.fila().id}`)).j.hay_cambios_sin_publicar, false);
  await b.editar(1, 'relato', 'Otro.');
  assert.equal((await b.ct('GET', `propuestas/${b.fila().id}`)).j.hay_cambios_sin_publicar, true);
});

// Diseño corto (PR 83, plantilla: 2): un borrador de antes lo toma al volver a armar; una que el cliente ya recibió conserva el suyo.
await test('borrador con el diseño anterior: toma el nuevo, con sus textos y sin IA', async () => {
  const b = await armada();
  await b.editar(2, 'relato', 'Texto mío.');
  const d = b.datos(); assert.equal(d.plantilla, 2); delete d.plantilla; delete d.armado;
  b.s.prepare(`UPDATE ct_propuestas SET borrador_json = ?`).run(JSON.stringify(d));
  const r = await b.rearmar();
  assert.equal(b.datos().plantilla, 2);
  assert.deepEqual(b.datos().flujo, d.flujo);
  assert.deepEqual(r.cambios, ['Pasó al diseño nuevo de la propuesta']);
  assert.equal(llamadas.length, 1);
  const html = renderPagina(b.datos(), { slug: 'x', vista: true });
  assert.ok(html.includes('Texto mío.') && !html.includes('id="recorrido"'));
});

await test('publicada con el diseño anterior: lo conserva', async () => {
  const b = await armada();
  const d = b.datos(); delete d.plantilla;
  b.s.prepare(`UPDATE ct_propuestas SET borrador_json = ?, datos_json = ?, estado = 'publicada', publicada_en = '2026-12-20'`).run(JSON.stringify(d), JSON.stringify(d));
  const r = await b.rearmar();
  assert.equal(b.datos().plantilla, undefined);
  assert.deepEqual(r.cambios, []);
});

await test('cambian las fechas: se corren las etiquetas y avisa si un texto nombra un día', async () => {
  const b = await armada();
  await b.editar(2, 'relato', 'El domingo subes a la montaña.');
  b.s.prepare(`UPDATE ct_pedidos SET fecha_inicio = '2027-05-10', fecha_fin = '2027-05-13'`).run();
  const r = await b.rearmar();
  assert.equal(llamadas.length, 1);
  assert.match(b.dia(2).label, /11 MAY/);
  assert.ok(r.cambios.some((c) => /^Fechas: /.test(c)));
  assert.deepEqual(r.revisar, ['Cambió la fecha del viaje y el texto nombra un día o un mes: día 2']);
});

await test('desde_cero: redacta todo de nuevo, como antes', async () => {
  const b = await armada();
  await b.editar(1, 'relato', 'Relato mío.');
  const r = await b.rearmar({ desde_cero: true });
  assert.equal(r.cambios, undefined);
  assert.equal(b.dia(1).relato, 'Relato v2 d1');
});

console.log(`propuesta-rearmar: ${n} pruebas OK`);
