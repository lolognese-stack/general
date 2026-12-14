-- Migración 078: datos de cada pasajero para las entradas a Machu Picchu y el tren, pedidos al final de la propuesta.
-- Opcional: las Functions crean estas tablas solas la primera vez que llega un envío (CREATE TABLE IF NOT EXISTS en
-- functions/_lib/propuesta-pasajeros.js). Este archivo deja el esquema registrado y sirve para aplicarlas antes:
--   npx wrangler d1 execute crm-plantilla --remote --file crm/migracion-078-pasajeros-machu-picchu.sql
--
-- doc_numero y nacimiento se guardan cifrados (enc1:…, secret PASAPORTES_KEY) y se borran 30 días después del viaje.

CREATE TABLE IF NOT EXISTS propuesta_pasajeros (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL,                 -- propuesta (ct_propuestas.slug)
  orden INTEGER NOT NULL,             -- visitante 1..n
  procedencia TEXT NOT NULL,          -- extranjero | peruano | can | cusqueno | residente
  pais TEXT NOT NULL,
  tarifa TEXT NOT NULL,               -- general | estudiante | menor
  doc_tipo TEXT NOT NULL,             -- dni | die | pasaporte | ce
  doc_numero TEXT,                    -- cifrado
  nombre TEXT NOT NULL,
  apellido1 TEXT NOT NULL,
  apellido2 TEXT,
  nacimiento TEXT,                    -- YYYY-MM-DD, cifrado
  sexo TEXT NOT NULL,                 -- M | F
  correo TEXT,
  creado_en TEXT NOT NULL,
  actualizado_en TEXT NOT NULL,
  UNIQUE (slug, orden)
);

CREATE TABLE IF NOT EXISTS propuesta_pasajeros_envio (
  slug TEXT PRIMARY KEY,
  pasajeros INTEGER NOT NULL,         -- cuántos visitantes llegaron en el último envío
  cotizados INTEGER,                  -- pasajeros de la cotización
  terminos_version TEXT NOT NULL,     -- versión de los T&C que aceptó
  terminos_en TEXT NOT NULL,          -- cuándo los aceptó
  envios INTEGER NOT NULL DEFAULT 1,  -- cuántas veces envió (correcciones)
  viaje_inicio TEXT,
  viaje_fin TEXT,
  enviado_en TEXT NOT NULL,
  actualizado_en TEXT NOT NULL
);
