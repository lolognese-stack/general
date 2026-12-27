-- Migración 109: guía del setter (la franja "qué sigue" del CRM).
--
-- Guarda solo los "No puedo ahora": qué quedó para después, por qué, cuándo vuelve y, si se pidió el OK de
-- Goat o Álvaro, qué contestaron. La fila de trabajo no se guarda: se calcula cada vez (functions/_lib/guia.js).
-- Aditiva y repetible: una tabla nueva, no toca ningún dato que ya exista.
--
-- Aplicar ANTES de publicar el código (sin la tabla la guía anda igual, pero "No puedo ahora" da error):
--   npx wrangler d1 execute crm-plantilla --remote --file crm/migracion-109-guia-setter.sql

CREATE TABLE IF NOT EXISTS guia_saltos (
  clave         TEXT PRIMARY KEY,           -- chat:<jid> | pend:<id> | ped:<id> | lead:<id> | ia:<id> | seg:<slug>
  motivo        TEXT NOT NULL CHECK (motivo IN ('cliente', 'tarifa', 'ok', 'sin_whatsapp')),
  nombre        TEXT,                       -- el cliente, para mostrarlo en el pedido de OK
  nota          TEXT,                       -- qué tarifa falta o qué hay que aprobar
  por           TEXT,
  creado_en     INTEGER NOT NULL,           -- ms
  vuelve_en     INTEGER NOT NULL,           -- ms: desde cuándo aparece de nuevo en la fila
  respuesta     TEXT CHECK (respuesta IS NULL OR respuesta IN ('si', 'no')),
  respondio_por TEXT,
  respondido_en INTEGER
);
