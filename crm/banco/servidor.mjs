// Banco local para ver la sección Equipo en el navegador sin wrangler: sirve el panel y atiende /api/chat,
// /api/yo y /api/app con las Functions de verdad sobre una D1 en memoria. El resto de /api responde vacío.
// Uso: node crm/banco/servidor.mjs [puerto] [carpeta-del-panel]     (tokens de prueba: ver TOKENS)
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { abrirD1 } from './d1.mjs';
import { onRequest as chat } from '../../functions/api/chat/[[ruta]].js';
import { onRequest as app } from '../../functions/api/app/[[ruta]].js';
import { onRequestGet as yo } from '../../functions/api/yo.js';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const puerto = Number(process.argv[2]) || 8799;
const raiz = path.resolve(process.argv[3] || path.join(aqui, '..', '..'));
export const TOKENS = { admin: 'tok-admin', cliente: 'tok-equipo', cotizador: 'tok-cotizador', operativo: 'tok-operativo' };

const DB = abrirD1();
DB.sqlite.exec(`CREATE TABLE wa_mensajes (id INTEGER PRIMARY KEY); CREATE TABLE propuesta_alertas (id INTEGER PRIMARY KEY);
  CREATE TABLE op_config (clave TEXT PRIMARY KEY, valor TEXT NOT NULL, actualizado_en TEXT NOT NULL);
  INSERT INTO op_config VALUES ('equipo', '["Lorenzo","Álvaro","Ana"]', ''), ('guias', '["Wilber","Rosa"]', ''), ('choferes', '["Edgar"]', '');`);
DB.cargar(path.join(aqui, '..', 'migracion-071-app-celular.sql'));
DB.cargar(path.join(aqui, '..', 'migracion-075-equipo-chat.sql'));
const env = { DB, CRM_ADMIN_TOKEN: TOKENS.admin, CRM_TOKEN: TOKENS.cliente, CRM_COTIZADOR_TOKEN: TOKENS.cotizador, CRM_OPERATIVO_TOKEN: TOKENS.operativo, CHAT_ACTIVO: process.env.CHAT_ACTIVO ?? '1' };

const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${puerto}`);
  try {
    if (url.pathname.startsWith('/api/')) {
      const cuerpo = await new Promise((ok) => { const t = []; req.on('data', (c) => t.push(c)); req.on('end', () => ok(Buffer.concat(t))); });
      const request = new Request(url, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : cuerpo });
      const [, , zona, ...resto] = url.pathname.split('/');
      let r;
      if (zona === 'chat') r = await chat({ request, env, params: { ruta: resto } });
      else if (zona === 'app') r = await app({ request, env, params: { ruta: resto } });
      else if (zona === 'yo') r = await yo({ request, env });
      else if (url.pathname === '/api/op/config') r = Response.json({ equipo: ['Lorenzo', 'Álvaro', 'Ana'], guias: ['Wilber', 'Rosa'], choferes: ['Edgar'] });
      else r = Response.json(zona === 'setter' || zona === 'waweb' ? { activo: false, motivo: 'sin_secreto' } : []);
      res.writeHead(r.status, { 'content-type': r.headers.get('content-type') || 'application/json' });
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
