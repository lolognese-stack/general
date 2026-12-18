// Pedido armado a partir de cualquier paquete de la web (aunque no esté en el tarifario):
// el formulario de Cotizaciones manda paquete_web_id al crear y al editar.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { abrirD1 } from './banco/d1.mjs';
import { crearPedido, editarPedido, rearmar } from '../functions/_lib/ct-cotizaciones.js';
import { parseFicha, aProducto, aplicarTanda } from '../functions/_lib/ct-web.js';
import { destinosDePaquete } from '../functions/_lib/ct-armado.js';

const aqui = path.dirname(fileURLToPath(import.meta.url));
let n = 0;
const test = async (nombre, fn) => { try { await fn(); n++; } catch (e) { console.error(`FALLA: ${nombre}\n`, e); process.exit(1); } };

const db = abrirD1();
db.sqlite.exec('CREATE TABLE IF NOT EXISTS leads (id INTEGER PRIMARY KEY, nombre TEXT)');
for (const f of fs.readdirSync(aqui).filter((x) => /^migracion-0(5[89]|6[0-8]|72)-/.test(x)).sort()) db.cargar(path.join(aqui, f));
db.sqlite.exec(`ALTER TABLE ct_tarifas ADD COLUMN tipo_pax TEXT NOT NULL DEFAULT 'general'; ALTER TABLE ct_pedidos ADD COLUMN tipo_pax TEXT;`);
const env = { DB: db };
const q = db.sqlite;
const res = async (r) => ({ status: r.status, ...(await r.json()) });
q.exec(`INSERT INTO ct_config (clave, valor) VALUES ('margen_pct','25'),('tc_pen_por_usd','3.75'),('recargo_tarjeta_pct','6'),('igv_pct','18')`);

// "Cusco Tradicional" tal como figura en data/catalogo.json de la web (no está en el tarifario).
const html = fs.readFileSync(path.join(aqui, 'fixtures/web-paquete-cusco-tradicional.html'), 'utf8');
const prod = aProducto({ id: '4d3n-cusco-tradicional', tipo: 'paquete', nombre: 'Cusco Tradicional', zona: 'Cusco', duracion: { dias: 4, noches: 3 },
  tarifas: [{ usd: 605 }], url: '/paquetes/4d3n-cusco-tradicional/' }, parseFicha(html));
assert.equal((await res(await aplicarTanda(env, [prod]))).ok, true);
const destinos = destinosDePaquete({ ...prod, dias_detalle: prod.dias_detalle });

const pedido = (extra = {}) => ({ nombre: 'Prueba', pais: 'Chile', adultos: 2, fecha_inicio: '2027-05-10', dias: prod.dias, destinos, categoria_hotel: 'confort', ...extra });

let id;
await test('nuevo pedido con un paquete de la web que no está en el tarifario: sale con sus días y su precio', async () => {
  const r = await res(await crearPedido(env, pedido({ paquete_web_id: prod.id }), 'test'));
  assert.equal(r.ok, true, JSON.stringify(r));
  id = r.id;
  const c = q.prepare('SELECT precio_modo, paquete_web_cent FROM ct_cotizaciones WHERE id = ?').get(r.cotizacion_id);
  assert.deepEqual([c.precio_modo, c.paquete_web_cent], ['paquete_web', 60500 * 2]);
  assert.equal(q.prepare('SELECT paquete_web_id FROM ct_pedidos WHERE id = ?').get(id).paquete_web_id, prod.id);
});

await test('editar sin mandar el paquete (Inbox) lo conserva; mandarlo vacío lo saca; elegirlo al editar lo pone', async () => {
  await editarPedido(env, id, pedido(), 'test');
  assert.equal(q.prepare('SELECT paquete_web_id FROM ct_pedidos WHERE id = ?').get(id).paquete_web_id, prod.id);
  await editarPedido(env, id, pedido({ paquete_web_id: null }), 'test');
  assert.equal(q.prepare('SELECT paquete_web_id FROM ct_pedidos WHERE id = ?').get(id).paquete_web_id, null);
  await editarPedido(env, id, pedido({ paquete_web_id: prod.id }), 'test');
  assert.equal(q.prepare('SELECT paquete_web_id FROM ct_pedidos WHERE id = ?').get(id).paquete_web_id, prod.id);
  const r = await res(await rearmar(env, id, 'test'));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(q.prepare('SELECT precio_modo FROM ct_cotizaciones WHERE id = ?').get(r.cotizacion_id).precio_modo, 'paquete_web');
});

console.log(`${n} tests ok`);
