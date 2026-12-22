-- ─────────────────────────────────────────────────────────────────────────────
-- 128 — Shipping: orden manual de los paquetes de un ítem (Chali 2026-12-21)
-- ─────────────────────────────────────────────────────────────────────────────
-- Hasta ahora el "n de N" de un paquete salía del orden de alta (id). Chali pidió
-- poder REORDENAR paquetes y MOVERLOS a otro ítem, así que el orden pasa a ser un
-- dato propio. Se rellena con el orden actual (por id) para que nada cambie en
-- los despachos existentes (incluidos los cerrados). Todo aditivo. Idempotente.
-- ─────────────────────────────────────────────────────────────────────────────
BEGIN;

ALTER TABLE shipping_paquetes ADD COLUMN IF NOT EXISTS orden INTEGER;

UPDATE shipping_paquetes s
   SET orden = x.rn
  FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY item_id ORDER BY id) AS rn FROM shipping_paquetes) x
 WHERE x.id = s.id AND s.orden IS NULL;

CREATE INDEX IF NOT EXISTS idx_shipping_paquetes_item_orden ON shipping_paquetes (item_id, orden, id);

COMMIT;
