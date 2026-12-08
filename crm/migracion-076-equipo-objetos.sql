-- Migración 076: chat del equipo, fase 2. Hilo por objeto (pedido, lead, viaje) y pedidos de aprobación.
-- Aplicar: npx wrangler d1 execute crm-plantilla --remote --file crm/migracion-076-equipo-objetos.sql

-- Un mensaje raíz puede ser "la conversación de" un pedido, un lead o un viaje. Una sola raíz por objeto.
ALTER TABLE chat_mensajes ADD COLUMN objeto_tipo TEXT;   -- pedido | lead | venta
ALTER TABLE chat_mensajes ADD COLUMN objeto_id TEXT;
-- Una respuesta de un hilo que además se muestra en el canal (la tarjeta de aprobación; después, los avisos del sistema).
ALTER TABLE chat_mensajes ADD COLUMN en_canal INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_msj_objeto ON chat_mensajes (objeto_tipo, objeto_id) WHERE objeto_tipo IS NOT NULL AND hilo_id IS NULL;

-- El registro de cada pedido de aprobación: quién pidió, a quién, sobre qué versión y cómo terminó.
-- El estado del pedido y de la cotización siguen viviendo en ct_pedidos y ct_cotizaciones: esto no es otra verdad.
CREATE TABLE IF NOT EXISTS chat_aprobaciones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mensaje_id INTEGER,               -- la tarjeta en el chat
  pedido_id INTEGER NOT NULL,
  cotizacion_id INTEGER NOT NULL,
  version INTEGER NOT NULL,
  huella TEXT,                      -- versión + total + pendientes al pedirla: para avisar "cambió desde que se pidió"
  pedida_por_id INTEGER NOT NULL,
  pedida_por TEXT NOT NULL,
  pedida_a_id INTEGER NOT NULL,
  pedida_a TEXT NOT NULL,
  nota TEXT,
  urgente INTEGER NOT NULL DEFAULT 0,
  estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'aprobada', 'cambios', 'reemplazada')),
  resuelta_por TEXT,
  resuelta_en TEXT,
  motivo TEXT,                      -- qué cambios pidió
  total_cent INTEGER,               -- lo que valía al resolverse (la tarjeta cerrada no vuelve a calcular)
  pp_cent INTEGER,
  creado_en TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_chat_aprob_a ON chat_aprobaciones (pedida_a_id, estado);
CREATE INDEX IF NOT EXISTS idx_chat_aprob_cot ON chat_aprobaciones (cotizacion_id, estado);
CREATE INDEX IF NOT EXISTS idx_chat_aprob_pedido ON chat_aprobaciones (pedido_id, estado);
