-- Pre-pedido día por día (15/12/2026). Ver docs/adr/0001-pre-pedido-explicito.md.
--   ct_pedidos.plan       = el Pre-pedido en JSON: { hoteles, nivel, paquete_web_id, dias: [{ dia, desde, hasta, medio, tours: [...] }] }
--   ct_rutas              = cómo se va de una ciudad a otra (medio, servicio del tarifario, estación/aeropuerto de cada punta)
--   ct_servicios.termina_en = ciudad donde el tour deja al pasajero, si no es la suya (Ruta del Sol termina en Puno)
--   ct_hoteles.estrellas  = lo que ve el cliente (3★/4★/5★); el Nivel (economico/confort/premium) es interno
-- Aditiva: no cambia ningún dato existente. Las columnas también las agrega ct-esquema-edad.js si faltan.

ALTER TABLE ct_pedidos ADD COLUMN plan TEXT;
ALTER TABLE ct_servicios ADD COLUMN termina_en TEXT;
ALTER TABLE ct_hoteles ADD COLUMN estrellas INTEGER;

CREATE TABLE IF NOT EXISTS ct_rutas (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  desde         TEXT NOT NULL,          -- una fila sirve para las dos direcciones
  hasta         TEXT NOT NULL,
  medio         TEXT NOT NULL CHECK (medio IN ('avion', 'bus', 'bus_turistico', 'tren', 'auto', 'propio')),
  servicio_id   INTEGER REFERENCES ct_servicios(id),   -- el tramo con precio (sin servicio: "A confirmar")
  punto_desde   TEXT,                   -- estación o aeropuerto del lado "desde" si no está en la ciudad (Ollantaytambo)
  punto_hasta   TEXT,                   -- ídem del lado "hasta" (Puno vuela por Juliaca)
  traslado_desde_id INTEGER REFERENCES ct_servicios(id),  -- traslado fijo de esa punta (si no, se busca por nombre)
  traslado_hasta_id INTEGER REFERENCES ct_servicios(id),
  nota          TEXT,
  activo        INTEGER NOT NULL DEFAULT 1,
  actualizado_en TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ct_rutas_par ON ct_rutas (desde, hasta);

-- Tren Ollantaytambo <-> Aguas Calientes: USD 75 por tramo y persona, precio final (Lorenzo, 14/12/2026).
INSERT OR IGNORE INTO ct_servicios (clave, nombre, ciudad, tipo, duracion, incluye, pax_min, precio_es_venta, activo)
  VALUES ('tren|cusco|tren-ollantaytambo-aguas-calientes', 'Tren Ollantaytambo ↔ Aguas Calientes', 'Cusco', 'tren', 'Por tramo', 'Tren turístico, un tramo', 1, 1, 1);
INSERT INTO ct_tarifas (servicio_id, neto_cent, moneda, pax_desde, pax_hasta, temporada, vigente_desde, vigente_hasta, es_ilustrativa, fuente)
  SELECT id, 7500, 'USD', 1, NULL, 'todas', '2026-11-01', '2027-12-31', 0, 'Lorenzo 14/12/2026: USD 75 por tramo, precio final'
  FROM ct_servicios WHERE clave = 'tren|cusco|tren-ollantaytambo-aguas-calientes'
    AND NOT EXISTS (SELECT 1 FROM ct_tarifas t JOIN ct_servicios s ON s.id = t.servicio_id WHERE s.clave = 'tren|cusco|tren-ollantaytambo-aguas-calientes');

-- Rutas base (se editan en Tarifario › Rutas).
INSERT OR IGNORE INTO ct_rutas (desde, hasta, medio, punto_desde, punto_hasta) VALUES
  ('Lima', 'Cusco', 'avion', NULL, NULL),
  ('Lima', 'Arequipa', 'avion', NULL, NULL),
  ('Lima', 'Puno', 'avion', NULL, 'Juliaca'),
  ('Lima', 'Puerto Maldonado', 'avion', NULL, NULL),
  ('Lima', 'Iquitos', 'avion', NULL, NULL),
  ('Cusco', 'Puerto Maldonado', 'avion', NULL, NULL),
  ('Cusco', 'Arequipa', 'avion', NULL, NULL),
  ('Cusco', 'Puno', 'bus_turistico', NULL, NULL),
  ('Cusco', 'Aguas Calientes', 'tren', 'Ollantaytambo', NULL),
  ('Arequipa', 'Puno', 'bus', NULL, NULL),
  ('Arequipa', 'Colca', 'auto', NULL, NULL),
  ('Lima', 'Paracas', 'bus', NULL, NULL),
  ('Lima', 'Ica', 'bus', NULL, NULL),
  ('Lima', 'Huaraz', 'bus', NULL, NULL);
UPDATE ct_rutas SET servicio_id = (SELECT id FROM ct_servicios WHERE nombre = 'Cusco - Puno Ruta del Sol 2D/1N' AND activo = 1), nota = 'Ruta del Sol'
  WHERE desde = 'Cusco' AND hasta = 'Puno' AND servicio_id IS NULL;
UPDATE ct_rutas SET servicio_id = (SELECT id FROM ct_servicios WHERE clave = 'tren|cusco|tren-ollantaytambo-aguas-calientes')
  WHERE desde = 'Cusco' AND hasta = 'Aguas Calientes' AND servicio_id IS NULL;

-- Termina en: confirmado contra el último paso de cada ficha (ct_web_dias.pasos), 15/12/2026.
UPDATE ct_servicios SET termina_en = 'Lima' WHERE termina_en IS NULL AND web_id IN ('paracas-ica-huacachina-2d-1n', 'trek-huayhuash-4d-3n');
UPDATE ct_servicios SET termina_en = 'Lima' WHERE termina_en IS NULL AND ciudad = 'Ica' AND (nombre LIKE '%desde Lima%' OR nombre LIKE '%SALIDA DESDE LIMA%');
UPDATE ct_servicios SET termina_en = 'Puno' WHERE termina_en IS NULL AND web_id IN ('ruta-del-sol-cusco-puno');
UPDATE ct_servicios SET termina_en = 'Puno' WHERE termina_en IS NULL AND nombre = 'Arequipa + Cañón del Colca + Puno + Lago Titicaca 4D/3N';
UPDATE ct_servicios SET termina_en = 'Cusco' WHERE termina_en IS NULL AND ciudad = 'Aguas Calientes' AND nombre LIKE '%regreso a Cusco%';

-- Estrellas: lo que dice el nombre del hotel ("Hotel 3★ Cusco"). El resto queda sin dato hasta cargarlo (la propuesta no muestra categoría sin estrellas).
UPDATE ct_hoteles SET estrellas = 3 WHERE estrellas IS NULL AND nombre LIKE '%3★%';
