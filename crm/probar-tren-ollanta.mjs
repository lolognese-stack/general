// Tren Ollantaytambo <-> Aguas Calientes por clase (seed-tren-ollantaytambo-aguas-calientes.sql): 12 servicios, alta/baja, sin margen.
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { baseCompleta } from './banco/base.mjs';
import { cargarCatalogo, configActual } from '../functions/_lib/ct-cotizaciones.js';
import { precioLinea } from '../functions/_lib/cotizar.js';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const { DB, env } = baseCompleta();
const seed = path.join(aqui, 'seed-tren-ollantaytambo-aguas-calientes.sql');
DB.cargar(seed);
DB.cargar(seed);   // se puede volver a correr sin duplicar
const cat = await cargarCatalogo(env), config = await configActual(env);
const trenes = cat.servicios.filter((s) => /^tren\b/i.test(s.nombre) && /·/.test(s.nombre));
assert.equal(trenes.length, 12, '6 clases × ida y vuelta');
for (const s of trenes) assert.equal(s.tarifas.length, 2, s.nombre + ': baja y alta, sin duplicar');
const norm = (x) => x.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const busca = (q) => trenes.filter((s) => norm(q).split(' ').every((w) => norm(`${s.nombre} ${s.ciudad} tren`).includes(w)));
assert.equal(busca('tren').length, 12);
assert.equal(busca('ollantaytambo').length, 12);
assert.equal(busca('aguas calientes').length, 12);
assert.equal(busca('vistadome').length, 4);
const ida = trenes.find((s) => /Expedition · Ollantaytambo → Aguas Calientes/.test(s.nombre));
const vuelta = trenes.find((s) => /Expedition · Aguas Calientes → Ollantaytambo/.test(s.nombre));
assert.ok(ida && vuelta);
const linea = (s, fecha) => precioLinea({ tipo: 'tren', servicio_id: s.id, fecha, pasajeros: 2, cantidad: 1 }, { catalogo: cat, config, pax: 2 });
const julio = linea(ida, '2027-07-10'), marzo = linea(vuelta, '2027-03-10'), pasado = linea(ida, '2026-03-10');
assert.equal(julio.problema, null);
assert.equal(julio.temporada_usada, 'alta');
assert.equal(julio.neto_unit_cent, 7800);
assert.equal(marzo.temporada_usada, 'baja');
assert.equal(marzo.neto_unit_cent, 6000);
assert.equal(pasado.problema, null, 'fecha pasada (2026) también tiene tarifa');
assert.equal(julio.venta_cent, julio.neto_cent, 'precio público = precio al cliente, sin margen');
console.log('ok: tren Ollantaytambo–Aguas Calientes', julio.venta_cent / 100, marzo.venta_cent / 100);
