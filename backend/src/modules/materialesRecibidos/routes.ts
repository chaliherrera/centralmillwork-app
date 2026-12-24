// ─────────────────────────────────────────────────────────────────────────────
// "Materiales recibidos" del kiosko (estación final) — SOLO LECTURA.
// Montado en /api/kiosk/materiales-recibidos (JWT de kiosko).
// Nunca devuelve precios, proveedores ni montos.
// ─────────────────────────────────────────────────────────────────────────────
import { Router, Request, Response, NextFunction } from 'express'
import { createError } from '../../middleware/errorHandler'
import { puedeVerMateriales, listarProyectos, listarMateriales, fotosDeOC } from './consultas'

async function soloFinal(req: Request, _res: Response, next: NextFunction) {
  try {
    const pid = req.kioskUser?.personal_id
    if (!pid || !(await puedeVerMateriales(pid))) throw createError('No tenés habilitada esta consulta', 403)
    next()
  } catch (e) { next(e) }
}

function idParam(req: Request): number {
  const id = String(req.params.id)
  if (!/^[1-9]\d{0,8}$/.test(id)) throw createError('id inválido', 400)
  return Number(id)
}
/** Solo para desarrollo local, sin Supabase: las fotos salen de /uploads. */
const baseLocal = (req: Request) => process.env.BACKEND_PUBLIC_URL || `${req.protocol}://${req.get('host')}`

export const materialesRecibidosKioskRouter = Router()

// Sin permiso responde {habilitado:false} para que el kiosko oculte la tarjeta.
materialesRecibidosKioskRouter.get('/habilitado', async (req, res, next) => {
  try {
    const pid = req.kioskUser?.personal_id
    res.json({ habilitado: !!pid && (await puedeVerMateriales(pid)) })
  } catch (e) { next(e) }
})

materialesRecibidosKioskRouter.use(soloFinal)

materialesRecibidosKioskRouter.get('/proyectos', async (_req, res, next) => {
  try { res.json(await listarProyectos()) } catch (e) { next(e) }
})

materialesRecibidosKioskRouter.get('/proyectos/:id', async (req, res, next) => {
  try { res.json(await listarMateriales(idParam(req), baseLocal(req))) } catch (e) { next(e) }
})

materialesRecibidosKioskRouter.get('/ordenes/:id/fotos', async (req, res, next) => {
  try { res.json(await fotosDeOC(idParam(req), baseLocal(req))) } catch (e) { next(e) }
})
