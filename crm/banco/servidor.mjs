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
import { onRequestGet as miPago } from '../../functions/api/mi-pago.js';
import { onRequestGet as leadsGet } from '../../functions/api/leads.js';
import { onRequestGet as ventasGet, onRequestPost as ventasPost } from '../../functions/api/ventas.js';
import * as ventaUna from '../../functions/api/ventas/[id].js';
import { onRequestPost as ventaPagos } from '../../functions/api/ventas/[id]/pagos.js';
import { onRequest as formularios } from '../../functions/api/formularios/[[ruta]].js';
import { onRequestPost as formularioPasajeros } from '../../functions/api/formulario-pasajeros.js';
import { onRequestGet as formularioPublico } from '../../functions/f/[token].js';
import { revisar } from '../../functions/_lib/app-avisos.js';
import { cargarReales } from './datos-reales.mjs';
import * as wawebAtendido from '../../functions/api/waweb/atendido.js';
import * as wawebAudio from '../../functions/api/waweb/audio.js';
import * as wawebVoces from '../../functions/api/waweb/voces.js';
import * as wawebCambios from '../../functions/api/waweb/cambios.js';
import * as wawebChat from '../../functions/api/waweb/chat.js';
import * as wawebContactar from '../../functions/api/waweb/contactar.js';
import * as wawebDerivar from '../../functions/api/waweb/derivar.js';
import * as wawebEnviar from '../../functions/api/waweb/enviar.js';
import * as wawebEstado from '../../functions/api/waweb/estado.js';
import * as wawebFoto from '../../functions/api/waweb/foto.js';
import * as wawebFup from '../../functions/api/waweb/fup.js';
import * as wawebLead from '../../functions/api/waweb/lead.js';
import * as wawebLeer from '../../functions/api/waweb/leer.js';
import * as wawebMedia from '../../functions/api/waweb/media.js';
import * as wawebMensajes from '../../functions/api/waweb/mensajes.js';
import * as wawebRadar from '../../functions/api/waweb/radar.js';
import * as wawebResumen from '../../functions/api/waweb/resumen.js';
import * as wawebPendientes from '../../functions/api/waweb/pendientes.js';
import * as wawebTareas from '../../functions/api/waweb/tareas.js';
import * as wawebGuia from '../../functions/api/waweb/guia.js';
import { onRequestGet as settingInstagram } from '../../functions/api/setting/instagram.js';
import * as seguimientos from '../../functions/api/seguimientos.js';
const WAWEB = { audio: wawebAudio, voces: wawebVoces, atendido: wawebAtendido, cambios: wawebCambios, chat: wawebChat, contactar: wawebContactar, derivar: wawebDerivar, enviar: wawebEnviar, estado: wawebEstado,
  foto: wawebFoto, fup: wawebFup, lead: wawebLead, leer: wawebLeer, media: wawebMedia, mensajes: wawebMensajes, radar: wawebRadar, resumen: wawebResumen, pendientes: wawebPendientes, guia: wawebGuia, tareas: wawebTareas };

const aqui = path.dirname(fileURLToPath(import.meta.url));
const puerto = Number(process.argv[2]) || 8799;
const raiz = path.resolve(process.argv[3] || path.join(aqui, '..', '..'));
export { TOKENS };

// La base entera del CRM (schema + migraciones + tarifario de ejemplo), con un lead, un pedido con cotización y un viaje.
const { DB, env } = baseCompleta();
env.CHAT_ACTIVO = process.env.CHAT_ACTIVO ?? '1';
// Claude: solo si se le pasa una key (o un lanzador que intercepta fetch a api.anthropic.com).
if (process.env.ANTHROPIC_API_KEY) env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
// ElevenLabs (audio de la propuesta): lo mismo.
if (process.env.ELEVENLABS_API_KEY) env.ELEVENLABS_API_KEY = process.env.ELEVENLABS_API_KEY;
// SerpApi (buscador de vuelos): igual que Claude, con una key o con un fetch interceptado.
if (process.env.SERPAPI_KEY) env.SERPAPI_KEY = process.env.SERPAPI_KEY;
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

// WhatsApp por QR con un puente falso (/__puente/*, en este mismo servidor): conectado, guarda lo que se manda
// (GET /__banco/puente-enviados) y devuelve el mensaje como lo haría el de verdad. PUENTE=0 lo apaga.
const enviadosPuente = [];
if (process.env.PUENTE !== '0') { env.PUENTE_SECRET = 'secreto-de-prueba-del-banco-123'; env.PUENTE_URL = `http://127.0.0.1:${puerto}/__puente`; }
const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
async function puenteFalso(url, req, res) {
  const cuerpo = req.method === 'POST' ? await new Promise((ok) => { const t = []; req.on('data', (x) => t.push(x)); req.on('end', () => ok(JSON.parse(Buffer.concat(t).toString('utf8') || '{}'))); }) : {};
  const r = url.pathname.replace('/__puente', '');
  const j = (o, st = 200) => { res.writeHead(st, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (r === '/estado') return j({ conectado: true, numero: '51984000000' });
  if (r === '/wa/enviar') {
    const a = cuerpo.archivo || null;
    enviadosPuente.push({ jid: cuerpo.jid, texto: cuerpo.texto, cita_id: cuerpo.cita_id || null, archivo: a ? { nombre: a.nombre, mime: a.mime, nota_voz: !!a.nota_voz, bytes: Buffer.from(a.base64 || '', 'base64').length } : null });
    const tipo = !a ? 'texto' : a.nota_voz || /^audio\//.test(a.mime) ? 'audio' : /^image\//.test(a.mime) ? 'imagen' : 'documento';
    return j({ ok: true, mensaje: { jid: cuerpo.jid, id: 'BANCO' + Date.now() + enviadosPuente.length, de_mi: 1, ts: Math.floor(Date.now() / 1000), tipo, texto: cuerpo.texto || null,
      media_mime: a ? (a.nota_voz ? 'audio/ogg; codecs=opus' : a.mime) : null, media_nombre: a && !a.nota_voz ? a.nombre : null, cita_id: cuerpo.cita_id || null, estado: 2 } });
  }
  if (r === '/wa/leer' || r === '/wa/reconectar' || r === '/salir') return j({ ok: true });
  if (r === '/wa/existe') { const n = url.searchParams.get('numero'); return j({ existe: true, jid: n + '@s.whatsapp.net', numero: n }); }
  if (r === '/wa/foto') { res.writeHead(204); return res.end(); }
  if (r === '/wa/media') { res.writeHead(200, { 'content-type': 'image/png' }); return res.end(PNG_1PX); }
  return j({ error: 'no existe' }, 404);
}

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
    if (url.pathname === '/__banco/puente-enviados') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(enviadosPuente)); }
    if (url.pathname.startsWith('/__puente/')) return await puenteFalso(url, req, res);
    if (url.pathname.startsWith('/api/')) {
      const cuerpo = await new Promise((ok) => { const t = []; req.on('data', (c) => t.push(c)); req.on('end', () => ok(Buffer.concat(t))); });
      const request = new Request(url, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : cuerpo });
      const [, , zona, ...resto] = url.pathname.split('/');
      let r;
      if (zona === 'chat') r = await chat({ request, env, params: { ruta: resto } });
      else if (zona === 'app') r = await app({ request, env, params: { ruta: resto } });
      else if (zona === 'yo') r = await yo({ request, env });
      else if (zona === 'mi-pago') r = await miPago({ request, env });
      else if (zona === 'ct') r = await ct({ request, env, params: { ruta: resto } });
      else if (zona === 'op') r = await op({ request, env, params: { ruta: resto } });
      else if (zona === 'leads' && !resto.filter(Boolean).length && req.method === 'GET') r = await leadsGet({ request, env });
      else if (zona === 'ventas' && !resto.filter(Boolean).length && req.method === 'GET') r = await ventasGet({ request, env });
      else if (zona === 'ventas' && !resto.filter(Boolean).length && req.method === 'POST') r = await ventasPost({ request, env });
      else if (zona === 'ventas' && resto.length === 1 && ['GET', 'PATCH', 'DELETE'].includes(req.method)) r = await ({ GET: ventaUna.onRequestGet, PATCH: ventaUna.onRequestPatch, DELETE: ventaUna.onRequestDelete })[req.method]({ request, env, params: { id: resto[0] } });
      else if (zona === 'ventas' && resto[1] === 'pagos' && req.method === 'POST') r = await ventaPagos({ request, env, params: { id: resto[0] } });
      else if (zona === 'setting' && resto[0] === 'instagram') r = await settingInstagram({ request, env });
      else if (zona === 'seguimientos') r = await (req.method === 'POST' ? seguimientos.onRequestPost : seguimientos.onRequestGet)({ request, env });
      else if (zona === 'formularios') r = await formularios({ request, env, params: { ruta: resto.filter(Boolean) } });
      else if (zona === 'waweb' && env.PUENTE_SECRET && WAWEB[resto[0]]) {
        const m = WAWEB[resto[0]], fn = req.method === 'POST' ? m.onRequestPost : req.method === 'GET' ? m.onRequestGet : null;
        r = fn ? await fn({ request, env, waitUntil: () => {} }) : Response.json({ error: 'método' }, { status: 405 });
      }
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
