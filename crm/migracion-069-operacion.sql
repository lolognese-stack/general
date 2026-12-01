-- Migración 069: Operación (posventa y plata), ideas tomadas del manual de Hub de Viajes.
-- Venta desde la cotización, servicios con estado, cobros con voucher, cuotas, cargos,
-- link único (propuesta → confirmación → viaje → reseña), archivos del viaje,
-- proveedores, gastos y pagos a proveedores, tareas y configuración.
-- Todo nuevo o columnas nuevas: no toca lo que ya existe. Montos en centavos enteros.

-- ---------- ventas: columnas nuevas ----------
ALTER TABLE ventas ADD COLUMN ct_pedido_id INTEGER;
ALTER TABLE ventas ADD COLUMN ct_cotizacion_id INTEGER;
ALTER TABLE ventas ADD COLUMN propuesta_slug TEXT;              -- ct_propuestas.slug: el link que ya tiene el cliente
ALTER TABLE ventas ADD COLUMN modalidad TEXT NOT NULL DEFAULT 'sena_saldo';   -- total | sena_saldo | cuotas
ALTER TABLE ventas ADD COLUMN saldo_limite TEXT;                -- YYYY-MM-DD: hasta cuándo paga el saldo
ALTER TABLE ventas ADD COLUMN link_token TEXT;                  -- /viaje/<token> (ventas sin propuesta)
ALTER TABLE ventas ADD COLUMN link_etapa TEXT NOT NULL DEFAULT 'propuesta';   -- propuesta | confirmacion | viaje
ALTER TABLE ventas ADD COLUMN link_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE ventas ADD COLUMN cliente_confirmo_en TEXT;
ALTER TABLE ventas ADD COLUMN cliente_confirmo_version INTEGER;
ALTER TABLE ventas ADD COLUMN cliente_corregir TEXT;            -- lo último que pidió corregir
ALTER TABLE ventas ADD COLUMN travel_activo_en TEXT;
ALTER TABLE ventas ADD COLUMN travel_enviado_en TEXT;
ALTER TABLE ventas ADD COLUMN ocultar_montos INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ventas ADD COLUMN resena_estrellas INTEGER;
ALTER TABLE ventas ADD COLUMN resena_texto TEXT;
ALTER TABLE ventas ADD COLUMN resena_en TEXT;
ALTER TABLE ventas ADD COLUMN resena_pedida_en TEXT;
ALTER TABLE ventas ADD COLUMN operativo TEXT;                   -- nombre del encargado operativo
ALTER TABLE ventas ADD COLUMN factura_json TEXT;                -- {tipo, serie, numero, fecha, ruc, razon_social}
ALTER TABLE ventas ADD COLUMN retenido_centavos INTEGER NOT NULL DEFAULT 0;   -- cancelación: lo que se queda la agencia
ALTER TABLE ventas ADD COLUMN liquidada_en TEXT;
ALTER TABLE ventas ADD COLUMN venta_padre_id TEXT;              -- venta complementaria: la principal
ALTER TABLE ventas ADD COLUMN reprogramada_json TEXT;           -- [{antes_inicio, antes_fin, ahora_inicio, ahora_fin, fecha, por}]
CREATE UNIQUE INDEX IF NOT EXISTS uq_ventas_link_token ON ventas(link_token) WHERE link_token IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ventas_slug ON ventas(propuesta_slug);
CREATE INDEX IF NOT EXISTS idx_ventas_padre ON ventas(venta_padre_id);

-- ---------- venta_pagos: columnas nuevas ----------
ALTER TABLE venta_pagos ADD COLUMN voucher_hash TEXT;           -- SHA-256 del archivo: avisa si la misma foto ya se usó
ALTER TABLE venta_pagos ADD COLUMN voucher_archivo_id INTEGER;
ALTER TABLE venta_pagos ADD COLUMN cuenta TEXT;                 -- a qué cuenta entró
ALTER TABLE venta_pagos ADD COLUMN fecha_pago TEXT;             -- YYYY-MM-DD real del pago (creado_en es cuándo se cargó)
ALTER TABLE venta_pagos ADD COLUMN recibo_num INTEGER;
ALTER TABLE venta_pagos ADD COLUMN motivo_duplicado TEXT;
ALTER TABLE venta_pagos ADD COLUMN conforme_por TEXT;
ALTER TABLE venta_pagos ADD COLUMN conforme_en TEXT;
ALTER TABLE venta_pagos ADD COLUMN recargo_centavos INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_venta_pagos_hash ON venta_pagos(voucher_hash);

-- ---------- leads: cumpleaños y unión de duplicados ----------
ALTER TABLE leads ADD COLUMN cumple TEXT;                       -- MM-DD (sin el año, a propósito)
ALTER TABLE leads ADD COLUMN cumple_saludado TEXT;              -- YYYY del último saludo
ALTER TABLE leads ADD COLUMN unido_a INTEGER;                   -- lead duplicado que se unió a otro
ALTER TABLE leads ADD COLUMN contacto_de INTEGER;               -- "escribe uno y viaja otro": lead de quien escribe
ALTER TABLE leads ADD COLUMN contacto_relacion TEXT;            -- su mamá, su cuñada…

-- ---------- servicios de cada venta ----------
CREATE TABLE IF NOT EXISTS venta_servicios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  venta_id TEXT NOT NULL,
  orden INTEGER NOT NULL DEFAULT 0,
  dia INTEGER,
  fecha TEXT,                         -- YYYY-MM-DD
  hora TEXT,                          -- HH:MM (recojo / salida)
  fecha_fin TEXT,                     -- hoteles: check-out
  tipo TEXT NOT NULL DEFAULT 'tour',  -- tour | hotel | tren | entrada | traslado | vuelo | paquete | otro
  descripcion TEXT NOT NULL,
  detalle TEXT,                       -- habitación, clase, coche y asiento…
  pasajeros INTEGER,
  proveedor_id INTEGER,
  proveedor_nombre TEXT,
  estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'reservado', 'confirmado', 'cancelado')),
  codigo TEXT,                        -- código de reserva del proveedor
  punto_recojo TEXT,
  guia TEXT,
  chofer TEXT,
  modalidad TEXT,                     -- PRI | GRU
  costo_cent INTEGER,                 -- USD
  venta_cent INTEGER,                 -- USD
  pagar_antes TEXT,                   -- YYYY-MM-DD: pagar al proveedor antes de
  del_pasajero INTEGER NOT NULL DEFAULT 0,  -- 1 = vuelo que compró el pasajero: informativo, no suma
  ct_linea_id INTEGER,
  nota TEXT,
  creado_en TEXT NOT NULL,
  actualizado_en TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_venta_servicios_venta ON venta_servicios(venta_id);
CREATE INDEX IF NOT EXISTS idx_venta_servicios_fecha ON venta_servicios(fecha);

-- ---------- cronograma de cuotas (modalidad cuotas) ----------
CREATE TABLE IF NOT EXISTS venta_cuotas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  venta_id TEXT NOT NULL,
  n INTEGER NOT NULL,
  fecha TEXT NOT NULL,
  monto_centavos INTEGER NOT NULL,
  UNIQUE (venta_id, n)
);

-- ---------- cargos adicionales ----------
CREATE TABLE IF NOT EXISTS venta_cargos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  venta_id TEXT NOT NULL,
  fecha TEXT NOT NULL,
  concepto TEXT NOT NULL,
  monto_centavos INTEGER NOT NULL CHECK (monto_centavos > 0),
  creado_por TEXT,
  creado_en TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_venta_cargos_venta ON venta_cargos(venta_id);

-- ---------- archivos (vouchers de pago, tickets, boarding pass, facturas) ----------
-- Sin R2: el archivo va en base64 en la D1 (≤1,4 MB), igual que setter_archivos.
CREATE TABLE IF NOT EXISTS op_archivos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  venta_id TEXT,
  viajero_orden INTEGER,              -- NULL = todo el grupo
  gasto_id INTEGER,
  categoria TEXT NOT NULL DEFAULT 'viaje' CHECK (categoria IN ('viaje', 'identidad', 'pagos', 'factura', 'otros')),
  tipo TEXT,                          -- e-ticket, boarding pass, voucher de hotel, entrada MP, tren, seguro…
  nombre TEXT NOT NULL,
  mime TEXT NOT NULL,
  tamano INTEGER NOT NULL,
  hash TEXT NOT NULL,
  vence TEXT,                         -- pasaporte, visa, seguro
  datos_b64 TEXT NOT NULL,
  subido_por TEXT,
  creado_en TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_op_archivos_venta ON op_archivos(venta_id);

-- ---------- proveedores ----------
CREATE TABLE IF NOT EXISTS op_proveedores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL,
  razon_social TEXT,
  ruc TEXT,
  tipo TEXT,                          -- Hotel, Operador, Tren, Transportista, Guía, Entradas…
  contacto TEXT,
  telefono TEXT,
  email TEXT,
  modo TEXT NOT NULL DEFAULT 'neto' CHECK (modo IN ('neto', 'comision')),
  comision_pct REAL,
  datos_pago TEXT,
  notas TEXT,
  activo INTEGER NOT NULL DEFAULT 1,
  creado_en TEXT NOT NULL,
  actualizado_en TEXT NOT NULL
);

-- ---------- gastos y facturas de proveedor ----------
CREATE TABLE IF NOT EXISTS op_gastos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fecha TEXT NOT NULL,
  proveedor_id INTEGER,
  proveedor_nombre TEXT,
  doc_tipo TEXT NOT NULL DEFAULT 'factura',   -- factura | boleta | recibo_honorarios | ticket | sin_comprobante
  serie TEXT,
  numero TEXT,
  moneda TEXT NOT NULL DEFAULT 'USD',
  tc REAL,                            -- soles por dólar si moneda = PEN
  base_cent INTEGER NOT NULL DEFAULT 0,
  igv_cent INTEGER NOT NULL DEFAULT 0,
  total_cent INTEGER NOT NULL,        -- en la moneda del documento
  total_usd_cent INTEGER NOT NULL,    -- convertido: lo que se usa para utilidad
  venta_id TEXT,
  servicio_id INTEGER,
  clasificacion TEXT NOT NULL DEFAULT 'costo_venta',  -- costo_venta | administrativo | venta | financiero | comisiones
  vence TEXT,
  pagado_cent INTEGER NOT NULL DEFAULT 0,             -- en la moneda del documento
  fijo_id INTEGER,
  nota TEXT,
  archivo_id INTEGER,
  creado_por TEXT,
  creado_en TEXT NOT NULL,
  actualizado_en TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_op_gastos_venta ON op_gastos(venta_id);
CREATE INDEX IF NOT EXISTS idx_op_gastos_fecha ON op_gastos(fecha);

CREATE TABLE IF NOT EXISTS op_gasto_pagos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  gasto_id INTEGER NOT NULL,
  fecha TEXT NOT NULL,
  monto_cent INTEGER NOT NULL,
  medio TEXT,
  operacion TEXT,
  nota TEXT,
  creado_en TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS op_gastos_fijos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL,
  proveedor_nombre TEXT,
  clasificacion TEXT NOT NULL DEFAULT 'administrativo',
  moneda TEXT NOT NULL DEFAULT 'PEN',
  monto_cent INTEGER NOT NULL,
  activo INTEGER NOT NULL DEFAULT 1
);

-- ---------- tareas asignadas ----------
CREATE TABLE IF NOT EXISTS op_tareas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  titulo TEXT NOT NULL,
  nota TEXT,
  venta_id TEXT,
  lead_id INTEGER,
  para TEXT NOT NULL,
  por TEXT,
  vence TEXT,
  prioridad TEXT NOT NULL DEFAULT 'media',   -- urgente | alta | media
  estado TEXT NOT NULL DEFAULT 'abierta',    -- abierta | hecha
  cierre_nota TEXT,
  vista_en TEXT,
  creado_en TEXT NOT NULL,
  cerrada_en TEXT
);

-- ---------- configuración de Operación (clave → JSON) ----------
-- cuentas, pasarelas, recargo_tarjeta_pct, sena_pct (50), igv_pct (18), tc, asistencia, ics_token, equipo
CREATE TABLE IF NOT EXISTS op_config (
  clave TEXT PRIMARY KEY,
  valor TEXT NOT NULL,
  actualizado_en TEXT NOT NULL
);
INSERT OR IGNORE INTO op_config (clave, valor, actualizado_en) VALUES
  ('sena_pct', '50', datetime('now')),
  ('recargo_tarjeta_pct', '5', datetime('now')),
  ('igv_pct', '18', datetime('now')),
  ('tc', '3.75', datetime('now')),
  ('cuentas', '[]', datetime('now')),
  ('pasarelas', '["Transferencia","Yape","Plin","Efectivo","Tarjeta (POS)","Link de pago","Izipay","Mercado Pago","PayPal","Stripe"]', datetime('now')),
  ('equipo', '["Lorenzo","Álvaro","José"]', datetime('now')),
  ('asistencia', '{"telefono":"+51 982 360 927","nombre":"Luna Llena Travel","texto":"Ante cualquier imprevisto durante el viaje, escríbenos por WhatsApp a cualquier hora."}', datetime('now'));
