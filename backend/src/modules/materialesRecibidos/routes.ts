// ─────────────────────────────────────────────────────────────────────────────
// "Materiales recibidos" del kiosko (estación final) — SOLO LECTURA.
// Montado en /api/kiosk/materiales-recibidos (JWT de kiosko).
// Nunca devuelve precios, proveedores ni montos.
// ─────────────────────────────────────────────────────────────────────────────
import { Router, Request, Response, NextFunction } from 'express'
import { createError } from '../../middleware/errorHandler'
import { puedeVerMateriales, listarProyectos, listarMateriales } from './consultas'

async function soloFinal(req: Request, _res: Response, next: NextFunction) {
  try {
    const pid = req.kioskUser?.personal_id
    if (!pid || !(await puedeVerMateriales(pid))) throw createError('No tenés habilitada esta consulta', 403)
    next()
  } catch (e) { next(e) }
}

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
  try {
    if (!/^[1-9]\d{0,8}$/.test(req.params.id)) throw createError('Proyecto inválido', 400)
    const baseLocal = process.env.BACKEND_PUBLIC_URL || `${req.protocol}://${req.get('host')}`
    res.json(await listarMateriales(Number(req.params.id), baseLocal))
  } catch (e) { next(e) }
})
