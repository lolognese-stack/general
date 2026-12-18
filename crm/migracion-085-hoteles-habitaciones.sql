-- Migración 085 (15/12/2026): hoteles reales con más tipos de habitación y descripción para el cliente.
-- 1) ct_hotel_tarifas acepta, además de SGL/DBL/TPL, los tipos que cobran algunos hoteles (lista HAB de
--    functions/_lib/tarifario.js). SQLite no deja cambiar un CHECK: se rehace la tabla con los mismos ids.
--    Nada apunta a ct_hotel_tarifas con FOREIGN KEY (ct_lineas.tarifa_id es un número suelto).
-- 2) ct_hoteles.descripcion: un párrafo por renglón; sale en el bloque del hotel de la propuesta.
--    (ct-esquema-edad.js también la crea sola si falta.)

CREATE TABLE ct_hotel_tarifas_085 (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id      INTEGER NOT NULL REFERENCES ct_hoteles(id),
  habitacion    TEXT NOT NULL CHECK (habitacion IN ('SGL', 'DBL', 'TPL', 'MAT', 'KNG', 'MTP', 'MTG', 'JAC', 'MCA', 'CUA', 'FAM')),
  neto_cent     INTEGER NOT NULL CHECK (neto_cent >= 0),
  moneda        TEXT NOT NULL CHECK (moneda IN ('USD', 'PEN')),
  temporada     TEXT NOT NULL DEFAULT 'todas' CHECK (temporada IN ('todas', 'alta', 'baja')),
  vigente_desde TEXT NOT NULL,
  vigente_hasta TEXT NOT NULL,
  es_ilustrativa INTEGER NOT NULL DEFAULT 0,
  fuente        TEXT,
  creado_en     TEXT NOT NULL DEFAULT (datetime('now')),
  actualizado_en TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO ct_hotel_tarifas_085 (id, hotel_id, habitacion, neto_cent, moneda, temporada, vigente_desde, vigente_hasta, es_ilustrativa, fuente, creado_en, actualizado_en)
  SELECT id, hotel_id, habitacion, neto_cent, moneda, temporada, vigente_desde, vigente_hasta, es_ilustrativa, fuente, creado_en, actualizado_en FROM ct_hotel_tarifas;
DROP TABLE ct_hotel_tarifas;
ALTER TABLE ct_hotel_tarifas_085 RENAME TO ct_hotel_tarifas;
CREATE INDEX IF NOT EXISTS idx_ct_hotel_tarifas_hotel ON ct_hotel_tarifas (hotel_id);

ALTER TABLE ct_hoteles ADD COLUMN descripcion TEXT;
