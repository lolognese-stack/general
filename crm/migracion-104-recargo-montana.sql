-- 104: recargo por montaña en Machu Picchu (rutas 1-A y 3-A): USD 10 por persona.
-- Aditiva. Guarda cuánto lleva sumado la línea, en centavos de USD. NULL = nunca se calculó (no toca precios a mano viejos).
-- La agrega sola functions/_lib/ct-esquema-edad.js si falta; correrla a mano es opcional (si ya está, da "duplicate column").
ALTER TABLE ct_lineas ADD COLUMN recargo_mp_cent INTEGER;
