-- 094: circuito reservado de Machu Picchu en las líneas del pedido (opcional, solo para aclarar).
-- Aditiva. Guarda la ruta oficial: '1-A' … '3-D'. Vacío = sin aclarar; no bloquea nada.
ALTER TABLE ct_lineas ADD COLUMN circuito_mp TEXT;
