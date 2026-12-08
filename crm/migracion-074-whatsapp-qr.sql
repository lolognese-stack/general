-- Migración 074: Inbox "WhatsApp" por QR (WhatsApp Web del número de Luna Llena, vía repo/wa-puente).
-- Es un inbox aparte del de Kapso (wa_*): el de Kapso queda de respaldo para cuando se cae el QR.
-- Todo lo escribe el puente por POST /api/waweb/ingesta; el panel solo lee y manda por el puente.
-- actualizado_en = ms epoch: el panel pide "lo que cambió desde X" cada pocos segundos (índices abajo).

CREATE TABLE IF NOT EXISTS waweb_chats (
  jid            TEXT PRIMARY KEY,          -- 51982360927@s.whatsapp.net, 1203...@g.us o ...@lid
  nombre         TEXT,                      -- agenda del celular, nombre de perfil o asunto del grupo
  numero         TEXT,                      -- solo dígitos, si se conoce
  es_grupo       INTEGER NOT NULL DEFAULT 0,
  ultimo_ts      INTEGER,                   -- segundos epoch del último mensaje
  ultimo_texto   TEXT,
  ultimo_de_mi   INTEGER NOT NULL DEFAULT 0,
  ultimo_estado  INTEGER,                   -- 1 pendiente, 2 enviado, 3 entregado, 4 leído
  no_leidos      INTEGER NOT NULL DEFAULT 0,
  archivado      INTEGER NOT NULL DEFAULT 0,
  fijado         INTEGER NOT NULL DEFAULT 0,
  lead_id        INTEGER,                   -- lead del CRM con ese número (se busca al crear el chat)
  actualizado_en INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_waweb_chats_act ON waweb_chats (actualizado_en);
CREATE INDEX IF NOT EXISTS idx_waweb_chats_ts  ON waweb_chats (ultimo_ts);

CREATE TABLE IF NOT EXISTS waweb_mensajes (
  jid            TEXT NOT NULL,
  id             TEXT NOT NULL,             -- id del mensaje de WhatsApp
  de_mi          INTEGER NOT NULL DEFAULT 0,
  autor_jid      TEXT,                      -- en grupos, quién lo mandó
  autor_nombre   TEXT,
  ts             INTEGER NOT NULL,          -- segundos epoch
  tipo           TEXT NOT NULL DEFAULT 'texto',  -- texto, imagen, video, audio, documento, sticker, ubicacion, contacto, encuesta, sistema, otro
  texto          TEXT,                      -- texto o pie de foto
  media_mime     TEXT,
  media_nombre   TEXT,
  media_seg      INTEGER,                   -- duración de audio/video
  cita_id        TEXT,
  cita_texto     TEXT,
  cita_autor     TEXT,
  estado         INTEGER,                   -- de los míos: 1 pendiente, 2 enviado, 3 entregado, 4 leído
  editado        INTEGER NOT NULL DEFAULT 0,
  borrado        INTEGER NOT NULL DEFAULT 0,
  reacciones     TEXT,                      -- JSON { autor: emoji }
  enviado_por    TEXT,                      -- quién del equipo lo mandó desde el CRM
  actualizado_en INTEGER NOT NULL,
  PRIMARY KEY (jid, id)
);
CREATE INDEX IF NOT EXISTS idx_waweb_msj_ts  ON waweb_mensajes (jid, ts);
CREATE INDEX IF NOT EXISTS idx_waweb_msj_act ON waweb_mensajes (jid, actualizado_en);
