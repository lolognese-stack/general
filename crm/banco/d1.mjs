// Una D1 de mentira sobre node:sqlite, para probar las Functions sin wrangler (workerd no corre en todas las PC).
// Cubre lo que usa el CRM: prepare().bind().first()/all()/run() y batch() en una transacción.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

export function abrirD1(ruta = ':memory:') {
  const db = new DatabaseSync(ruta);
  const meta = (r) => ({ last_row_id: Number(r.lastInsertRowid), changes: Number(r.changes) });
  const limpio = (args) => args.map((a) => (a === undefined ? null : typeof a === 'boolean' ? Number(a) : a));
  const lee = (sql) => /^\s*(select|with|pragma)/i.test(sql) || /\breturning\b/i.test(sql);
  const st = (sql, args = []) => ({
    bind: (...a) => st(sql, limpio(a)),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args), meta: {} }),
    run: async () => ({ meta: meta(db.prepare(sql).run(...args)), success: true }),
    _ya: () => (lee(sql) ? { results: db.prepare(sql).all(...args), meta: {} } : { results: [], meta: meta(db.prepare(sql).run(...args)) }),
  });
  return {
    sqlite: db,
    prepare: (sql) => st(sql),
    batch: async (lista) => {
      db.exec('BEGIN');
      try { const r = lista.map((s) => s._ya()); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    exec: async (sql) => db.exec(sql),
    cargar: (archivo) => db.exec(readFileSync(archivo, 'utf8')),
  };
}
