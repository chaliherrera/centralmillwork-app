-- ─────────────────────────────────────────────────────────────────────────────
-- 124 — Inspección POR ÍTEM (feedback de Chali probando la app, 2026-12-07)
-- ─────────────────────────────────────────────────────────────────────────────
-- · Las observaciones del punch list tienen TIPO: daño / imperfección / error de
--   instalación (antes todo era "daño").
-- · Al PM le llega la información POR ÍTEM, no foto por foto: Campo termina el
--   ítem y se envía un resumen (fotos + observaciones nuevas/arregladas desde el
--   último envío). enviado_at marca hasta dónde ya se le mandó al PM.
-- Aditivo / nullable. Idempotente.
-- ─────────────────────────────────────────────────────────────────────────────
BEGIN;

ALTER TABLE schedule_punch_items ADD COLUMN IF NOT EXISTS tipo TEXT;
DO $$ BEGIN
  ALTER TABLE schedule_punch_items ADD CONSTRAINT schedule_punch_items_tipo_check
    CHECK (tipo IS NULL OR tipo IN ('dano','imperfeccion','error_instalacion'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE schedule_install_items ADD COLUMN IF NOT EXISTS enviado_at TIMESTAMPTZ;

COMMIT;
