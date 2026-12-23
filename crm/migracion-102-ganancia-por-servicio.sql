-- Migración 102: la ganancia de una venta, servicio por servicio (el "Excel" de Finanzas › Mis ganancias).
--
-- Tabla propia por lo mismo que la 101: solo la lee el administrador. No toca la cotización ni el costo de los servicios.
-- La suma de estas filas se guarda en venta_ganancias, que es la que usan los totales y Cómo voy.
--
-- Aplicar ANTES de publicar el código (se puede repetir):
--   npx wrangler d1 execute crm-plantilla --remote --file crm/migracion-102-ganancia-por-servicio.sql

CREATE TABLE IF NOT EXISTS venta_servicio_ganancias (
  venta_id    TEXT NOT NULL,
  servicio_id INTEGER NOT NULL,      -- venta_servicios.id · 0 = la diferencia entre el total de la venta y sus servicios
  monto_cent  INTEGER NOT NULL,      -- USD, de todo el grupo; puede ser negativo (un servicio a pérdida o un descuento)
  PRIMARY KEY (venta_id, servicio_id)
);
