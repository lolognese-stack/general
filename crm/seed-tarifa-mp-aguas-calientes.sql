-- Tarifa: Machu Picchu desde Aguas Calientes (cliente con hotel propio) + tren Expedition a Ollantaytambo + transfer a Cusco. 14/12/2026.
-- Se puede volver a correr: borra y recarga solo las tarifas de este servicio. No toca otros servicios.
-- Aplicar: npx wrangler d1 execute crm-plantilla --remote --file crm/seed-tarifa-mp-aguas-calientes.sql
-- Costo por persona (USD) = bus Consettur 24 + entrada MP 2027 45 (S/163) + box lunch 8 + transfer Ollantaytambo-Cusco 14 + tren 75 por tramo (150 ida y vuelta, dato del usuario) + guía del grupo / pax.
-- Guía por grupo (dato del usuario): 1-4 pax 60, 5-6 pax 80, 7+ pax 120. En cada tramo se usa el grupo más chico del tramo (1,2,3,4,5,7 pax).
-- El margen (25%) lo suma el cotizador: acá va el neto.
-- Tren de vuelta (Lorenzo, 14/12/2026): USD 75 es el precio FINAL por persona, no el costo. Entra con 60 de base: 60 + 25% = 75.
-- Si cambia el margen del CRM, hay que recalcular esa base.
-- Estimados, sin confirmar con Álvaro: bus (revendedor 2022), lunch, transfer. Entrada: Excel de Álvaro y noticias 2027.

INSERT INTO ct_servicios (clave, nombre, ciudad, tipo, duracion, incluye, no_incluye, pax_min) VALUES ('paquete|aguas-calientes|machu-picchu-desde-aguas-calientes-tren-expedition-regreso-a-cusco', 'Machu Picchu desde Aguas Calientes (tren Expedition) + regreso a Cusco', 'Aguas Calientes', 'paquete', 'Día completo', 'Bus Consettur subida y bajada, entrada a Machu Picchu (incluye tarifa Sernanp), guía inglés-español, box lunch, tren Expedition Aguas Calientes - Ollantaytambo, transfer Ollantaytambo - Cusco', 'Hotel en Aguas Calientes, cenas, propinas', 1) ON CONFLICT (clave) DO UPDATE SET activo = 1;

DELETE FROM ct_tarifas WHERE servicio_id = (SELECT id FROM ct_servicios WHERE clave = 'paquete|aguas-calientes|machu-picchu-desde-aguas-calientes-tren-expedition-regreso-a-cusco');

INSERT INTO ct_tarifas (servicio_id, neto_cent, moneda, pax_desde, pax_hasta, temporada, vigente_desde, vigente_hasta, es_ilustrativa, fuente) VALUES
  ((SELECT id FROM ct_servicios WHERE clave = 'paquete|aguas-calientes|machu-picchu-desde-aguas-calientes-tren-expedition-regreso-a-cusco'), 21100, 'USD', 1, 1, 'todas', '2027-01-01', '2027-12-31', 0, 'Estimado 14/12/2026 (guía y tren: usuario; resto: preciario Álvaro y fuentes públicas)'),
  ((SELECT id FROM ct_servicios WHERE clave = 'paquete|aguas-calientes|machu-picchu-desde-aguas-calientes-tren-expedition-regreso-a-cusco'), 18100, 'USD', 2, 2, 'todas', '2027-01-01', '2027-12-31', 0, 'Estimado 14/12/2026 (guía y tren: usuario; resto: preciario Álvaro y fuentes públicas)'),
  ((SELECT id FROM ct_servicios WHERE clave = 'paquete|aguas-calientes|machu-picchu-desde-aguas-calientes-tren-expedition-regreso-a-cusco'), 17167, 'USD', 3, 3, 'todas', '2027-01-01', '2027-12-31', 0, 'Estimado 14/12/2026 (guía y tren: usuario; resto: preciario Álvaro y fuentes públicas)'),
  ((SELECT id FROM ct_servicios WHERE clave = 'paquete|aguas-calientes|machu-picchu-desde-aguas-calientes-tren-expedition-regreso-a-cusco'), 16600, 'USD', 4, 4, 'todas', '2027-01-01', '2027-12-31', 0, 'Estimado 14/12/2026 (guía y tren: usuario; resto: preciario Álvaro y fuentes públicas)'),
  ((SELECT id FROM ct_servicios WHERE clave = 'paquete|aguas-calientes|machu-picchu-desde-aguas-calientes-tren-expedition-regreso-a-cusco'), 16700, 'USD', 5, 6, 'todas', '2027-01-01', '2027-12-31', 0, 'Estimado 14/12/2026 (guía y tren: usuario; resto: preciario Álvaro y fuentes públicas)'),
  ((SELECT id FROM ct_servicios WHERE clave = 'paquete|aguas-calientes|machu-picchu-desde-aguas-calientes-tren-expedition-regreso-a-cusco'), 16814, 'USD', 7, NULL, 'todas', '2027-01-01', '2027-12-31', 0, 'Estimado 14/12/2026 (guía y tren: usuario; resto: preciario Álvaro y fuentes públicas)');
