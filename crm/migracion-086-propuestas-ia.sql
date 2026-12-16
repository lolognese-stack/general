-- 086: propuestas escritas por Opus (Proyecto Claude "Propuestas Luna Llena") + "Se paga en destino" + métricas.
-- Aditiva: tabla nueva y columnas nuevas en ct_propuestas. Plan: ~/.claude/plans/quiero-que-me-ayudes-vivid-marshmallow-*.md

-- Lo que el cliente paga allá (tasas de ingreso, boletos): no está en el precio, se avisa en cada día y en un bloque final.
-- Se une a un día de la propuesta por el servicio (servicio_id) o por el lugar del banco de fotos (lugar = id de ct-mapa.js).
CREATE TABLE IF NOT EXISTS ct_pagos_destino (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  servicio_id   INTEGER REFERENCES ct_servicios(id),
  lugar         TEXT,                          -- id de ct-mapa.js (huacachina, ballestas, valle-sagrado, montana-colores, humantay…)
  concepto      TEXT NOT NULL,                 -- "Tasa de ingreso a la Reserva de Paracas"
  monto_pen     REAL,                          -- por persona, en soles (lo que se paga allá)
  usd_aprox     REAL,                          -- por persona, aproximado en dólares
  nota          TEXT,                          -- "boleto parcial", "boleto integral (alternativa)"…
  en_total      INTEGER NOT NULL DEFAULT 1,    -- 0 = alternativa (no suma al total aproximado)
  fuente        TEXT NOT NULL,                 -- de dónde sale el dato (web oficial, Lorenzo, ticket…)
  verificado_en TEXT,                          -- YYYY-MM-DD de la última verificación
  cargado_por   TEXT,
  activo        INTEGER NOT NULL DEFAULT 1,
  creado_en     TEXT NOT NULL DEFAULT (datetime('now')),
  actualizado_en TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_ct_pagos_destino_lugar ON ct_pagos_destino (lugar);
CREATE INDEX IF NOT EXISTS idx_ct_pagos_destino_servicio ON ct_pagos_destino (servicio_id);

-- Los 5 que pasó Lorenzo el 15/12/2026 (USD aproximado por persona). Opus los verifica y completa en soles.
INSERT INTO ct_pagos_destino (lugar, concepto, usd_aprox, nota, en_total, fuente, cargado_por)
SELECT 'huacachina', 'Tasa de ingreso a Huacachina', 2.30, NULL, 1, 'Lorenzo 15/12/2026, a verificar', 'Lorenzo'
WHERE NOT EXISTS (SELECT 1 FROM ct_pagos_destino WHERE lugar = 'huacachina');
INSERT INTO ct_pagos_destino (lugar, concepto, usd_aprox, nota, en_total, fuente, cargado_por)
SELECT 'ballestas', 'Tasa de embarque y de la Reserva (Islas Ballestas)', 4.60, NULL, 1, 'Lorenzo 15/12/2026, a verificar', 'Lorenzo'
WHERE NOT EXISTS (SELECT 1 FROM ct_pagos_destino WHERE lugar = 'ballestas');
INSERT INTO ct_pagos_destino (lugar, concepto, usd_aprox, nota, en_total, fuente, cargado_por)
SELECT 'valle-sagrado', 'Boleto turístico del Cusco, parcial', 20.10, 'alcanza para el Valle Sagrado', 1, 'Lorenzo 15/12/2026, a verificar', 'Lorenzo'
WHERE NOT EXISTS (SELECT 1 FROM ct_pagos_destino WHERE lugar = 'valle-sagrado' AND en_total = 1);
INSERT INTO ct_pagos_destino (lugar, concepto, usd_aprox, nota, en_total, fuente, cargado_por)
SELECT 'valle-sagrado', 'Boleto turístico del Cusco, integral', 37.35, 'alternativa al parcial: sirve también para el City Tour', 0, 'Lorenzo 15/12/2026, a verificar', 'Lorenzo'
WHERE NOT EXISTS (SELECT 1 FROM ct_pagos_destino WHERE lugar = 'valle-sagrado' AND en_total = 0);
INSERT INTO ct_pagos_destino (lugar, concepto, usd_aprox, nota, en_total, fuente, cargado_por)
SELECT 'montana-colores', 'Ingreso a la Montaña de Colores (Vinicunca)', 8.60, NULL, 1, 'Lorenzo 15/12/2026, a verificar', 'Lorenzo'
WHERE NOT EXISTS (SELECT 1 FROM ct_pagos_destino WHERE lugar = 'montana-colores');
INSERT INTO ct_pagos_destino (lugar, concepto, usd_aprox, nota, en_total, fuente, cargado_por)
SELECT 'humantay', 'Ingreso a la Laguna Humantay', 5.75, NULL, 1, 'Lorenzo 15/12/2026, a verificar', 'Lorenzo'
WHERE NOT EXISTS (SELECT 1 FROM ct_pagos_destino WHERE lugar = 'humantay');

-- Propuesta escrita por Opus: el borrador tal como lo dejó (para medir cuánto lo cambia Lorenzo) y las métricas al publicar.
ALTER TABLE ct_propuestas ADD COLUMN datos_ia_json TEXT;     -- snapshot del borrador recién aplicado por /api/ia (antes de editar)
ALTER TABLE ct_propuestas ADD COLUMN ia_modelo TEXT;         -- modelo que escribió (claude-opus-5-5…)
ALTER TABLE ct_propuestas ADD COLUMN ia_en TEXT;             -- cuándo
ALTER TABLE ct_propuestas ADD COLUMN cambio_pct REAL;        -- % de texto cambiado contra datos_ia_json, al publicar
ALTER TABLE ct_propuestas ADD COLUMN cambio_json TEXT;       -- detalle por campo: [{campo, pct}]
