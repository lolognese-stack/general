-- Migración 113: audio que acompaña una propuesta, con la voz de cada vendedor (ElevenLabs).
--
-- wa_voces: una voz por persona. Solo se carga con su permiso por escrito: queda quién lo dio, cuándo, con qué
-- palabras y quién lo registró. Dar de baja una voz la borra en ElevenLabs y acá queda la constancia (baja_en).
-- wa_audios: cada audio preparado: en qué frases del cliente se apoya, qué texto salió, quién lo hizo y cuándo se mandó.
-- El sonido no se guarda. Aditiva y repetible: dos tablas nuevas, no toca ningún dato que ya exista.
--
-- Aplicar ANTES de publicar el código (sin las tablas el chat anda igual, pero no aparece "Preparar audio"):
--   npx wrangler d1 execute crm-plantilla --remote --file crm/migracion-113-audio-propuesta.sql

CREATE TABLE IF NOT EXISTS wa_voces (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  persona         TEXT NOT NULL,              -- el nombre con el que usa el CRM; es también quien dio el permiso
  clave           TEXT NOT NULL,              -- el mismo nombre sin acentos ni mayúsculas
  voice_id        TEXT NOT NULL,              -- id de la voz en ElevenLabs
  permiso_fecha   TEXT NOT NULL,              -- YYYY-MM-DD: cuándo dio el permiso
  permiso_texto   TEXT NOT NULL,              -- lo que escribió, tal cual
  registrado_por  TEXT NOT NULL,
  creada_en       TEXT NOT NULL,
  pin_sal         TEXT NOT NULL,
  pin_hash        TEXT NOT NULL,
  pin_fallas      INTEGER NOT NULL DEFAULT 0,
  pin_bloqueado   TEXT,                       -- hasta cuándo no se puede usar, después de varios PIN mal puestos
  baja_en         TEXT,
  baja_por        TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_wa_voces_activa ON wa_voces (clave) WHERE baja_en IS NULL;

CREATE TABLE IF NOT EXISTS wa_audios (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  jid           TEXT NOT NULL,
  pedido_id     INTEGER NOT NULL,
  propuesta_id  INTEGER NOT NULL,
  version       INTEGER NOT NULL,             -- versión de la propuesta que presenta
  tipo          TEXT NOT NULL,                -- primera | cambio
  frases_json   TEXT NOT NULL,                -- [{texto, en}]: los mensajes del cliente en los que se apoya
  resumen_json  TEXT NOT NULL,                -- cómo era el viaje: con esto se sabe qué cambió la próxima vez
  texto_ia      TEXT NOT NULL,
  texto         TEXT,                         -- el que se convirtió en voz, ya editado
  usuario       TEXT,
  voz_id        INTEGER,                      -- wa_voces.id; NULL si lo grabó la persona
  veces         INTEGER NOT NULL DEFAULT 0,   -- cuántas veces se generó (cada una se paga)
  caracteres    INTEGER NOT NULL DEFAULT 0,   -- suma de lo generado
  creado_en     TEXT NOT NULL,
  enviado_en    TEXT,
  enviado_por   TEXT,
  origen        TEXT,                         -- voz | mano, al mandarlo
  aviso         INTEGER,                      -- 1 si antes se le avisó al cliente que la voz es generada
  mensaje_id    TEXT
);
CREATE INDEX IF NOT EXISTS idx_wa_audios_jid ON wa_audios (jid, id);
CREATE INDEX IF NOT EXISTS idx_wa_audios_pedido ON wa_audios (pedido_id, enviado_en);
