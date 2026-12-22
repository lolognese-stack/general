-- Migración 098: Objetivos = proyección a 4 meses (reemplaza el programa de 90 días de OT en la pantalla).
--
-- Embudo de Luna Llena: Consulta (chat nuevo de WhatsApp) → Pedido (ct_pedidos) → Calificado (primera propuesta
-- enviada) → Reserva (venta con seña). Reglas en functions/_lib/proyeccion.js.
--
-- programa / semanas / ajustes (migración 018) quedan en la base sin uso.
--
-- Aplicar: npx wrangler d1 execute crm-plantilla --remote --file crm/migracion-098-proyeccion.sql

-- Cada "Guardar como plan" es una fila nueva; la vigente es la última con vigente = 1.
CREATE TABLE IF NOT EXISTS proyecciones (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  inicio        TEXT NOT NULL,              -- YYYY-MM: mes 1 del plan
  partida_json  TEXT NOT NULL,              -- {consultas, pct_pedido, pct_calificado, pct_reserva} (últimos 30 días, editable)
  meta_json     TEXT NOT NULL,              -- {reservas_mes4, ganancia_reserva, pct_pedido, pct_calificado, pct_reserva, cac_max, costo_consulta, pesos:{muy,probable,poco,no}}
  escalera_json TEXT NOT NULL,              -- [{mes, consultas, pedidos, calificados, reservas, ganancia, presupuesto}] x4, foto al guardar
  nota          TEXT,
  vigente       INTEGER NOT NULL DEFAULT 1,
  creada_por    TEXT,
  creada_en     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_proyecciones_vigente ON proyecciones (vigente, id DESC);

-- Otros gastos de marketing (OT, editores, herramientas). El gasto de anuncios sale de anuncios_dia.
CREATE TABLE IF NOT EXISTS gastos_marketing (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  mes       TEXT NOT NULL,                  -- YYYY-MM
  concepto  TEXT NOT NULL,
  monto_usd REAL NOT NULL CHECK (monto_usd >= 0),
  creado_en TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_gastos_marketing_mes ON gastos_marketing (mes);

-- Calificado = primera vez que el pedido pasó a 'enviada' (publicar la propuesta lo hace; cambiarEstado lo marca).
ALTER TABLE ct_pedidos ADD COLUMN propuesta_en TEXT;
-- Probabilidad de reservar: la pone SOLO una persona, recién con propuesta enviada. muy | probable | poco | no
ALTER TABLE ct_pedidos ADD COLUMN probabilidad TEXT CHECK (probabilidad IS NULL OR probabilidad IN ('muy', 'probable', 'poco', 'no'));
ALTER TABLE ct_pedidos ADD COLUMN probabilidad_por TEXT;
ALTER TABLE ct_pedidos ADD COLUMN probabilidad_en TEXT;
UPDATE ct_pedidos SET propuesta_en = (SELECT min(creado_en) FROM ct_pedido_estados e WHERE e.pedido_id = ct_pedidos.id AND e.estado = 'enviada')
  WHERE propuesta_en IS NULL;

-- Consulta = chat 1 a 1 cuyo primer mensaje cae en el mes. Se guarda al ingerir (waweb.js) para no recorrer mensajes.
ALTER TABLE waweb_chats ADD COLUMN primer_ts INTEGER;   -- seg epoch del primer mensaje conocido
UPDATE waweb_chats SET primer_ts = (SELECT min(ts) FROM waweb_mensajes m WHERE m.jid = waweb_chats.jid) WHERE primer_ts IS NULL;
CREATE INDEX IF NOT EXISTS idx_waweb_chats_primer ON waweb_chats (primer_ts) WHERE es_grupo = 0;
