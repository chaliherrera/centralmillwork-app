// ─────────────────────────────────────────────────────────────────────────────
// Controller — Control de carga (shipping)
// ─────────────────────────────────────────────────────────────────────────────
// Dos públicos:
//   · KIOSKO (/api/kiosk/shipping/*): el encargado de shipping carga el despacho.
//     Lo puede usar quien sea tipo 'logistica' o tenga la estación 'shipping'.
//   · SISTEMA (/api/shipping/*): la web consulta despachos y abre el documento.
// Todo detrás de la llave SHIPPING_CONTROL=true (apagada = 404, como si no existiera).
// ─────────────────────────────────────────────────────────────────────────────

import { Request, Response, NextFunction } from 'express'
import multer from 'multer'
import { randomUUID } from 'crypto'
import { z } from 'zod'
import pool from '../../../db/pool'
import { createError } from '../../../middleware/errorHandler'
import { supabase, supabaseEnabled, OBRA_BUCKET, OBRA_PREFIX, asegurarBucketObra } from '../../../utils/supabase'
import { logger } from '../../../utils/logger'
import {
  buscarProyectos, itemsSugeridos, listDespachos, getDespacho,
  crearDespacho, actualizarDatos, marcarCheck, agregarItem, eliminarItem, setItemCompleto,
  agregarPaquete, actualizarPaquete, editarItem, moverPaquete, moverOrdenPaquete, marcarCargado, eliminarPaquete,
  agregarFotoPaquete, agregarFotoGeneral, eliminarFoto, guardarFirma, cerrarDespacho,
  contextoFotoPaquete, contextoDespacho, TIPOS_FOTO_GENERAL, DESTINOS, CLAVES_CHECKLIST, fechaTaller,
} from '../domain/despachos'
import { renderReporteDespacho } from '../domain/reporte'
import { renderPdfDespacho } from '../domain/reportePdf'

/** Llave de encendido. Apagada en prod hasta que Chali diga. */
export const SHIPPING_CONTROL = process.env.SHIPPING_CONTROL === 'true'

/**
 * Herencia desde producción (ítems sugeridos de las OPs + op_id). APAGADA por
 * decisión de Chali (2026-12-08): las OPs de muestras todavía hay que pulirlas.
 * El código queda listo; se prende con SHIPPING_HERENCIA=true en el E2E.
 */
export const SHIPPING_HERENCIA = process.env.SHIPPING_HERENCIA === 'true'

export function requireShippingFlag(_req: Request, _res: Response, next: NextFunction) {
  if (!SHIPPING_CONTROL) return next(createError('No encontrado', 404))
  next()
}

/** ¿Este operario del kiosko puede cargar despachos? */
async function puedeShipping(personalId: number): Promise<boolean> {
  const { rows: [r] } = await pool.query(
    `SELECT (pt.tipo_personal = 'logistica'
             OR EXISTS (SELECT 1 FROM personal_estaciones pe
                         WHERE pe.personal_id = pt.id AND pe.estacion = 'shipping' AND pe.activo)) AS ok
       FROM personal_taller pt WHERE pt.id = $1 AND pt.activo`,
    [personalId],
  )
  return Boolean(r?.ok)
}

export async function requireKioskShipping(req: Request, _res: Response, next: NextFunction) {
  try {
    const pid = req.kioskUser?.personal_id
    if (!pid || !(await puedeShipping(pid))) throw createError('No tenés habilitado el control de carga', 403)
    next()
  } catch (e) { next(e) }
}

// ─── helpers ─────────────────────────────────────────────────────────────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const clientId = (req: Request): string | null => {
  const v = req.body?.client_id
  return typeof v === 'string' && UUID_RE.test(v) ? v : null
}
const intParam = (req: Request, name: string): number => {
  const n = parseInt(String(req.params[name]), 10)
  if (Number.isNaN(n) || n <= 0) throw createError(`${name} inválido`, 400)
  return n
}
const personal = (req: Request) => req.kioskUser!.personal_id

async function tx<T>(fn: (c: import('pg').PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const r = await fn(client)
    await client.query('COMMIT')
    return r
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    client.release()
  }
}

/** Borra archivos de Storage. NUNCA lanza: si falla queda un huérfano, no un error. */
async function borrarArchivos(paths: string[]) {
  if (!supabase || paths.length === 0) return
  const priv = paths.filter((p) => p.startsWith(OBRA_PREFIX)).map((p) => p.slice(OBRA_PREFIX.length))
  if (priv.length === 0) return
  try {
    const { error } = await supabase.storage.from(OBRA_BUCKET).remove(priv)
    if (error) logger.warn('shipping: no se pudo borrar foto de storage', { error: error.message })
  } catch (e) {
    logger.warn('shipping: no se pudo borrar foto de storage', { error: (e as Error).message })
  }
}

// Fotos de carga: solo imágenes (sin SVG), hasta 15 MB — mismo criterio que obra.
const multerFoto = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith('image/') && file.mimetype !== 'image/svg+xml') cb(null, true)
    else cb(createError('Solo se aceptan imágenes', 400))
  },
})

/** Recibe la foto ('foto') y traduce los errores de multer a mensajes claros (no 500). */
export function uploadFotoShipping(req: Request, res: Response, next: NextFunction) {
  multerFoto.single('foto')(req, res, (err: unknown) => {
    if (!err) return next()
    if (err instanceof multer.MulterError) {
      return next(createError(err.code === 'LIMIT_FILE_SIZE' ? 'La foto pesa más de 15 MB' : 'No se pudo leer la foto', err.code === 'LIMIT_FILE_SIZE' ? 413 : 400))
    }
    next(err)
  })
}

/** Segmento de path seguro: "PRY-2026-562" ok; espacios y raros → "_". */
const seg = (s: string) => s.trim().replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 60) || 'x'

/**
 * Sube la foto al bucket PRIVADO con un path que ya dice proyecto, ítem y fecha:
 *   shipping/PRY-2026-562/item-10/2026-12-08/<uuid>.jpg
 *   shipping/PRY-2026-562/camion/2026-12-08/<uuid>.jpg
 */
async function subirFoto(file: Express.Multer.File | undefined, proyectoCodigo: string, carpeta: string, fecha: string) {
  if (!file) throw createError('Falta la foto', 400)
  if (!supabaseEnabled || !supabase) throw createError('Storage no está configurado en este entorno', 503)
  await asegurarBucketObra()
  const ext = (file.originalname.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg'
  const path = `shipping/${seg(proyectoCodigo)}/${seg(carpeta)}/${fecha}/${randomUUID()}.${ext}`
  const { error } = await supabase.storage.from(OBRA_BUCKET)
    .upload(path, file.buffer, { contentType: file.mimetype || 'image/jpeg', cacheControl: '3600', upsert: false })
  if (error) {
    logger.error('shipping: upload Supabase falló', { error: error.message })
    throw createError(`Error subiendo la foto: ${error.message}`, 500)
  }
  return OBRA_PREFIX + path
}

// ─── Schemas ─────────────────────────────────────────────────────────────────

const txt = (max: number) => z.string().trim().max(max)
const optTxt = (max: number) => z.string().trim().max(max).nullable().optional()
  .transform((v) => (v === undefined ? undefined : v || null))

const crearSchema = z.object({ proyecto_id: z.coerce.number().int().positive() })
const datosSchema = z.object({
  destino: z.enum(DESTINOS).nullable().optional(),
  direccion_entrega: optTxt(300), chofer: optTxt(120), chofer_telefono: optTxt(40),
  transportista: optTxt(120), patente: optTxt(30), precinto: optTxt(60), bol: optTxt(60),
  preparado_por: optTxt(120), cargado_por: optTxt(120), notas: optTxt(2000),
}).strict()
const checkSchema = z.object({ clave: z.string(), valor: z.boolean() })
const itemSchema = z.object({
  numero_item: txt(40).min(1, 'Falta el número de ítem'),
  nombre_item: optTxt(200),
  op_id: z.coerce.number().int().positive().nullable().optional(),
})
const paqueteSchema = z.object({
  descripcion: txt(500).min(1, 'Falta la descripción del paquete'),
  cantidad: z.coerce.number().int().min(1).max(9999).optional(),
  notas: optTxt(500),
})
const paqueteCambiosSchema = z.object({
  qc: z.boolean().optional(),
  descripcion: txt(500).optional(),
  cantidad: z.coerce.number().int().min(1).max(9999).optional(),
  notas: optTxt(500),
}).strict()
const itemCambiosSchema = z.object({
  numero_item: txt(40).min(1, 'Falta el número de ítem').optional(),
  nombre_item: optTxt(200),
}).strict()
const moverSchema = z.object({ item_id: z.coerce.number().int().positive() }).strict()
const ordenSchema = z.object({ direccion: z.enum(['arriba', 'abajo']) }).strict()

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body)
  if (!r.success) throw createError(r.error.issues[0]?.message || 'Datos inválidos', 400)
  return r.data
}

// ─── KIOSKO ──────────────────────────────────────────────────────────────────

// GET /api/kiosk/shipping/habilitado — para mostrar (o no) la tarjeta en el kiosko.
export async function kioskHabilitado(req: Request, res: Response, next: NextFunction) {
  try {
    const ok = SHIPPING_CONTROL && !!req.kioskUser && (await puedeShipping(req.kioskUser.personal_id))
    res.json({ habilitado: ok })
  } catch (e) { next(e) }
}

export async function kioskBuscarProyectos(req: Request, res: Response, next: NextFunction) {
  try { res.json(await buscarProyectos(String(req.query.q ?? ''))) } catch (e) { next(e) }
}

export async function kioskItemsSugeridos(req: Request, res: Response, next: NextFunction) {
  try {
    const id = intParam(req, 'id')
    res.json(SHIPPING_HERENCIA ? await itemsSugeridos(id) : [])
  } catch (e) { next(e) }
}

export async function kioskListDespachos(req: Request, res: Response, next: NextFunction) {
  try {
    const estado = req.query.estado === 'cerrado' ? 'cerrado' : req.query.estado === 'todos' ? undefined : 'en_carga'
    const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 80) : undefined
    res.json(await listDespachos({ estado, q, limit: q ? 50 : 30 }))
  } catch (e) { next(e) }
}

export async function getDespachoHandler(req: Request, res: Response, next: NextFunction) {
  try { res.json(await getDespacho(intParam(req, 'id'))) } catch (e) { next(e) }
}

export async function kioskCrearDespacho(req: Request, res: Response, next: NextFunction) {
  try {
    const { proyecto_id } = parse(crearSchema, req.body)
    const id = await tx((c) => crearDespacho(c, { proyectoId: proyecto_id, personalId: personal(req), dispositivo: req.kioskUser?.dispositivo }))
    res.status(201).json({ id })
  } catch (e) { next(e) }
}

export async function kioskActualizarDatos(req: Request, res: Response, next: NextFunction) {
  try {
    const id = intParam(req, 'id')
    const datos = parse(datosSchema, req.body)
    await tx((c) => actualizarDatos(c, id, datos))
    res.json({ ok: true })
  } catch (e) { next(e) }
}

export async function kioskMarcarCheck(req: Request, res: Response, next: NextFunction) {
  try {
    const id = intParam(req, 'id')
    const { clave, valor } = parse(checkSchema, req.body)
    if (!CLAVES_CHECKLIST.includes(clave)) throw createError('Control desconocido', 400)
    await tx((c) => marcarCheck(c, id, clave, valor))
    res.json({ ok: true })
  } catch (e) { next(e) }
}

export async function kioskAgregarItem(req: Request, res: Response, next: NextFunction) {
  try {
    const id = intParam(req, 'id')
    const b = parse(itemSchema, req.body)
    const itemId = await tx((c) => agregarItem(c, id, { numeroItem: b.numero_item, nombreItem: b.nombre_item, opId: SHIPPING_HERENCIA ? b.op_id : null }))
    res.status(201).json({ item_id: itemId })
  } catch (e) { next(e) }
}

export async function kioskEliminarItem(req: Request, res: Response, next: NextFunction) {
  try {
    const archivos = await tx((c) => eliminarItem(c, intParam(req, 'itemId')))
    await borrarArchivos(archivos)
    res.json({ ok: true })
  } catch (e) { next(e) }
}

export async function kioskCompletarItem(req: Request, res: Response, next: NextFunction) {
  try {
    const completo = req.body?.completo !== false
    await tx((c) => setItemCompleto(c, intParam(req, 'itemId'), completo))
    res.json({ ok: true })
  } catch (e) { next(e) }
}

export async function kioskAgregarPaquete(req: Request, res: Response, next: NextFunction) {
  try {
    const b = parse(paqueteSchema, req.body)
    const paqueteId = await tx((c) => agregarPaquete(c, intParam(req, 'itemId'), { ...b, personalId: personal(req) }))
    res.status(201).json({ paquete_id: paqueteId })
  } catch (e) { next(e) }
}

export async function kioskActualizarPaquete(req: Request, res: Response, next: NextFunction) {
  try {
    const cambios = parse(paqueteCambiosSchema, req.body)
    await tx((c) => actualizarPaquete(c, intParam(req, 'paqueteId'), cambios))
    res.json({ ok: true })
  } catch (e) { next(e) }
}

export async function kioskEditarItem(req: Request, res: Response, next: NextFunction) {
  try {
    const b = parse(itemCambiosSchema, req.body)
    await tx((c) => editarItem(c, intParam(req, 'itemId'), { numeroItem: b.numero_item, nombreItem: b.nombre_item }))
    res.json({ ok: true })
  } catch (e) { next(e) }
}

export async function kioskMoverPaquete(req: Request, res: Response, next: NextFunction) {
  try {
    const { item_id } = parse(moverSchema, req.body)
    await tx((c) => moverPaquete(c, intParam(req, 'paqueteId'), item_id))
    res.json({ ok: true })
  } catch (e) { next(e) }
}

export async function kioskOrdenPaquete(req: Request, res: Response, next: NextFunction) {
  try {
    const { direccion } = parse(ordenSchema, req.body)
    await tx((c) => moverOrdenPaquete(c, intParam(req, 'paqueteId'), direccion))
    res.json({ ok: true })
  } catch (e) { next(e) }
}

export async function kioskMarcarCargado(req: Request, res: Response, next: NextFunction) {
  try {
    const cargado = req.body?.cargado !== false
    await tx((c) => marcarCargado(c, intParam(req, 'paqueteId'), cargado, personal(req)))
    res.json({ ok: true })
  } catch (e) { next(e) }
}

export async function kioskEliminarPaquete(req: Request, res: Response, next: NextFunction) {
  try {
    const archivos = await tx((c) => eliminarPaquete(c, intParam(req, 'paqueteId')))
    await borrarArchivos(archivos)
    res.json({ ok: true })
  } catch (e) { next(e) }
}

export async function kioskFotoPaquete(req: Request, res: Response, next: NextFunction) {
  let subida: string | null = null
  try {
    const paqueteId = intParam(req, 'paqueteId')
    const ctx = await contextoFotoPaquete(paqueteId)      // valida antes de subir
    const fecha = fechaTaller()
    subida = await subirFoto(req.file, ctx.proyecto_codigo, `item-${ctx.numero_item}`, fecha)
    const r = await tx((c) => agregarFotoPaquete(c, paqueteId, {
      filename: subida!, fecha, mimeType: req.file?.mimetype, sizeBytes: req.file?.size, clientId: clientId(req), personalId: personal(req),
    }))
    const extra = r.duplicada ? subida : null              // reintento: ya estaba guardada
    subida = null
    if (extra) await borrarArchivos([extra])
    res.status(201).json({ foto_id: r.id })
  } catch (e) {
    if (subida) await borrarArchivos([subida])            // la ficha no se guardó → no dejar huérfanos
    next(e)
  }
}

export async function kioskFotoGeneral(req: Request, res: Response, next: NextFunction) {
  let subida: string | null = null
  try {
    const id = intParam(req, 'id')
    const tipo = String(req.body?.tipo ?? '')
    if (!(TIPOS_FOTO_GENERAL as readonly string[]).includes(tipo)) throw createError('Tipo de foto inválido', 400)
    const ctx = await contextoDespacho(id)
    const fecha = fechaTaller()
    subida = await subirFoto(req.file, ctx.proyecto_codigo, tipo, fecha)
    const r = await tx((c) => agregarFotoGeneral(c, id, tipo as 'camion' | 'carga', {
      filename: subida!, fecha, mimeType: req.file?.mimetype, sizeBytes: req.file?.size, clientId: clientId(req), personalId: personal(req),
    }))
    const extra = r.duplicada ? subida : null
    subida = null
    if (extra) await borrarArchivos([extra])
    res.status(201).json({ foto_id: r.id })
  } catch (e) {
    if (subida) await borrarArchivos([subida])
    next(e)
  }
}

export async function kioskEliminarFoto(req: Request, res: Response, next: NextFunction) {
  try {
    const archivo = await tx((c) => eliminarFoto(c, intParam(req, 'fotoId')))
    await borrarArchivos([archivo])
    res.json({ ok: true })
  } catch (e) { next(e) }
}

// POST /despachos/:id/firma — imagen de la firma (PNG del lienzo) + nombre en imprenta.
export async function kioskFirma(req: Request, res: Response, next: NextFunction) {
  let subida: string | null = null
  try {
    const id = intParam(req, 'id')
    const nombre = String(req.body?.nombre ?? '').trim().slice(0, 120)
    if (!nombre) throw createError('Falta el nombre de quien firma', 400)
    const ctx = await contextoDespacho(id)
    subida = await subirFoto(req.file, ctx.proyecto_codigo, 'firma', fechaTaller())
    const anterior = await tx((c) => guardarFirma(c, id, subida!, nombre, personal(req)))
    subida = null                                         // ya guardada: no se borra aunque falle lo que sigue
    if (anterior) await borrarArchivos([anterior])
    res.json({ ok: true })
  } catch (e) {
    if (subida) await borrarArchivos([subida])
    next(e)
  }
}

export async function kioskCerrarDespacho(req: Request, res: Response, next: NextFunction) {
  try {
    const id = intParam(req, 'id')
    await tx((c) => cerrarDespacho(c, id, personal(req)))
    res.json({ ok: true })
  } catch (e) { next(e) }
}

// ─── Kiosko + Sistema ────────────────────────────────────────────────────────

export async function reporteHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const html = await renderReporteDespacho(intParam(req, 'id'))
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    res.send(html)
  } catch (e) { next(e) }
}

/** El mismo documento en PDF, para compartirlo desde el iPad (WhatsApp, Teams, Mail). */
export async function reportePdfHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const { pdf, filename } = await renderPdfDespacho(intParam(req, 'id'))
    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition')   // el kiosko lee el nombre del archivo
    res.setHeader('Cache-Control', 'no-store')
    res.send(pdf)
  } catch (e) { next(e) }
}

// ─── SISTEMA (web) ───────────────────────────────────────────────────────────

export async function listDespachosHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const estado = req.query.estado === 'cerrado' || req.query.estado === 'en_carga' ? String(req.query.estado) : undefined
    const proyectoId = req.query.proyecto_id ? parseInt(String(req.query.proyecto_id), 10) || undefined : undefined
    const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 80) : undefined
    res.json(await listDespachos({ estado, proyectoId, q, limit: 100 }))
  } catch (e) { next(e) }
}

export async function configHandler(_req: Request, res: Response) {
  res.json({ habilitado: SHIPPING_CONTROL })
}
