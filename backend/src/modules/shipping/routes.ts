// Rutas del control de carga (shipping). Dos routers:
//   · shippingKioskRouter  → montado en /api/kiosk/shipping (JWT de kiosko)
//   · shippingSystemRouter → montado en /api/shipping (usuarios del sistema)
import { Router } from 'express'
import { requireRole } from '../../middleware/auth'
import { kioskRegistrarEtiquetas, fichaPaqueteHandler } from './controllers/etiquetas.controller'
import {
  requireShippingFlag, requireKioskShipping, uploadFotoShipping,
  kioskHabilitado, kioskBuscarProyectos, kioskItemsSugeridos, kioskListDespachos, getDespachoHandler,
  kioskCrearDespacho, kioskActualizarDatos, kioskMarcarCheck, kioskAgregarItem, kioskEliminarItem, kioskCompletarItem,
  kioskAgregarPaquete, kioskActualizarPaquete, kioskEditarItem, kioskMoverPaquete, kioskOrdenPaquete, kioskMarcarCargado, kioskEliminarPaquete,
  kioskFotoPaquete, kioskFotoGeneral, kioskEliminarFoto, kioskFirma,
  kioskCerrarDespacho, reporteHandler, reportePdfHandler, listDespachosHandler, configHandler,
} from './controllers/shipping.controller'

// ─── Kiosko ──────────────────────────────────────────────────────────────────
export const shippingKioskRouter = Router()
// Sin llave ni permiso: responde {habilitado:false} para que el kiosko oculte la tarjeta.
shippingKioskRouter.get('/habilitado', kioskHabilitado)
shippingKioskRouter.use(requireShippingFlag, requireKioskShipping)

shippingKioskRouter.get('/proyectos', kioskBuscarProyectos)
shippingKioskRouter.get('/proyectos/:id/items-sugeridos', kioskItemsSugeridos)
shippingKioskRouter.get('/despachos', kioskListDespachos)
shippingKioskRouter.post('/despachos', kioskCrearDespacho)
shippingKioskRouter.get('/despachos/:id', getDespachoHandler)
shippingKioskRouter.patch('/despachos/:id', kioskActualizarDatos)
shippingKioskRouter.post('/despachos/:id/checklist', kioskMarcarCheck)
shippingKioskRouter.post('/despachos/:id/firma', uploadFotoShipping, kioskFirma)
shippingKioskRouter.post('/despachos/:id/items', kioskAgregarItem)
shippingKioskRouter.post('/despachos/:id/fotos', uploadFotoShipping, kioskFotoGeneral)
shippingKioskRouter.post('/despachos/:id/cerrar', kioskCerrarDespacho)
shippingKioskRouter.get('/despachos/:id/reporte', reporteHandler)
shippingKioskRouter.get('/despachos/:id/pdf', reportePdfHandler)
shippingKioskRouter.delete('/items/:itemId', kioskEliminarItem)
shippingKioskRouter.post('/items/:itemId/completar', kioskCompletarItem)
shippingKioskRouter.patch('/items/:itemId', kioskEditarItem)
shippingKioskRouter.post('/items/:itemId/paquetes', kioskAgregarPaquete)
shippingKioskRouter.patch('/paquetes/:paqueteId', kioskActualizarPaquete)
shippingKioskRouter.post('/paquetes/:paqueteId/cargado', kioskMarcarCargado)
shippingKioskRouter.post('/paquetes/:paqueteId/mover', kioskMoverPaquete)
shippingKioskRouter.post('/paquetes/:paqueteId/orden', kioskOrdenPaquete)
shippingKioskRouter.delete('/paquetes/:paqueteId', kioskEliminarPaquete)
shippingKioskRouter.post('/paquetes/:paqueteId/fotos', uploadFotoShipping, kioskFotoPaquete)
shippingKioskRouter.delete('/fotos/:fotoId', kioskEliminarFoto)
// Etiquetas: registrar las impresas (para avisar si quedan desactualizadas).
shippingKioskRouter.post('/etiquetas', kioskRegistrarEtiquetas)

// ─── Sistema (web) ───────────────────────────────────────────────────────────
export const shippingSystemRouter = Router()
shippingSystemRouter.get('/config', configHandler)
shippingSystemRouter.use(requireShippingFlag)
// Documentos y fotos de los envíos: todos los que ven Proyectos (pestaña "Envíos" del
// proyecto, pedido de Chali 2026-12-17) + Logística.
const VER = requireRole('ADMIN', 'LOGISTICA', 'PROJECT_MANAGEMENT', 'SCHEDULER', 'SHOP_MANAGER', 'PROCUREMENT', 'ENGINEERING', 'VIEWER')
shippingSystemRouter.get('/despachos', VER, listDespachosHandler)
shippingSystemRouter.get('/despachos/:id', VER, getDespachoHandler)
shippingSystemRouter.get('/despachos/:id/reporte', VER, reporteHandler)
shippingSystemRouter.get('/despachos/:id/pdf', VER, reportePdfHandler)
// Ficha del paquete: lo que abre el QR de la etiqueta (solo lectura, con login).
shippingSystemRouter.get('/paquetes/:codigo', VER, fichaPaqueteHandler)
