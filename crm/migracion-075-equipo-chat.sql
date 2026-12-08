-- Migración 075: chat interno del equipo (sección "Equipo"), fase 1.
-- Personas (lista cerrada), canales y directos, mensajes con hilos, menciones y hasta dónde leyó cada uno.
-- La sección aparece solo si además está el secret CHAT_ACTIVO = 1 en Pages (en la plantilla queda apagada).
-- Aplicar: npx wrangler d1 execute crm-plantilla --remote --file crm/migracion-075-equipo-chat.sql

-- Quién puede escribir. El grupo dice con qué token entra esa persona:
--   equipo = token admin o cliente · cotizador · operativo (guías y choferes)
-- El rol real sale siempre del token; el grupo solo impide que alguien elija un nombre que no es de su token.
CREATE TABLE IF NOT EXISTS chat_personas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL UNIQUE COLLATE NOCASE,
  grupo TEXT NOT NULL CHECK (grupo IN ('equipo', 'cotizador', 'operativo')),
  activo INTEGER NOT NULL DEFAULT 1,
  creado_en TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Canales (tipo 'canal', con la lista de roles que entran) y mensajes directos (tipo 'directo', entre a_id y b_id).
CREATE TABLE IF NOT EXISTS chat_canales (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tipo TEXT NOT NULL DEFAULT 'canal' CHECK (tipo IN ('canal', 'directo')),
  slug TEXT UNIQUE,                 -- canales: general, cotizaciones… · directos: d-<menor>-<mayor>
  nombre TEXT,
  roles TEXT NOT NULL DEFAULT '[]', -- JSON con los roles del token que entran (solo canales)
  a_id INTEGER,                     -- directos: la persona de id menor
  b_id INTEGER,                     -- directos: la persona de id mayor
  orden INTEGER NOT NULL DEFAULT 0,
  ultimo_id INTEGER NOT NULL DEFAULT 0,   -- id del último mensaje: evita contar no leídos donde no hay nada nuevo
  creado_en TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_chat_canales_a ON chat_canales (a_id);
CREATE INDEX IF NOT EXISTS idx_chat_canales_b ON chat_canales (b_id);

INSERT OR IGNORE INTO chat_canales (tipo, slug, nombre, roles, orden) VALUES
  ('canal', 'general', 'general', '["admin","cliente","cotizador"]', 1),
  ('canal', 'cotizaciones', 'cotizaciones', '["admin","cliente","cotizador"]', 2),
  ('canal', 'operacion', 'operación', '["admin","cliente","cotizador","operativo"]', 3),
  ('canal', 'administracion', 'administración', '["admin","cliente"]', 4);

-- Mensajes. hilo_id NULL = mensaje del canal; con valor = respuesta dentro del hilo de ese mensaje.
-- rev = número de cambio global (chat_estado): sube con cada alta, edición, borrado o respuesta nueva.
-- La pantalla pide "lo que cambió desde la rev N" y con eso se entera de todo.
CREATE TABLE IF NOT EXISTS chat_mensajes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  canal_id INTEGER NOT NULL,
  hilo_id INTEGER,
  autor_id INTEGER NOT NULL,
  autor TEXT NOT NULL,
  tipo TEXT NOT NULL DEFAULT 'texto',
  texto TEXT NOT NULL DEFAULT '',
  datos TEXT,                       -- JSON para los tipos que vienen después (aviso, aprobación, objeto)
  respuestas_n INTEGER NOT NULL DEFAULT 0,
  ultima_respuesta_id INTEGER,
  ultima_respuesta_en TEXT,
  creado_en TEXT NOT NULL DEFAULT (datetime('now')),
  editado_en TEXT,
  borrado_en TEXT,
  rev INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_chat_msj_canal ON chat_mensajes (canal_id, id);
CREATE INDEX IF NOT EXISTS idx_chat_msj_hilo ON chat_mensajes (hilo_id, id);
CREATE INDEX IF NOT EXISTS idx_chat_msj_rev ON chat_mensajes (rev);

CREATE TABLE IF NOT EXISTS chat_menciones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mensaje_id INTEGER NOT NULL,
  canal_id INTEGER NOT NULL,
  hilo_id INTEGER,
  persona_id INTEGER NOT NULL,
  creado_en TEXT NOT NULL DEFAULT (datetime('now')),
  resuelta_en TEXT
);
CREATE INDEX IF NOT EXISTS idx_chat_menc_persona ON chat_menciones (persona_id, resuelta_en);
CREATE INDEX IF NOT EXISTS idx_chat_menc_msj ON chat_menciones (mensaje_id);

CREATE TABLE IF NOT EXISTS chat_lecturas (
  persona_id INTEGER NOT NULL,
  canal_id INTEGER NOT NULL,
  ultimo_id INTEGER NOT NULL DEFAULT 0,
  actualizado_en TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (persona_id, canal_id)
);

CREATE TABLE IF NOT EXISTS chat_estado (
  clave TEXT PRIMARY KEY,
  n INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO chat_estado (clave, n) VALUES ('rev', 0);

-- Los celulares que ya tienen los avisos activados empiezan a recibir también los del chat.
UPDATE app_suscripciones SET tipos = json_insert(tipos, '$[#]', 'chat') WHERE json_valid(tipos) AND tipos NOT LIKE '%"chat"%';
