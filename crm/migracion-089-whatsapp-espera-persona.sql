-- Migración 089: chats de WhatsApp (QR) que esperan a una persona (Plan B, 17/12/2026). Ver functions/_lib/wa-espera.js.
-- Rojo aunque haya contestado el bot; se apaga cuando contesta una persona o con el botón; aviso al celu a los 30 min en horario.
ALTER TABLE waweb_chats ADD COLUMN espera_desde INTEGER;  -- seg epoch del primer mensaje del cliente sin respuesta de una persona (NULL = no espera)
ALTER TABLE waweb_chats ADD COLUMN necesita TEXT;         -- 'humano' (cotización o una persona: todo el chat en rojo) | 'info' (solo la barra)
ALTER TABLE waweb_chats ADD COLUMN atendido_ts INTEGER;   -- seg epoch del botón "Ya no hace falta que responda una persona"
ALTER TABLE waweb_chats ADD COLUMN avisado_de INTEGER;    -- el espera_desde que ya se avisó al celular (un aviso por espera)
CREATE INDEX IF NOT EXISTS idx_waweb_chats_espera ON waweb_chats (espera_desde);
-- Los mensajes "míos" que mandó el bot quedan con waweb_mensajes.enviado_por = 'IA' ('' = revisado, no es del bot).
