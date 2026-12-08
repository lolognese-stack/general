-- Migración 077: chat del equipo, fases 4 y 5. Avisos del sistema, tareas desde un mensaje y adjuntos.
-- Aplicar: npx wrangler d1 execute crm-plantilla --remote --file crm/migracion-077-equipo-avisos-tareas-archivos.sql

-- Avisos del sistema ya publicados, para no repetirlos: el lead caliente se anuncia una sola vez (clave = id del lead)
-- y la propuesta vista varias veces en el día actualiza el mismo mensaje (clave = slug:día, n = cuántas veces).
CREATE TABLE IF NOT EXISTS chat_avisos (
  clase TEXT NOT NULL,
  clave TEXT NOT NULL,
  mensaje_id INTEGER,
  n INTEGER NOT NULL DEFAULT 1,
  actualizado_en TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (clase, clave)
);

-- Una tarea de Operación puede haber nacido de un mensaje del chat. Es la misma fila: cerrarla en un lado la cierra en el otro.
ALTER TABLE op_tareas ADD COLUMN chat_mensaje_id INTEGER;
ALTER TABLE op_tareas ADD COLUMN pedido_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_op_tareas_chat ON op_tareas (chat_mensaje_id);

-- Adjuntos del chat, en base64 dentro de la base (no hay disco aparte). Las imágenes llegan ya achicadas por el navegador.
CREATE TABLE IF NOT EXISTS chat_archivos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mensaje_id INTEGER NOT NULL,
  nombre TEXT NOT NULL,
  mime TEXT NOT NULL,
  tamano INTEGER NOT NULL,          -- bytes del archivo (no del base64)
  ancho INTEGER,
  alto INTEGER,
  datos TEXT NOT NULL,              -- base64
  creado_en TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_chat_archivos_msj ON chat_archivos (mensaje_id);
