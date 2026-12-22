// Controller de las etiquetas de paquetes (ver domain/etiquetas.ts).
//   · Kiosko:  POST /api/kiosk/shipping/etiquetas      → registrar etiquetas impresas
//   · Sistema: GET  /api/shipping/paquetes/:codigo     → ficha del paquete (QR), con login
import { Request, Response, NextFunction } from 'express'
import { z } from 'zod'
import pool from '../../../db/pool'
import { createError } from '../../../middleware/errorHandler'
import { registrarImpresion, fichaPaquete } from '../domain/etiquetas'

const txt = (max: number) => z.string().max(max)
const datosSchema = z.object({
  envio: txt(40),
  direccion: txt(500).nullable(),
  numero_item: txt(20),
  nombre_item: txt(200).nullable(),
  numero: z.number().int().min(1).max(9999),
  total: z.number().int().min(1).max(9999),
  descripcion: txt(500),
  cantidad: z.number().min(0).max(1_000_000),
}).strict()

const registrarSchema = z.object({
  etiquetas: z.array(z.object({ paquete_id: z.number().int().positive(), datos: datosSchema }).strict()).min(1).max(200),
}).strict()

export async function kioskRegistrarEtiquetas(req: Request, res: Response, next: NextFunction) {
  const r = registrarSchema.safeParse(req.body)
  if (!r.success) return next(createError('Datos de etiqueta inválidos', 400))
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await registrarImpresion(client, r.data.etiquetas.map((e) => ({ paqueteId: e.paquete_id, datos: e.datos })))
    await client.query('COMMIT')
    res.json({ ok: true })
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    next(e)
  } finally {
    client.release()
  }
}

export async function fichaPaqueteHandler(req: Request, res: Response, next: NextFunction) {
  try { res.json(await fichaPaquete(String(req.params.codigo))) } catch (e) { next(e) }
}
