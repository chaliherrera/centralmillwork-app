-- ─────────────────────────────────────────────────────────────────────────────
-- 126 — Control de carga (shipping) desde el kiosko (Chali 2026-12-08 / 12-10)
-- ─────────────────────────────────────────────────────────────────────────────
-- Digitaliza el "Packing List & Shipping Manifest" del taller. El encargado de
-- shipping entra al kiosko con su PIN y, por despacho:
--   1. REGISTRA ítem por ítem sus PAQUETES (n de N): descripción/contenido,
--      cantidad, QC ✓ y foto(s). Un ítem se cierra (✓) cuando todos sus
--      paquetes tienen foto y QC.
--   2. CARGA: tilda cada paquete a medida que sube al camión (LOADED).
--   3. CIERRE: los 10 controles del "Final Shipping Check", fotos del camión y de
--      la carga, datos del envío y firma en pantalla de quien despacha.
-- Cerrado = registro INMUTABLE; el documento se genera desde estos datos.
-- DELIVERED (entregado en obra) y la firma de quien recibe quedan para el E2E.
--
-- Independiente del avance de las OPs. Preparado para el E2E:
--   · shipping_items.op_id           → el ítem se hereda de la OP de producción
--   · shipping_fotos.origen/_ref     → fotos heredadas de la estación anterior
--   · shipping_paquetes.entregado_at → lo marcará obra al recibir
-- Fotos y firma: archivo en el bucket PRIVADO de Supabase (path con proyecto/
-- ítem/fecha); acá queda su ficha. Todo aditivo. Idempotente.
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
  direccion_entrega    TEXT,                        -- dirección de la obra
  chofer               TEXT,
  chofer_telefono      TEXT,
  transportista        TEXT,
  patente              TEXT,
  precinto             TEXT,
  bol                  TEXT,
  preparado_por        TEXT,                        -- "Prepared By"
  cargado_por          TEXT,                        -- "Loaded By"
  notas                TEXT,
  checklist            JSONB NOT NULL DEFAULT '{}'::jsonb,  -- Final Shipping Check {clave: true}
  firma_envio          TEXT,                        -- path de la firma (bucket privado)
  firma_envio_nombre   TEXT,                        -- nombre en imprenta de quien firma
  firmado_at           TIMESTAMPTZ,
  firmado_por          INTEGER REFERENCES personal_taller(id) ON DELETE SET NULL,  -- usuario del kiosko que firmó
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
  completado_at  TIMESTAMPTZ,                       -- ✓ del ítem (NULL = registrando)
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_shipping_items_despacho_numero
  ON shipping_items (despacho_id, lower(numero_item));

-- Cada fila del manifiesto = un PAQUETE. Su número "n de N" se calcula por orden
-- dentro del ítem (no se guarda: si se borra uno, la numeración se reacomoda).
CREATE TABLE IF NOT EXISTS shipping_paquetes (
  id               SERIAL PRIMARY KEY,
  item_id          INTEGER NOT NULL REFERENCES shipping_items(id) ON DELETE CASCADE,
  descripcion      TEXT NOT NULL,                   -- "Description / Contents"
  cantidad         INTEGER NOT NULL DEFAULT 1 CHECK (cantidad > 0),
  qc               BOOLEAN NOT NULL DEFAULT FALSE,  -- columna QC
  cargado_at       TIMESTAMPTZ,                     -- columna LOADED (paso Carga)
  cargado_personal INTEGER REFERENCES personal_taller(id) ON DELETE SET NULL,
  entregado_at     TIMESTAMPTZ,                     -- columna DELIVERED (E2E, obra)
  notas            TEXT,
  personal_id      INTEGER REFERENCES personal_taller(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_shipping_paquetes_item ON shipping_paquetes (item_id, id);

CREATE TABLE IF NOT EXISTS shipping_fotos (
  id               SERIAL PRIMARY KEY,
  despacho_id      INTEGER NOT NULL REFERENCES shipping_despachos(id) ON DELETE CASCADE,
  item_id          INTEGER REFERENCES shipping_items(id) ON DELETE CASCADE,
  paquete_id       INTEGER REFERENCES shipping_paquetes(id) ON DELETE CASCADE,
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
    CHECK (tipo IN ('paquete','camion','carga'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE shipping_fotos ADD CONSTRAINT shipping_fotos_origen_check
    CHECK (origen IN ('captura','heredada'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE shipping_fotos ADD CONSTRAINT shipping_fotos_paquete_tiene_paquete
    CHECK (tipo <> 'paquete' OR paquete_id IS NOT NULL);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS idx_shipping_fotos_despacho ON shipping_fotos (despacho_id, tipo);
CREATE INDEX IF NOT EXISTS idx_shipping_fotos_paquete ON shipping_fotos (paquete_id) WHERE paquete_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_shipping_fotos_ficha ON shipping_fotos (proyecto_id, numero_item, fecha);
CREATE UNIQUE INDEX IF NOT EXISTS uq_shipping_fotos_client
  ON shipping_fotos (client_id) WHERE client_id IS NOT NULL;

COMMIT;
