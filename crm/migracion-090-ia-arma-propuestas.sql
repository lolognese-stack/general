-- Migración 090 (18/12/2026): la IA arma pedidos y propuestas sola (Plan B, parte 2).
-- Ver functions/_lib/ia-armado.js (armado en el CRM) y setter-worker/src/agente/preguntas.js (preguntas numeradas del bot).
-- Todo queda APAGADO: se prende con  UPDATE setter_config SET valor = '1' WHERE clave = 'ia_arma_propuestas';
-- Aplicar: npx wrangler d1 execute crm-plantilla --remote --file crm/migracion-090-ia-arma-propuestas.sql

-- Propuesta armada por la IA: mientras ia_pendiente = 1 el cliente ve el aviso de IA arriba, "Precio estimado"
-- y Reservar bloqueado. Al aprobarla un agente se pone en 0 y la misma página se ve normal (no se rearma).
ALTER TABLE ct_propuestas ADD COLUMN ia_pendiente INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ct_propuestas ADD COLUMN ia_armada_en TEXT;     -- cuándo la armó la IA (ISO)
ALTER TABLE ct_propuestas ADD COLUMN ia_enviada_en TEXT;    -- cuándo se le mandó sola al cliente (madrugada); NULL = no se mandó
ALTER TABLE ct_propuestas ADD COLUMN aprobada_por TEXT;
ALTER TABLE ct_propuestas ADD COLUMN aprobada_en TEXT;
CREATE INDEX IF NOT EXISTS idx_ct_propuestas_ia ON ct_propuestas (ia_pendiente);

-- Interruptor general (apagado) y aviso de las 9.
INSERT OR IGNORE INTO setter_config (clave, valor, actualizado_en) VALUES
  ('ia_arma_propuestas', '0', datetime('now'));

-- Un armado por chat del bot: las preguntas numeradas que faltan y el avance del armado.
-- estado: preguntando (el bot pregunta lo que falta) → completo (tiene todo, espera al armado)
--         → armando → armada (propuesta lista) | error (quedó para una persona, chat en rojo)
CREATE TABLE IF NOT EXISTS ia_armados (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  conversacion_id  INTEGER NOT NULL UNIQUE,   -- wa_conversaciones.id
  lead_id          INTEGER,
  estado           TEXT NOT NULL DEFAULT 'preguntando',
  campo            TEXT,                      -- la pregunta que se le hizo y espera respuesta (fecha, dias, personas, destinos, hotel, menores, edades)
  respuestas_json  TEXT NOT NULL DEFAULT '{}',-- lo que contestó con número o texto corto (sin IA)
  datos_json       TEXT,                      -- datos finales usados para el plan (respuestas + formulario + lectura del chat)
  pedido_id        INTEGER,
  propuesta_id     INTEGER,
  paso             TEXT,                      -- dónde va el armado: datos | pedido | propuesta | envio
  error            TEXT,
  intentos         INTEGER NOT NULL DEFAULT 0,
  creado_en        TEXT NOT NULL,
  actualizado_en   TEXT NOT NULL,
  completo_en      TEXT,
  armada_en        TEXT
);
CREATE INDEX IF NOT EXISTS idx_ia_armados_estado ON ia_armados (estado);
CREATE INDEX IF NOT EXISTS idx_ia_armados_lead ON ia_armados (lead_id);

-- Tokens que gasta la IA por lead (para medir el costo de armar solo). uso: lectura_chat | textos_propuesta
CREATE TABLE IF NOT EXISTS ia_tokens (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id          INTEGER,
  conversacion_id  INTEGER,
  propuesta_id     INTEGER,
  uso              TEXT NOT NULL,
  modelo           TEXT,
  entrada          INTEGER NOT NULL DEFAULT 0,
  salida           INTEGER NOT NULL DEFAULT 0,
  creado_en        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ia_tokens_lead ON ia_tokens (lead_id);
