-- 096 (21/12/2026): "Falta cotizar" en la pestaña WhatsApp. Recordatorios por chat de lo que quedó sin cotizar
-- ("falta cotizarle hotel en Lima"), con hora opcional: a esa hora llega un aviso al celular y el chat se marca.
-- No tiene que ver con los seguimientos de propuesta (055/081). Aditiva.
-- Aplicar: npx wrangler d1 execute crm-plantilla --remote --file crm/migracion-096-pendientes-cotizar.sql
CREATE TABLE IF NOT EXISTS waweb_pendientes (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  jid         TEXT NOT NULL,                       -- waweb_chats.jid
  texto       TEXT NOT NULL,                       -- "hotel en Lima"
  vence       INTEGER,                             -- ms; NULL = sin hora
  estado      TEXT NOT NULL DEFAULT 'pendiente',   -- pendiente | hecho
  creado_por  TEXT,
  creado_en   INTEGER NOT NULL,                    -- ms
  hecho_por   TEXT,
  hecho_en    INTEGER,
  avisado_en  INTEGER                              -- ms en que salió el aviso al celular; se borra al cambiar la hora
);
CREATE INDEX IF NOT EXISTS idx_waweb_pendientes_estado ON waweb_pendientes (estado, vence);
CREATE INDEX IF NOT EXISTS idx_waweb_pendientes_jid ON waweb_pendientes (jid);
