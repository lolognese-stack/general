-- Migración 099: al crear la venta se marca si lleva el recargo por pago con tarjeta.
--
-- NULL = sin marcar (ventas viejas y reservas de la web: decide el medio de cada pago, como siempre)
-- 0    = sin recargo · 6 = se le suma 6 % a lo que paga con tarjeta.
-- total_centavos sigue siendo el precio del viaje SIN recargo; lo cobrado de más va en venta_pagos.recargo_centavos.
--
-- Aplicar ANTES de publicar el código:
--   npx wrangler d1 execute crm-plantilla --remote --file crm/migracion-099-venta-recargo-tarjeta.sql

ALTER TABLE ventas ADD COLUMN recargo_tarjeta_pct REAL;

-- La 069 sembró 5 %; el recargo real (cotizador y propuestas) es 6 %.
UPDATE op_config SET valor = '6', actualizado_en = datetime('now') WHERE clave = 'recargo_tarjeta_pct' AND valor = '5';
