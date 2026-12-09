-- ─────────────────────────────────────────────────────────────────────────────
-- 126 — Control de carga (shipping) desde el kiosko (Chali 2026-12-08)
-- ─────────────────────────────────────────────────────────────────────────────
-- El encargado de shipping entra al kiosko con su PIN y registra lo que sube al
-- camión: proyecto → ítem → filas "mueble + pieza" con su(s) foto(s) → ✓ ítem →
-- siguiente ítem… Al terminar los ítems, fotos del camión y de la carga, y cierre.
-- Cerrado = registro INMUTABLE (no se edita ni se borra); el documento se genera
-- desde estos datos.
--
-- Por ahora es INDEPENDIENTE del avance de las OPs (no mueve estaciones ni cierra
-- hitos). Preparado para el E2E:
--   · shipping_items.op_id        → el ítem se hereda de la OP de producción
--   · shipping_fotos.origen/_ref  → fotos heredadas de la estación anterior (Registro)
--   · shipping_despachos.proyecto_id → cuando haya hitos S-0x, se cierran desde acá
-- Fotos: el archivo va al bucket PRIVADO de Supabase (path con proyecto/ítem/fecha);
-- acá queda su ficha con proyecto, ítem y fecha. Todo aditivo. Idempotente.
-- ─────────────────────────────────────────────────────────────────────────────
BEGIN;

-- Los ítems sugeridos leen el nombre legible de la OP. Esa columna la agrega la 123
-- (obra); se repite acá para que shipping no dependa de que la 123 esté aplicada.
ALTER TABLE ordenes_produccion ADD COLUMN IF NOT EXISTS nombre_item TEXT;

CREATE TABLE IF NOT EXISTS shipping_despachos (
  id                   SERIAL PRIMARY KEY,
  numero               TEXT UNIQUE,                 -- SHP-AAAA-NNNN (se asigna al crear)
  proyecto_id          INTEGER NOT NULL REFERENCES proyectos(id) ON DELETE RESTRICT,
  estado               TEXT NOT NULL DEFAULT 'en_carga',
  destino              TEXT,                        -- cliente / instaladores
  transportista        TEXT,
  chofer               TEXT,
  patente              TEXT,
  precinto             TEXT,
  bol                  TEXT,
  notas                TEXT,
  personal_id          INTEGER REFERENCES personal_taller(id) ON DELETE SET NULL,
  dispositivo          TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  cerrado_at           TIMESTAMPTZ,
  cerrado_por          INTEGER REFERENCES personal_taller(id) ON DELETE SET NULL
);
DO $$ BEGIN
  ALTER TABLE shipping_despachos ADD CONSTRAINT shipping_despachos_estado_check
    CHECK (estado IN ('en_carga','cerrado'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE shipping_despachos ADD CONSTRAINT shipping_despachos_destino_check
    CHECK (destino IS NULL OR destino IN ('cliente','instaladores'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS idx_shipping_despachos_proyecto ON shipping_despachos (proyecto_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_shipping_despachos_estado ON shipping_despachos (estado);

CREATE TABLE IF NOT EXISTS shipping_items (
  id             SERIAL PRIMARY KEY,
  despacho_id    INTEGER NOT NULL REFERENCES shipping_despachos(id) ON DELETE CASCADE,
  numero_item    TEXT NOT NULL,
  nombre_item    TEXT,
  op_id          INTEGER REFERENCES ordenes_produccion(id) ON DELETE SET NULL,  -- herencia E2E
  completado_at  TIMESTAMPTZ,                       -- ✓ del ítem (NULL = cargando)
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_shipping_items_despacho_numero
  ON shipping_items (despacho_id, lower(numero_item));

CREATE TABLE IF NOT EXISTS shipping_piezas (
  id           SERIAL PRIMARY KEY,
  item_id      INTEGER NOT NULL REFERENCES shipping_items(id) ON DELETE CASCADE,
  mueble       TEXT NOT NULL,
  pieza        TEXT NOT NULL,
  cantidad     INTEGER NOT NULL DEFAULT 1 CHECK (cantidad > 0),
  notas        TEXT,
  personal_id  INTEGER REFERENCES personal_taller(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_shipping_piezas_item ON shipping_piezas (item_id, id);

CREATE TABLE IF NOT EXISTS shipping_fotos (
  id               SERIAL PRIMARY KEY,
  despacho_id      INTEGER NOT NULL REFERENCES shipping_despachos(id) ON DELETE CASCADE,
  item_id          INTEGER REFERENCES shipping_items(id) ON DELETE CASCADE,
  pieza_id         INTEGER REFERENCES shipping_piezas(id) ON DELETE CASCADE,
  tipo             TEXT NOT NULL,
  -- Ficha de la foto (lo que pidió Chali: proyecto, ítem y fecha), desnormalizada
  -- a propósito para que la foto se pueda buscar sola sin armar joins.
  proyecto_id      INTEGER NOT NULL REFERENCES proyectos(id) ON DELETE RESTRICT,
  proyecto_codigo  TEXT NOT NULL,
  numero_item      TEXT,                            -- NULL = foto general (camión/carga)
  fecha            DATE NOT NULL DEFAULT CURRENT_DATE,
  filename         TEXT NOT NULL,                   -- path en Supabase (prefijo priv/)
  mime_type        TEXT,
  size_bytes       INTEGER,
  origen           TEXT NOT NULL DEFAULT 'captura', -- captura / heredada (E2E)
  origen_ref_id    INTEGER,                         -- id de orden_avance_fotos si es heredada
  personal_id      INTEGER REFERENCES personal_taller(id) ON DELETE SET NULL,
  client_id        UUID,                            -- un reintento de subida no duplica
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
DO $$ BEGIN
  ALTER TABLE shipping_fotos ADD CONSTRAINT shipping_fotos_tipo_check
    CHECK (tipo IN ('pieza','camion','carga'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE shipping_fotos ADD CONSTRAINT shipping_fotos_origen_check
    CHECK (origen IN ('captura','heredada'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE shipping_fotos ADD CONSTRAINT shipping_fotos_pieza_tiene_pieza
    CHECK (tipo <> 'pieza' OR pieza_id IS NOT NULL);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS idx_shipping_fotos_despacho ON shipping_fotos (despacho_id, tipo);
CREATE INDEX IF NOT EXISTS idx_shipping_fotos_pieza ON shipping_fotos (pieza_id) WHERE pieza_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_shipping_fotos_ficha ON shipping_fotos (proyecto_id, numero_item, fecha);
CREATE UNIQUE INDEX IF NOT EXISTS uq_shipping_fotos_client
  ON shipping_fotos (client_id) WHERE client_id IS NOT NULL;

COMMIT;
