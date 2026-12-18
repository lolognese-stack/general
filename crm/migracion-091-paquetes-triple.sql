-- 091 (18/12/2026): tarifa triple en los paquetes que están en base doble.
-- Qué hotel duerme cada paquete y cuántas noches; si al grupo le toca una triple, cotizar.js (ajusteTriple)
-- le baja a esos 3 pasajeros, por noche, (DBL / 2) − (TPL / 3) de ese hotel. La ganancia no cambia.
-- Noches tomadas de lo que paga cada tarifa (18/12: la diferencia simple − doble = noches de Auri × 16 USD).
CREATE TABLE IF NOT EXISTS ct_servicio_hoteles (
  servicio_id INTEGER NOT NULL REFERENCES ct_servicios(id),
  hotel_id    INTEGER NOT NULL REFERENCES ct_hoteles(id),
  noches      INTEGER NOT NULL,
  orden       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (servicio_id, orden)
);
ALTER TABLE ct_lineas ADD COLUMN ajuste_hab TEXT;

-- 25 Hotel 3★ Lima · 32 Hotel Boutique Auri (Cusco) · 34 Hotel Vista Machupicchu (Aguas Calientes)
INSERT OR REPLACE INTO ct_servicio_hoteles (servicio_id, hotel_id, noches, orden) VALUES
  (2,   34, 1, 0),                  -- Machu Picchu Conexión 2D/1N
  (73,  34, 1, 0),                  -- Machu Picchu 2D/1N Vistadome VIP + hotel
  (75,  34, 1, 0),                  -- Machu Picchu 2D/1N Vistadome Observatory + hotel
  (204, 32, 4, 0),                  -- Cusco Tradicional 5D/4N
  (205, 32, 5, 0),                  -- Cusco Intrépido 6D/5N
  (206, 32, 4, 0),                  -- Cusco – Puno: Ruta del Sol 6D/5N (la noche de Puno no tiene hotel con tarifa)
  (207, 32, 5, 0),                  -- Wonder Travel 6D/5N
  (208, 32, 6, 0), (208, 34, 1, 1), -- Cusco Legendario 7D/6N (con la Conexión)
  (209, 32, 7, 0),                  -- Desafío Tierra Inka 8D/7N
  (88,  32, 7, 0),                  -- Full Aventura por Cusco 8D/7N
  (83,  32, 4, 0),                  -- Cusco Trekero Inka 8D/7N (3 noches de campamento)
  (84,  25, 3, 0), (84, 32, 6, 1),  -- Perú 360° 12D/11N
  (203, 25, 3, 0), (203, 32, 4, 1), -- Perú Aire, Mar y Tierra 11D/10N
  (90,  25, 2, 0), (90, 32, 9, 1), (90, 34, 1, 2);  -- Perú por Aire, Mar y Tierra 15D/14N (con la Conexión)
INSERT OR REPLACE INTO ct_servicio_hoteles (servicio_id, hotel_id, noches, orden)
  SELECT id, 32, 6, 0 FROM ct_servicios WHERE clave = 'paquete|cusco|9d8n-cusco-completo'
  UNION ALL SELECT id, 34, 1, 1 FROM ct_servicios WHERE clave = 'paquete|cusco|9d8n-cusco-completo';
