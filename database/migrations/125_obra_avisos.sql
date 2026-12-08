-- ─────────────────────────────────────────────────────────────────────────────
-- 125 — Avisos de obra al ESCRITORIO del PM (Chali 2026-12-07)
-- ─────────────────────────────────────────────────────────────────────────────
-- Los avisos de Campo NO van más al menú Tareas (se va a quitar): van a una tarjeta
-- "Novedades de obra" en el escritorio del PM (/pm, Bandeja).
--   · tipo 'item'    → resumen de un ítem inspeccionado/actualizado. Lleva el ESTADO
--                      COMPLETO del ítem (fotos + observaciones abiertas/arregladas) y
--                      marca qué es nuevo; un aviso nuevo del mismo ítem reemplaza al
--                      anterior no visto (superseded) → nunca aparece "dos veces".
--   · tipo 'visita'  → el cliente firmó la visita.
--   · tipo 'general' → observación que no es de un ítem (pared, piso…).
-- contenido = JSON con lo necesario para mostrarlo (paths de fotos en Supabase; la
-- API firma las URLs al leer). ref = idempotencia de la cola offline del móvil.
-- ─────────────────────────────────────────────────────────────────────────────
BEGIN;

CREATE TABLE IF NOT EXISTS obra_avisos (
  id           SERIAL PRIMARY KEY,
  proyecto_id  INTEGER NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
  op_id        INTEGER REFERENCES ordenes_produccion(id) ON DELETE SET NULL,
  tipo         TEXT NOT NULL CHECK (tipo IN ('item','visita','general')),
  titulo       TEXT NOT NULL,
  contenido    JSONB NOT NULL DEFAULT '{}'::jsonb,
  ref          TEXT,
  created_by   UUID REFERENCES usuarios(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  visto_at     TIMESTAMPTZ,
  visto_by     UUID REFERENCES usuarios(id) ON DELETE SET NULL,
  reemplazado  BOOLEAN NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS idx_obra_avisos_pendientes ON obra_avisos (created_at DESC) WHERE visto_at IS NULL AND NOT reemplazado;
CREATE INDEX IF NOT EXISTS idx_obra_avisos_proyecto ON obra_avisos (proyecto_id, op_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_obra_avisos_ref ON obra_avisos (ref) WHERE ref IS NOT NULL;

COMMIT;
