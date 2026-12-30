-- Migración 112: reportes de Instagram pendientes.
--
-- Cuando alguien completa el formulario /cotizar/ de la web y tiene ManyChat ID, queda anotado acá. La extensión
-- Radar Luna Llena pregunta cada minuto (/api/radar/pendientes), abre el chat, lo lee y manda el reporte.
-- Una fila por contacto de ManyChat. Aditiva y repetible: una tabla nueva, no toca ningún dato que ya exista.
--
-- Aplicar ANTES de publicar el código (sin la tabla el formulario anda igual, pero no se anota ningún reporte):
--   npx wrangler d1 execute crm-plantilla --remote --file crm/migracion-112-radar-pendientes.sql

CREATE TABLE IF NOT EXISTS radar_pendientes (
  manychat_id TEXT PRIMARY KEY,
  lead_id     INTEGER,
  pedido_en   TEXT NOT NULL,             -- cuándo completó el formulario
  proximo_en  TEXT NOT NULL,             -- desde cuándo se puede tomar (reserva y espera entre reintentos)
  intentos    INTEGER NOT NULL DEFAULT 0,
  error       TEXT,                      -- por qué falló el último intento
  hecho_en    TEXT                       -- cuándo se guardó el reporte
);
