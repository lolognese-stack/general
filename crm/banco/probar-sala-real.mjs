// Prueba la conexión en vivo DE VERDAD: el CRM publicado y la Sala (Worker app-avisos) en Cloudflare.
// No escribe nada en el chat: pide un pase al CRM, abre la conexión, comprueba el latido, que el pase no sirva
// dos veces y que un aviso de "hay algo nuevo" llegue por la conexión (lo dispara una acción que no cambia nada).
// Uso: node crm/banco/probar-sala-real.mjs <https://crm….pages.dev> <archivo-con-un-token-del-CRM> <nombre de la persona>
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { firmarPase } from '../../app-avisos-worker/src/sala.js';

const crm = String(process.argv[2] || '').replace(/\/+$/, '');
const token = readFileSync(process.argv[3], 'utf8').trim();
const nombre = process.argv[4] || '';
const cab = { 'x-crm-token': token, 'x-crm-usuario': encodeURIComponent(nombre), 'content-type': 'application/json' };
const api = async (ruta, metodo = 'GET') => { const r = await fetch(`${crm}/api/chat/${ruta}`, { method: metodo, headers: cab }); return { status: r.status, d: await r.json() }; };
const abrir = (url, p) => new Promise((ok) => {
  const ws = new WebSocket(`${url}?pase=${encodeURIComponent(p)}`);
  const t = setTimeout(() => ok({ ws, abierta: false, motivo: 'no contestó en 10 s' }), 10000);
  ws.onopen = () => { clearTimeout(t); ok({ ws, abierta: true }); };
  ws.onerror = (e) => { clearTimeout(t); ok({ ws, abierta: false, motivo: e.message || 'rechazada' }); };
});
const esperar = (ws, ms = 10000) => new Promise((ok) => { const t = setTimeout(() => ok(null), ms); ws.onmessage = (e) => { clearTimeout(t); ok(String(e.data)); }; });
let n = 0;
const paso = async (nombre2, fn) => { try { await fn(); n++; console.log('ok  ', nombre2); } catch (e) { console.error('FALLA', nombre2, '\n', e); process.exit(1); } };

let pase, conexion, rev;
await paso('el CRM entrega un pase y la dirección de la Sala', async () => {
  const i = await api('inicio');
  assert.equal(i.d.activo, true); assert.ok(i.d.yo, 'el nombre no está en la lista de personas');
  rev = i.d.rev;
  pase = (await api('pase', 'POST')).d;
  assert.equal(pase.vivo, true, 'el CRM dice que no hay conexión en vivo: ' + JSON.stringify(pase));
  assert.match(pase.url, /^wss:\/\/.+\/sala$/);
  assert.ok(!pase.url.includes(token) && !pase.pase.includes(token), 'el token no viaja en el pase');
});
await paso('con ese pase, la conexión abre', async () => {
  conexion = await abrir(pase.url, pase.pase);
  assert.equal(conexion.abierta, true, conexion.motivo);
});
await paso('el latido contesta ("ping" → "pong")', async () => {
  const r = esperar(conexion.ws);
  conexion.ws.send('ping');
  assert.equal(await r, 'pong');
});
await paso('el mismo pase no abre una segunda conexión', async () => {
  const otra = await abrir(pase.url, pase.pase);
  assert.equal(otra.abierta, false);
  try { otra.ws.close(); } catch {}
});
await paso('un pase inventado o firmado con otro secreto no entra', async () => {
  for (const malo of ['inventado.firma', await firmarPase('otro-secreto-cualquiera', { p: 0, r: 'admin', e: Date.now() + 30000, n: 'x' })]) {
    const c = await abrir(pase.url, malo);
    assert.equal(c.abierta, false);
    try { c.ws.close(); } catch {}
  }
});
await paso('/repartir sin el secreto no hace nada', async () => {
  const r = await fetch(pase.url.replace(/^ws/, 'http').replace(/\/sala$/, '/repartir'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rev: 999999 }) });
  assert.equal(r.status, 404);
});
await paso('cuando el CRM registra un cambio, el aviso llega por la conexión, sin contenido', async () => {
  const llega = esperar(conexion.ws);
  // Dar por "lista" una mención que no existe: no cambia nada en la base, pero recorre el camino completo CRM → Sala → pantalla.
  const r = await api('menciones/0/listo', 'POST');
  assert.deepEqual([r.status, r.d.cambios], [200, 0]);
  assert.equal(await llega, JSON.stringify({ t: 'rev', rev }));
});
conexion.ws.close();
console.log(`Sala real: ${n} pasos OK`);
process.exit(0);
