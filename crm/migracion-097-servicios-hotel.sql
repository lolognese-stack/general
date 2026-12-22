-- 097 (21/12/2026): servicios de cada hotel, uno por renglón. En la propuesta salen como checklist ✓ debajo del nombre,
-- las noches y la primera frase de la descripción. Aditiva (ct-esquema-edad.js también la agrega si falta).
-- Aplicar: npx wrangler d1 execute crm-plantilla --remote --file crm/migracion-097-servicios-hotel.sql
ALTER TABLE ct_hoteles ADD COLUMN servicios TEXT;

-- Carga inicial: lo que ya dice la descripción de cada hotel real, partido en renglones (sin agregar nada que no diga).
-- Solo si el hotel todavía no tiene servicios cargados.
UPDATE ct_hoteles SET servicios = 'Desayuno continental todos los días (de 06:00 a 09:00)
Wifi gratis en las habitaciones y las áreas comunes
Baño privado
Secador de pelo
Televisor
Limpieza diaria
Recepción las 24 horas
Jardín
Ayuda para coordinar actividades y entradas
Lavandería (con costo adicional)' WHERE id = 32 AND nombre = 'Hotel Boutique Auri' AND servicios IS NULL;

UPDATE ct_hoteles SET servicios = 'Desayuno diario incluido
Wifi gratis en todo el hotel
Baño privado
Televisión por cable
Calefacción
Ropa de cama y toallas
Recepción las 24 horas
Limpieza diaria
Guardado de equipaje
Conserjería
Restaurante y cafetería
Lavandería, cama adicional y traslado al aeropuerto (con costo extra, se coordinan antes)' WHERE id = 33 AND nombre = 'Hotel Polo San Sebastián' AND servicios IS NULL;

UPDATE ct_hoteles SET servicios = 'Desayuno diario incluido
Piscina al aire libre
Terraza y áreas comunes
Baño privado con ducha
Televisión por cable
Caja de seguridad
Wifi (la señal puede variar según la habitación)
Recepción continua
Guardado de equipaje
Limpieza de habitaciones
Información turística' WHERE id = 34 AND nombre = 'Hotel Vista Machupicchu' AND servicios IS NULL;

UPDATE ct_hoteles SET servicios = 'Desayuno incluido
Wifi en todo el hotel
Baño privado
Aire acondicionado
Ventanas antirruido
Televisión
Artículos de tocador
Recepción y room service las 24 horas
Estacionamiento
Sala de reuniones
Minibar y plancha a pedido' WHERE id = 35 AND nombre = 'Hotel El Tambo 2' AND servicios IS NULL;
