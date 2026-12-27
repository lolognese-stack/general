-- Migración 108: creativos de Follow Me Ads.
--
-- Solo agrega una tabla. No toca datos existentes.
--
-- Una fila por anuncio (creativo) que se corre o está en cola. El gasto y las
-- métricas no se guardan acá: salen de anuncios_dia, sumando los días entre
-- `inicio` y `fin`, porque se corre un creativo a la vez. El aviso de seguir,
-- rotar, apagar o escalar se calcula al leer (functions/_lib/fm-ads.js).
--
-- Aplicar:
--   npx wrangler d1 execute crm-plantilla --remote --file crm/migracion-108-anuncios-creativos.sql

CREATE TABLE IF NOT EXISTS anuncios_creativos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pieza_id INTEGER NOT NULL,       -- piezas.id: el orgánico que se corre como anuncio
  inicio TEXT,                     -- YYYY-MM-DD; vacío = en cola
  fin TEXT,                        -- YYYY-MM-DD, último día que corrió; vacío = sigue activo
  presupuesto REAL NOT NULL DEFAULT 50,  -- USD para darlo por testeado
  revisados INTEGER,               -- seguidores nuevos mirados a mano
  encajan INTEGER,                 -- de esos, cuántos son del público
  nota TEXT,
  creado_en TEXT NOT NULL,
  actualizado_en TEXT NOT NULL
);
