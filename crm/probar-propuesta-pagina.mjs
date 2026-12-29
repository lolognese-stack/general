// Pruebas de la plantilla de propuesta (propuesta-pagina.js). Uso: node crm/probar-propuesta-pagina.mjs
// La referencia es la propuesta de Ulises ya publicada: datos y esqueleto sacados con crm/fixtures/extraer-ulises.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderPagina, configEfectivo, fechaCancelacion, bandera } from '../functions/_lib/propuesta-pagina.js';
import { esqueleto } from './fixtures/esqueleto.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const leer = (f) => JSON.parse(fs.readFileSync(path.join(aqui, 'fixtures', f), 'utf8'));
const ulises = leer('ulises-datos.json');
const esqUlises = leer('ulises-esqueleto.json');

let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e); process.exit(1); } };
const clonar = (o) => JSON.parse(JSON.stringify(o));
// formularioMP:false = sin el formulario de pasajeros de Machu Picchu, para comparar con la página estática ya publicada
// (el formulario nuevo se prueba en crm/probar-pasajeros-mp.mjs).
const pagina = (d = ulises, o = {}) => renderPagina(d, { slug: 'ulises-b69ed5', hoy: '2026-11-13', formularioMP: false, ...o });

await test('con los datos de Ulises da el mismo esqueleto que la página publicada', () => {
  // El link "Verificar en SUNAT" (confianza y pie, 16/12/2026) es posterior a la página publicada: se saca antes de comparar.
  const sinRuc = pagina()
    .replace(/ · <a href="[^"]*\/contacto\/#empresa"[^>]*>Verificar en SUNAT<\/a>/g, '')
    .replace(/<br>[^<]*· RUC \d+(?=<\/div><\/footer>)/, '');
  assert.equal((pagina().match(/Verificar en SUNAT/g) || []).length, 2, 'link a SUNAT en confianza y en el pie');
  // 21/12/2026: la línea del viaje pasó de horizontal (barra de arriba) a vertical (al costado de los días), y se sumaron
  // "Con nosotros o por tu cuenta" y la foto de los pasaportes: se sacan de los dos lados antes de comparar.
  const sinNuevo = sinRuc
    .replace(/<div class="flow__linea"[^>]*><i><\/i><\/div>/, '')
    .replace(/<section class="sec" id="con-nosotros">[\s\S]*?<\/section>/, '')
    .replace(/<div class="pasap rv">[\s\S]*?data-cta="pasaportes">[^<]*<\/a>\s*<\/div>/, '');
  // 21/12/2026 (lote de propuestas): el recorrido pasó de mapa a lista abierta, la etiqueta de cada día va escrita sobre su foto,
  // las listas de "No incluye" / "Para tener en cuenta" son checklists con ícono y #confianza suma "Agencia registrada".
  // Se sacan de los dos lados (en la publicada, el bloque del mapa entero) antes de comparar.
  const sinLote = sinNuevo
    .replace(/<div class="mapa mapa--lista">[\s\S]*?<\/ol><\/div>/, '')
    .replace(/<div class="dfot">[\s\S]*?<\/div>/g, '<span class="day__no"></span>')
    .replace(/<div class="docs rv">[\s\S]*?<\/ul><\/div>/, '')
    .replace(/<ul class="ck ck--\w+">[\s\S]*?<\/ul>/g, '<ck>');
  // 29/12/2026: "incluye" pasó de lista abierta a renglones desplegables: la sección sale de los dos lados (tiene su prueba abajo).
  const sinIncluye = sinLote.replace(/<section class="[^"]*" id="incluye">[\s\S]*?<\/section>/, '');
  assert.notEqual(sinIncluye, sinLote);
  const nuevo = esqueleto(sinIncluye).filter((x) => x !== 'ck');
  // 29/12/2026: salió la barra de arriba entera (Lorenzo): sus nodos se sacan de la publicada.
  const esqPublicada = esqUlises.slice();
  const barraVie = esqPublicada.findIndex((x) => /^div#pbar\b/.test(x));
  let finBarra = barraVie + 1;
  while (!/^header\b/.test(esqPublicada[finBarra])) finBarra++;
  esqPublicada.splice(barraVie, finBarra - barraVie);
  const mapaVie = esqPublicada.findIndex((x) => /^div\.mapa\b/.test(x));
  let finMapa = mapaVie + 1;
  while (finMapa < esqPublicada.length && !/^section\b/.test(esqPublicada[finMapa])) finMapa++;
  esqPublicada.splice(mapaVie, finMapa - mapaVie);
  const incVie = esqPublicada.findIndex((x) => /^section#incluye\b/.test(x));
  assert.ok(incVie > 0);
  let finInc = incVie + 1;
  while (finInc < esqPublicada.length && !/^section\b/.test(esqPublicada[finInc])) finInc++;
  esqPublicada.splice(incVie, finInc - incVie);
  // "Cómo reservar" quedó en 5 pasos: "Nos envías los datos de cada pasajero" salió (los pasaportes ya no son un paso previo).
  const cancela = esqPublicada.indexOf('p.rv.venta-cancela');
  assert.deepEqual(esqPublicada.slice(cancela - 5, cancela), ['li', 'span.venta-pasos__n', 'div', 'h3', 'p']);
  esqPublicada.splice(cancela - 5, 5);
  let i = 0;
  while (i < nuevo.length && i < esqPublicada.length && nuevo[i] === esqPublicada[i]) i++;
  assert.equal(nuevo.length, esqPublicada.length, `largo ${nuevo.length} vs ${esqPublicada.length}; primera diferencia en ${i}: nuevo=${nuevo.slice(i - 2, i + 3)} publicada=${esqPublicada.slice(i - 2, i + 3)}`);
  assert.deepEqual(nuevo, esqPublicada);
});

await test('con menores: la propuesta muestra el total del grupo y el reparto, no un precio por pasajero', () => {
  const d = clonar(ulises);
  d.viaje.pasajeros = 3; d.viaje.adultos = 2; d.viaje.menores = [7];
  d.precio.totalGrupo = 4000; d.precio.ventaAdultos = 3000; d.precio.ventaMenores = 1000;
  const h = pagina(d);
  assert.ok(h.includes('Inversión total del grupo'));
  assert.ok(h.includes('2 adultos y 1 menor (7 años)'));
  assert.ok(h.includes('adultos USD 3,000 · menores USD 1,000'));
  assert.ok(h.includes('USD 4,000 total'));
  assert.ok(!h.includes('Inversión total por pasajero'));
  assert.ok(pagina().includes('Inversión total por pasajero'));   // sin menores, igual que siempre
});

await test('sin barra de arriba; el botón de abajo dice "Ver tarifa", lleva al precio y se puede seguir reservando', () => {
  for (const h of [pagina(), pagina(ulises, { ia: { pendiente: true } }), pagina(ulises, { hoy: '2026-12-01' })]) {
    assert.ok(!h.includes('pbar'), 'sin barra de arriba');
    const abajo = h.slice(h.indexOf('<aside class="bottom"'), h.indexOf('</aside>', h.indexOf('<aside class="bottom"')));
    assert.ok(abajo.includes('<a class="btn" href="#inversion" data-cta="barra-tarifa">Ver tarifa</a>'));
    assert.ok(!/Reservar|Por aprobar/.test(abajo));
    assert.ok(h.includes('id="inversion"'));
  }
  assert.ok(pagina().includes('data-cta="reservar">Quiero reservar</a>'));
  const js = fs.readFileSync(new URL('../p-assets/ll.js', import.meta.url), 'utf8');
  assert.ok(!/pbar|Viaje completo/.test(js));
});

await test('las secciones están en el orden de la propuesta de Ulises', () => {
  const ids = [...pagina().matchAll(/<section[^>]*\bid="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids, ['recorrido', 'itinerario', 'incluye', 'autoridad', 'inversion', 'con-nosotros', 'reserva', 'confianza', 'preguntas']);
});

await test('reservar: sin formulario, pide la foto de los pasaportes por WhatsApp y prioriza Machu Picchu', () => {
  const h = renderPagina(ulises, { slug: 'ulises-b69ed5', hoy: '2026-11-13' });   // config por defecto: formulario apagado
  assert.ok(!h.includes('id="pasajeros"'), 'sin formulario de pasajeros');
  assert.ok(h.includes('Mándanos la foto de los pasaportes'));
  assert.ok(h.includes(encodeURIComponent('Hola, ya quiero reservar, te paso la foto de los pasaportes')));
  assert.ok(h.includes('Machu Picchu va primero.'));
  assert.ok(!h.includes('Nos envías los datos de cada pasajero'), 'los pasaportes no son un paso previo');
  assert.ok(!h.includes('href="#pasajeros"'), 'Reservar no lleva al formulario');
  assert.ok(!/[¿]/.test(h.slice(h.indexOf('id="con-nosotros"'), h.indexOf('id="confianza"'))), 'sin signo de apertura en lo nuevo');
});

await test('el texto de los días, el precio y la portada de Ulises se mantienen', () => {
  const h = pagina();
  assert.ok(h.includes('<h1>Ulises, Perú los está esperando.</h1>'));   // 2 viajeros: plural (cambio del 3/12)
  assert.ok(h.includes('<b>USD 1,728.50</b>'));
  assert.ok(h.includes('USD 1,728.50 p/p'));
  assert.ok(h.includes('Del aeropuerto al Circuito del Agua'));
  assert.ok(h.includes('<span class="venta-bandera" aria-hidden="true">🇲🇽</span>México'));
  assert.equal((h.match(/class="day day--/g) || []).length, 16);
  assert.equal((h.match(/class="hotel rv"/g) || []).length, 8);
  assert.ok(h.includes('Puedes cancelar hasta el <b class="venta-riesgo__fecha">16/10/2027</b>, 20 días antes del viaje.'));
});

await test('vigente: la página no marca vencida; vencida: sí, y "Quiero reservar" va a WhatsApp', () => {
  assert.ok(!/<html lang="es" class="[^"]*venta-vencida/.test(pagina()));
  const v = pagina(ulises, { hoy: '2026-12-01' });
  assert.ok(/<html lang="es" class="venta-vencida"/.test(v));
  assert.ok(v.includes('data-cta="reservar"'));
});

await test('seña, saldo y términos salen del config de la plantilla', () => {
  const h = pagina();
  assert.ok(h.includes('Abonas la seña del 50%'));
  assert.ok(h.includes('USD 1,728.50 en total para 2 viajeros'), 'seña = 50% de 3.457');
  assert.ok(h.includes('El saldo se paga al llegar a Cusco.'));
  assert.ok(h.includes('href="/terminos/"'));
});

await test('testimonios: solo los que comparten tag con el viaje', () => {
  const h = pagina();
  assert.ok(h.includes('Una experiencia que rompe esquemas'));        // tag cusco
  assert.ok(!h.includes('Caminata y aventura para llegar a Choquequirao'));   // trekking: Ulises no lo tiene
  const d = clonar(ulises); d.tags = ['trekking'];
  assert.ok(pagina(d).includes('Caminata y aventura para llegar a Choquequirao'));
});

await test('cancelación: 20 días antes, 30 con trekking, o fija a mano', () => {
  assert.deepEqual(fechaCancelacion({ viaje: { inicio: '2027-11-05' }, tags: [] }), { fecha: '2027-10-16', dias: 20 });
  assert.deepEqual(fechaCancelacion({ viaje: { inicio: '2027-11-05' }, tags: ['trekking'] }), { fecha: '2027-10-06', dias: 30 });
  assert.equal(fechaCancelacion({ viaje: { inicio: '2027-11-05' }, cancelacionHasta: '2027-10-01' }), '2027-10-01');
});

await test('vista previa: sin script de seguimiento, con la banda roja y sin vencida', () => {
  const h = pagina(ulises, { vista: true, banda: 'PRECIOS DE PRUEBA · solo vista interna', hoy: '2030-01-01' });
  assert.ok(!h.includes('/_venta/venta.js'));
  assert.ok(h.includes('PRECIOS DE PRUEBA · solo vista interna'));
  assert.ok(h.includes('class="venta-preview"'));
  assert.ok(!h.includes('venta-vencida'));
  assert.ok(pagina().includes('/_venta/venta.js'));
});

await test('la página declara sus datos para validar la reserva (script#venta-datos)', () => {
  const m = pagina().match(/<script id="venta-datos" type="application\/json">([\s\S]*?)<\/script>/);
  const dv = JSON.parse(m[1]);
  assert.equal(dv.slug, 'ulises-b69ed5');
  assert.equal(dv.precio.totalPP, 1728.5);
  assert.equal(dv.pasajeros, 2);
  assert.equal(dv.validUntil, '2026-11-27');
});

await test('escapa lo que viene del cliente o de la IA', () => {
  const d = clonar(ulises);
  d.cliente = 'Ana <script>alert(1)</script>';
  d.flujo.find((x) => x.t === 'dia').relato = '"><img src=x onerror=alert(1)>';
  const h = pagina(d);
  assert.ok(!h.includes('<script>alert(1)'));
  assert.ok(!h.includes('<img src=x'));
});

await test('no sale nada interno: ni netos, ni márgenes, ni ilustraciones', () => {
  const h = pagina();
  assert.ok(!/bneto|margen|ilustrativ|PRECIOS? DE PRUEBA/i.test(h.replace(/<script id="venta-datos"[\s\S]*?<\/script>/, '')));
});

await test('configEfectivo: se pisa parte del config sin perder el resto', () => {
  const c = configEfectivo({ pago: { saldoCuando: 'una semana antes' }, calcomUrl: 'https://cal.com/x' });
  assert.equal(c.pago.saldoCuando, 'una semana antes');
  assert.equal(c.pago['señaPorcentaje'], 50);
  assert.equal(c.calcomUrl, 'https://cal.com/x');
  assert.ok(pagina(ulises, { cfg: c }).includes('Agendar llamada de 10 min'));
});

await test('bandera del país de origen', () => {
  assert.equal(bandera('México'), '🇲🇽');
  assert.equal(bandera('Atlantis'), '');
});

await test('las listas de cada día y de incluye van en renglones que se abren al tocar, sin perder ningún ítem', () => {
  const d = clonar(ulises);
  const dia = d.flujo.find((x) => x.t === 'dia');
  dia.no_incluye = ['Almuerzo']; dia.llevar = ['Poncho']; dia.aclaraciones = [{ tipo: 'altura', texto: 'Vas a 3800 m.' }]; dia.confirmar = ['Tren'];
  dia.pagos = [{ concepto: 'Boleto parcial', monto: 'S/ 70.00', pen: 70, en_total: true }, { concepto: 'Boleto integral', monto: 'S/ 130.00', pen: 130, en_total: false }];
  const h = pagina(d);
  const renglon = (t) => (h.match(new RegExp(`<details class="pl"><summary><span>${t}</span>[\\s\\S]*?</details>`)) || [''])[0];
  const no = renglon('No incluye y se paga allá');
  for (const x of ['Almuerzo', 'Boleto parcial: S/ 70.00', 'Boleto integral: S/ 130.00']) assert.ok(no.includes(x), x);
  assert.ok(no.includes('<small>S/ 70 allá</small>'), 'cerrado se ve cuánto se paga allá; el integral es alternativa y no se suma');
  assert.ok(renglon('Para tener en cuenta').includes('Altura: Vas a 3800 m.'));
  assert.ok(renglon('Qué llevar').includes('Poncho'));
  assert.ok(!/<details class="pl"(?:(?!<\/details>)[\s\S])*Tren: tarifa a confirmar/.test(h), 'la tarifa a confirmar queda a la vista');
  assert.ok(!h.includes('<details class="pl" open'), 'arrancan cerrados');
  const inc = h.match(/<section[^>]*id="incluye">[\s\S]*?<\/section>/)[0];
  for (const it of ulises.incluye.items) assert.ok(inc.includes(it.title.split(/[&"'<>]/)[0].trim()), it.title);
  assert.match(inc, /No incluye<\/span>/);
});

console.log(`${n} tests ok`);
