// Carga en la base del banco las tablas ct_* bajadas de producción con
//   wrangler d1 execute crm-plantilla --remote --json --command "SELECT * FROM <tabla>" > <carpeta>/<tabla>.json
// Reemplaza lo que dejó el seed de ejemplo. Después corre la migración 084 de nuevo (es idempotente en los datos).
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const TABLAS = ['ct_servicios', 'ct_tarifas', 'ct_hoteles', 'ct_hotel_tarifas', 'ct_web_productos', 'ct_web_dias', 'ct_reglas', 'ct_config', 'ct_temporadas', 'ct_servicio_hoteles'];

export function cargarReales(DB, carpeta, { tablas = TABLAS } = {}) {
  const db = DB.sqlite;
  db.exec('PRAGMA foreign_keys = OFF');
  for (const t of tablas) {
    const f = path.join(carpeta, `${t}.json`);
    if (!existsSync(f)) continue;
    const filas = JSON.parse(readFileSync(f, 'utf8'))[0].results;
    const cols = new Set(db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name));
    db.exec(`DELETE FROM ${t}`);
    for (const r of filas) {
      const ks = Object.keys(r).filter((k) => cols.has(k));
      db.prepare(`INSERT INTO ${t} (${ks.join(',')}) VALUES (${ks.map(() => '?').join(',')})`).run(...ks.map((k) => r[k]));
    }
  }
  db.exec('DELETE FROM ct_rutas');
  // Lo que agrega la migración 084 sobre los datos (tren, rutas, termina_en).
  const sql = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'migracion-084-pre-pedido.sql'), 'utf8')
    .split(';').filter((x) => /INSERT|UPDATE/.test(x) && !/ALTER|CREATE/.test(x)).join(';');
  db.exec(sql);
}
