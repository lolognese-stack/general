-- Migración 103: ganancia general (precio menos costo) además de la ganancia del dueño, que arranca en el 50 %.
--
-- El costo escrito a mano no se guarda aparte: es precio - general_cent. NULL = todavía no se sabe.
-- No cambia nada de lo ya cargado: lo que había en monto_cent sigue siendo "Mi ganancia".
--
-- Aplicar UNA vez, ANTES de publicar el código (si se repite, da "duplicate column name" y no cambia nada):
--   npx wrangler d1 execute crm-plantilla --remote --file crm/migracion-103-ganancia-general.sql

ALTER TABLE venta_ganancias ADD COLUMN general_cent INTEGER;
ALTER TABLE venta_servicio_ganancias ADD COLUMN general_cent INTEGER;
