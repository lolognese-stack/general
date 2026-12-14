-- Hotel Luz Garden (Aguas Calientes): se usa en TODAS las noches en Aguas Calientes. 14/12/2026.
-- Fuente: "TARIFAS HOTELES LUNA LLENA EIRL 2027" (Excel que mandó el usuario) + 4 fotos + lista de servicios.
-- Requiere las columnas de la migración 081 (las agrega solo el CRM al abrir el cotizador; o correr antes crm/migracion-081-hotel-fijo-fotos.sql).
-- Aplicar: npx wrangler d1 execute crm-plantilla --remote --file crm/seed-hotel-luz-garden.sql
-- Se puede volver a correr: actualiza el hotel y recarga solo sus tarifas.
--
-- Lectura del Excel: "tarifa habitación" = lo que cobra el hotel por habitación y noche (costo);
-- "ganancia estimada" S/ 35 = lo que suma Luna Llena. Se carga como precio de VENTA (costo + 35) con ganancia 35,
-- así el cotizador no le suma el margen general (25%) encima.
--   Simple       S/ 200 + 35 = S/ 235
--   Doble        S/ 240 + 35 = S/ 275  (se toma la matrimonial, S/ 240; la doble twin es S/ 230. El cotizador no distingue twin de matrimonial)
--   Triple       S/ 300 + 35 = S/ 335
-- Suite Jr y Suite VIP: sin tarifa en el Excel, no se cargan.
-- Vigencia: el Excel dice 2027; se usa también para diciembre 2026.

INSERT INTO ct_hoteles (clave, ciudad, categoria, nombre, es_ilustrativo, precio_es_venta, activo, todas_las_noches, fotos, servicios)
VALUES ('aguas-calientes|confort|luz-garden', 'Aguas Calientes', 'confort', 'Luz Garden', 0, 1, 1, 1,
  '["https://crm-plantilla.pages.dev/p-assets/hoteles/luz-garden-1.webp","https://crm-plantilla.pages.dev/p-assets/hoteles/luz-garden-2.webp","https://crm-plantilla.pages.dev/p-assets/hoteles/luz-garden-3.webp","https://crm-plantilla.pages.dev/p-assets/hoteles/luz-garden-4.webp"]',
  'Desayuno buffet (aprox. 5:30 a 8:30 a. m.)
Wi-Fi gratis en habitaciones y zonas comunes
Baño privado con ducha y agua caliente
TV por cable
Limpieza diaria
Recepción y atención al huésped
Ascensor
Habitaciones familiares
Servicio a la habitación')
ON CONFLICT (clave) DO UPDATE SET nombre = excluded.nombre, ciudad = excluded.ciudad, es_ilustrativo = 0, precio_es_venta = 1, activo = 1,
  todas_las_noches = 1, fotos = excluded.fotos, servicios = excluded.servicios, actualizado_en = datetime('now');

DELETE FROM ct_hotel_tarifas WHERE hotel_id = (SELECT id FROM ct_hoteles WHERE clave = 'aguas-calientes|confort|luz-garden');

INSERT INTO ct_hotel_tarifas (hotel_id, habitacion, neto_cent, moneda, temporada, vigente_desde, vigente_hasta, es_ilustrativa, fuente, ganancia_cent) VALUES
  ((SELECT id FROM ct_hoteles WHERE clave = 'aguas-calientes|confort|luz-garden'), 'SGL', 23500, 'PEN', 'todas', '2026-12-01', '2027-12-31', 0, 'Tarifas hoteles Luna Llena EIRL 2027 (Excel, 14/12/2026)', 3500),
  ((SELECT id FROM ct_hoteles WHERE clave = 'aguas-calientes|confort|luz-garden'), 'DBL', 27500, 'PEN', 'todas', '2026-12-01', '2027-12-31', 0, 'Tarifas hoteles Luna Llena EIRL 2027 (Excel, 14/12/2026)', 3500),
  ((SELECT id FROM ct_hoteles WHERE clave = 'aguas-calientes|confort|luz-garden'), 'TPL', 33500, 'PEN', 'todas', '2026-12-01', '2027-12-31', 0, 'Tarifas hoteles Luna Llena EIRL 2027 (Excel, 14/12/2026)', 3500);
