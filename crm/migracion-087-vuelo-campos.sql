-- 087: vuelos con aerolínea y horas de salida y llegada (selector de hora en el panel, no texto libre).
-- Aditiva. `horario` sigue existiendo y para los vuelos se arma solo con las dos horas ("08:00 a 13:00"),
-- así el Excel, el itinerario y la propuesta lo siguen leyendo igual.
ALTER TABLE ct_lineas ADD COLUMN aerolinea TEXT;
ALTER TABLE ct_lineas ADD COLUMN hora_salida TEXT;
ALTER TABLE ct_lineas ADD COLUMN hora_llegada TEXT;

-- Los vuelos que ya tenían el horario escrito como "HH:MM a HH:MM" pasan a las dos horas.
UPDATE ct_lineas
SET hora_salida = substr(horario, 1, 5), hora_llegada = substr(horario, 9, 5)
WHERE horario GLOB '[0-2][0-9]:[0-5][0-9] a [0-2][0-9]:[0-5][0-9]'
  AND (lower(descripcion) LIKE 'vuelo%' OR lower(descripcion) LIKE 'avion%' OR lower(descripcion) LIKE 'avión%');
-- Con la hora de un dígito ("8:00 a 13:00").
UPDATE ct_lineas
SET hora_salida = '0' || substr(horario, 1, 4), hora_llegada = substr(horario, 8, 5)
WHERE hora_salida IS NULL AND horario GLOB '[0-9]:[0-5][0-9] a [0-2][0-9]:[0-5][0-9]'
  AND (lower(descripcion) LIKE 'vuelo%' OR lower(descripcion) LIKE 'avion%' OR lower(descripcion) LIKE 'avión%');
