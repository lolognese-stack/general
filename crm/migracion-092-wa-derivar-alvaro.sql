-- 092 (18/12/2026): chats del WhatsApp por QR derivados a Álvaro.
-- "Derivar a Álvaro" (pestaña WhatsApp y ficha del lead) pone asignado_a = 'alvaro': Álvaro ve en su celular
-- solo esos chats (el rol cotizador no ve el resto) y le llegan sus avisos. La IA del chat queda en pausa
-- (wa_conversaciones.ia_pausa_motivo = 'derivado'). "Quitar derivación" lo vuelve a NULL.
ALTER TABLE waweb_chats ADD COLUMN asignado_a TEXT;
CREATE INDEX IF NOT EXISTS idx_waweb_chats_asignado ON waweb_chats(asignado_a, ultimo_ts) WHERE asignado_a IS NOT NULL;
