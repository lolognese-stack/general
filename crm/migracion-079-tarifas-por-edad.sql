-- Migración 079: tarifas por edad en el cotizador interno.
-- Opcional: las Functions agregan estas columnas solas la primera vez (functions/_lib/ct-esquema-edad.js, mira PRAGMA table_info).
-- Este archivo deja el esquema registrado y sirve para aplicarlo antes del deploy:
--   npx wrangler d1 execute crm-plantilla --remote --file crm/migracion-079-tarifas-por-edad.sql
-- (Si una columna ya existe, esa línea falla con "duplicate column name": es inofensivo, seguí con las demás.)

-- Pedido: adultos + la edad de cada menor (JSON, ej. [7, 1]). `pasajeros` sigue siendo el total (adultos + menores).
ALTER TABLE ct_pedidos ADD COLUMN adultos INTEGER;
ALTER TABLE ct_pedidos ADD COLUMN menores TEXT;

-- Tarifa de menor: vale para edad_desde..edad_hasta (NULL = sin límite). pct_adulto = % de la tarifa de adulto (si no, neto_cent es el monto).
ALTER TABLE ct_tarifas ADD COLUMN edad_desde INTEGER;
ALTER TABLE ct_tarifas ADD COLUMN edad_hasta INTEGER;
ALTER TABLE ct_tarifas ADD COLUMN pct_adulto REAL;

-- Línea: cuánto paga cada categoría (JSON) y el aviso cuando falta la tarifa de menor.
ALTER TABLE ct_lineas ADD COLUMN desglose TEXT;
ALTER TABLE ct_lineas ADD COLUMN aviso_edad TEXT;
