-- Migración 081: primer seguimiento automático, 23 h después de mandar la cotización (functions/_lib/fup-propuesta.js).
-- Reemplaza al toque manual del día 2. Se programa solo cuando el link de la propuesta sale por el WhatsApp del QR.
-- Aplicar: npx wrangler d1 execute crm-plantilla --remote --file crm/migracion-081-fup-propuesta.sql
-- Apagarlo sin tocar código: UPDATE setter_config SET valor = '0' WHERE clave = 'fup1_activo';

CREATE TABLE IF NOT EXISTS propuesta_fup (
  slug            TEXT PRIMARY KEY,          -- propuestas.slug: un solo primer seguimiento por propuesta
  jid             TEXT NOT NULL,             -- chat del QR donde salió el link
  conversacion_id INTEGER,                   -- el mismo chat en el Inbox (Kapso), si existe
  nombre          TEXT,                      -- primer nombre, o NULL
  enviada_ts      INTEGER NOT NULL,          -- segundos: último envío del link
  vence           TEXT NOT NULL,             -- ISO UTC: cuándo sale
  reintentar      TEXT,                      -- ISO UTC: si el puente no estaba, desde cuándo volver a probar
  estado          TEXT NOT NULL DEFAULT 'pendiente', -- pendiente | enviando | enviado | cancelado | vencido | dudoso
  motivo          TEXT,
  variante        INTEGER,                   -- 1 a 5; 0 = todavía no abrió la propuesta
  texto           TEXT,
  creado_en       TEXT NOT NULL DEFAULT (datetime('now')),
  actualizado_en  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_propuesta_fup_estado ON propuesta_fup (estado, vence);
CREATE INDEX IF NOT EXISTS idx_propuesta_fup_jid ON propuesta_fup (jid, estado);

-- Solo cuenta lo que se manda desde que se prende: el historial que el puente vuelve a leer no dispara nada.
INSERT OR IGNORE INTO setter_config (clave, valor, actualizado_en) VALUES
  ('fup1_activo', '1', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('fup1_desde', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
