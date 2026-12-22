-- Migración 100: número corto de cada venta (#1, #2, #3…), en el orden en que se cargaron.
--
-- ventas.nro es el "#" que se ve en Ventas y Operación. El código LL-año-0001 (ventas.numero) sigue igual en los documentos.
-- Lo ponen los triggers, así vale para cualquier camino que cree una venta (panel, cotización, propuesta, web):
--   · una venta cargada por el equipo recibe su número al crearse;
--   · una reserva que entra sola (web o propuesta) lo recibe recién cuando se cobra la seña: los carritos abandonados no gastan números;
--   · un agregado (venta_padre_id) no gasta número: se muestra con el de su venta principal.
--
-- Aplicar ANTES de publicar el código (una sola vez):
--   npx wrangler d1 execute crm-plantilla --remote --file crm/migracion-100-venta-nro.sql

ALTER TABLE ventas ADD COLUMN nro INTEGER;

UPDATE ventas SET nro = (
  SELECT COUNT(*) FROM ventas o
  WHERE o.venta_padre_id IS NULL AND (o.origen NOT IN ('web', 'propuesta') OR o.estado IN ('sena_pagada', 'confirmada', 'pagada', 'finalizada'))
    AND (o.creado_en < ventas.creado_en OR (o.creado_en = ventas.creado_en AND o.id <= ventas.id)))
WHERE venta_padre_id IS NULL AND (origen NOT IN ('web', 'propuesta') OR estado IN ('sena_pagada', 'confirmada', 'pagada', 'finalizada'));

CREATE UNIQUE INDEX IF NOT EXISTS idx_ventas_nro ON ventas (nro);

CREATE TRIGGER IF NOT EXISTS ventas_nro_alta AFTER INSERT ON ventas
WHEN NEW.nro IS NULL AND NEW.venta_padre_id IS NULL
  AND (NEW.origen NOT IN ('web', 'propuesta') OR NEW.estado IN ('sena_pagada', 'confirmada', 'pagada', 'finalizada'))
BEGIN
  UPDATE ventas SET nro = (SELECT COALESCE(MAX(nro), 0) + 1 FROM ventas) WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS ventas_nro_cobrada AFTER UPDATE OF estado ON ventas
WHEN NEW.nro IS NULL AND NEW.venta_padre_id IS NULL AND NEW.estado IN ('sena_pagada', 'confirmada', 'pagada', 'finalizada')
BEGIN
  UPDATE ventas SET nro = (SELECT COALESCE(MAX(nro), 0) + 1 FROM ventas) WHERE id = NEW.id;
END;
