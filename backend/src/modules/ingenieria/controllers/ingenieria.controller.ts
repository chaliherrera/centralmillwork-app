// ─────────────────────────────────────────────────────────────────────────────
// Controller — Plan de Ingeniería
// ─────────────────────────────────────────────────────────────────────────────
import { Request, Response, NextFunction } from 'express'
import { z } from 'zod'
import pool from '../../../db/pool'
import { createError } from '../../../middleware/errorHandler'
import {
  getResumen, listProyectos, listTareas, getCargaPorIngeniero, getTareasDeCelda,
  getCargaPorEtapa, getProyectosDeEtapa, getLookaheadEtapa,
  crearTarea, actualizarTarea, reportarAvance, getPlanProyecto,
  borrarTareaConReconexion, agregarDep, borrarDep, listReprogramaciones, recomputarYGuardar,
  reabrirShopDrawingsPorRechazo, cerrarGatePorAprobacion, cerrarReleasePorSdUpdate,
  aplicarCambiosDeps, moverTarea, reasignarIngeniero, reordenarVisual, setPredecesores, guardarBaseline, fijarFechaTarea,
} from '../domain/tareas'
import { listReservasPendientes, liberarReserva } from '../domain/reservas'
import { listIngenieros, actualizarIngeniero } from '../domain/ingenieros'
import {
  generarPlanIngenieria, aceptarPlanPM, proponerFechasBorrador, generarPropuestaBorrador,
  enviarAClienteDeal, registrarAprobacionCliente, activarProyecto, listDealsEnCurso,
  listPendientesScheduler,
} from '../domain/plan_inicial'
import { estadoDeposito, overrideGate, listDepositosBloqueando, listPagosPorCobrar } from '../domain/deposito'
import { listMuestrasPorProyecto } from '../domain/muestras'
import { listComprasPorProyecto } from '../domain/compras'
import { detalleInstalacion, listInstalacionesPM } from '../domain/instalacion'
import { getEscritorio, getEscritorioResumen, ROLES_RUTA_POR_APP } from '../domain/escritorio'
import { listNovedadesCliente } from '../domain/novedades'

function pid(req: Request): number {
  const id = parseInt(String(req.params.id ?? req.params.proyectoId), 10)
  if (Number.isNaN(id)) throw createError('id de proyecto inválido', 400)
  return id
}

// POST /api/ingenieria/proyecto/:id/reservar  — "Armar plan" del Scheduler.
// Proceso simplificado: crea el BORRADOR del plan (18 pasos EN ORDEN, con las duraciones
// de la plantilla, SIN ingeniero y SIN fechas). El Gantt queda vacío hasta que el
// Scheduler elija ingeniero y ponga/proponga las fechas. El deal pasa a 'esperando_pm'
// (= con el Scheduler, plan en construcción).
export async function reservarHandler(req: Request, res: Response, next: NextFunction) {
  const client = await pool.connect()
  try {
    const id = pid(req)
    await client.query('BEGIN')
    const r = await generarPlanIngenieria(client, id, { origen: 'sugerencia', modo: 'borrador' })
    if (!r.error) await client.query(`UPDATE proyectos SET deal_estado = 'esperando_pm' WHERE id = $1`, [id])
    await client.query('COMMIT')
    if (r.error) return next(createError(r.error, 400))
    res.status(201).json({ data: r })
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); next(e) } finally { client.release() }
}
// POST /api/ingenieria/proyecto/:id/proponer-fechas — ayuda: enciende el ancla y el CPM
// calcula un cronograma de arranque desde las duraciones + dependencias (el Scheduler ajusta).
export async function proponerFechasHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const r = await proponerFechasBorrador(pool, pid(req))
    if (!r.ok) return next(createError(r.error ?? 'no se pudo proponer fechas', 400))
    res.json({ data: r })
  } catch (e) { next(e) }
}
// POST /api/ingenieria/proyecto/:id/generar-propuesto — el Scheduler da por listas las
// fechas → se muestran Entrega estimada / Termina / Holgura.
export async function generarPropuestaHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const r = await generarPropuestaBorrador(pool, pid(req))
    if (!r.ok) return next(createError(r.error ?? 'no se pudo generar la propuesta', 400))
    res.json({ data: r })
  } catch (e) { next(e) }
}
// POST /api/ingenieria/proyecto/:id/enviar-estimados — concluye la tarea del Scheduler:
// endurece el plan (sugerencia→app) y se lo pasa a Estimados (deal → 'plan_propuesto').
// Exige que la propuesta ya esté generada (fechas listas).
export async function enviarEstimadosHandler(req: Request, res: Response, next: NextFunction) {
  const client = await pool.connect()
  try {
    const id = pid(req)
    await client.query('BEGIN')
    const { rows } = await client.query<{ pg: boolean | null }>(
      `SELECT ip.propuesta_generada AS pg FROM ing_proyectos ip JOIN proyectos p ON p.id = ip.proyecto_id WHERE p.id = $1`, [id])
    if (!rows[0]?.pg) { await client.query('ROLLBACK').catch(() => {}); return next(createError('generá el plan propuesto antes de enviarlo a Estimados', 400)) }
    const r = await aceptarPlanPM(client, id)
    await client.query('COMMIT')
    if (r.error) return next(createError(r.error, 400))
    res.json({ data: r })
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); next(e) } finally { client.release() }
}
// GET /api/ingenieria/reservas-pendientes
export async function reservasPendientesHandler(_req: Request, res: Response, next: NextFunction) {
  try { res.json({ data: await listReservasPendientes(pool) }) } catch (e) { next(e) }
}
// POST /api/ingenieria/reserva/:proyectoId/confirmar
// El PM ACEPTA el plan sugerido → se endurece (origen 'sugerencia' → 'app'), preservando
// las ediciones del PM (podar/asignar/mover). El deal pasa a 'plan_propuesto'.
export async function confirmarReservaHandler(req: Request, res: Response, next: NextFunction) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const r = await aceptarPlanPM(client, pid(req))
    await client.query('COMMIT')
    if (r.error) return next(createError(r.error, 400))
    res.json({ data: r })
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); next(e) } finally { client.release() }
}
// DELETE /api/ingenieria/proyecto/:id/reserva
export async function liberarReservaHandler(req: Request, res: Response, next: NextFunction) {
  try { res.json({ data: await liberarReserva(pool, pid(req)) }) } catch (e) { next(e) }
}

// ── Handoff Estimados → Cliente → PM ─────────────────────────────────────────
// GET /api/ingenieria/deals — deals en curso (tracker de Estimados + activar del PM)
export async function dealsEnCursoHandler(_req: Request, res: Response, next: NextFunction) {
  try { res.json({ data: await listDealsEnCurso(pool) }) } catch (e) { next(e) }
}
// GET /api/ingenieria/scheduler/pendientes — bandeja del Scheduler (take-offs esperando plan)
export async function pendientesSchedulerHandler(_req: Request, res: Response, next: NextFunction) {
  try { res.json({ data: await listPendientesScheduler(pool) }) } catch (e) { next(e) }
}
// POST /api/ingenieria/proyecto/:id/enviar-cliente — Estimados manda el schedule al cliente
export async function enviarClienteHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const r = await enviarAClienteDeal(pool, pid(req), req.user?.id ?? null)
    if (!r.ok) return next(createError(r.error ?? 'no se pudo enviar', 400))
    res.json({ data: r })
  } catch (e) { next(e) }
}
// POST /api/ingenieria/proyecto/:id/cliente-aprobo — Estimados registra la aprobación del cliente
export async function clienteAproboHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const r = await registrarAprobacionCliente(pool, pid(req))
    if (!r.ok) return next(createError(r.error ?? 'no se pudo registrar', 400))
    res.json({ data: r })
  } catch (e) { next(e) }
}
// POST /api/ingenieria/proyecto/:id/activar — el PM activa el proyecto (prospecto → activo)
export async function activarProyectoHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const r = await activarProyecto(pool, pid(req))
    if (!r.ok) return next(createError(r.error ?? 'no se pudo activar', 400))
    res.json({ data: r })
  } catch (e) { next(e) }
}

export async function resumenHandler(_req: Request, res: Response, next: NextFunction) {
  try {
    const [resumen, proyectos] = await Promise.all([getResumen(pool), listProyectos(pool)])
    res.json({ data: { resumen, proyectos } })
  } catch (e) { next(e) }
}

export async function tareasHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const proyecto = typeof req.query.proyecto === 'string' && req.query.proyecto ? req.query.proyecto : undefined
    res.json({ data: await listTareas(pool, proyecto) })
  } catch (e) { next(e) }
}

export async function cargaHandler(_req: Request, res: Response, next: NextFunction) {
  try {
    res.json({ data: await getCargaPorIngeniero(pool) })
  } catch (e) { next(e) }
}

// GET /api/ingenieria/carga/detalle?ingeniero=<nombre>&semana=<YYYY-MM-DD (lunes)>
export async function cargaDetalleHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const ing = typeof req.query.ingeniero === 'string' ? req.query.ingeniero : ''
    const semana = typeof req.query.semana === 'string' ? req.query.semana : ''
    if (!ing || !/^\d{4}-\d{2}-\d{2}$/.test(semana)) return next(createError('faltan ingeniero/semana', 400))
    res.json({ data: await getTareasDeCelda(pool, ing, semana) })
  } catch (e) { next(e) }
}

// GET /api/ingenieria/carga-etapas — mapa de calor de etapas del portafolio
// ?sugerencia=<proyecto_ext> superpone la huella del plan sugerido de ese proyecto.
export async function cargaEtapasHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const sug = typeof req.query.sugerencia === 'string' && req.query.sugerencia ? req.query.sugerencia : undefined
    res.json({ data: await getCargaPorEtapa(pool, { sugerenciaExt: sug }) })
  } catch (e) { next(e) }
}
// GET /api/ingenieria/carga-etapas/detalle?etapa=<clave>&semana=<YYYY-MM-DD>
export async function etapaDetalleHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const etapa = typeof req.query.etapa === 'string' ? req.query.etapa : ''
    const semana = typeof req.query.semana === 'string' ? req.query.semana : ''
    if (!etapa || !/^\d{4}-\d{2}-\d{2}$/.test(semana)) return next(createError('faltan etapa/semana', 400))
    res.json({ data: await getProyectosDeEtapa(pool, etapa, semana) })
  } catch (e) { next(e) }
}

// GET /api/ingenieria/lookahead?etapa=<clave>&desde=<YYYY-MM-DD>&semanas=<1..8>
// Día a día de una etapa en un rango de semanas, across proyectos (simultaneidad + ítems).
export async function lookaheadHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const etapa = typeof req.query.etapa === 'string' ? req.query.etapa : ''
    const desde = typeof req.query.desde === 'string' ? req.query.desde : ''
    const semanas = Math.max(1, Math.min(8, parseInt(String(req.query.semanas ?? '3'), 10) || 3))
    if (!etapa || !/^\d{4}-\d{2}-\d{2}$/.test(desde)) return next(createError('faltan etapa/desde (YYYY-MM-DD)', 400))
    const hasta = new Date(Date.parse(desde + 'T00:00:00Z') + (semanas * 7 - 1) * 86_400_000).toISOString().slice(0, 10)
    res.json({ data: await getLookaheadEtapa(pool, etapa, desde, hasta) })
  } catch (e) { next(e) }
}

// GET /api/ingenieria/plan?proyecto=<proyecto_ext>  → tareas + dependencias + holgura/riesgo
export async function planHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const proyecto = typeof req.query.proyecto === 'string' ? req.query.proyecto : ''
    if (!proyecto) return next(createError('falta el parámetro proyecto', 400))
    res.json({ data: await getPlanProyecto(pool, proyecto) })
  } catch (e) { next(e) }
}

const tareaSchema = z.object({
  proyecto_ext: z.string().max(200).nullish(),
  nombre: z.string().min(1).max(300),
  asignado_nombre: z.string().max(120).nullish(),
  allocation_pct: z.number().min(0).max(20).optional(),
  dur_dias: z.number().min(0).max(365).optional(),
  fecha_inicio: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  fecha_fin: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  estado: z.enum(['pendiente', 'en_curso', 'hecha', 'na']).optional(),
  comentario: z.string().max(1000).nullish(),
  avance_pct: z.number().min(0).max(1).nullish(),  // % manual del Scheduler (0..1) para tareas de diseño
})

export async function crearTareaHandler(req: Request, res: Response, next: NextFunction) {
  const parsed = tareaSchema.safeParse(req.body)
  if (!parsed.success) return next(createError('Datos inválidos', 400))
  try {
    const r = await crearTarea(pool, parsed.data)
    if (parsed.data.proyecto_ext) await recomputarYGuardar(pool, parsed.data.proyecto_ext)
    res.status(201).json({ data: r })
  } catch (e) { next(e) }
}

export async function actualizarTareaHandler(req: Request, res: Response, next: NextFunction) {
  const id = parseInt(String(req.params.id), 10)
  if (Number.isNaN(id)) return next(createError('id inválido', 400))
  const parsed = tareaSchema.partial({ nombre: true }).safeParse(req.body)
  if (!parsed.success) return next(createError('Datos inválidos', 400))
  try {
    const ok = await actualizarTarea(pool, id, parsed.data as any)
    if (!ok) return next(createError('tarea no encontrada', 404))
    // El PM ajusta duración/deps/allocation → el CPM manda: recalculamos y PERSISTIMOS
    // las fechas de todo el proyecto para que el heatmap (lee fechas guardadas) siga al
    // Gantt (recalcula en vivo). Mismo patrón que re-anclaje/depósito/candado.
    const { rows } = await pool.query<{ ext: string | null }>(`SELECT proyecto_ext AS ext FROM ing_tareas WHERE id = $1`, [id])
    if (rows[0]?.ext) await recomputarYGuardar(pool, rows[0].ext)
    res.json({ data: { ok: true } })
  } catch (e) { next(e) }
}

// PATCH /api/ingenieria/tareas/:id/avance — Ingeniería reporta avance de SU tarea.
// Ejecución: estado/comentario + fechas de compromiso y cumplimiento (patrón
// "comprometida + cumplida", ej. field measurements). La estructura del plan es del PM.
const fechaOpt = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish()
const avanceSchema = z.object({
  estado: z.enum(['pendiente', 'en_curso', 'hecha', 'na']).optional(),
  comentario: z.string().max(1000).nullish(),
  fecha_compromiso: fechaOpt,
  fecha_fin_real: fechaOpt,
  reprogramacion_pedida: z.boolean().optional(),
  reprogramacion_motivo: z.string().max(500).nullish(),
  decision: z.enum(['aprobado', 'rechazado', 'con_comentarios']).nullish(),
  decision_comentarios: z.string().max(1000).nullish(),
  envio_metodo: z.enum(['correo', 'portal', 'ambos']).nullish(),
})
/**
 * Opción A (Chali): el escritorio del ingeniero MANDA. Cuando el ingeniero completa una
 * tarea que mapea a un hito del journey (ing_tarea_tipos.hito_codigo), marcamos ese hito
 * como cumplido con la fecha de cumplimiento. Así el journey refleja también el completado,
 * no solo las fechas. Best-effort: si el hito no aplica o lo frena un predecesor, no rompe.
 */
async function sincronizarHitoDeTarea(tareaId: number): Promise<boolean> {
  const { rows } = await pool.query<{ hito: string | null; ext: string | null; estado: string; fin: string | null }>(
    `SELECT tt.hito_codigo AS hito, t.proyecto_ext AS ext, t.estado,
            to_char(COALESCE(t.fecha_fin_real, t.fecha_fin), 'YYYY-MM-DD') AS fin
       FROM ing_tareas t JOIN ing_tarea_tipos tt ON tt.id = t.tipo_id WHERE t.id = $1`, [tareaId])
  const r = rows[0]
  if (!r?.hito || r.estado !== 'hecha' || !r.ext || !r.fin) return false
  const { rows: pr } = await pool.query<{ pid: number | null }>(
    `SELECT proyecto_id AS pid FROM ing_proyectos WHERE proyecto_ext = $1`, [r.ext])
  const pid = pr[0]?.pid
  if (!pid) return false
  try {
    const { registrarHito } = await import('../../schedule/domain/registro')
    const res = await registrarHito(pool, pid, r.hito, r.fin, 'Completado por Ingeniería', 'Ingeniería')
    return res.ok
  } catch { return false }
}

export async function avanceTareaHandler(req: Request, res: Response, next: NextFunction) {
  const id = parseInt(String(req.params.id), 10)
  if (Number.isNaN(id)) return next(createError('id inválido', 400))
  const parsed = avanceSchema.safeParse(req.body)
  if (!parsed.success || Object.keys(parsed.data).length === 0)
    return next(createError('Datos inválidos', 400))
  try {
    // Orden de la ruta: no se puede COMPLETAR una tarea si sus predecesores que son
    // trabajo del ingeniero todavía no están hechos. Frenan los tipos cuyo plan dice
    // que la predecesora termina antes/junto: FS (fin→inicio) y FF (fin→fin, decisión
    // Chali 2026-11-16). SS/SF NO frenan el cierre (acotan el inicio, no el fin).
    // Las dependencias con candado abierto (ignorada_at) NO frenan — consistente con el
    // escritorio. Solo mira predecesores de rol ingeniería/field (no los auto de Compras).
    if (parsed.data.estado === 'hecha' || parsed.data.fecha_fin_real) {
      const { rows: pend } = await pool.query<{ nombre: string; tipo: string }>(
        `SELECT dd.nombre, td.tipo
           FROM ing_tarea_deps td
           JOIN ing_tareas dd ON dd.id = td.depende_de_id
           JOIN ing_tarea_tipos dtt ON dtt.id = dd.tipo_id
          WHERE td.tarea_id = $1 AND td.tipo IN ('FS', 'FF')
            AND td.ignorada_at IS NULL
            AND dtt.rol IN ('ingenieria', 'field')
            AND dd.estado NOT IN ('hecha', 'na')`, [id])
      if (pend.length) {
        const lista = pend.map((p) => (p.tipo === 'FF' ? `${p.nombre} (debe terminar junto)` : p.nombre)).join(', ')
        return next(createError(`Falta completar primero: ${lista}`, 400))
      }
    }
    const ok = await reportarAvance(pool, id, parsed.data)
    if (!ok) return next(createError('tarea no encontrada', 404))
    // Espejo de la decisión del cliente en la revisión (#7):
    //  · RECHAZADO → shop_drawings vuelve a "pendiente" (re-dibujar; el PM ajusta los días).
    //  · APROBADO  → se cierra el gate del cliente (#8) y arrancan 9-13 por la dependencia.
    let reabierto = false, gateCerrado = false, releaseCerrado = false
    if (parsed.data.decision === 'rechazado')
      reabierto = await reabrirShopDrawingsPorRechazo(pool, id, parsed.data.decision_comentarios ?? null)
    else if (parsed.data.decision === 'aprobado')
      gateCerrado = await cerrarGatePorAprobacion(pool, id, parsed.data.fecha_fin_real ?? null)
    // Release (#12) AUTO: si se completó el SD update / final set (#11), cerrar el release.
    if (parsed.data.estado === 'hecha')
      releaseCerrado = await cerrarReleasePorSdUpdate(pool, id)
    // Opción A: completar la tarea marca su hito en el journey (el journey refleja el Gantt).
    let hitoMarcado = false
    if (parsed.data.estado === 'hecha')
      hitoMarcado = await sincronizarHitoDeTarea(id)
    // Refrescar el journey SIEMPRE tras un cambio de estado/decisión/fecha (aunque el paso no
    // mapee a un hito manual — ej. samples es aprobable por portal): así el recorrido queda al
    // día. NO mueve fechas (Q5: el CPM usa duración+deps, no la fecha real; el PM replanifica).
    if (parsed.data.estado || parsed.data.decision || parsed.data.fecha_fin_real) {
      const { rows: er } = await pool.query<{ ext: string | null }>(`SELECT proyecto_ext AS ext FROM ing_tareas WHERE id = $1`, [id])
      if (er[0]?.ext) await recomputarYGuardar(pool, er[0].ext)
    }
    res.json({ data: { ok: true, shop_drawings_reabierto: reabierto, gate_cerrado: gateCerrado, release_cerrado: releaseCerrado, hito_journey_marcado: hitoMarcado } })
  } catch (e) { next(e) }
}

export async function borrarTareaHandler(req: Request, res: Response, next: NextFunction) {
  const id = parseInt(String(req.params.id), 10)
  if (Number.isNaN(id)) return next(createError('id inválido', 400))
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const { rows: er } = await client.query<{ ext: string | null }>(`SELECT proyecto_ext AS ext FROM ing_tareas WHERE id = $1`, [id])
    const ext = er[0]?.ext ?? null
    const r = await borrarTareaConReconexion(client, id)  // reconecta la cadena antes de borrar
    if (r.ok && ext) await recomputarYGuardar(client, ext)  // el borrado + reconexión mueve el schedule
    await client.query('COMMIT')
    if (!r.ok) return next(createError('tarea no encontrada', 404))
    res.json({ data: r })
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); next(e) } finally { client.release() }
}

// ── Dependencias (predecesores) ──
// POST /api/ingenieria/tareas/:id/dep   { depende_de_id, lag_dias?, tipo? }
export async function agregarDepHandler(req: Request, res: Response, next: NextFunction) {
  const id = parseInt(String(req.params.id), 10)
  const dep = parseInt(String(req.body?.depende_de_id), 10)
  if (Number.isNaN(id) || Number.isNaN(dep)) return next(createError('ids inválidos', 400))
  const lag = Number.isFinite(+req.body?.lag_dias) ? Math.trunc(+req.body.lag_dias) : 0
  const tipo = typeof req.body?.tipo === 'string' ? req.body.tipo : 'FS'
  try {
    const r = await agregarDep(pool, id, dep, lag, tipo)
    if (!r.ok) return next(createError(r.error ?? 'no se pudo agregar', 400))
    const { rows } = await pool.query<{ ext: string | null }>(`SELECT proyecto_ext AS ext FROM ing_tareas WHERE id = $1`, [id])
    if (rows[0]?.ext) await recomputarYGuardar(pool, rows[0].ext)
    res.status(201).json({ data: { ok: true } })
  } catch (e) { next(e) }
}
// DELETE /api/ingenieria/tareas/:id/dep/:depId
export async function borrarDepHandler(req: Request, res: Response, next: NextFunction) {
  const id = parseInt(String(req.params.id), 10)
  const dep = parseInt(String(req.params.depId), 10)
  if (Number.isNaN(id) || Number.isNaN(dep)) return next(createError('ids inválidos', 400))
  try {
    await borrarDep(pool, id, dep)
    const { rows } = await pool.query<{ ext: string | null }>(`SELECT proyecto_ext AS ext FROM ing_tareas WHERE id = $1`, [id])
    if (rows[0]?.ext) await recomputarYGuardar(pool, rows[0].ext)
    res.json({ data: { ok: true } })
  } catch (e) { next(e) }
}

// ── Drag & drop / edición en bloque de dependencias ──
const arr = (v: unknown) => (Array.isArray(v) ? v : [])
const cambios = (v: unknown) => arr(v)
  .map((c: any) => ({ tarea_id: parseInt(String(c?.tarea_id), 10), depende_de_id: parseInt(String(c?.depende_de_id), 10),
    tipo: typeof c?.tipo === 'string' ? c.tipo : undefined, lag_dias: Number.isFinite(+c?.lag_dias) ? Math.trunc(+c.lag_dias) : undefined }))
  .filter((c) => !Number.isNaN(c.tarea_id) && !Number.isNaN(c.depende_de_id))

// PUT /api/ingenieria/proyecto/:ext/deps  { remove:[], add:[], dry_run? } — atómico
export async function bulkDepsHandler(req: Request, res: Response, next: NextFunction) {
  const ext = String(req.params.ext)
  const dryRun = req.body?.dry_run === true
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const r = await aplicarCambiosDeps(client, ext, cambios(req.body?.remove), cambios(req.body?.add), dryRun)
    await client.query('COMMIT')
    if (!r.ok) return next(createError(r.error ?? 'no se pudo aplicar', 400))
    res.json({ data: r })
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); next(e) } finally { client.release() }
}

// PUT /api/ingenieria/tareas/:id/predecesores  { texto, dry_run? }
// Reemplaza los predecesores de una tarea desde el texto estilo MS Project ("5FF+2d,3SS").
// 422 con la lista de errores si el texto es inválido; 400 si el cambio crea un ciclo.
export async function setPredecesoresHandler(req: Request, res: Response, next: NextFunction) {
  const id = parseInt(String(req.params.id), 10)
  if (Number.isNaN(id)) return next(createError('id inválido', 400))
  const texto = typeof req.body?.texto === 'string' ? req.body.texto : ''
  const dryRun = req.body?.dry_run === true
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const r = await setPredecesores(client, id, texto, dryRun)
    await client.query('COMMIT')
    if ('errores' in r) return res.status(422).json({ message: 'Revisá los predecesores', errores: r.errores })
    if (!r.ok) return next(createError(r.error ?? 'no se pudo aplicar', 400))
    res.json({ data: r })
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); next(e) } finally { client.release() }
}

// PUT /api/ingenieria/tareas/:id/fecha  { campo:'inicio'|'fin', fecha:string|null }
// Fija (o libera con fecha=null) la tarea a una fecha vía el piso no_antes_de (restricción MSP).
export async function fijarFechaHandler(req: Request, res: Response, next: NextFunction) {
  const id = parseInt(String(req.params.id), 10)
  if (Number.isNaN(id)) return next(createError('id inválido', 400))
  const campo = req.body?.campo === 'fin' ? 'fin' : 'inicio'
  const fecha = typeof req.body?.fecha === 'string' && req.body.fecha ? req.body.fecha : null
  try {
    const r = await fijarFechaTarea(pool, id, campo, fecha)
    if (!r.ok) return next(createError(r.error ?? 'no se pudo fijar la fecha', 400))
    res.json({ data: { ok: true } })
  } catch (e) { next(e) }
}

// POST /api/ingenieria/proyecto/:ext/baseline  { nota? } — congela la línea base
export async function guardarBaselineHandler(req: Request, res: Response, next: NextFunction) {
  const ext = String(req.params.ext)
  const nota = typeof req.body?.nota === 'string' ? req.body.nota : null
  try {
    const r = await guardarBaseline(pool, ext, req.user?.id ?? null, nota)
    res.status(201).json({ data: r })
  } catch (e) { next(e) }
}

// POST /api/ingenieria/tareas/:id/mover  { after_id, before_id, dry_run? }
export async function moverTareaHandler(req: Request, res: Response, next: NextFunction) {
  const id = parseInt(String(req.params.id), 10)
  if (Number.isNaN(id)) return next(createError('id inválido', 400))
  const after = req.body?.after_id == null ? null : parseInt(String(req.body.after_id), 10)
  const before = req.body?.before_id == null ? null : parseInt(String(req.body.before_id), 10)
  const dryRun = req.body?.dry_run === true
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const r = await moverTarea(client, id, Number.isNaN(after as number) ? null : after, Number.isNaN(before as number) ? null : before, dryRun)
    await client.query('COMMIT')
    if (!r.ok) return next(createError(r.error ?? 'no se pudo mover', 400))
    res.json({ data: r })
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); next(e) } finally { client.release() }
}

// POST /api/ingenieria/proyecto/:ext/orden-visual  { orden: number[] }
// Reordena la FILA de la lista (drag visual). NO toca dependencias ni fechas.
export async function reordenarVisualHandler(req: Request, res: Response, next: NextFunction) {
  const ext = String(req.params.ext)
  const orden = (Array.isArray(req.body?.orden) ? req.body.orden : [])
    .map((x: unknown) => parseInt(String(x), 10)).filter((n: number) => !Number.isNaN(n))
  if (!orden.length) return next(createError('falta el orden', 400))
  try {
    const r = await reordenarVisual(pool, ext, orden)
    res.json({ data: r })
  } catch (e) { next(e) }
}

// POST /api/ingenieria/proyecto/:ext/reasignar-ingeniero  { ingeniero, dry_run? }
export async function reasignarIngenieroHandler(req: Request, res: Response, next: NextFunction) {
  const ext = String(req.params.ext)
  const ingeniero = typeof req.body?.ingeniero === 'string' ? req.body.ingeniero.trim() : ''
  if (!ingeniero) return next(createError('falta el ingeniero', 400))
  const dryRun = req.body?.dry_run === true
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const r = await reasignarIngeniero(client, ext, ingeniero, dryRun)
    await client.query('COMMIT')
    if (!r.ok) return next(createError(r.error ?? 'no se pudo reasignar', 400))
    res.json({ data: r })
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); next(e) } finally { client.release() }
}

// ── Pedidos de reprogramación (bandeja del PM) ──
// GET /api/ingenieria/reprogramaciones
export async function reprogramacionesHandler(_req: Request, res: Response, next: NextFunction) {
  try {
    const data = await listReprogramaciones(pool)
    res.json({ data })
  } catch (e) { next(e) }
}

// ── Estado de muestras por proyecto (escritorio del ingeniero, paso #6) ──
// GET /api/ingenieria/muestras-estado
export async function muestrasEstadoHandler(_req: Request, res: Response, next: NextFunction) {
  try {
    const data = await listMuestrasPorProyecto(pool)
    res.json({ data })
  } catch (e) { next(e) }
}

// ── Estado de compras por proyecto (escritorio del ingeniero, paso #9) ──
// GET /api/ingenieria/compras-estado
export async function comprasEstadoHandler(_req: Request, res: Response, next: NextFunction) {
  try {
    const data = await listComprasPorProyecto(pool)
    res.json({ data })
  } catch (e) { next(e) }
}

// ── Escritorio por rol: tu próxima tarea desbloqueada, cross-project ──
// GET /api/ingenieria/escritorio?rol=<csv>&asignado=<nombre>
// Deriva los roles-de-ruta del rol del usuario; ?rol y ?asignado son override (selector).
export async function escritorioHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const user = (req as any).user
    const rolApp = user?.rol ?? ''
    const rolQuery = typeof req.query.rol === 'string' && req.query.rol ? req.query.rol : ''
    const roles = rolQuery ? rolQuery.split(',').map((s) => s.trim()).filter(Boolean) : (ROLES_RUTA_POR_APP[rolApp] ?? [])
    if (!roles.length) return res.json({ data: { tareas: [], bloqueadas: [] } })

    // Identidad (pieza 7): cada persona ve SOLO lo suyo. Para ENGINEERING/FIELD el asignado se
    // deriva del usuario logueado (ing_ingenieros linkeado por usuario_id → nombre del ingeniero;
    // fallback al nombre del usuario). ADMIN/PM ven TODO (sin filtro). ?asignado siempre override
    // (el selector del PM/admin para mirar el escritorio de un ingeniero puntual).
    let asignado: string | null = typeof req.query.asignado === 'string' && req.query.asignado ? req.query.asignado : null
    if (!asignado && (rolApp === 'ENGINEERING' || rolApp === 'FIELD') && user?.id) {
      // Vínculo por usuario_id O por email (= login del ingeniero). El email es la llave
      // natural: al crear la cuenta con favio@… y ponerlo en la ficha, el círculo se cierra.
      const { rows } = await pool.query<{ nombre: string }>(
        `SELECT nombre FROM ing_ingenieros WHERE (usuario_id = $1 OR lower(email) = lower($2)) AND activo LIMIT 1`,
        [user.id, user.email])
      asignado = rows[0]?.nombre ?? null
    }
    res.json({ data: await getEscritorio(pool, { roles, asignado }) })
  } catch (e) { next(e) }
}

// ── Resumen del escritorio: conteo por rol para el badge "te toca: N" del menú ──
// GET /api/ingenieria/escritorio/resumen  → { <rol>: N } (misma identidad que el escritorio)
export async function escritorioResumenHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const user = (req as any).user
    const rolApp = user?.rol ?? ''
    const roles = ROLES_RUTA_POR_APP[rolApp] ?? []
    if (!roles.length) return res.json({ data: {} })
    let asignado: string | null = null
    if ((rolApp === 'ENGINEERING' || rolApp === 'FIELD') && user?.id) {
      const { rows } = await pool.query<{ nombre: string }>(
        `SELECT nombre FROM ing_ingenieros WHERE (usuario_id = $1 OR lower(email) = lower($2)) AND activo LIMIT 1`,
        [user.id, user.email])
      asignado = rows[0]?.nombre ?? null
    }
    res.json({ data: await getEscritorioResumen(pool, { roles, asignado }) })
  } catch (e) { next(e) }
}

// ── Novedades del cliente (Fase 4): lo que el cliente decidió en el PORTAL ──
// GET /api/ingenieria/escritorio/novedades-cliente → decisiones recientes del portal.
// Para ENGINEERING/FIELD se acota a sus proyectos (misma identidad que el escritorio);
// ADMIN/PM las ven todas. Informativo — el ingeniero coteja y gana la última decisión.
export async function novedadesClienteHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const user = (req as any).user
    const rolApp = user?.rol ?? ''
    let asignado: string | null = typeof req.query.asignado === 'string' && req.query.asignado ? req.query.asignado : null
    if (!asignado && (rolApp === 'ENGINEERING' || rolApp === 'FIELD') && user?.id) {
      const { rows } = await pool.query<{ nombre: string }>(
        `SELECT nombre FROM ing_ingenieros WHERE (usuario_id = $1 OR lower(email) = lower($2)) AND activo LIMIT 1`,
        [user.id, user.email])
      asignado = rows[0]?.nombre ?? null
    }
    res.json({ data: await listNovedadesCliente(pool, { asignado }) })
  } catch (e) { next(e) }
}

// ── Detalle de instalación ítem×ítem + punch (panel del PM, paso #15) ──
// GET /api/ingenieria/proyecto/:ext/instalacion-detalle
export async function instalacionDetalleHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await detalleInstalacion(pool, String(req.params.ext))
    res.json({ data })
  } catch (e) { next(e) }
}

// ── Depósitos que bloquean compras (bandeja del PM) ──
// GET /api/ingenieria/depositos-bloqueando
export async function depositosBloqueandoHandler(_req: Request, res: Response, next: NextFunction) {
  try {
    const data = await listDepositosBloqueando(pool)
    res.json({ data })
  } catch (e) { next(e) }
}

// ── Pagos por cobrar (depósito + pago final) para registrar — bandeja del PM ──
// GET /api/ingenieria/pagos-por-cobrar
export async function pagosPorCobrarHandler(_req: Request, res: Response, next: NextFunction) {
  try {
    const data = await listPagosPorCobrar(pool)
    res.json({ data })
  } catch (e) { next(e) }
}

// ── Instalaciones para el PM (handoff 3 etapas) — bandeja del PM ──
// GET /api/ingenieria/instalaciones-pm  → las que le tocan al PM (iniciar / completar).
export async function instalacionesPMHandler(_req: Request, res: Response, next: NextFunction) {
  try {
    const data = await listInstalacionesPM(pool)
    res.json({ data })
  } catch (e) { next(e) }
}

// ── Gate del depósito ──
// POST /api/ingenieria/proyecto/:ext/deposito   { abrir: boolean }
// El PM abre/cierra el gate a mano (candado). La confirmación de Finanzas se LEE aparte.
const depositoSchema = z.object({ abrir: z.boolean() })
export async function overrideDepositoHandler(req: Request, res: Response, next: NextFunction) {
  const proyectoExt = String(req.params.ext ?? '')
  if (!proyectoExt) return next(createError('proyecto inválido', 400))
  let abrir: boolean
  try { ({ abrir } = depositoSchema.parse(req.body ?? {})) }
  catch { return next(createError('datos inválidos', 400)) }
  const usuarioId = req.user?.id ?? null
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await overrideGate(client, proyectoExt, 'material_deposit', abrir, usuarioId)
    await recomputarYGuardar(client, proyectoExt)   // el candado mueve el schedule → sync fechas guardadas
    const estado = await estadoDeposito(client, proyectoExt)
    await client.query('COMMIT')
    res.json({ data: estado, message: abrir ? 'Gate del depósito abierto' : 'Gate del depósito cerrado' })
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); next(e) } finally { client.release() }
}

// ── Gestión de ingenieros (el PM administra el recurso) ──
export async function ingenierosHandler(_req: Request, res: Response, next: NextFunction) {
  try { res.json({ data: await listIngenieros(pool) }) } catch (e) { next(e) }
}
export async function actualizarIngenieroHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const nombre = typeof req.body?.nombre === 'string' ? req.body.nombre : ''
    if (!nombre) return next(createError('nombre requerido', 400))
    const campos: { activo?: boolean; hace_cnc?: boolean } = {}
    if (typeof req.body?.activo === 'boolean') campos.activo = req.body.activo
    if (typeof req.body?.hace_cnc === 'boolean') campos.hace_cnc = req.body.hace_cnc
    const ok = await actualizarIngeniero(pool, nombre, campos)
    if (!ok) return next(createError('ingeniero no encontrado o sin cambios', 404))
    res.json({ data: { ok: true }, message: 'Ingeniero actualizado' })
  } catch (e) { next(e) }
}
