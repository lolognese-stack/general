// Banco local para ver la sección Equipo en el navegador sin wrangler: sirve el panel y atiende /api/chat,
// /api/yo y /api/app con las Functions de verdad sobre una D1 en memoria. El resto de /api responde vacío.
// Uso: node crm/banco/servidor.mjs [puerto] [carpeta-del-panel]     (tokens de prueba: ver TOKENS)
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { baseCompleta, TOKENS } from './base.mjs';
import { onRequest as chat } from '../../functions/api/chat/[[ruta]].js';
import { onRequest as app } from '../../functions/api/app/[[ruta]].js';
import { onRequest as ct } from '../../functions/api/ct/[[ruta]].js';
import { onRequest as op } from '../../functions/api/op/[[ruta]].js';
import { onRequestGet as yo } from '../../functions/api/yo.js';
import { onRequestGet as leadsGet } from '../../functions/api/leads.js';
import { onRequestGet as ventasGet } from '../../functions/api/ventas.js';
import { onRequest as formularios } from '../../functions/api/formularios/[[ruta]].js';
import { onRequestPost as formularioPasajeros } from '../../functions/api/formulario-pasajeros.js';
import { onRequestGet as formularioPublico } from '../../functions/f/[token].js';
import { revisar } from '../../functions/_lib/app-avisos.js';
import { cargarReales } from './datos-reales.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const puerto = Number(process.argv[2]) || 8799;
const raiz = path.resolve(process.argv[3] || path.join(aqui, '..', '..'));
export { TOKENS };

// La base entera del CRM (schema + migraciones + tarifario de ejemplo), con un lead, un pedido con cotización y un viaje.
const { DB, env } = baseCompleta();
env.CHAT_ACTIVO = process.env.CHAT_ACTIVO ?? '1';
// Clave de prueba para los datos cifrados de pasajeros (formulario de pasajeros, 17/12/2026).
env.PASAPORTES_KEY = Buffer.alloc(32, 7).toString('base64');
const interno = async (fn, zona, ruta, body, nombre = 'Lorenzo') => (await fn({ request: new Request(`http://x/api/${zona}/${ruta}`, { method: 'POST', headers: { 'x-crm-token': TOKENS.admin, 'x-crm-usuario': encodeURIComponent(nombre), 'content-type': 'application/json' }, body: JSON.stringify(body) }), env, params: { ruta: ruta.split('/') } })).json();
const lead = Number(DB.sqlite.prepare(`INSERT INTO leads (nombre, creado_en, actualizado_en) VALUES ('Marta Roldán', '2026-12-01', '2026-12-01')`).run().lastInsertRowid);
for (const [nombre, conFalta] of [['Familia Roldán', false], ['Pareja Ibáñez', true]]) {
  const p = await interno(ct, 'ct', 'pedidos', { nombre, pasajeros: nombre === 'Familia Roldán' ? 4 : 2, destinos: [{ ciudad: 'Cusco', noches: 3 }], fecha_inicio: '2027-03-14', dias: 4, categoria_hotel: 'sin_hotel', lead_id: nombre === 'Familia Roldán' ? lead : null });
  await interno(ct, 'ct', `cotizaciones/${p.cotizacion_id}/lineas`, { dia: 1, tipo: 'manual', descripcion: 'City tour privado', neto: '800' });
  if (conFalta) await interno(ct, 'ct', `cotizaciones/${p.cotizacion_id}/lineas`, { dia: 2, tipo: 'traslado', que: 'Traslado a Ollantaytambo' });
}
DB.sqlite.prepare(`INSERT INTO ventas (id, lead_id, ct_cotizacion_id, origen, producto_slug, producto_nombre, fecha_inicio, total_centavos, sena_centavos, nombre, email, creado_en, actualizado_en)
  VALUES ('v-roldan', ?, 1, 'manual', 'cusco', 'Cusco 4 días', '2027-03-14', 548000, 274000, 'Marta Roldán', 'm@x.test', '2026-12-01', '2026-12-01')`).run(lead);

// REALES=<carpeta con los .json de ct_*>: tarifario, hoteles, web y reglas de producción (ver datos-reales.mjs).
if (process.env.REALES) cargarReales(DB, process.env.REALES);

// Una primera vuelta del reloj: deja los cursores de los avisos del sistema al día (el historial no se publica).
await revisar(env, { fetchImpl: async () => ({ ok: true, status: 201 }) });

const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${puerto}`);
  try {
    // Solo en este banco de pruebas: correr SQL contra la base en memoria, para armar datos desde las pruebas de navegador.
    if (url.pathname === '/__banco/sql' && req.method === 'POST') {
      const sql = await new Promise((ok) => { const t = []; req.on('data', (x) => t.push(x)); req.on('end', () => ok(Buffer.concat(t).toString('utf8'))); });
      DB.sqlite.exec(sql);
      res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"ok":true}');
    }
    if (url.pathname.startsWith('/api/')) {
      const cuerpo = await new Promise((ok) => { const t = []; req.on('data', (c) => t.push(c)); req.on('end', () => ok(Buffer.concat(t))); });
      const request = new Request(url, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : cuerpo });
      const [, , zona, ...resto] = url.pathname.split('/');
      let r;
      if (zona === 'chat') r = await chat({ request, env, params: { ruta: resto } });
      else if (zona === 'app') r = await app({ request, env, params: { ruta: resto } });
      else if (zona === 'yo') r = await yo({ request, env });
      else if (zona === 'ct') r = await ct({ request, env, params: { ruta: resto } });
      else if (zona === 'op') r = await op({ request, env, params: { ruta: resto } });
      else if (zona === 'leads' && !resto.filter(Boolean).length && req.method === 'GET') r = await leadsGet({ request, env });
      else if (zona === 'ventas' && !resto.filter(Boolean).length && req.method === 'GET') r = await ventasGet({ request, env });
      else if (zona === 'formularios') r = await formularios({ request, env, params: { ruta: resto.filter(Boolean) } });
      else if (zona === 'formulario-pasajeros') r = await formularioPasajeros({ request, env, waitUntil: () => {} });
      else r = Response.json(zona === 'setter' || zona === 'waweb' ? { activo: false, motivo: 'sin_secreto' } : []);
      res.writeHead(r.status, { 'content-type': r.headers.get('content-type') || 'application/json' });
      return res.end(Buffer.from(await r.arrayBuffer()));
    }
    if (url.pathname.startsWith('/f/')) {
      const r = await formularioPublico({ env, params: { token: url.pathname.split('/')[2] } });
      res.writeHead(r.status, { 'content-type': r.headers.get('content-type') });
      return res.end(Buffer.from(await r.arrayBuffer()));
    }
    let archivo = decodeURIComponent(url.pathname);
    if (archivo === '/' || archivo === '/panel-4c1f6a') archivo = '/panel-4c1f6a.html';
    const ruta = path.join(raiz, archivo);
    if (!ruta.startsWith(raiz)) { res.writeHead(403); return res.end(); }
    const datos = await readFile(ruta);
    res.writeHead(200, { 'content-type': TIPOS[path.extname(ruta)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(datos);
  } catch (e) {
    res.writeHead(e.code === 'ENOENT' ? 404 : 500, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(e.code === 'ENOENT' ? 'no existe' : String(e.stack || e));
  }
}).listen(puerto, '127.0.0.1', () => console.log(`banco en http://127.0.0.1:${puerto}/panel-4c1f6a  (raíz: ${raiz})`));
