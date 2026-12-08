-- ─────────────────────────────────────────────────────────────────────────────
-- 123 — Obra: de "instalar" a "inspeccionar" (decisión Chali 2026-12-07)
-- ─────────────────────────────────────────────────────────────────────────────
-- Los ítems ya llegan instalados (subcontratistas). El Field Specialist los
-- INSPECCIONA: cada ítem queda "ok" u "observado" (con daños → punch list).
--   · ordenes_produccion.nombre_item  → nombre legible del ítem ("Reception desk"),
--     segundo dato de verificación en obra (el numero_item solo es "1", "10"...).
--   · schedule_install_items.resultado → ok / observado. La fila sigue significando
--     "ítem inspeccionado" (sincronizarI05 no cambia).
--   · schedule_punch_items.op_id/origen → el daño queda atado al ítem (NULL = no es de
--     un ítem, ej. una pared). origen 'inspeccion' = creado desde "Reportar daño".
--   · schedule_firmas_visita → el cliente firma CADA visita (presencia), no la entrega.
--     La entrega final (I-07) se cierra aparte, con el punch list en cero.
--   · I-05 pasa a llamarse "Inspección en obra completa" (el cliente no lo ve).
-- Todo aditivo / nullable: un build viejo de TestFlight sigue funcionando. Idempotente.
-- ─────────────────────────────────────────────────────────────────────────────
BEGIN;

ALTER TABLE ordenes_produccion ADD COLUMN IF NOT EXISTS nombre_item TEXT;

ALTER TABLE schedule_install_items ADD COLUMN IF NOT EXISTS resultado TEXT NOT NULL DEFAULT 'ok';
DO $$ BEGIN
  ALTER TABLE schedule_install_items ADD CONSTRAINT schedule_install_items_resultado_check
    CHECK (resultado IN ('ok','observado'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE schedule_punch_items ADD COLUMN IF NOT EXISTS op_id INTEGER
  REFERENCES ordenes_produccion(id) ON DELETE SET NULL;
ALTER TABLE schedule_punch_items ADD COLUMN IF NOT EXISTS origen TEXT NOT NULL DEFAULT 'manual';
DO $$ BEGIN
  ALTER TABLE schedule_punch_items ADD CONSTRAINT schedule_punch_items_origen_check
    CHECK (origen IN ('manual','inspeccion'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS idx_punch_proyecto_op ON schedule_punch_items (proyecto_id, op_id);

CREATE TABLE IF NOT EXISTS schedule_firmas_visita (
  id              SERIAL PRIMARY KEY,
  proyecto_id     INTEGER NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
  nombre_cliente  TEXT,
  firma           TEXT,                       -- path en Supabase (imagen de la firma)
  nota            TEXT,
  client_id       UUID,                       -- idempotencia de la cola offline
  created_by      UUID REFERENCES usuarios(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_firmas_visita_proyecto ON schedule_firmas_visita (proyecto_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS uq_firmas_visita_client
  ON schedule_firmas_visita (client_id) WHERE client_id IS NOT NULL;

UPDATE schedule_plantilla_hitos SET nombre = 'Inspección en obra completa' WHERE codigo = 'I-05';

COMMIT;
