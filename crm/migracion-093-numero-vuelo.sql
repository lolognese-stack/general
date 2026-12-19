-- 093: número de vuelo en las líneas del pedido (vuelos y traslados al/desde el aeropuerto).
-- Aditiva. Va aparte de la aerolínea: "LATAM" + "LA2047".
ALTER TABLE ct_lineas ADD COLUMN numero_vuelo TEXT;
