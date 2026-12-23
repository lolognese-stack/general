-- Migración 101: "Mis ganancias" en Finanzas. Ganancia de cada venta y recojos personales del dueño.
--
-- Van en tablas propias (no en ventas) para que nunca salgan en las respuestas que ven el equipo, el cotizador o los guías.
-- La ganancia la escribe el dueño: el CRM ya no lleva costos de proveedores, así que no la puede calcular.
--
-- Aplicar ANTES de publicar el código (se puede repetir):
--   npx wrangler d1 execute crm-plantilla --remote --file crm/migracion-101-ganancias-recojos.sql

CREATE TABLE IF NOT EXISTS venta_ganancias (
  venta_id       TEXT PRIMARY KEY,
  monto_cent     INTEGER NOT NULL CHECK (monto_cent >= 0),   -- USD
  actualizado_en TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ganancia_recojos (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  fecha      TEXT NOT NULL,                                  -- YYYY-MM-DD
  monto_cent INTEGER NOT NULL CHECK (monto_cent > 0),        -- USD
  medio      TEXT,
  nota       TEXT,
  creado_por TEXT,
  creado_en  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ganancia_recojos_fecha ON ganancia_recojos (fecha);
