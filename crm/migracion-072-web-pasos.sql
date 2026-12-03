-- Pasos de cada día de las fichas de la web (hora, título, texto, foto): el "hora por hora" del itinerario y la propuesta.
-- Antes solo se guardaban los títulos juntos en `relato` y solo para paquetes; ahora también tours.
ALTER TABLE ct_web_dias ADD COLUMN pasos TEXT;
