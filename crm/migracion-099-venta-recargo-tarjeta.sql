-- Migración 099: al cargar la venta se marca si el total ya incluye el recargo por pago con tarjeta.
--
-- Es solo una marca: total_centavos es la plata que se cobra, tal como la cargó el usuario, y no se le suma ni resta nada.
-- NULL = sin marcar (ventas viejas y reservas de la web) · 0 = no incluye recargo · 6 = el total ya incluye el 6 %.
--
-- Aplicar ANTES de publicar el código:
--   npx wrangler d1 execute crm-plantilla --remote --file crm/migracion-099-venta-recargo-tarjeta.sql

ALTER TABLE ventas ADD COLUMN recargo_tarjeta_pct REAL;

-- La 069 sembró 5 %; el recargo real (cotizador y propuestas) es 6 %.
UPDATE op_config SET valor = '6', actualizado_en = datetime('now') WHERE clave = 'recargo_tarjeta_pct' AND valor = '5';
