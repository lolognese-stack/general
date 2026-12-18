// Hace lo mismo que el botón "Actualizar desde la web" del panel (Cotizaciones › Itinerarios), desde la consola:
// lee todas las fichas de la web en tandas, las guarda en la D1 de producción y cierra la lectura (bajas, vínculos, registro).
// Usa la sesión de wrangler (oauth_token de ~/.wrangler/config/default.toml) y la API HTTP de D1.
// Uso: node crm/leer-web-remoto.mjs [--seco]
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { leerTanda, aplicarTanda, cerrarLectura, vistaDiferencias } from '../functions/_lib/ct-web.js';

const SECO = process.argv.includes('--seco');
const CUENTA = 'a9d118a5cf85b6f543b6c1236011d99f';
const BASE = '3bc152cd-ac4c-4043-baf7-9c84b68fa945';
const token = (readFileSync(`${homedir()}/.wrangler/config/default.toml`, 'utf8').match(/oauth_token\s*=\s*"([^"]+)"/) || [])[1];
if (!token) throw new Error('No encontré el oauth_token de wrangler: corré `npx wrangler whoami`');

async function consulta(sql, params) {
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${CUENTA}/d1/database/${BASE}/query`, {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ sql, params }),
  });
  const j = await r.json();
  if (!j.success) throw new Error(`D1: ${JSON.stringify(j.errors)} en ${sql.slice(0, 80)}`);
  return j.result[0];
}
const escribe = (sql) => /^\s*(insert|update|delete|alter|create|drop)/i.test(sql);
const sentencia = (sql, params = []) => ({
  sql, params,
  bind: (...p) => sentencia(sql, p),
  all: async () => ({ results: (await consulta(sql, params)).results }),
  first: async () => (await consulta(sql, params)).results[0] || null,
  run: async () => { if (SECO && escribe(sql)) return { success: true }; return consulta(sql, params); },
});
const env = {
  DB: {
    prepare: (sql) => sentencia(sql),
    // La API HTTP no tiene batch atómico: van en orden. En seco, las escrituras no se mandan.
    batch: async (xs) => { const out = []; for (const s of xs) out.push(SECO && escribe(s.sql) ? { results: [] } : { results: (await consulta(s.sql, s.params)).results }); return out; },
  },
};

let desde = 0, ids = null, altas = 0, cambios = 0;
const errores = [];
while (desde !== null) {
  const t = await leerTanda(env, { desde });
  ids = t.ids;
  errores.push(...t.errores);
  const d = await vistaDiferencias(env, t.productos, null);
  altas += d.altas.length; cambios += d.cambios.length;
  const tocar = t.productos.filter((p) => d.altas.some((x) => x.id === p.id) || d.cambios.some((x) => x.id === p.id));
  if (tocar.length) {
    const r = await aplicarTanda(env, tocar);
    if (!r.ok) throw new Error(`aplicarTanda: ${await r.text()}`);
  }
  console.log(`tanda desde ${desde}: ${t.productos.length} leídas, ${tocar.length} con cambios${SECO ? ' (seco)' : ''}`);
  desde = t.siguiente;
}
if (errores.length) console.log('errores:', errores);
if (!SECO) {
  const r = await cerrarLectura(env, { ids, altas, cambios, detalle: { origen: 'consola (leer-web-remoto.mjs)' } }, 'Claude');
  console.log('cierre:', await r.text());
}
console.log(`listo: ${altas} altas, ${cambios} cambios, ${ids.length} en la web`);
