// La base entera del CRM en memoria: schema + todas las migraciones + el tarifario de ejemplo. Para pruebas.
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { abrirD1 } from './d1.mjs';

const crm = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const TOKENS = { admin: 'tok-admin', cliente: 'tok-equipo', cotizador: 'tok-cotizador', operativo: 'tok-operativo' };

export function baseCompleta({ equipo = ['Lorenzo', 'Álvaro', 'Ana'], guias = ['Wilber', 'Rosa'], choferes = ['Edgar'] } = {}) {
  const DB = abrirD1();
  DB.cargar(path.join(crm, 'schema.sql'));
  for (const f of readdirSync(crm).filter((x) => /^migracion-\d+.*\.sql$/.test(x)).sort()) DB.cargar(path.join(crm, f));
  DB.cargar(path.join(crm, 'seed-cotizador-ilustrativo.sql'));
  const poner = DB.sqlite.prepare(`INSERT INTO op_config (clave, valor, actualizado_en) VALUES (?, ?, '') ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`);
  poner.run('equipo', JSON.stringify(equipo)); poner.run('guias', JSON.stringify(guias)); poner.run('choferes', JSON.stringify(choferes));
  const env = { DB, CRM_ADMIN_TOKEN: TOKENS.admin, CRM_TOKEN: TOKENS.cliente, CRM_COTIZADOR_TOKEN: TOKENS.cotizador, CRM_OPERATIVO_TOKEN: TOKENS.operativo, CHAT_ACTIVO: '1' };
  return { DB, env };
}
