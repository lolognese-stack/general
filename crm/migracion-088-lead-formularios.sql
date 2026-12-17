-- Migración 088 (17/12/2026): formulario de pasajeros cruzado con un lead.
-- "Generar formulario" (Operación › Pipeline de ventas) crea una fila con un token; el cliente completa /f/<token>/
-- y el lead sale en la columna "Formulario completado", antes de "Seña pagada". Los datos de los viajeros van a
-- propuesta_pasajeros / propuesta_pasajeros_envio con slug "_f<id>" (cifrados, mismo borrado a los 30 días del viaje).
-- La tabla también se crea sola en el primer uso (functions/_lib/formulario-pasajeros.js); esto la deja registrada.
-- Aplicar: npx wrangler d1 execute crm-plantilla --remote --file crm/migracion-088-lead-formularios.sql

CREATE TABLE IF NOT EXISTS lead_formularios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token TEXT NOT NULL UNIQUE,
  lead_id INTEGER NOT NULL,
  personas INTEGER NOT NULL DEFAULT 1,
  viaje_inicio TEXT,
  origen TEXT NOT NULL DEFAULT 'link',   -- link | manual (mandó el pasaporte por WhatsApp)
  nota TEXT,
  creado_por TEXT,
  creado_en TEXT NOT NULL,
  abierto_en TEXT,
  completado_en TEXT,
  envios INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_lead_formularios_lead ON lead_formularios (lead_id);
