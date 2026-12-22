// ─────────────────────────────────────────────────────────────────────────────
// Controller — Field / Install: punch list + sign-off en obra (desde el móvil)
// ─────────────────────────────────────────────────────────────────────────────

import { Request, Response, NextFunction } from 'express'
import multer from 'multer'
import { randomUUID } from 'crypto'
import pool from '../../../db/pool'
import { createError } from '../../../middleware/errorHandler'
import { supabase, supabaseEnabled, OBRA_BUCKET, OBRA_PREFIX, asegurarBucketObra, urlFirmadaObra } from '../../../utils/supabase'
import { logger } from '../../../utils/logger'
import { crearPunchItem, resolverPunchItem, listPunch, registrarSignoff, listInstallQueue, crearReporteObra, registrarFirmaVisita, listFirmasVisita, enviarResumenItem, TIPOS_OBSERVACION, TipoObservacion, listAvisosObra, marcarAvisoVisto } from '../domain/field'
import { listInstallItems, marcarInstalado, desmarcarInstalado, agregarFotoInstalada } from '../domain/installitems'

// UUID válido (idempotency key de la cola offline). Se ignora si no matchea.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function clientId(req: Request): string | null {
  const v = req.body?.client_id
  return typeof v === 'string' && UUID_RE.test(v) ? v : null
}
// client_ts: hora real de la acción en obra. Se acepta solo si es razonable
// (entre 7 días atrás y 1 día adelante) para tolerar relojes desfasados.
function clientTs(req: Request): string | null {
  const v = req.body?.client_ts
  if (typeof v !== 'string') return null
  const t = Date.parse(v)
  if (Number.isNaN(t)) return null
  const now = Date.now()
  if (t < now - 7 * 864e5 || t > now + 864e5) return null
  return new Date(t).toISOString()
}

// Fotos de punch list / firma — solo imágenes, hasta 15 MB.
export const uploadFoto = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    // SVG fuera: puede llevar scripts y el link firmado se abriría como página.
    if (file.mimetype.startsWith('image/') && file.mimetype !== 'image/svg+xml') cb(null, true)
    else cb(new Error('Solo se aceptan imágenes'))
  },
})

// op_id opcional del body (multipart → string). null si no viene o no es válido.
function parseOpId(v: unknown): number | null {
  const n = parseInt(String(v ?? ''), 10)
  return Number.isNaN(n) || n <= 0 ? null : n
}

function parseProyectoId(req: Request): number {
  const id = parseInt(String(req.params.id), 10)
  if (Number.isNaN(id)) throw createError('id de proyecto inválido', 400)
  return id
}

/** Sube el buffer de una imagen a Supabase bajo el prefijo dado. Devuelve el path o null. */
async function subirFoto(file: Express.Multer.File | undefined, prefix = 'punch'): Promise<string | null> {
  if (!file) return null
  if (!supabaseEnabled || !supabase) throw createError('Storage no está configurado en este entorno', 503)
  const ext = (file.originalname.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '')
  // Fotos de obra → bucket PRIVADO (se leen solo con URLs firmadas que vencen).
  await asegurarBucketObra()
  const path = `${prefix}/${randomUUID()}.${ext}`
  const { error } = await supabase.storage
    .from(OBRA_BUCKET)
    .upload(path, file.buffer, { contentType: file.mimetype || 'image/jpeg', cacheControl: '3600', upsert: false })
  if (error) {
    logger.error('field: upload Supabase falló', { error: error.message })
    throw createError(`Error subiendo la foto: ${error.message}`, 500)
  }
  return OBRA_PREFIX + path
}

// GET /api/schedule/install-queue
export async function installQueueHandler(_req: Request, res: Response, next: NextFunction) {
  try {
    const rows = await listInstallQueue(pool)
    res.json({ data: rows })
  } catch (err) { next(err) }
}

// GET /api/schedule/proyecto/:id/items
export async function listItemsHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const proyectoId = parseProyectoId(req)
    const items = await listInstallItems(pool, proyectoId)
    res.json({ data: items })
  } catch (err) { next(err) }
}

// POST /api/schedule/proyecto/:id/items/:opId/instalar  (field: 'foto', body: nota?)
export async function marcarItemHandler(req: Request, res: Response, next: NextFunction) {
  const client = await pool.connect()
  try {
    const proyectoId = parseProyectoId(req)
    const opId = parseInt(String(req.params.opId), 10)
    if (Number.isNaN(opId)) return next(createError('id de item inválido', 400))
    const nota = typeof req.body?.nota === 'string' ? req.body.nota.slice(0, 300) : null
    const foto = await subirFoto(req.file, 'install')

    await client.query('BEGIN')
    const r = await marcarInstalado(client, proyectoId, opId, foto, nota, (req as any).user?.id ?? null)
    await client.query('COMMIT')
    if (!r.ok) return next(createError(r.error ?? 'no se pudo marcar', 400))
    res.status(201).json({ data: { ok: true }, message: 'Item instalado' })
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    next(err)
  } finally {
    client.release()
  }
}

// POST /api/schedule/proyecto/:id/items/:opId/foto  (field: 'foto') — foto ADICIONAL del ítem
export async function agregarFotoItemHandler(req: Request, res: Response, next: NextFunction) {
  const client = await pool.connect()
  try {
    const proyectoId = parseProyectoId(req)
    const opId = parseInt(String(req.params.opId), 10)
    if (Number.isNaN(opId)) return next(createError('id de item inválido', 400))
    const foto = await subirFoto(req.file, 'install')
    if (!foto) return next(createError('No se recibió la foto', 400))

    await client.query('BEGIN')
    const r = await agregarFotoInstalada(client, proyectoId, opId, foto, clientId(req), (req as any).user?.id ?? null)
    await client.query('COMMIT')
    if (!r.ok) return next(createError(r.error ?? 'no se pudo agregar la foto', 400))
    res.status(201).json({ data: { ok: true }, message: 'Foto agregada' })
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    next(err)
  } finally {
    client.release()
  }
}

// POST /api/schedule/proyecto/:id/items/:opId/desmarcar
export async function desmarcarItemHandler(req: Request, res: Response, next: NextFunction) {
  const client = await pool.connect()
  try {
    const proyectoId = parseProyectoId(req)
    const opId = parseInt(String(req.params.opId), 10)
    if (Number.isNaN(opId)) return next(createError('id de item inválido', 400))
    await client.query('BEGIN')
    await desmarcarInstalado(client, proyectoId, opId)
    await client.query('COMMIT')
    res.json({ data: { ok: true }, message: 'Instalación deshecha' })
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    next(err)
  } finally {
    client.release()
  }
}

// GET /api/schedule/proyecto/:id/punch
export async function listPunchHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const proyectoId = parseProyectoId(req)
    const items = await listPunch(pool, proyectoId)
    res.json({ data: items })
  } catch (err) { next(err) }
}

// POST /api/schedule/proyecto/:id/punch  (field: 'foto', body: descripcion, area?)
export async function crearPunchHandler(req: Request, res: Response, next: NextFunction) {
  const client = await pool.connect()
  try {
    const proyectoId = parseProyectoId(req)
    const descripcion = typeof req.body?.descripcion === 'string' ? req.body.descripcion.trim().slice(0, 500) : ''
    if (!descripcion) return next(createError('La descripción es obligatoria', 400))
    const area = typeof req.body?.area === 'string' ? req.body.area.slice(0, 60) : null
    const foto = await subirFoto(req.file)

    await client.query('BEGIN')
    const opId = parseOpId(req.body?.op_id)
    // La OP tiene que ser de ESTE proyecto (si no, la observación caía en un ítem ajeno).
    if (opId) {
      const { rows: op } = await client.query(`SELECT 1 FROM ordenes_produccion WHERE id = $1 AND proyecto_id = $2`, [opId, proyectoId])
      if (!op[0]) throw createError('El ítem no pertenece a este proyecto', 400)
    }
    const tipo = TIPOS_OBSERVACION.includes(req.body?.tipo) ? (req.body.tipo as TipoObservacion) : null
    const r = await crearPunchItem(client, proyectoId, descripcion, area, foto, (req as any).user?.id ?? null, clientId(req), clientTs(req),
      opId, opId ? 'inspeccion' : 'manual', tipo)
    await client.query('COMMIT')
    res.status(201).json({ data: r, message: 'Ítem de punch list agregado' })
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    next(err)
  } finally {
    client.release()
  }
}

// POST /api/schedule/punch/:itemId/resolver  (field: 'foto')
export async function resolverPunchHandler(req: Request, res: Response, next: NextFunction) {
  const client = await pool.connect()
  try {
    const itemId = parseInt(String(req.params.itemId), 10)
    if (Number.isNaN(itemId)) return next(createError('id de ítem inválido', 400))
    const foto = await subirFoto(req.file)
    const nota = typeof req.body?.nota === 'string' ? req.body.nota.trim().slice(0, 500) || null : null

    await client.query('BEGIN')
    const r = await resolverPunchItem(client, itemId, foto, (req as any).user?.id ?? null, nota)
    await client.query('COMMIT')
    if (!r.ok) return next(createError('El ítem no existe', 404))
    res.json({ data: r, message: r.already ? 'Ítem ya estaba resuelto' : 'Ítem resuelto' })
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    next(err)
  } finally {
    client.release()
  }
}

// POST /api/schedule/proyecto/:id/signoff  (field: 'firma', body: cliente?)
export async function signoffHandler(req: Request, res: Response, next: NextFunction) {
  const client = await pool.connect()
  try {
    const proyectoId = parseProyectoId(req)
    const cliente = typeof req.body?.cliente === 'string' ? req.body.cliente.trim().slice(0, 120) : null
    const firma = await subirFoto(req.file)

    await client.query('BEGIN')
    const r = await registrarSignoff(client, proyectoId, cliente, firma)
    if (!r.ok) { await client.query('ROLLBACK'); return next(createError(r.error ?? 'no se pudo registrar', 400)) }
    await client.query('COMMIT')
    res.status(201).json({ data: { ok: true }, message: 'Sign-off del cliente registrado — proyecto ENTREGADO' })
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    next(err)
  } finally {
    client.release()
  }
}

// GET /api/schedule/proyecto/:id/punch/export → CSV de la punch list (para trabajar/imprimir)
export async function punchCsvHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const proyectoId = parseProyectoId(req)
    const { rows: p } = await pool.query<{ codigo: string }>(`SELECT codigo FROM proyectos WHERE id = $1`, [proyectoId])
    const codigo = p[0]?.codigo ?? String(proyectoId)
    // Links FIRMADOS que vencen a los 7 días (las fotos de obra son privadas).
    const { rows: items } = await pool.query<{
      id: number; estado: string; area: string | null; descripcion: string; item: string | null; tipo: string | null
      nota_resuelto: string | null; foto_problema: string | null; foto_resuelto: string | null; created_at: string
    }>(
      `SELECT pi.id, pi.estado, pi.area, pi.descripcion, pi.nota_resuelto, pi.foto_problema, pi.foto_resuelto,
              to_char(pi.created_at,'YYYY-MM-DD') AS created_at,
              CASE pi.tipo WHEN 'dano' THEN 'Daño' WHEN 'imperfeccion' THEN 'Imperfección'
                           WHEN 'error_instalacion' THEN 'Error de instalación' END AS tipo,
              CASE WHEN op.id IS NULL THEN NULL
                   ELSE op.numero_item || COALESCE(' · ' || op.nombre_item, '') END AS item
         FROM schedule_punch_items pi
         LEFT JOIN ordenes_produccion op ON op.id = pi.op_id
        WHERE pi.proyecto_id = $1 ORDER BY pi.created_at DESC, pi.id DESC`, [proyectoId])
    const pubs = new Map<string, string>()
    for (const it of items) for (const f of [it.foto_problema, it.foto_resuelto]) {
      if (f && !pubs.has(f)) pubs.set(f, (await urlFirmadaObra(f, 7 * 24 * 3600)) ?? '')
    }
    const pub = (f: string | null) => (f ? pubs.get(f) ?? '' : '')

    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const header = ['#', 'Estado', 'Ítem', 'Tipo', 'Área', 'Descripción', 'Nota de resolución', 'Foto del problema', 'Foto resuelto', 'Creado']
    const lines = [header.map(esc).join(',')]
    for (const it of items) {
      lines.push([it.id, it.estado, it.item, it.tipo, it.area, it.descripcion, it.nota_resuelto, pub(it.foto_problema), pub(it.foto_resuelto), it.created_at].map(esc).join(','))
    }
    // BOM para que Excel abra los acentos bien.
    const csv = '﻿' + lines.join('\r\n')
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="punch-${codigo}.csv"`)
    res.send(csv)
  } catch (err) { next(err) }
}

// POST /api/schedule/proyecto/:id/reporte-obra  (field: 'foto', body: descripcion, op_id?)
// Daño en obra → punch list (atado al ítem si viene op_id) + tarea al PM.
export async function reporteObraHandler(req: Request, res: Response, next: NextFunction) {
  const client = await pool.connect()
  try {
    const proyectoId = parseProyectoId(req)
    const descripcion = typeof req.body?.descripcion === 'string' ? req.body.descripcion.trim().slice(0, 1000) : ''
    if (!descripcion) return next(createError('La descripción es obligatoria', 400))
    const foto = await subirFoto(req.file, 'reporte-obra')

    await client.query('BEGIN')
    const r = await crearReporteObra(client, proyectoId, descripcion, foto, null, clientId(req),
      (req as any).user?.email ?? null, (req as any).user?.id ?? null, parseOpId(req.body?.op_id),
      TIPOS_OBSERVACION.includes(req.body?.tipo) ? (req.body.tipo as TipoObservacion) : null)
    if (!r.ok) { await client.query('ROLLBACK'); return next(createError(r.error ?? 'no se pudo registrar', 400)) }
    await client.query('COMMIT')
    res.status(201).json({ data: { ok: true, punch_id: r.punchId }, message: 'Daño agregado al punch list y enviado al PM' })
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    next(err)
  } finally {
    client.release()
  }
}

// POST /api/schedule/proyecto/:id/firma-visita  (field: 'firma', body: cliente?, nota?)
// El cliente firma la visita (presencia). NO cierra la entrega. Avisa al PM.
export async function firmaVisitaHandler(req: Request, res: Response, next: NextFunction) {
  const client = await pool.connect()
  try {
    const proyectoId = parseProyectoId(req)
    const cliente = typeof req.body?.cliente === 'string' ? req.body.cliente.trim().slice(0, 120) || null : null
    const nota = typeof req.body?.nota === 'string' ? req.body.nota.trim().slice(0, 500) || null : null
    const firma = await subirFoto(req.file, 'firma-visita')

    await client.query('BEGIN')
    const r = await registrarFirmaVisita(client, proyectoId, cliente, firma, null, nota, clientId(req),
      (req as any).user?.id ?? null, (req as any).user?.email ?? null)
    if (!r.ok) { await client.query('ROLLBACK'); return next(createError(r.error ?? 'no se pudo registrar', 400)) }
    await client.query('COMMIT')
    res.status(201).json({ data: { ok: true }, message: 'Visita firmada' })
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    next(err)
  } finally {
    client.release()
  }
}

// GET /api/schedule/proyecto/:id/firmas-visita
export async function listFirmasVisitaHandler(req: Request, res: Response, next: NextFunction) {
  try {
    res.json({ data: await listFirmasVisita(pool, parseProyectoId(req)) })
  } catch (err) { next(err) }
}

// POST /api/schedule/proyecto/:id/items/:opId/enviar
// Campo termina el ítem → queda inspeccionado y al PM le llega UN resumen del ítem.
export async function enviarItemHandler(req: Request, res: Response, next: NextFunction) {
  const client = await pool.connect()
  try {
    const proyectoId = parseProyectoId(req)
    const opId = parseInt(String(req.params.opId), 10)
    if (Number.isNaN(opId)) return next(createError('id de item inválido', 400))
    await client.query('BEGIN')
    const r = await enviarResumenItem(client, proyectoId, opId, (req as any).user?.id ?? null,
      (req as any).user?.email ?? null, clientId(req))
    if (!r.ok) { await client.query('ROLLBACK'); return next(createError(r.error ?? 'no se pudo enviar', 400)) }
    await client.query('COMMIT')
    res.status(201).json({ data: { ok: true, abiertas: r.abiertas }, message: 'Ítem enviado al PM' })
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    next(err)
  } finally {
    client.release()
  }
}

// GET /api/schedule/obra-avisos → novedades de Campo para el escritorio del PM
export async function listAvisosObraHandler(_req: Request, res: Response, next: NextFunction) {
  try { res.json({ data: await listAvisosObra(pool) }) } catch (err) { next(err) }
}

// POST /api/schedule/obra-avisos/:avisoId/visto
export async function avisoVistoHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const id = parseInt(String(req.params.avisoId), 10)
    if (Number.isNaN(id)) return next(createError('aviso inválido', 400))
    await marcarAvisoVisto(pool, id, (req as any).user?.id ?? null)
    res.json({ data: { ok: true } })
  } catch (err) { next(err) }
}
