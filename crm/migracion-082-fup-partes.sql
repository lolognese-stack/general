-- Migración 082: el seguimiento de las 23 h sale en 3 mensajes (saludo, preguntas, "cuéntame").
-- partes = cuántos ya salieron: si el WhatsApp se corta a mitad, sigue por el que falta y no repite.
-- Aplicar: npx wrangler d1 execute crm-plantilla --remote --file crm/migracion-082-fup-partes.sql
ALTER TABLE propuesta_fup ADD COLUMN partes INTEGER NOT NULL DEFAULT 0;
