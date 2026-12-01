-- Migración 070: Operación, segunda tanda (más ideas del manual de Hub de Viajes).
-- Opcionales y hoteles a elegir en la propuesta, aceptación del cliente desde el link, tarifas por tipo de pasajero,
-- numeración de ventas, asesor/etiquetas/grupo/intermediario, pagos por pasajero, saldo a favor, factura repartida
-- entre servicios, banco de fotos por destino y facturación electrónica (Nubefact, opcional).
-- Aplicar: npx wrangler d1 execute crm-plantilla --remote --file crm/migracion-070-operacion-2.sql

-- ---------- propuesta: extras que elige el cliente ----------
ALTER TABLE ct_propuestas ADD COLUMN extras_json TEXT;      -- {opcionales:[{id,titulo,detalle,adulto,nino,infante}], hoteles:[{id,nombre,detalle,extra_pp}], acepta:1}
ALTER TABLE ct_propuestas ADD COLUMN eleccion_json TEXT;    -- lo que eligió el cliente: {hotel, opcionales:[{id,a,n,i}], nota, total_cent, en}
ALTER TABLE ct_propuestas ADD COLUMN aceptada_en TEXT;

-- ---------- tarifas por tipo de pasajero (nacional / CAN / extranjero) ----------
ALTER TABLE ct_tarifas ADD COLUMN tipo_pax TEXT NOT NULL DEFAULT 'general';   -- general | nacional | can | extranjero
ALTER TABLE ct_pedidos ADD COLUMN tipo_pax TEXT;                               -- NULL = sale del país del pedido

-- ---------- ventas ----------
ALTER TABLE ventas ADD COLUMN numero TEXT;                 -- LL-2026-0001
ALTER TABLE ventas ADD COLUMN asesor TEXT;
ALTER TABLE ventas ADD COLUMN colaboradores TEXT;          -- JSON ["José"]
ALTER TABLE ventas ADD COLUMN etiquetas TEXT;              -- JSON ["luna de miel"]
ALTER TABLE ventas ADD COLUMN grupo_nombre TEXT;
ALTER TABLE ventas ADD COLUMN grupo_encargado TEXT;
ALTER TABLE ventas ADD COLUMN intermediario TEXT;          -- quién la trajo (promotor, hotel, amigo)
ALTER TABLE ventas ADD COLUMN comision_pct REAL;
ALTER TABLE ventas ADD COLUMN comision_pagada_en TEXT;
ALTER TABLE ventas ADD COLUMN recordatorio_en TEXT;        -- recordatorio pre-viaje enviado
ALTER TABLE ventas ADD COLUMN eleccion_json TEXT;          -- copia de lo que eligió en la propuesta
ALTER TABLE ventas ADD COLUMN infantes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ventas ADD COLUMN comprobante_json TEXT;       -- respuesta de Nubefact (enlace al PDF, estado SUNAT)
CREATE INDEX IF NOT EXISTS idx_ventas_numero ON ventas (numero);

ALTER TABLE venta_pagos ADD COLUMN viajero_orden INTEGER;  -- pago de un pasajero puntual
ALTER TABLE venta_viajeros ADD COLUMN tipo_pax TEXT;       -- adulto | nino | infante | liberado
ALTER TABLE venta_viajeros ADD COLUMN telefono TEXT;
ALTER TABLE venta_viajeros ADD COLUMN email TEXT;
ALTER TABLE venta_viajeros ADD COLUMN notas TEXT;          -- alergias, dieta, millas…

-- ---------- saldo a favor del cliente ----------
CREATE TABLE IF NOT EXISTS op_saldos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id INTEGER,
  nombre TEXT,                      -- por si la venta no tiene lead
  venta_origen_id TEXT,             -- de dónde salió (cancelación, pago de más)
  venta_uso_id TEXT,                -- dónde se usó
  monto_cent INTEGER NOT NULL,      -- + a favor / − usado
  moneda TEXT NOT NULL DEFAULT 'USD',
  motivo TEXT,
  creado_por TEXT,
  creado_en TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_op_saldos_lead ON op_saldos (lead_id);

-- ---------- una factura repartida entre varios servicios ----------
ALTER TABLE op_gastos ADD COLUMN reparto_json TEXT;        -- [{servicio_id, venta_id, usd_cent}]

-- ---------- banco de fotos por destino ----------
CREATE TABLE IF NOT EXISTS op_fotos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  destino TEXT NOT NULL,            -- Cusco, Machu Picchu, Puno…
  titulo TEXT,
  url TEXT,                         -- foto en la web
  archivo_id INTEGER,               -- o subida al CRM (op_archivos)
  portada INTEGER NOT NULL DEFAULT 0,
  creado_en TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_op_fotos_destino ON op_fotos (destino);

-- Numeración de las ventas que ya existen (orden de creación, por año).
UPDATE ventas SET numero = 'LL-' || substr(creado_en, 1, 4) || '-' || printf('%04d',
  (SELECT COUNT(*) FROM ventas v2 WHERE substr(v2.creado_en, 1, 4) = substr(ventas.creado_en, 1, 4) AND (v2.creado_en < ventas.creado_en OR (v2.creado_en = ventas.creado_en AND v2.id <= ventas.id))))
WHERE numero IS NULL;

-- Mensajes de WhatsApp editables (vacío = el texto de fábrica del panel).
INSERT OR IGNORE INTO op_config (clave, valor) VALUES ('mensajes', '{}');
INSERT OR IGNORE INTO op_config (clave, valor) VALUES ('descuento_nino_pct', '0');
INSERT OR IGNORE INTO op_config (clave, valor) VALUES ('factura', '{"serie_factura":"F001","serie_boleta":"B001","tipo_igv":"exportacion"}');
