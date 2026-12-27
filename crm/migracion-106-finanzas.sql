-- Migración 106: finanzas del dueño. Gastos, equipo con comisiones y resultado del mes.
--
-- Tablas propias (fin_*), igual que las ganancias (101): ninguna respuesta que ven el equipo, el cotizador o los guías las lee.
-- Montos en centavos enteros de USD. No toca ningún dato que ya exista: solo agrega tablas y dos columnas vacías.
--
-- Aplicar UNA vez, ANTES de publicar el código (si se repite, da "duplicate column name" y no cambia nada):
--   npx wrangler d1 execute crm-plantilla --remote --file crm/migracion-106-finanzas.sql

-- Quién se lleva el pedido para el bono. NULL = quien lo creó (creado_por).
ALTER TABLE ct_pedidos ADD COLUMN responsable TEXT;
-- Lo que se quedó la pasarela en ese cobro. NULL = todavía no se anotó.
ALTER TABLE venta_pagos ADD COLUMN comision_pasarela_cent INTEGER;

-- pagador: 'agencia' = sale antes de repartir, al dueño le resta la mitad · 'yo' = lo paga entero el dueño.
CREATE TABLE IF NOT EXISTS fin_fijos (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  concepto   TEXT NOT NULL,
  monto_cent INTEGER NOT NULL CHECK (monto_cent > 0),
  tipo       TEXT NOT NULL,
  pagador    TEXT NOT NULL CHECK (pagador IN ('agencia', 'yo')),
  dia        INTEGER NOT NULL DEFAULT 1 CHECK (dia BETWEEN 1 AND 31),
  desde      TEXT NOT NULL,                 -- YYYY-MM: primer mes que se paga
  activo     INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS fin_gastos (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  fecha      TEXT NOT NULL,                 -- YYYY-MM-DD
  concepto   TEXT NOT NULL,
  monto_cent INTEGER NOT NULL CHECK (monto_cent > 0),
  tipo       TEXT NOT NULL,
  pagador    TEXT NOT NULL CHECK (pagador IN ('agencia', 'yo')),
  fijo_id    INTEGER,                       -- viene de confirmar un fijo…
  fijo_mes   TEXT,                          -- …de este mes (YYYY-MM)
  creado_en  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_fin_gastos_fecha ON fin_gastos (fecha);
CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_gastos_fijo ON fin_gastos (fijo_id, fijo_mes) WHERE fijo_id IS NOT NULL;

-- El nombre es el mismo que figura como asesor en las ventas y como responsable en los pedidos.
CREATE TABLE IF NOT EXISTS fin_personas (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre     TEXT NOT NULL,
  clave_hash TEXT UNIQUE,                   -- SHA-256 de su clave: la clave no se guarda. NULL = sin acceso
  baja       TEXT,                          -- YYYY-MM: último mes que trabajó
  creado_en  TEXT NOT NULL
);

-- Un esquema vale desde su mes hasta el siguiente: los meses anteriores no se recalculan.
CREATE TABLE IF NOT EXISTS fin_esquemas (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  persona_id     INTEGER NOT NULL,
  desde          TEXT NOT NULL,             -- YYYY-MM
  pagador        TEXT NOT NULL CHECK (pagador IN ('agencia', 'yo')),
  fijo_cent      INTEGER,                   -- NULL = esa parte está apagada (igual en las otras dos)
  fijo_dia       INTEGER,
  escalones_json TEXT,                      -- [{"desde": 20, "monto_cent": 10000}, …] por cantidad de pedidos
  comision_pct   REAL,                      -- sobre Mi ganancia
  UNIQUE (persona_id, desde)
);

CREATE TABLE IF NOT EXISTS fin_liquidaciones (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  persona_id     INTEGER NOT NULL,
  mes            TEXT NOT NULL,             -- YYYY-MM
  estado         TEXT NOT NULL DEFAULT 'borrador' CHECK (estado IN ('borrador', 'cerrada', 'pagada')),
  ajuste_cent    INTEGER NOT NULL DEFAULT 0,
  ajuste_motivo  TEXT,
  detalle_json   TEXT,                      -- al cerrar: los montos quedan congelados acá
  cerrada_en     TEXT,
  pagada_en      TEXT,
  UNIQUE (persona_id, mes)
);
