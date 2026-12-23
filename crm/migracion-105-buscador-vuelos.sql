-- 105: buscador de vuelos (Google Flights por SerpApi).
-- Aditiva. El código la aplica solo si falta (ct-esquema-edad.js y vuelos.js); correrla a mano es opcional
-- (si la columna ya está, da "duplicate column").
-- vuelo_estimado = 1: el vuelo se eligió en el buscador y todavía NO está reservado (sale como tarifa estimativa).
-- NULL o 0 = como siempre: un vuelo con número y precio cuenta como reservado.
CREATE TABLE IF NOT EXISTS ct_vuelos_busquedas (clave TEXT PRIMARY KEY, vuelos TEXT NOT NULL, creado_ms INTEGER NOT NULL);
ALTER TABLE ct_lineas ADD COLUMN vuelo_estimado INTEGER;
