-- Migración 110: seguimientos de las propuestas que se mandaron por el WhatsApp del QR.
--
-- Hasta acá la secuencia (días 5, 8, 12…) arrancaba solo si el pedido tenía un chat en el Inbox de Kapso. Las que
-- salieron por el QR quedaban sin seguimiento. Desde el código nuevo arrancan solas al mandar el link; esto pone al
-- día las de las últimas dos semanas. Repetible: no toca ninguna secuencia que ya exista. No manda nada a nadie.
--
-- Aplicar junto con la publicación del código:
--   npx wrangler d1 execute crm-plantilla --remote --file crm/migracion-110-seguimientos-qr.sql

INSERT OR IGNORE INTO propuesta_seguimientos (slug, conversacion_id, lead_id, dia0, estado, estado_motivo, creado_en)
SELECT f.slug, f.conversacion_id, coalesce(x.lead_id, pe.lead_id), date(f.enviada_ts - 18000, 'unixepoch'), 'activa', 'enviada por WhatsApp', datetime(f.enviada_ts, 'unixepoch')
FROM propuesta_fup f JOIN ct_propuestas x ON x.slug = f.slug LEFT JOIN ct_pedidos pe ON pe.id = x.pedido_id
WHERE x.estado = 'publicada' AND f.enviada_ts >= CAST(strftime('%s', 'now', '-14 days') AS INTEGER);

-- El de las 23 h que ya salió, o que se frenó, cuenta como el toque del día 2.
INSERT INTO propuesta_toques (slug, dia, accion, texto, por, fecha, creado_en)
SELECT f.slug, 2, CASE f.estado WHEN 'enviado' THEN 'enviado' ELSE 'salteado' END, f.texto, 'Setter IA', date(f.actualizado_en, '-5 hours'), f.actualizado_en
FROM propuesta_fup f JOIN propuesta_seguimientos s ON s.slug = f.slug AND s.estado_motivo = 'enviada por WhatsApp'
WHERE f.estado IN ('enviado', 'cancelado', 'dudoso') AND NOT EXISTS (SELECT 1 FROM propuesta_toques t WHERE t.slug = f.slug AND t.dia = 2);
