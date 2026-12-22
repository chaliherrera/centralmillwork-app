-- ─────────────────────────────────────────────────────────────────────────────
-- 129 · Etiquetas de los paquetes de shipping (Chali 2026-12-21)
-- ─────────────────────────────────────────────────────────────────────────────
-- Registro de la última etiqueta impresa de cada paquete, para que el kiosko
-- muestre "Etiqueta impresa" o avise "quedó desactualizada: reimprimir" cuando
-- después de imprimir cambia algo que va en la etiqueta (n de N, ítem, contenido…).
--   · etiqueta_impresa_at   → cuándo se imprimió por última vez
--   · etiqueta_datos        → lo que decía esa etiqueta (para comparar)
--   · etiqueta_impresiones  → cuántas veces se imprimió
-- El código fijo del paquete (P-000123) sale del id: no necesita columna.
-- Solo AGREGA columnas (nullable / con default): no toca datos existentes.
-- ─────────────────────────────────────────────────────────────────────────────
BEGIN;

ALTER TABLE shipping_paquetes
  ADD COLUMN IF NOT EXISTS etiqueta_impresa_at  TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS etiqueta_datos       JSONB,
  ADD COLUMN IF NOT EXISTS etiqueta_impresiones INTEGER NOT NULL DEFAULT 0;

COMMIT;
