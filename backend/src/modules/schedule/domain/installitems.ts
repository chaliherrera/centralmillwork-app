// ─────────────────────────────────────────────────────────────────────────────
// Domain — Checklist de instalación por item (OP) de cada proyecto
// ─────────────────────────────────────────────────────────────────────────────
// La lista de cosas a instalar de un proyecto = sus Órdenes de Producción
// (ordenes_produccion). Se deriva en vivo; acá solo guardamos el "instalado ✓"
// por item (op_id) con su foto y autor. Cuando TODOS los items del proyecto
// están instalados, el hito I-05 "Instalación en curso" se completa solo (P2).
// Si se desmarca uno y ya no están todos, I-05 vuelve a pendiente.
// ─────────────────────────────────────────────────────────────────────────────

import type { PoolClient } from 'pg'
import pool from '../../../db/pool'
import { supabase, supabaseEnabled, SUPABASE_BUCKET } from '../../../utils/supabase'
import { recomputeScheduleForProyecto } from './recompute'

type QueryRunner = PoolClient | typeof pool
const SIGNED_TTL = 3600

async function signed(filename: string | null): Promise<string | null> {
  if (!filename || !supabaseEnabled || !supabase) return null
  const { data } = await supabase.storage.from(SUPABASE_BUCKET).createSignedUrl(filename, SIGNED_TTL)
  return data?.signedUrl ?? null
}

export interface InstallItem {
  op_id: number
  numero_orden: string
  numero_item: string
  cantidad: number
  unidad: string | null
  op_status: string
  nombre_item: string | null   // nombre legible ("Reception desk"); null = no cargado
  instalado: boolean           // = inspeccionado (la fila existe)
  resultado: 'ok' | 'observado' | null
  punch_abiertos: number       // daños abiertos de este ítem
  foto_url: string | null      // foto "portada" (compat)
  fotos: string[]              // TODAS las fotos del ítem (portada + adicionales)
  nota: string | null
  instalado_at: string | null
}

/** Lista de items a instalar de un proyecto (OPs + estado de instalación). */
export async function listInstallItems(runner: QueryRunner, proyectoId: number): Promise<InstallItem[]> {
  const { rows } = await runner.query<{
    op_id: number; numero_orden: string; numero_item: string; cantidad: number
    unidad: string | null; op_status: string; foto: string | null; nota: string | null
    instalado_at: string | null; fotos_extra: string[] | null
    nombre_item: string | null; resultado: 'ok' | 'observado' | null; punch_abiertos: number
  }>(
    `SELECT op.id AS op_id, op.numero_orden, op.numero_item, op.cantidad, op.unidad,
            op.status AS op_status, ii.foto, ii.nota, op.nombre_item, ii.resultado,
            (SELECT COUNT(*)::int FROM schedule_punch_items pi
              WHERE pi.proyecto_id = op.proyecto_id AND pi.op_id = op.id AND pi.estado = 'abierto') AS punch_abiertos,
            to_char(ii.instalado_at,'YYYY-MM-DD') AS instalado_at,
            (SELECT array_agg(f.filename ORDER BY f.created_at)
               FROM schedule_install_item_fotos f
              WHERE f.proyecto_id = op.proyecto_id AND f.op_id = op.id) AS fotos_extra
       FROM ordenes_produccion op
       LEFT JOIN schedule_install_items ii ON ii.op_id = op.id AND ii.proyecto_id = op.proyecto_id
      WHERE op.proyecto_id = $1 AND op.status <> 'Cancelada' AND op.tipo IS DISTINCT FROM 'MUESTRA'
      -- Orden fijo y numérico (1, 2, … 10, 12): en obra los ítems no tienen que "saltar"
      -- de lugar al inspeccionarlos.
      ORDER BY NULLIF(regexp_replace(op.numero_item, '\\D', '', 'g'), '')::int NULLS LAST, op.numero_item, op.id`, [proyectoId])
  return Promise.all(rows.map(async (r) => {
    const foto_url = await signed(r.foto)
    const extras = await Promise.all((r.fotos_extra ?? []).map((f) => signed(f)))
    const fotos = [foto_url, ...extras].filter((u): u is string => !!u)
    return {
      op_id: r.op_id, numero_orden: r.numero_orden, numero_item: r.numero_item,
      cantidad: r.cantidad, unidad: r.unidad, op_status: r.op_status,
      nombre_item: r.nombre_item, resultado: r.resultado, punch_abiertos: r.punch_abiertos,
      instalado: r.instalado_at !== null, foto_url, fotos, nota: r.nota,
      instalado_at: r.instalado_at,
    }
  }))
}

/** Cuenta total de items y cuántos instalados, para progreso. */
export async function contarInstall(runner: QueryRunner, proyectoId: number): Promise<{ total: number; instalados: number }> {
  const { rows } = await runner.query<{ total: string; instalados: string }>(
    `SELECT COUNT(op.*)::text AS total,
            COUNT(ii.id)::text AS instalados
       FROM ordenes_produccion op
       LEFT JOIN schedule_install_items ii ON ii.op_id = op.id AND ii.proyecto_id = op.proyecto_id
      WHERE op.proyecto_id = $1 AND op.status <> 'Cancelada' AND op.tipo IS DISTINCT FROM 'MUESTRA'`, [proyectoId])
  return { total: Number(rows[0].total), instalados: Number(rows[0].instalados) }
}

/** Setea o limpia I-05 según si TODOS los items están instalados. */
async function sincronizarI05(runner: QueryRunner, proyectoId: number) {
  const { total, instalados } = await contarInstall(runner, proyectoId)
  const completo = total > 0 && instalados === total
  if (completo) {
    await runner.query(
      `UPDATE schedule_hitos sh SET fecha_real = COALESCE(fecha_real, NOW()),
              evidencia_ref = $2::jsonb, updated_at = NOW()
         FROM schedule_planes sp
        WHERE sp.id = sh.plan_id AND sp.proyecto_id = $1 AND sp.scope = 'proyecto' AND sh.codigo = 'I-05'`,
      [proyectoId, JSON.stringify({ source: 'install_items', total })])
  } else {
    // Si dejó de estar completo, I-05 vuelve a pendiente (evidencia manda).
    await runner.query(
      `UPDATE schedule_hitos sh SET fecha_real = NULL, evidencia_ref = NULL, updated_at = NOW()
         FROM schedule_planes sp
        WHERE sp.id = sh.plan_id AND sp.proyecto_id = $1 AND sp.scope = 'proyecto' AND sh.codigo = 'I-05'`,
      [proyectoId])
  }
}

/** Marca un item como instalado (upsert). Completa I-05 si quedan todos. */
export async function marcarInstalado(
  runner: QueryRunner, proyectoId: number, opId: number,
  foto: string | null, nota: string | null, usuarioId: string | null
): Promise<{ ok: boolean; error?: string }> {
  // El OP debe pertenecer al proyecto.
  const { rows } = await runner.query<{ id: number }>(
    `SELECT id FROM ordenes_produccion WHERE id = $1 AND proyecto_id = $2`, [opId, proyectoId])
  if (!rows[0]) return { ok: false, error: 'el item no pertenece a este proyecto' }

  // resultado: "Verificado OK" = 'ok', salvo que el ítem tenga daños abiertos en el
  // punch list (ahí sigue 'observado' hasta que se resuelvan).
  await runner.query(
    `INSERT INTO schedule_install_items (proyecto_id, op_id, foto, nota, instalado_por, resultado)
       VALUES ($1,$2,$3,$4,$5,
               CASE WHEN EXISTS (SELECT 1 FROM schedule_punch_items pi
                                  WHERE pi.proyecto_id = $1 AND pi.op_id = $2 AND pi.estado = 'abierto')
                    THEN 'observado' ELSE 'ok' END)
     ON CONFLICT (proyecto_id, op_id) DO UPDATE
       SET foto = COALESCE(EXCLUDED.foto, schedule_install_items.foto),
           nota = COALESCE(EXCLUDED.nota, schedule_install_items.nota),
           resultado = EXCLUDED.resultado,
           instalado_por = EXCLUDED.instalado_por, instalado_at = NOW()`,
    [proyectoId, opId, foto, nota, usuarioId])

  await sincronizarI05(runner, proyectoId)
  await recomputeScheduleForProyecto(runner, proyectoId, 'op')
  return { ok: true }
}

/** Campo TERMINA el ítem: queda inspeccionado (ok si no tiene observaciones abiertas,
 *  'observado' si tiene) y se marca hasta cuándo ya se le envió al PM. Devuelve el
 *  envío anterior (null = primera vez) para armar el resumen solo con lo nuevo. */
export async function registrarEnvioItem(
  runner: QueryRunner, proyectoId: number, opId: number, usuarioId: string | null
): Promise<{ ok: boolean; error?: string; prevEnviado: string | null }> {
  const { rows } = await runner.query<{ id: number }>(
    `SELECT id FROM ordenes_produccion WHERE id = $1 AND proyecto_id = $2`, [opId, proyectoId])
  if (!rows[0]) return { ok: false, error: 'el item no pertenece a este proyecto', prevEnviado: null }
  const { rows: prev } = await runner.query<{ enviado_at: string | null }>(
    `SELECT enviado_at::text FROM schedule_install_items WHERE proyecto_id = $1 AND op_id = $2`, [proyectoId, opId])
  await runner.query(
    `INSERT INTO schedule_install_items (proyecto_id, op_id, instalado_por, resultado, enviado_at)
       VALUES ($1,$2,$3,
               CASE WHEN EXISTS (SELECT 1 FROM schedule_punch_items pi
                                  WHERE pi.proyecto_id = $1 AND pi.op_id = $2 AND pi.estado = 'abierto')
                    THEN 'observado' ELSE 'ok' END, NOW())
     ON CONFLICT (proyecto_id, op_id) DO UPDATE
       SET resultado = EXCLUDED.resultado, enviado_at = NOW(),
           instalado_por = COALESCE(schedule_install_items.instalado_por, EXCLUDED.instalado_por)`,
    [proyectoId, opId, usuarioId])
  await sincronizarI05(runner, proyectoId)
  await recomputeScheduleForProyecto(runner, proyectoId, 'op')
  return { ok: true, prevEnviado: prev[0]?.enviado_at ?? null }
}

/** Un daño reportado en el ítem lo deja inspeccionado como 'observado' (sin pisar foto/nota). */
export async function marcarObservado(
  runner: QueryRunner, proyectoId: number, opId: number, usuarioId: string | null
): Promise<void> {
  await runner.query(
    `INSERT INTO schedule_install_items (proyecto_id, op_id, instalado_por, resultado)
       VALUES ($1,$2,$3,'observado')
     ON CONFLICT (proyecto_id, op_id) DO UPDATE SET resultado = 'observado'`,
    [proyectoId, opId, usuarioId])
  await sincronizarI05(runner, proyectoId)
}

/** Agrega una foto ADICIONAL a un ítem instalado. Idempotente por client_id. */
export async function agregarFotoInstalada(
  runner: QueryRunner, proyectoId: number, opId: number,
  filename: string, clientId: string | null, usuarioId: string | null
): Promise<{ ok: boolean; error?: string }> {
  const { rows } = await runner.query<{ id: number }>(
    `SELECT id FROM ordenes_produccion WHERE id = $1 AND proyecto_id = $2`, [opId, proyectoId])
  if (!rows[0]) return { ok: false, error: 'el item no pertenece a este proyecto' }
  await runner.query(
    `INSERT INTO schedule_install_item_fotos (proyecto_id, op_id, filename, client_id, created_by)
       VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (client_id) WHERE client_id IS NOT NULL DO NOTHING`,
    [proyectoId, opId, filename, clientId, usuarioId])
  return { ok: true }
}

/** Deshace la instalación de un item. Si ya no están todos, I-05 vuelve a pendiente. */
export async function desmarcarInstalado(
  runner: QueryRunner, proyectoId: number, opId: number
): Promise<{ ok: boolean }> {
  await runner.query(`DELETE FROM schedule_install_items WHERE proyecto_id = $1 AND op_id = $2`, [proyectoId, opId])
  await sincronizarI05(runner, proyectoId)
  await recomputeScheduleForProyecto(runner, proyectoId, 'op')
  return { ok: true }
}
