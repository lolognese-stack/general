// Lo que escribe Opus sobre la propuesta (functions/_lib/propuesta-ia.js): lista blanca, fotos solo del banco y sin repetir,
// sin montos en texto libre, sin lugares fuera de la cotización, día libre a secas, sin "¿". Y la métrica de % cambiado.
// Uso: node crm/probar-propuesta-ia.mjs
import assert from 'node:assert/strict';
import { pedidoIA } from './banco/pedido-ia.mjs';
import { aplicarTextosIA, cambioDeTexto, lugarDeFoto } from '../functions/_lib/propuesta-ia.js';
import { aplicarCambios } from '../functions/_lib/ct-propuesta-datos.js';
import { renderPagina } from '../functions/_lib/propuesta-pagina.js';
import { clave } from '../functions/_lib/ct-fotos.js';

let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e); process.exit(1); } };

// La propuesta base del pedido de prueba (armada sin IA).
async function base() {
  const b = pedidoIA();
  await b.ct('POST', `pedidos/${b.pedido}/propuesta`, { body: { con_ia: false } });
  const fila = () => b.s.prepare(`SELECT * FROM ct_propuestas WHERE pedido_id = ?`).get(b.pedido);
  return { ...b, fila, datos: () => JSON.parse(fila().borrador_json) };
}
const BUENO = {
  modelo: 'claude-opus-5-5',
  recorrido: 'Cuatro días en Cusco: la ciudad, la Montaña de Colores, el Valle Sagrado y Machu Picchu.',
  ciudades: [{ tramo: 1, titulo: 'Cusco, sin apuro', linea: 'Calles de piedra y altura: el primer día es para aclimatarse.', copy: 'Tu base para todo el viaje.' }],
  dias: [
    { dia: 2, kicker: 'Montaña de Colores', titulo: 'Arriba de los 5000 metros', relato: 'Salida de madrugada hacia Vinicunca. Caminata de unas tres horas ida y vuelta.',
      cronograma: [
        { hora: '04:00 aprox.', titulo: 'Recojo en tu hotel', texto: 'Te pasamos a buscar por la puerta.' },
        { hora: '07:30', titulo: 'Desayuno en Cusipata', texto: '' },
        { hora: '09:00', titulo: 'Caminata a la Montaña de Colores', texto: 'Unas dos horas de subida a ritmo propio.', lugar: 'montana-colores' },
        { hora: '18:00', titulo: 'Regreso a Cusco', texto: '' },
      ],
      aclaraciones: [{ tipo: 'recojo', texto: 'El recojo es en la puerta del hotel; el guía confirma la hora la noche anterior.' }, { tipo: 'altura', texto: 'Se llega a 5036 m: conviene hacerla después de dos días en Cusco.' }, { tipo: 'llevar', texto: '¿Abrigo? Sí: guantes, gorro y protector solar.' }],
      fotos: ['montana-colores-3'] },
  ],
  final: { titulo: 'Cusco en cuatro días bien aprovechados', nota: '' },
};

await test('aplica textos, cronograma, aclaraciones y fotos; lo deja como borrador con snapshot', async () => {
  const b = await base();
  const r = await b.ia('PUT', `pedidos/${b.pedido}/propuesta`, { body: BUENO });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  const d = b.datos();
  assert.equal(d.recorrido.copy, BUENO.recorrido);
  assert.equal(d.ciudades[0].titulo, 'Cusco, sin apuro');
  const d2 = d.flujo.find((x) => x.t === 'dia' && x.dia === 2);
  assert.equal(d2.titulo, 'Arriba de los 5000 metros');
  assert.equal(d2.momentos.length, 4);
  assert.equal(d2.momentos[0].image, '', 'recojo sin foto');
  assert.equal(d2.momentos[1].image, '', 'desayuno sin foto');
  assert.match(d2.momentos[2].image, /montana-colores-\d\.webp$/, 'la caminata lleva la foto del lugar');
  assert.equal(d2.momentos[3].image, '', 'regreso sin foto');
  assert.match(d2.foto, /montana-colores-3\.webp$/);
  assert.equal(d2.aclaraciones.length, 3);
  assert.equal(d2.aclaraciones[2].texto, 'Abrigo? Sí: guantes, gorro y protector solar.', 'sin "¿"');
  assert.ok(r.j.avisos.some((a) => /saqué/.test(a)));
  assert.equal(b.fila().textos, 'ia');
  assert.equal(b.fila().datos_ia_json, b.fila().borrador_json);
  // la página lo dibuja
  const html = renderPagina(d, { slug: 'x', vista: true });
  assert.match(html, /Para tener en cuenta<\/span><\/summary><div class="pl__c"><ul class="ck ck--punto"><li><i aria-hidden="true"><\/i><span>Recojo: El recojo es en la puerta del hotel/);
  assert.match(html, /<h5>Caminata a la Montaña de Colores<\/h5>/);
});

await test('sin montos en texto libre (USD, S/, soles, dólares, $)', async () => {
  const b = await base();
  for (const t of ['La entrada cuesta USD 8', 'Se pagan S/ 30 en la puerta', 'Son 30 soles', 'unos 10 dólares', 'Llevar $ 20']) {
    const r = await b.ia('PUT', `pedidos/${b.pedido}/propuesta`, { body: { dias: [{ dia: 2, relato: t }] } });
    assert.equal(r.status, 400, t);
    assert.match(r.j.errores.join(), /tiene un monto/);
  }
  // horas y alturas no son montos
  const ok = await b.ia('PUT', `pedidos/${b.pedido}/propuesta`, { body: { dias: [{ dia: 2, relato: 'Salida 04:00, se sube a 5036 m en 2 horas.' }] } });
  assert.equal(ok.status, 200, JSON.stringify(ok.j));
});

await test('pagos_incluidos: lista de ids, si no es lista es error', () => {
  const base = { flujo: [] };
  assert.deepEqual(aplicarTextosIA(base, { pagos_incluidos: [3, 4, 4] }).datos.pagos_incluidos, [3, 4]);
  assert.match(aplicarTextosIA(base, { pagos_incluidos: 'todos' }).errores.join(), /pagos_incluidos/);
  assert.match(aplicarTextosIA(base, { pagos_incluidos: [0] }).errores.join(), /pagos_incluidos/);
});

await test('con un error no se guarda nada', async () => {
  const b = await base();
  const antes = b.fila().borrador_json;
  const r = await b.ia('PUT', `pedidos/${b.pedido}/propuesta`, { body: { recorrido: 'Texto bueno', dias: [{ dia: 2, relato: 'Cuesta 30 soles' }] } });
  assert.equal(r.status, 400);
  assert.equal(b.fila().borrador_json, antes);
  assert.equal(b.fila().datos_ia_json, null);
});

await test('sin lugares que no están en la cotización', async () => {
  const b = await base();
  const r1 = await b.ia('PUT', `pedidos/${b.pedido}/propuesta`, { body: { dias: [{ dia: 2, cronograma: [{ hora: '10:00', titulo: 'Visita a la Laguna Humantay', lugar: 'humantay' }] }] } });
  assert.equal(r1.status, 400);
  assert.match(r1.j.errores.join(), /Laguna Humantay.*no está en la cotización/);
  const r2 = await b.ia('PUT', `pedidos/${b.pedido}/propuesta`, { body: { dias: [{ dia: 2, relato: 'Y por la tarde, las Islas Ballestas.' }] } });
  assert.equal(r2.status, 400);
  assert.match(r2.j.errores.join(), /Islas Ballestas, que no está en la cotización/);
  const r3 = await b.ia('PUT', `pedidos/${b.pedido}/propuesta`, { body: { dias: [{ dia: 2, cronograma: [{ titulo: 'Paso', lugar: 'no-existe' }] }] } });
  assert.match(r3.j.errores.join(), /no está en el banco/);
  // lo que sí visita el viaje (Ollantaytambo es del Valle Sagrado, Lima es la vuelta) se puede nombrar
  const ok = await b.ia('PUT', `pedidos/${b.pedido}/propuesta`, { body: { dias: [{ dia: 3, relato: 'Del Valle Sagrado a Ollantaytambo, de donde sale el tren.' }] } });
  assert.equal(ok.status, 200, JSON.stringify(ok.j));
});

await test('fotos solo del banco, de lugares del viaje y sin repetir', async () => {
  const b = await base();
  assert.equal(lugarDeFoto('machu-picchu-3').id, 'machu-picchu');
  assert.equal(lugarDeFoto('machu-picchu-99'), null);
  assert.equal(lugarDeFoto('https://otra.com/x.jpg'), null);
  const r1 = await b.ia('PUT', `pedidos/${b.pedido}/propuesta`, { body: { dias: [{ dia: 2, fotos: ['https://images.unsplash.com/foto.jpg'] }] } });
  assert.match(r1.j.errores.join(), /no es una foto del banco/);
  const r2 = await b.ia('PUT', `pedidos/${b.pedido}/propuesta`, { body: { dias: [{ dia: 2, fotos: ['humantay-1'] }] } });
  assert.match(r2.j.errores.join(), /Laguna Humantay, que no está en la cotización/);
  const r3 = await b.ia('PUT', `pedidos/${b.pedido}/propuesta`, { body: { dias: [{ dia: 2, fotos: ['montana-colores-3'] }, { dia: 4, fotos: ['montana-colores-3'] }] } });
  assert.match(r3.j.errores.join(), /ya está en otra parte/);
  // la del capítulo de Cusco no se puede usar en un día
  const cap = b.datos().flujo.find((x) => x.t === 'cap').foto.replace(/^.*\//, '').replace('.webp', '');
  const r4 = await b.ia('PUT', `pedidos/${b.pedido}/propuesta`, { body: { dias: [{ dia: 1, fotos: [cap] }] } });
  assert.match(r4.j.errores.join(), /ya está en otra parte/);
  // y en lo que se guarda, ninguna foto se repite
  await b.ia('PUT', `pedidos/${b.pedido}/propuesta`, { body: BUENO });
  const d = b.datos(), todas = [];
  for (const x of d.flujo) {
    if (x.t === 'cap' || x.t === 'dia') todas.push(x.foto);
    if (x.t === 'dia') { todas.push(...(x.galeria || []).map((g) => g.src)); todas.push(...(x.momentos || []).map((m) => m.image)); }
  }
  const banco = todas.filter((u) => /\/p-assets\/fotos\//.test(u || '')).map(clave);
  assert.equal(new Set(banco).size, banco.length, `repetidas: ${banco.filter((x, i) => banco.indexOf(x) !== i)}`);
});

await test('día libre a secas', async () => {
  const b = pedidoIA();
  b.s.prepare(`UPDATE ct_pedidos SET destinos = ?, fecha_fin = '2027-04-14' WHERE id = ?`).run(JSON.stringify([{ ciudad: 'Cusco', noches: 4 }]), b.pedido);
  b.s.prepare(`UPDATE ct_lineas SET dia = 4 WHERE descripcion LIKE 'Valle%'`).run();
  await b.ct('POST', `pedidos/${b.pedido}/propuesta`, { body: { con_ia: false } });
  const d = JSON.parse(b.s.prepare(`SELECT borrador_json FROM ct_propuestas WHERE pedido_id = ?`).get(b.pedido).borrador_json);
  const libre = d.flujo.find((x) => x.t === 'dia' && x.kind === 'libre');
  assert.ok(libre, 'hay un día libre');
  const r = await b.ia('PUT', `pedidos/${b.pedido}/propuesta`, { body: { dias: [{ dia: libre.dia, relato: 'Un día para pasear por San Blas.' }] } });
  assert.equal(r.status, 400);
  assert.match(r.j.errores.join(), /día libre/);
});

await test('días y tramos que no existen, y campos de más largos se recortan', async () => {
  const b = await base();
  const r = await b.ia('PUT', `pedidos/${b.pedido}/propuesta`, { body: { dias: [{ dia: 40, titulo: 'x' }], ciudades: [{ tramo: 5, titulo: 'x' }] } });
  assert.match(r.j.errores.join(), /no hay día 40/);
  assert.match(r.j.errores.join(), /no hay tramo 5/);
  const largo = 'Palabra '.repeat(200);
  const ok = await b.ia('PUT', `pedidos/${b.pedido}/propuesta`, { body: { dias: [{ dia: 2, relato: largo }] } });
  assert.equal(ok.status, 200);
  assert.ok(b.datos().flujo.find((x) => x.dia === 2 && x.t === 'dia').relato.length <= 701);
  assert.ok(ok.j.avisos.some((a) => /recortado/.test(a)));
});

await test('la vista previa permite retocar a mano el cronograma y las aclaraciones', async () => {
  const b = await base();
  await b.ia('PUT', `pedidos/${b.pedido}/propuesta`, { body: BUENO });
  const d = b.datos(), k = d.flujo.findIndex((x) => x.t === 'dia' && x.dia === 2);
  const { datos, errores } = aplicarCambios(d, [{ ruta: `flujo.${k}.momentos.0.time`, valor: '04:30' }, { ruta: `flujo.${k}.aclaraciones.1.texto`, valor: 'Se sube despacio.' }]);
  assert.deepEqual(errores, []);
  assert.equal(datos.flujo[k].momentos[0].time, '04:30');
  assert.equal(datos.flujo[k].aclaraciones[1].texto, 'Se sube despacio.');
  assert.equal(aplicarCambios(d, [{ ruta: `flujo.${k}.momentos.0.image`, valor: 'https://x.com/a.jpg' }]).errores.length, 1, 'la foto del paso no se pisa a mano');
});

await test('métrica: % de texto cambiado al publicar, por campo', async () => {
  const b = await base();
  // número de prueba: publica aunque la cotización de prueba no tenga todo (setter_config.numeros_prueba)
  b.s.prepare(`INSERT INTO setter_config (clave, valor, actualizado_en) VALUES ('numeros_prueba', '51999888777', '') ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`).run();
  await b.ia('PUT', `pedidos/${b.pedido}/propuesta`, { body: BUENO });
  const p = b.fila(), d = b.datos(), k = d.flujo.findIndex((x) => x.t === 'dia' && x.dia === 2);
  await b.ct('PUT', `propuestas/${p.id}`, { body: { cambios: [{ ruta: `flujo.${k}.relato`, valor: 'Salida de madrugada hacia Vinicunca. Caminata de tres horas en total, despacio.' }] } });
  const pub = await b.ct('POST', `propuestas/${p.id}/publicar`, { body: {} });
  assert.equal(pub.status, 200, JSON.stringify(pub.j));
  const f = b.fila();
  assert.ok(f.cambio_pct > 0 && f.cambio_pct < 20, `cambio ${f.cambio_pct}`);
  assert.equal(JSON.parse(f.cambio_json)[0].campo, 'dia.2');
  const m = await b.ct('GET', 'propuestas/metricas');
  assert.equal(m.j.propuestas.length, 1);
  assert.equal(m.j.propuestas[0].cambio_pct, f.cambio_pct);
  assert.equal(m.j.propuestas[0].preguntas_despues, 1);
  assert.equal(m.j.propuestas[0].mensajes_despues, 2);
});

await test('plan B: el equipo pega el JSON de Opus (mismas validaciones); el cotizador no puede', async () => {
  const b = pedidoIA();
  const r = await b.ct('PUT', `pedidos/${b.pedido}/propuesta-ia`, { body: BUENO });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal(b.s.prepare(`SELECT textos FROM ct_propuestas WHERE pedido_id = ?`).get(b.pedido).textos, 'ia');
  assert.equal((await b.ct('PUT', `pedidos/${b.pedido}/propuesta-ia`, { body: { dias: [{ dia: 2, relato: 'Son 30 soles' }] } })).status, 400);
  assert.equal((await b.ct('PUT', `pedidos/${b.pedido}/propuesta-ia`, { token: 'tok-cotizador', body: BUENO })).status, 403);
});

await test('cambioDeTexto: igual = 0, todo distinto = 100', () => {
  const a = { flujo: [{ t: 'dia', dia: 1, titulo: 'Hola mundo', relato: 'uno dos tres' }] };
  assert.equal(cambioDeTexto(a, a).pct, 0);
  assert.equal(cambioDeTexto(a, { flujo: [{ t: 'dia', dia: 1, titulo: 'Chau gente', relato: 'cuatro cinco seis' }] }).pct, 100);
});

console.log(`propuesta-ia: ${n} pruebas OK`);
