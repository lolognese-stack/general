-- Migración 111: resumen y tareas de los chats (pestaña "Tareas" del Inbox).
--
-- Cada mañana Claude lee los mensajes nuevos fuera del CRM (sin la API) y deja acá qué hacer con cada cliente.
-- Una tarea por cliente. Las escribe crm/resumen-diario/crm.py por /api/resumen-diario; el equipo las tilda en el CRM.
-- Aditiva y repetible: dos tablas nuevas, no toca ningún dato que ya exista.
--
-- Aplicar ANTES de publicar el código (sin las tablas la pestaña sale vacía y la guía anda igual):
--   npx wrangler d1 execute crm-plantilla --remote --file crm/migracion-111-tareas-chats.sql

CREATE TABLE IF NOT EXISTS chat_tareas (
  clave          TEXT PRIMARY KEY,          -- el cliente: últimos 9 dígitos del número, o el jid si no hay número
  tipo           TEXT NOT NULL CHECK (tipo IN ('contestar', 'cotizar', 'dato', 'seguimiento')),
  jid            TEXT,                      -- waweb_chats.jid (NULL si solo está en el Inbox de Kapso)
  numero         TEXT,
  lead_id        INTEGER,
  nombre         TEXT NOT NULL,
  viaje          TEXT,                      -- "12 al 16 de enero, 2 personas"
  que_hacer      TEXT NOT NULL,
  borrador       TEXT,                      -- respuesta sugerida: se deja escrita en el chat, nunca se manda sola
  orden          INTEGER NOT NULL DEFAULT 0,
  visto_hasta    INTEGER NOT NULL,          -- ms: hasta qué momento se habían leído los chats al escribirla
  creada_en      INTEGER NOT NULL,
  actualizada_en INTEGER NOT NULL,
  hecha_por      TEXT,
  hecha_en       INTEGER,                   -- ms: cuándo la tildó el equipo
  cerrada_en     INTEGER                    -- ms: el análisis vio que ya no hace falta
);

CREATE TABLE IF NOT EXISTS chat_resumenes (
  fecha       TEXT PRIMARY KEY,             -- AAAA-MM-DD
  texto       TEXT NOT NULL,
  visto_hasta INTEGER NOT NULL,
  creado_en   INTEGER NOT NULL
);
