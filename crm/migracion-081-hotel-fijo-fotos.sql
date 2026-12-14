-- Migración 081: hotel fijo por ciudad, fotos y servicios del hotel para la propuesta, ganancia en tarifas de hotel.
-- No hace falta correrla a mano: functions/_lib/ct-esquema-edad.js agrega estas columnas la primera vez que corre el cotizador.
-- Aplicar igual (opcional): npx wrangler d1 execute crm-plantilla --remote --file crm/migracion-081-hotel-fijo-fotos.sql
ALTER TABLE ct_hoteles ADD COLUMN todas_las_noches INTEGER;   -- 1 = se usa en TODAS las noches de su ciudad, sea cual sea la categoría pedida
ALTER TABLE ct_hoteles ADD COLUMN fotos TEXT;                 -- JSON: ["https://...webp", ...] (la primera es la portada en la propuesta)
ALTER TABLE ct_hoteles ADD COLUMN servicios TEXT;             -- uno por línea, se listan en la ficha del hotel de la propuesta
ALTER TABLE ct_hotel_tarifas ADD COLUMN ganancia_cent INTEGER CHECK (ganancia_cent IS NULL OR ganancia_cent >= 0); -- por habitación y noche, en la moneda de la tarifa
