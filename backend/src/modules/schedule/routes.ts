import { Router } from 'express'
import { requireRole } from '../../middleware/auth'
import { createError } from '../../middleware/errorHandler'
import { getPlan, generarPlanHandler, recalcularHandler, crearPortalTokenHandler, listPortalTokensHandler, revocarPortalTokenHandler, portalPreviewHandler, registrarHitoHandler, cambiarFechaObjetivoHandler, factibilidadHandler, proyectosOverviewHandler } from './controllers/schedulePlan.controller'
import { uploadSubmittal, uploadSubmittalHandler, listSubmittalsHandler, uploadArchivo, uploadArchivoHitoHandler, listArchivosHitoHandler, uploadPlanoCampoHandler } from './controllers/submittals.controller'
import { uploadFoto, installQueueHandler, listItemsHandler, marcarItemHandler, desmarcarItemHandler, listPunchHandler, crearPunchHandler, resolverPunchHandler, signoffHandler, reporteObraHandler, punchCsvHandler, agregarFotoItemHandler, firmaVisitaHandler, listFirmasVisitaHandler, enviarItemHandler, listAvisosObraHandler, avisoVistoHandler } from './controllers/field.controller'
import { uploadContrato, intakeHandler } from './controllers/intake.controller'

const router = Router()

const SCHEDULE_READ = requireRole(
  'ADMIN', 'PROJECT_MANAGEMENT', 'SCHEDULER', 'ESTIMADOS', 'PROCUREMENT', 'PRODUCTION',
  'SHOP_MANAGER', 'ENGINEERING', 'CONTABILIDAD', 'LOGISTICA', 'VIEWER',
  // FIELD: el móvil de obra lee la cola de instalaciones, los ítems, la punch list y el plan.
  'FIELD'
)
const SCHEDULE_WRITE = requireRole('ADMIN', 'PROJECT_MANAGEMENT', 'SCHEDULER')
// Registrar un hito = el área dueña. Más amplio que WRITE (el ownership fino se
// formaliza más adelante; por ahora cualquier rol interno con escritura puede).
const SCHEDULE_REGISTRAR = requireRole(
  'ADMIN', 'PROJECT_MANAGEMENT', 'SCHEDULER', 'ENGINEERING', 'PROCUREMENT', 'PRODUCTION', 'SHOP_MANAGER', 'CONTABILIDAD', 'LOGISTICA'
)

// Índice de la cartera: todos los proyectos con schedule y su estado (nav "Schedule").
router.get ('/proyectos',               SCHEDULE_READ,  proyectosOverviewHandler)
// Chequeo de factibilidad (read-only, dry-run): ¿se puede entregar para tal fecha?
router.post('/factibilidad',            SCHEDULE_READ,  factibilidadHandler)
router.get ('/proyecto/:id',            SCHEDULE_READ,  getPlan)
router.post('/proyecto/:id/generar',    SCHEDULE_WRITE, generarPlanHandler)
// Intake de Estimación: fecha de entrega + contrato firmado → arranca el proyecto.
router.post('/proyecto/:id/intake',     SCHEDULE_WRITE, uploadContrato.single('contrato'), intakeHandler)
router.post('/proyecto/:id/recalcular', SCHEDULE_WRITE, recalcularHandler)
router.post('/proyecto/:id/fecha-objetivo', SCHEDULE_WRITE, cambiarFechaObjetivoHandler)
router.post('/proyecto/:id/portal-token',  SCHEDULE_WRITE, crearPortalTokenHandler)
// Los tokens son "capabilities" para aprobar como cliente: solo ADMIN/PM los
// listan (no VIEWER) y pueden revocarlos.
router.get ('/proyecto/:id/portal-tokens', SCHEDULE_WRITE, listPortalTokensHandler)
router.post('/proyecto/:id/portal-token/:tokenId/revocar', SCHEDULE_WRITE, revocarPortalTokenHandler)
router.get ('/proyecto/:id/portal-preview', SCHEDULE_READ, portalPreviewHandler)   // Consola del portal: previsualizar sin token
router.post('/proyecto/:id/hito/:codigo/registrar', SCHEDULE_REGISTRAR, registrarHitoHandler)

const SCHEDULE_ENGINEERING = requireRole('ADMIN', 'PROJECT_MANAGEMENT', 'SCHEDULER', 'ENGINEERING')
router.get ('/proyecto/:id/submittals', SCHEDULE_READ, listSubmittalsHandler)
router.post('/proyecto/:id/submittals', SCHEDULE_ENGINEERING, uploadSubmittal.single('planos'), uploadSubmittalHandler)
router.get ('/proyecto/:id/hito/:codigo/archivos', SCHEDULE_READ, listArchivosHitoHandler)
router.post('/proyecto/:id/hito/:codigo/archivo', SCHEDULE_REGISTRAR, uploadArchivo.single('archivo'), uploadArchivoHitoHandler)
// Handoff Field Measurements (etapa 1): el ingeniero sube el plano de campo → en_curso (Campo).
router.post('/tarea/:tareaId/plano-campo', SCHEDULE_ENGINEERING, uploadArchivo.single('plano'), uploadPlanoCampoHandler)

// Field / Install — punch list + sign-off en obra (desde el móvil).
// El check-in (I-04) y el avance (I-05) reusan el endpoint de archivo de arriba.
// FIELD = nuestro representante en obra (los que instalan son subcontratistas y NO
// usan la app). El rol FIELD estaba ausente acá → un usuario field@ no podía hacer
// check-in/instalar/punch/sign-off (bug 2026-09-20). ADMIN/PM quedan para supervisión.
const SCHEDULE_FIELD = requireRole('ADMIN', 'PROJECT_MANAGEMENT', 'SCHEDULER', 'PRODUCTION', 'SHOP_MANAGER', 'FIELD')
router.get ('/install-queue',             SCHEDULE_READ,  installQueueHandler)
router.get ('/proyecto/:id/items',        SCHEDULE_READ,  listItemsHandler)
router.post('/proyecto/:id/items/:opId/instalar',  SCHEDULE_FIELD, uploadFoto.single('foto'), marcarItemHandler)
router.post('/proyecto/:id/items/:opId/desmarcar', SCHEDULE_FIELD, desmarcarItemHandler)
router.post('/proyecto/:id/items/:opId/foto',      SCHEDULE_FIELD, uploadFoto.single('foto'), agregarFotoItemHandler)
// Campo termina el ítem → inspeccionado + resumen del ítem al PM (fotos y observaciones nuevas).
router.post('/proyecto/:id/items/:opId/enviar',    SCHEDULE_FIELD, enviarItemHandler)
router.get ('/proyecto/:id/punch',        SCHEDULE_READ,  listPunchHandler)
router.get ('/proyecto/:id/punch/export', SCHEDULE_READ,  punchCsvHandler)
router.post('/proyecto/:id/punch',        SCHEDULE_FIELD, uploadFoto.single('foto'), crearPunchHandler)
router.post('/punch/:itemId/resolver',    SCHEDULE_FIELD, uploadFoto.single('foto'), resolverPunchHandler)
router.post('/proyecto/:id/signoff',      SCHEDULE_FIELD, uploadFoto.single('firma'), signoffHandler)
// Reporte de daño/faltante en obra → tarea al PM (decisión Chali 2026-09-20).
router.post('/proyecto/:id/reporte-obra', SCHEDULE_FIELD, uploadFoto.single('foto'), reporteObraHandler)
// Firma de visita: el cliente deja constancia de que estuvo (puede haber varias). NO es la entrega.
router.post('/proyecto/:id/firma-visita',  SCHEDULE_FIELD, uploadFoto.single('firma'), firmaVisitaHandler)
router.get ('/proyecto/:id/firmas-visita', SCHEDULE_READ,  listFirmasVisitaHandler)
// Novedades de obra (Campo → escritorio del PM). Reemplaza los avisos al menú Tareas.
router.get ('/obra-avisos',                 SCHEDULE_WRITE, listAvisosObraHandler)
router.post('/obra-avisos/:avisoId/visto',  SCHEDULE_WRITE, avisoVistoHandler)
// Check-in (I-04) desde la obra: reusa el archivo de hito, pero con permiso FIELD
// (SCHEDULE_REGISTRAR no incluye FIELD) y restringido a ese hito. I-05 NO entra acá:
// lo maneja solo la sincronización de ítems (un "avance" suelto lo prendía y lo apagaba).
const soloCheckin: import('express').RequestHandler = (req, _res, next) =>
  String(req.params.codigo) === 'I-04' ? next() : next(createError('Este endpoint es solo para el check-in de obra', 403))
// Solo imágenes (15 MB): el check-in es una foto de obra, no un archivo cualquiera.
router.post('/proyecto/:id/hito/:codigo/archivo-field', SCHEDULE_FIELD, soloCheckin, uploadFoto.single('archivo'), uploadArchivoHitoHandler)

export default router
