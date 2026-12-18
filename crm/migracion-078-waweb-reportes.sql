-- Migración 078: "Analizar chat" en la pestaña WhatsApp (QR).
-- Mismo análisis que wa_reportes (Inbox de Kapso), pero por chat del QR (jid).
--
-- Solo aditiva. Aplicar en remoto:
--   npx wrangler d1 execute crm-plantilla --remote --file crm/migracion-078-waweb-reportes.sql

CREATE TABLE IF NOT EXISTS waweb_reportes (
  jid TEXT PRIMARY KEY,
  lead_id INTEGER REFERENCES leads(id),
  texto TEXT NOT NULL,          -- reporte legible
  datos_json TEXT NOT NULL,     -- { score, cambios, novedades, viaje, ... }
  mensajes_n INTEGER,
  ultimo_msg_ts INTEGER,        -- waweb_chats.ultimo_ts al analizar (para saber si quedó viejo)
  modelo TEXT,
  aplicado_en TEXT,             -- cuándo se pasaron los cambios al lead
  creado_en TEXT NOT NULL,
  actualizado_en TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_waweb_reportes_lead ON waweb_reportes(lead_id);
