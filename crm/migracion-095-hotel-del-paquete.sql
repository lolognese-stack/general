-- 095 (21/12/2026): cambiar el hotel que trae un paquete, en la línea del pedido (pedido 42: Luz Garden en vez del Vista).
-- Aditiva. JSON [{"orden": 0, "hotel_id": 31}]: orden = el de ct_servicio_hoteles (qué estadía del paquete). Vacío = el del paquete.
-- El precio de la línea suma la diferencia de tarifa entre el hotel nuevo y el del paquete (cotizar.js, cambioHotelPaquete).
ALTER TABLE ct_lineas ADD COLUMN hoteles_paquete TEXT;

-- El 224 (VS VIP + Maras y Moray + MP 2D/1N, desactivado) quedó en pedidos viejos sin su vínculo de hotel: duerme en el Vista, como el 2.
INSERT OR IGNORE INTO ct_servicio_hoteles (servicio_id, hotel_id, noches, orden) VALUES (224, 34, 1, 0);
