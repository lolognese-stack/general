-- Migración 107: Operación de Álvaro (#/operacion). Viajes, reservas, ideas y problemas en viaje.
--
-- El calendario no guarda copias: cada viaje sale de la venta y de sus servicios en el momento. Acá queda solo lo que se
-- escribe a mano (un vuelo, un circuito) y el estado de cada reserva. No borra ni cambia montos.
--
-- Aplicar UNA vez, ANTES de publicar el código (si se repite, da "duplicate column name" y no cambia nada):
--   npx wrangler d1 execute crm-plantilla --remote --file crm/migracion-107-operacion.sql

-- El vuelo y el circuito que ya estaban en la cotización y no pasaban a la venta.
ALTER TABLE venta_servicios ADD COLUMN aerolinea TEXT;
ALTER TABLE venta_servicios ADD COLUMN numero_vuelo TEXT;
ALTER TABLE venta_servicios ADD COLUMN hora_llegada TEXT;
ALTER TABLE venta_servicios ADD COLUMN circuito_mp TEXT;
ALTER TABLE venta_servicios ADD COLUMN vuelo_estimado INTEGER;   -- 1 = vuelo de referencia: nadie lo reservó todavía
UPDATE venta_servicios SET
  aerolinea      = (SELECT l.aerolinea FROM ct_lineas l WHERE l.id = venta_servicios.ct_linea_id),
  numero_vuelo   = (SELECT l.numero_vuelo FROM ct_lineas l WHERE l.id = venta_servicios.ct_linea_id),
  hora_llegada   = (SELECT l.hora_llegada FROM ct_lineas l WHERE l.id = venta_servicios.ct_linea_id),
  circuito_mp    = (SELECT l.circuito_mp FROM ct_lineas l WHERE l.id = venta_servicios.ct_linea_id),
  vuelo_estimado = (SELECT l.vuelo_estimado FROM ct_lineas l WHERE l.id = venta_servicios.ct_linea_id)
WHERE ct_linea_id IS NOT NULL;

-- Lo escrito a mano de cada viaje. Un campo vacío = se usa lo que dice la venta.
CREATE TABLE IF NOT EXISTS op_viajes (
  venta_id        TEXT PRIMARY KEY,
  llegada_fecha   TEXT, llegada_hora TEXT, llegada_vuelo TEXT,   -- vuelo o bus: "LA2047", "Cruz del Sur"
  salida_fecha    TEXT, salida_hora  TEXT, salida_vuelo  TEXT,
  mp_fecha        TEXT, mp_hora      TEXT, mp_circuito   TEXT,
  vuelos_revisar  INTEGER NOT NULL DEFAULT 0,                    -- 1 = cambió la fecha del viaje: confirmar los vuelos
  notas           TEXT,                                          -- alergias, dieta, festejos
  avisada_en      TEXT,                                          -- aviso de venta nueva ya mandado
  actualizado_por TEXT,
  actualizado_en  TEXT
);

-- clave: entrada_mp, tren_ida, tren_vuelta, bus_mp, traslado_llegada, serv:<id>, paq:<id>:<orden>, noches:<n>, extra:<…>
CREATE TABLE IF NOT EXISTS op_reservas (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  venta_id        TEXT NOT NULL,
  clave           TEXT NOT NULL,
  titulo          TEXT,                                          -- solo las agregadas a mano (extra:…)
  fecha           TEXT,                                          -- idem
  estado          TEXT NOT NULL DEFAULT 'falta' CHECK (estado IN ('falta', 'pedido', 'listo', 'no_va')),
  fecha_ok        TEXT,                                          -- para qué día se pidió: si el viaje se mueve, vuelve a faltar
  codigo          TEXT,
  nota            TEXT,
  responsable     TEXT NOT NULL DEFAULT 'alvaro' CHECK (responsable IN ('alvaro', 'goat')),
  archivo_id      INTEGER,
  actualizado_por TEXT,
  actualizado_en  TEXT NOT NULL,
  UNIQUE (venta_id, clave)
);

CREATE TABLE IF NOT EXISTS op_ideas (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  texto        TEXT NOT NULL,
  pantalla     TEXT,                                             -- desde dónde la escribió
  captura_mime TEXT,
  captura_b64  TEXT,
  estado       TEXT NOT NULL DEFAULT 'nueva' CHECK (estado IN ('nueva', 'en_marcha', 'hecha', 'descartada')),
  autor        TEXT,
  creado_en    TEXT NOT NULL,
  actualizado_en TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS op_problemas (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  venta_id     TEXT NOT NULL,
  texto        TEXT NOT NULL,
  autor        TEXT,
  creado_en    TEXT NOT NULL,
  resuelto_en  TEXT,
  resuelto_por TEXT
);
CREATE INDEX IF NOT EXISTS idx_op_problemas_venta ON op_problemas (venta_id);

-- Teléfono de cada guía y chofer: se escribe una vez y queda para los próximos viajes.
CREATE TABLE IF NOT EXISTS op_contactos (
  rol      TEXT NOT NULL CHECK (rol IN ('guia', 'chofer')),
  nombre   TEXT NOT NULL,
  telefono TEXT,
  PRIMARY KEY (rol, nombre)
);

-- Desde cuándo se pone en rojo lo que falta (se cambia en Ajustes) y desde qué día muestra viajes el calendario.
INSERT OR IGNORE INTO op_config (clave, valor, actualizado_en)
  VALUES ('operacion', json_object('dias_entradas', NULL, 'dias_hotel', 30, 'dias_llegada', 15, 'desde', date('now', '-5 hours')), datetime('now'));

-- Los celulares de Goat y de Álvaro que ya tienen avisos activados reciben también los de Operación.
UPDATE app_suscripciones SET tipos = json_insert(tipos, '$[#]', 'operacion')
  WHERE rol IN ('admin', 'cotizador') AND json_valid(tipos) AND tipos NOT LIKE '%"operacion"%';
