-- 127 — materiales_mto.activo: columna faltante en PRODUCCIÓN.
-- La columna existe en el baseline y en staging, pero la base de prod se armó de un
-- esquema viejo que nunca la recibió (deuda "DB no reproducible desde el repo"). El
-- Scheduler la usa en estadoCompras (ingenieria/domain/compras.ts) para contar los
-- materiales vigentes del proyecto; sin ella, getPlanProyecto tira 500 y el plan no
-- carga (se caen el banner "Armá el plan", las tareas y los botones). El módulo de
-- Compras de todos los días NO la usa, por eso nunca se rompió.
-- Aditiva e idempotente: todos los materiales existentes quedan activos (true).
ALTER TABLE materiales_mto ADD COLUMN IF NOT EXISTS activo BOOLEAN NOT NULL DEFAULT true;
