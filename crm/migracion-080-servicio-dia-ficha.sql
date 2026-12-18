-- Un servicio puede ser UN día de una ficha de varios días: "Machu Picchu desde Aguas Calientes" es el día 2 de un 2D/1N.
-- Así la propuesta toma las fotos y el cronograma de ese día. (La columna también la agrega sola ct-esquema-edad.js.)
ALTER TABLE ct_servicios ADD COLUMN web_dia INTEGER;
UPDATE ct_servicios SET web_id = 'mapi-2d-1n-sin-ticket-de-ingreso', web_dia = 2
 WHERE clave = 'paquete|aguas-calientes|machu-picchu-desde-aguas-calientes-tren-expedition-regreso-a-cusco';
-- Traslados que faltaban en las reglas de viaje (propuestos por el sistema, sin validar por Álvaro).
INSERT OR IGNORE INTO ct_reglas (tipo, clave, datos, es_prueba) VALUES
  ('conexion', 'Cusco>Aguas Calientes', '{"horas":4,"dia_completo":false}', 1),
  ('conexion', 'Aguas Calientes>Cusco', '{"horas":4,"dia_completo":false}', 1);
