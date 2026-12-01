-- Migración 071: app del celular (PWA) y sus notificaciones (Web Push).
-- Cada celular que activa las notificaciones queda en app_suscripciones. Las notificaciones viajan
-- vacías: el celular, al recibirlas, pide sus avisos pendientes (app_avisos) con su endpoint.
-- app_estado guarda hasta dónde se revisó (último mensaje del Inbox, última alerta de propuestas, último diario).
-- Aplicar: npx wrangler d1 execute crm-plantilla --remote --file crm/migracion-071-app-celular.sql

CREATE TABLE IF NOT EXISTS app_suscripciones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT,
  auth TEXT,
  usuario TEXT,                    -- nombre elegido en el celular (Lorenzo, Álvaro, un guía…)
  rol TEXT NOT NULL,               -- admin | cliente | cotizador | operativo
  tipos TEXT NOT NULL DEFAULT '["inbox","propuesta","cobros","servicios"]',
  dispositivo TEXT,
  creado_en TEXT NOT NULL DEFAULT (datetime('now')),
  actualizado_en TEXT NOT NULL DEFAULT (datetime('now')),
  ultimo_ok_en TEXT,
  fallos INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS app_avisos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  suscripcion_id INTEGER NOT NULL,
  tipo TEXT NOT NULL,              -- inbox | propuesta | cobros | servicios | prueba
  titulo TEXT NOT NULL,
  texto TEXT,
  url TEXT,
  tag TEXT,
  creado_en TEXT NOT NULL DEFAULT (datetime('now')),
  entregado_en TEXT
);
CREATE INDEX IF NOT EXISTS idx_app_avisos_pend ON app_avisos (suscripcion_id, entregado_en);

CREATE TABLE IF NOT EXISTS app_estado (
  clave TEXT PRIMARY KEY,
  valor TEXT,
  actualizado_en TEXT NOT NULL DEFAULT (datetime('now'))
);
-- Arranca desde lo que ya hay: no se notifica el historial.
INSERT OR IGNORE INTO app_estado (clave, valor) VALUES ('ultimo_mensaje', (SELECT COALESCE(MAX(id), 0) FROM wa_mensajes));
INSERT OR IGNORE INTO app_estado (clave, valor) VALUES ('ultima_alerta', (SELECT COALESCE(MAX(id), 0) FROM propuesta_alertas));
