// ─────────────────────────────────────────────────────────────────────────────
// Domain — Field / Install: punch list + sign-off en obra
// ─────────────────────────────────────────────────────────────────────────────
// Lo que el Field Specialist releva desde el móvil, en la obra:
//   · Check-in (I-04) y avance (I-05) → reusan el endpoint de archivo/foto.
//   · Punch list (I-06) → ítems con foto de problema/resuelto; al resolverse
//     todos, I-06 se completa solo.
//   · Sign-off del cliente en obra (I-07) → firma capturada in situ; completa
//     I-07 (alternativa al portal).
// Todo con evidencia real (P2). Fotos en Supabase.
// ─────────────────────────────────────────────────────────────────────────────

import type { PoolClient } from 'pg'
import pool from '../../../db/pool'
import { urlFirmadaObra } from '../../../utils/supabase'
import { recomputeScheduleForProyecto } from './recompute'
import { bloqueoPorPredecesores } from './gates'
import { marcarObservado, registrarEnvioItem } from './installitems'

type QueryRunner = PoolClient | typeof pool
const SIGNED_TTL = 3600

// Fotos de obra: siempre URL firmada (bucket privado de obra o el viejo).
const signed = (filename: string | null) => urlFirmadaObra(filename, SIGNED_TTL)

async function completarHito(runner: QueryRunner, proyectoId: number, codigo: string, evidencia: object) {
  await runner.query(
    `UPDATE schedule_hitos sh SET fecha_real = NOW(), evidencia_ref = $3::jsonb, updated_at = NOW()
       FROM schedule_planes sp
      WHERE sp.id = sh.plan_id AND sp.proyecto_id = $1 AND sp.scope = 'proyecto' AND sh.codigo = $2
        AND sh.fecha_real IS NULL`,
    [proyectoId, codigo, JSON.stringify(evidencia)])
}

// ── COLA DE INSTALACIÓN (para el móvil del Field Specialist) ─────────────────
// Proyectos con plan cuya entrega (I-07) todavía no ocurrió. Cada uno trae el
// estado de sus hitos de instalación (I-04..I-07) y cuántos ítems de punch list
// quedan abiertos, para que el móvil arme la lista sin más llamadas.
export interface InstallHito { codigo: string; nombre: string; fecha_real: string | null; fecha_planeada: string | null }
export interface InstallProyecto {
  proyecto_id: number; codigo: string; nombre: string; cliente: string | null
  fecha_objetivo: string | null; punch_abiertos: number
  items_total: number; items_instalados: number; hitos: InstallHito[]
}

const INSTALL_CODES = ['I-04', 'I-05', 'I-06', 'I-07']

export async function listInstallQueue(runner: QueryRunner): Promise<InstallProyecto[]> {
  const { rows } = await runner.query<{
    proyecto_id: number; codigo: string; nombre: string; cliente: string | null
    fecha_objetivo: string | null; hito_codigo: string; hito_nombre: string
    fecha_real: string | null; fecha_planeada: string | null; punch_abiertos: string
    items_total: string; items_instalados: string
  }>(
    `SELECT sp.proyecto_id, p.codigo, p.nombre, p.cliente,
            to_char(sp.fecha_objetivo,'YYYY-MM-DD') AS fecha_objetivo,
            sh.codigo AS hito_codigo, ph.nombre AS hito_nombre,
            to_char(sh.fecha_real,'YYYY-MM-DD') AS fecha_real,
            to_char(sh.fecha_planeada,'YYYY-MM-DD') AS fecha_planeada,
            (SELECT COUNT(*) FROM schedule_punch_items pi
              WHERE pi.proyecto_id = sp.proyecto_id AND pi.estado = 'abierto')::text AS punch_abiertos,
            (SELECT COUNT(*) FROM ordenes_produccion op
              WHERE op.proyecto_id = sp.proyecto_id AND op.status <> 'Cancelada'
                AND op.tipo IS DISTINCT FROM 'MUESTRA')::text AS items_total,
            (SELECT COUNT(*) FROM schedule_install_items si
              WHERE si.proyecto_id = sp.proyecto_id)::text AS items_instalados
       FROM schedule_planes sp
       JOIN proyectos p ON p.id = sp.proyecto_id
       JOIN schedule_hitos sh ON sh.plan_id = sp.id
       JOIN schedule_plantilla_hitos ph ON ph.plantilla_id = sp.plantilla_id AND ph.codigo = sh.codigo
      WHERE sp.scope = 'proyecto' AND sh.codigo = ANY($1)
        AND EXISTS (
          SELECT 1 FROM schedule_hitos i7 WHERE i7.plan_id = sp.id
            AND i7.codigo = 'I-07' AND i7.fecha_real IS NULL)
        -- Gate del handoff (Chali 2026-09-08): Campo verifica en el móvil SOLO después de
        -- que el PM inició la instalación (tarea 'installation' en_curso). Antes de eso el
        -- proyecto no aparece en la cola.
        AND EXISTS (
          SELECT 1 FROM ing_tareas t
            JOIN ing_tarea_tipos tt ON tt.id = t.tipo_id
            JOIN ing_proyectos ip ON ip.proyecto_ext = t.proyecto_ext
           WHERE ip.proyecto_id = sp.proyecto_id AND tt.clave = 'installation' AND t.estado = 'en_curso')
      ORDER BY sp.fecha_objetivo NULLS LAST, sp.proyecto_id, ph.orden`, [INSTALL_CODES])

  const porProyecto = new Map<number, InstallProyecto>()
  for (const r of rows) {
    let p = porProyecto.get(r.proyecto_id)
    if (!p) {
      p = {
        proyecto_id: r.proyecto_id, codigo: r.codigo, nombre: r.nombre, cliente: r.cliente,
        fecha_objetivo: r.fecha_objetivo, punch_abiertos: Number(r.punch_abiertos),
        items_total: Number(r.items_total), items_instalados: Number(r.items_instalados), hitos: [],
      }
      porProyecto.set(r.proyecto_id, p)
    }
    p.hitos.push({ codigo: r.hito_codigo, nombre: r.hito_nombre, fecha_real: r.fecha_real, fecha_planeada: r.fecha_planeada })
  }
  return [...porProyecto.values()]
}

// ── PUNCH LIST ───────────────────────────────────────────────────────────────
export interface PunchItem {
  id: number; descripcion: string; area: string | null; estado: string
  foto_problema_url: string | null; foto_resuelto_url: string | null
  nota_resuelto: string | null; created_at: string
  // Ítem en el que se encontró el daño (null = no es de un ítem, ej. una pared).
  op_id: number | null; numero_item: string | null; nombre_item: string | null
  origen: 'manual' | 'inspeccion'
  tipo: TipoObservacion | null
}

// Tipo de observación del punch list (Chali 2026-12-07: no todo es "daño").
export type TipoObservacion = 'dano' | 'imperfeccion' | 'error_instalacion'
export const TIPOS_OBSERVACION: TipoObservacion[] = ['dano', 'imperfeccion', 'error_instalacion']
const TIPO_LABEL: Record<TipoObservacion, string> = {
  dano: 'Daño', imperfeccion: 'Imperfección', error_instalacion: 'Error de instalación',
}

export async function crearPunchItem(
  runner: QueryRunner, proyectoId: number, descripcion: string, area: string | null,
  fotoProblema: string | null, usuarioId: string | null,
  // Cola offline: clientId = idempotency key del teléfono (reintento no duplica);
  // clientTs = hora real en que se creó en obra (no la hora en que volvió la señal).
  clientId: string | null = null, clientTs: string | null = null,
  opId: number | null = null, origen: 'manual' | 'inspeccion' = 'manual', tipo: TipoObservacion | null = null
): Promise<{ id: number }> {
  const { rows } = await runner.query<{ id: number; nuevo: boolean }>(
    `INSERT INTO schedule_punch_items (proyecto_id, descripcion, area, foto_problema, created_by, client_id, created_at, op_id, origen, tipo)
       VALUES ($1,$2,$3,$4,$5,$6, COALESCE($7::timestamptz, NOW()), $8, $9, $10)
     ON CONFLICT (client_id) WHERE client_id IS NOT NULL
       DO UPDATE SET descripcion = schedule_punch_items.descripcion
     RETURNING id, (xmax = 0) AS nuevo`,
    [proyectoId, descripcion, area, fotoProblema, usuarioId, clientId, clientTs, opId, origen, tipo])
  // Una observación NUEVA reabre el punch list (I-06) si la entrega todavía no se firmó.
  // Antes quedaba "cerrado" aunque hubiera pendientes de una visita anterior.
  if (rows[0].nuevo) {
    await runner.query(
      `UPDATE schedule_hitos sh SET fecha_real = NULL, evidencia_ref = NULL, updated_at = NOW()
         FROM schedule_planes sp
        WHERE sp.id = sh.plan_id AND sp.proyecto_id = $1 AND sp.scope = 'proyecto' AND sh.codigo = 'I-06'
          AND NOT EXISTS (SELECT 1 FROM schedule_hitos s7 WHERE s7.plan_id = sp.id AND s7.codigo = 'I-07' AND s7.fecha_real IS NOT NULL)`,
      [proyectoId])
  }
  return { id: rows[0].id }
}

export async function resolverPunchItem(
  runner: QueryRunner, itemId: number, fotoResuelto: string | null, usuarioId: string | null,
  nota: string | null = null
): Promise<{ ok: boolean; already?: boolean; proyectoId?: number }> {
  const { rows } = await runner.query<{ proyecto_id: number }>(
    `UPDATE schedule_punch_items
        SET estado = 'resuelto', foto_resuelto = COALESCE($2, foto_resuelto),
            nota_resuelto = COALESCE($4, nota_resuelto),
            resolved_by = $3, resolved_at = NOW()
      WHERE id = $1 AND estado <> 'resuelto' RETURNING proyecto_id`,
    [itemId, fotoResuelto, usuarioId, nota])
  if (!rows[0]) {
    // Idempotencia (reintento de la cola offline): si ya estaba resuelto, es éxito
    // silencioso; si no existe, sí es error real.
    const { rows: ex } = await runner.query<{ proyecto_id: number; estado: string }>(
      `SELECT proyecto_id, estado FROM schedule_punch_items WHERE id = $1`, [itemId])
    if (ex[0]?.estado === 'resuelto') return { ok: true, already: true, proyectoId: ex[0].proyecto_id }
    return { ok: false }
  }
  const proyectoId = rows[0].proyecto_id

  // ¿Quedan ítems abiertos? Si no, y hay al menos uno, se completa I-06.
  const { rows: cnt } = await runner.query<{ abiertos: string; total: string }>(
    `SELECT COUNT(*) FILTER (WHERE estado = 'abierto')::text AS abiertos, COUNT(*)::text AS total
       FROM schedule_punch_items WHERE proyecto_id = $1`, [proyectoId])
  if (Number(cnt[0].total) > 0 && Number(cnt[0].abiertos) === 0) {
    await completarHito(runner, proyectoId, 'I-06', { source: 'punch_list', total: Number(cnt[0].total) })
  }
  await recomputeScheduleForProyecto(runner, proyectoId, 'op')
  return { ok: true, proyectoId }
}

export async function listPunch(runner: QueryRunner, proyectoId: number): Promise<PunchItem[]> {
  const { rows } = await runner.query<{
    id: number; descripcion: string; area: string | null; estado: string
    foto_problema: string | null; foto_resuelto: string | null; nota_resuelto: string | null; created_at: string
    op_id: number | null; numero_item: string | null; nombre_item: string | null; origen: 'manual' | 'inspeccion'
    tipo: TipoObservacion | null
  }>(
    `SELECT pi.id, pi.descripcion, pi.area, pi.estado, pi.foto_problema, pi.foto_resuelto, pi.nota_resuelto,
            to_char(pi.created_at,'YYYY-MM-DD') AS created_at,
            pi.op_id, op.numero_item, op.nombre_item, pi.origen, pi.tipo
       FROM schedule_punch_items pi
       LEFT JOIN ordenes_produccion op ON op.id = pi.op_id
      WHERE pi.proyecto_id = $1 ORDER BY pi.created_at DESC, pi.id DESC`, [proyectoId])
  return Promise.all(rows.map(async (r) => ({
    id: r.id, descripcion: r.descripcion, area: r.area, estado: r.estado,
    foto_problema_url: await signed(r.foto_problema), foto_resuelto_url: await signed(r.foto_resuelto),
    nota_resuelto: r.nota_resuelto, created_at: r.created_at,
    op_id: r.op_id, numero_item: r.numero_item, nombre_item: r.nombre_item, origen: r.origen, tipo: r.tipo,
  })))
}

// El check-in (I-04) y el avance (I-05) son manual_futuro no-APROBABLES: reusan
// el endpoint de archivo/foto existente (POST .../hito/:codigo/archivo). No
// necesitan lógica propia acá.

// ── SIGN-OFF DEL CLIENTE EN OBRA (completa I-07) ─────────────────────────────
export async function registrarSignoff(
  runner: QueryRunner, proyectoId: number, nombreCliente: string | null, firma: string | null
): Promise<{ ok: boolean; already?: boolean; error?: string }> {
  // Idempotencia (reintento de la cola offline): si I-07 ya se registró, éxito
  // silencioso — no re-corremos gates ni recompute.
  const { rows: done } = await runner.query<{ fecha_real: string | null }>(
    `SELECT sh.fecha_real FROM schedule_hitos sh
       JOIN schedule_planes sp ON sp.id = sh.plan_id
      WHERE sp.proyecto_id = $1 AND sp.scope = 'proyecto' AND sh.codigo = 'I-07'`, [proyectoId])
  if (done[0]?.fecha_real) return { ok: true, already: true }

  // Punch list sin defectos: I-06 solo se cierra solo al RESOLVER un punch item
  // existente (resolverPunchItem), así que una instalación sin defectos nunca lo
  // cerraba y el sign-off quedaba trabado. Si no quedan defectos ABIERTOS, el punch
  // list está satisfecho → cerramos I-06 acá. Si hay defectos abiertos NO se cierra,
  // y el freno de predecesores de abajo bloquea el sign-off como corresponde.
  const { rows: pu } = await runner.query<{ abiertos: string }>(
    `SELECT count(*) FILTER (WHERE estado = 'abierto')::text AS abiertos
       FROM schedule_punch_items WHERE proyecto_id = $1`, [proyectoId])
  if (Number(pu[0]?.abiertos ?? 0) === 0) {
    // Antes de cerrar I-06 hay que cumplir sus previos (todos los ítems inspeccionados):
    // si no, la API dejaba firmar la entrega con ítems sin inspeccionar.
    const bloqueo6 = await bloqueoPorPredecesores(runner, proyectoId, 'I-06')
    if (bloqueo6) return { ok: false, error: bloqueo6 }
    await completarHito(runner, proyectoId, 'I-06', { source: 'punch_list', sin_defectos: true })
  }
  // Freno hacia adelante (server-side): no cerrar la entrega si faltan pasos
  // previos (punch list, instalación…). Antes esto solo lo frenaba la UI móvil.
  const bloqueo = await bloqueoPorPredecesores(runner, proyectoId, 'I-07')
  if (bloqueo) return { ok: false, error: bloqueo }
  await completarHito(runner, proyectoId, 'I-07',
    { source: 'field_signoff', cliente: nombreCliente || undefined, firma: firma || undefined })
  await recomputeScheduleForProyecto(runner, proyectoId, 'op')
  return { ok: true }
}

// ── REPORTE DE DAÑO EN OBRA (→ punch list + tarea al PM) ─────────────────────
// Field reporta un daño/falla encontrado al inspeccionar. Decisión Chali 2026-12-07
// (reemplaza la de 2026-09-20 "solo al PM"): el daño entra AUTOMÁTICAMENTE al punch
// list, atado al ítem si se eligió uno (el ítem queda inspeccionado como 'observado'),
// y además crea una tarea en el escritorio del PM (área 'administracion') con foto.
// El código del proyecto va en `subject` (el filtro por proyecto busca ahí). Idempotente
// con el mismo client_id: punch por ON CONFLICT (client_id) y tarea por source_ref.
export async function crearReporteObra(
  runner: QueryRunner, proyectoId: number, descripcion: string,
  fotoPath: string | null, fotoUrl: string | null, clientId: string | null,
  usuarioEmail: string | null, usuarioId: string | null = null, opId: number | null = null,
  tipo: TipoObservacion | null = null
): Promise<{ ok: boolean; error?: string; punchId?: number }> {
  const { rows: p } = await runner.query<{ codigo: string; nombre: string }>(
    `SELECT codigo, nombre FROM proyectos WHERE id = $1`, [proyectoId])
  if (!p[0]) return { ok: false, error: 'Proyecto no encontrado' }

  let etiqueta = ''
  if (opId !== null) {
    const { rows: op } = await runner.query<{ numero_item: string; nombre_item: string | null }>(
      `SELECT numero_item, nombre_item FROM ordenes_produccion WHERE id = $1 AND proyecto_id = $2`, [opId, proyectoId])
    if (!op[0]) return { ok: false, error: 'el ítem no pertenece a este proyecto' }
    etiqueta = `Ítem ${op[0].numero_item}${op[0].nombre_item ? ` · ${op[0].nombre_item}` : ''}`
  }

  const punch = await crearPunchItem(runner, proyectoId, descripcion, null, fotoPath, usuarioId,
    clientId, null, opId, 'inspeccion', tipo)
  if (opId !== null) await marcarObservado(runner, proyectoId, opId, usuarioId)

  await insertarAviso(runner, {
    proyectoId, opId, tipo: 'general', usuarioId, ref: `obra:${proyectoId}:${clientId ?? Date.now()}`,
    titulo: `${tipo ? TIPO_LABEL[tipo] : 'Observación'}${etiqueta ? ` en ${etiqueta}` : ' general de obra'}`,
    contenido: { etiqueta: etiqueta || null, tipo, descripcion, foto: fotoPath, punch_id: punch.id, usuario: usuarioEmail },
  })
  return { ok: true, punchId: punch.id }
}

// ── FIRMA DE VISITA (presencia del cliente; NO cierra la entrega) ─────────────
// Decisión Chali 2026-12-07: la firma significa que alguien del cliente estuvo en la
// visita; puede haber muchas antes de terminar. La entrega (I-07) se cierra aparte con
// registrarSignoff, cuando el punch list quedó en cero. Cada firma avisa al PM.
export interface FirmaVisita { id: number; nombre_cliente: string | null; nota: string | null; firma_url: string | null; created_at: string }

export async function registrarFirmaVisita(
  runner: QueryRunner, proyectoId: number, nombreCliente: string | null, firmaPath: string | null,
  _firmaUrl: string | null, nota: string | null, clientId: string | null,
  usuarioId: string | null, usuarioEmail: string | null
): Promise<{ ok: boolean; error?: string }> {
  const { rows: p } = await runner.query<{ codigo: string; nombre: string }>(
    `SELECT codigo, nombre FROM proyectos WHERE id = $1`, [proyectoId])
  if (!p[0]) return { ok: false, error: 'Proyecto no encontrado' }
  const { rows: ins } = await runner.query<{ id: number }>(
    `INSERT INTO schedule_firmas_visita (proyecto_id, nombre_cliente, firma, nota, client_id, created_by)
       VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (client_id) WHERE client_id IS NOT NULL DO NOTHING
     RETURNING id`,
    [proyectoId, nombreCliente, firmaPath, nota, clientId, usuarioId])
  if (!ins[0]) return { ok: true }   // reintento de la cola offline: ya estaba

  const { rows: pu } = await runner.query<{ abiertos: number }>(
    `SELECT COUNT(*) FILTER (WHERE estado = 'abierto')::int AS abiertos
       FROM schedule_punch_items WHERE proyecto_id = $1`, [proyectoId])
  await insertarAviso(runner, {
    proyectoId, opId: null, tipo: 'visita', usuarioId, ref: `visita:${proyectoId}:${ins[0].id}`,
    titulo: `Visita firmada por ${nombreCliente || 'el cliente'}`,
    contenido: { nombre_cliente: nombreCliente, firma: firmaPath, nota, abiertas: pu[0]?.abiertos ?? 0, usuario: usuarioEmail },
  })
  return { ok: true }
}

export async function listFirmasVisita(runner: QueryRunner, proyectoId: number): Promise<FirmaVisita[]> {
  const { rows } = await runner.query<{ id: number; nombre_cliente: string | null; nota: string | null; firma: string | null; created_at: string }>(
    `SELECT id, nombre_cliente, nota, firma, to_char(created_at,'YYYY-MM-DD HH24:MI') AS created_at
       FROM schedule_firmas_visita WHERE proyecto_id = $1 ORDER BY created_at DESC, id DESC`, [proyectoId])
  return Promise.all(rows.map(async (r) => ({
    id: r.id, nombre_cliente: r.nombre_cliente, nota: r.nota, firma_url: await signed(r.firma), created_at: r.created_at,
  })))
}

// ── RESUMEN POR ÍTEM AL PM ─────────────────────────────────────────────────────
// Chali 2026-12-07: al PM le llega la información POR ÍTEM, no foto por foto. Campo
// termina el ítem → una sola tarea con las fotos y observaciones NUEVAS desde el último
// envío (y las que se arreglaron). La primera vez = "Ítem inspeccionado"; las
// siguientes (ej. próxima visita, revisión de arreglos) = "Ítem actualizado".

export async function enviarResumenItem(
  runner: QueryRunner, proyectoId: number, opId: number, usuarioId: string | null,
  usuarioEmail: string | null, clientId: string | null
): Promise<{ ok: boolean; error?: string; abiertas?: number }> {
  const { rows: info } = await runner.query<{ codigo: string; numero_item: string; nombre_item: string | null }>(
    `SELECT p.codigo, op.numero_item, op.nombre_item
       FROM ordenes_produccion op JOIN proyectos p ON p.id = op.proyecto_id
      WHERE op.id = $1 AND op.proyecto_id = $2`, [opId, proyectoId])
  if (!info[0]) return { ok: false, error: 'el item no pertenece a este proyecto' }
  const r = await registrarEnvioItem(runner, proyectoId, opId, usuarioId)
  if (!r.ok) return { ok: false, error: r.error }
  const desde = r.prevEnviado   // null = primer envío → todo

  // Estado COMPLETO del ítem (fotos + observaciones) marcando lo nuevo desde el último
  // envío. Así el aviso nuevo reemplaza al anterior no visto sin perder nada.
  const { rows: fotos } = await runner.query<{ filename: string; nueva: boolean }>(
    `SELECT filename, ($3::timestamptz IS NULL OR created_at > $3::timestamptz) AS nueva FROM (
       SELECT foto AS filename, instalado_at AS created_at FROM schedule_install_items
        WHERE proyecto_id = $1 AND op_id = $2 AND foto IS NOT NULL
       UNION ALL
       SELECT filename, created_at FROM schedule_install_item_fotos WHERE proyecto_id = $1 AND op_id = $2
     ) f ORDER BY created_at`, [proyectoId, opId, desde])
  const { rows: obs } = await runner.query<{
    id: number; tipo: TipoObservacion | null; descripcion: string; estado: string
    foto_problema: string | null; foto_resuelto: string | null; nota_resuelto: string | null
    nueva: boolean; arreglada_ahora: boolean
  }>(
    `SELECT id, tipo, descripcion, estado, foto_problema, foto_resuelto, nota_resuelto,
            ($3::timestamptz IS NULL OR created_at > $3::timestamptz) AS nueva,
            (estado = 'resuelto' AND $3::timestamptz IS NOT NULL AND resolved_at > $3::timestamptz) AS arreglada_ahora
       FROM schedule_punch_items WHERE proyecto_id = $1 AND op_id = $2 ORDER BY created_at, id`,
    [proyectoId, opId, desde])
  const abiertas = obs.filter((o) => o.estado === 'abierto').length
  const etiqueta = `Ítem ${info[0].numero_item}${info[0].nombre_item ? ` · ${info[0].nombre_item}` : ''}`

  await insertarAviso(runner, {
    proyectoId, opId, tipo: 'item', usuarioId, ref: `item:${proyectoId}:${opId}:${clientId ?? Date.now()}`,
    titulo: `${etiqueta} — ${desde ? 'actualizado' : 'inspeccionado'}${abiertas ? ` · ${abiertas} abierta(s)` : ' · OK'}`,
    contenido: {
      etiqueta, primera: !desde, abiertas, usuario: usuarioEmail,
      fotos: fotos.map((f) => ({ path: f.filename, nueva: f.nueva })),
      observaciones: obs,
    },
  })
  return { ok: true, abiertas }
}

// ── AVISOS DE OBRA → escritorio del PM ────────────────────────────────────────
// (Chali 2026-12-07: NO al menú Tareas, que se va a quitar.)
async function insertarAviso(runner: QueryRunner, a: {
  proyectoId: number; opId: number | null; tipo: 'item' | 'visita' | 'general'
  titulo: string; contenido: Record<string, unknown>; ref: string; usuarioId: string | null
}): Promise<void> {
  // Un resumen nuevo de un ítem reemplaza al anterior todavía no visto (no duplicar).
  if (a.tipo === 'item' && a.opId !== null) {
    await runner.query(
      `UPDATE obra_avisos SET reemplazado = true
        WHERE proyecto_id = $1 AND op_id = $2 AND tipo = 'item' AND visto_at IS NULL AND NOT reemplazado
          AND (ref IS DISTINCT FROM $3)`, [a.proyectoId, a.opId, a.ref])
  }
  await runner.query(
    `INSERT INTO obra_avisos (proyecto_id, op_id, tipo, titulo, contenido, ref, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (ref) WHERE ref IS NOT NULL DO NOTHING`,
    [a.proyectoId, a.opId, a.tipo, a.titulo, JSON.stringify(a.contenido), a.ref, a.usuarioId])
}

export interface AvisoObra {
  id: number; proyecto_id: number; proyecto_codigo: string; proyecto_nombre: string
  op_id: number | null; tipo: 'item' | 'visita' | 'general'; titulo: string
  contenido: Record<string, any>; created_at: string
}

/** Avisos pendientes (no vistos, no reemplazados) con las fotos ya firmadas. */
export async function listAvisosObra(runner: QueryRunner): Promise<AvisoObra[]> {
  const { rows } = await runner.query<AvisoObra>(
    `SELECT a.id, a.proyecto_id, p.codigo AS proyecto_codigo, p.nombre AS proyecto_nombre,
            a.op_id, a.tipo, a.titulo, a.contenido, to_char(a.created_at,'YYYY-MM-DD HH24:MI') AS created_at
       FROM obra_avisos a JOIN proyectos p ON p.id = a.proyecto_id
      WHERE a.visto_at IS NULL AND NOT a.reemplazado
      ORDER BY a.created_at DESC LIMIT 100`)
  for (const r of rows) {
    const c = r.contenido ?? {}
    if (Array.isArray(c.fotos)) c.fotos = await Promise.all(c.fotos.map(async (f: any) => ({ ...f, url: await signed(f.path) })))
    if (Array.isArray(c.observaciones)) c.observaciones = await Promise.all(c.observaciones.map(async (o: any) => ({
      ...o, foto_problema_url: await signed(o.foto_problema), foto_resuelto_url: await signed(o.foto_resuelto),
    })))
    if (c.foto) c.foto_url = await signed(c.foto)
    if (c.firma) c.firma_url = await signed(c.firma)
  }
  return rows
}

export async function marcarAvisoVisto(runner: QueryRunner, id: number, usuarioId: string | null): Promise<void> {
  await runner.query(`UPDATE obra_avisos SET visto_at = NOW(), visto_by = $2 WHERE id = $1 AND visto_at IS NULL`, [id, usuarioId])
}
