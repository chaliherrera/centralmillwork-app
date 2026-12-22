import { Router } from 'express'
import { requireRole } from '../middleware/auth'
import { validateBody } from '../middleware/validate'
import { getUsuarios, createUsuario, updateUsuario } from '../controllers/usuariosController'
import {
  getStats, getGastoPorMes,
  getDashboardKpis, getDashboardCharts,
  getDashboardResumenEstados, getDashboardProyectosRecientes,
  getDashboardDailyBriefing,
} from '../controllers/dashboardController'
import { mobileSearch, mobileProyectos, mobileProyectoVendors } from '../controllers/mobileController'
import { getMtosActivos } from '../controllers/mtosController'
import { getFiltrosPrecios, buscarPrecios, getEvolucionPrecio, getRankingsMateriales } from '../controllers/preciosController'
import { getPlanosItem, uploadPlanoItem, uploadPlano } from '../controllers/planosController'
import {
  getProyectos, getProyecto, createProyecto, updateProyecto, deleteProyecto,
  getProyectoResumen, getProyectoActividad, getProyectoItemsReadiness,
  getProyectoMuestrasAprobadas, getMaterialesTimeline, getComprasPorLote,
  createProyectoSchema, updateProyectoSchema,
} from '../controllers/proyectosController'
import { getInformeNotas, upsertInformeNota } from '../controllers/informeNotasController'
import { getInformes, getInforme, createInforme, updateInforme, deleteInforme, setCompartir } from '../controllers/informesController'
import {
  getProveedores, getProveedor, createProveedor, updateProveedor, deleteProveedor,
  createProveedorSchema, updateProveedorSchema,
} from '../controllers/proveedoresController'
import {
  getMateriales, getMaterialesKpis, getMaterialesImportDates, getMaterial, getMaterialOcInfo,
  createMaterial, updateMaterial, deleteMaterial,
  getPreciosFreight, updatePreciosLote,
  importarMateriales, uploadExcel,
} from '../controllers/materialesController'
import {
  getOrdenesCompra, getOrdenesCompraKpis, getOrdenesCompraImportDates,
  getOrdenCompra, getOrdenCompraMaterialesLote,
  createOrdenCompra, updateOrdenCompra, updateEstadoOrden, deleteOrdenCompra,
  registrarSeguimientoOC, getSeguimientoOC,
  getVendorsCotizados, generarOCs, crearOCNoMTO,
} from '../controllers/ordenesCompraController'
import {
  getRecepciones, getRecepcion, createRecepcion, createRecepcionCompleta,
  updateRecepcion, getRecepcionesHistorial, inicializarMateriales,
} from '../controllers/recepcionesController'
import { getImagenes, uploadImagen, deleteImagen, upload } from '../controllers/imagenesController'
import {
  getCotizaciones, getCotizacion, createCotizacion,
  updateCotizacion, aprobarCotizacion, deleteCotizacion,
  marcarCotizacionesEnviadas,
} from '../controllers/cotizacionesController'
import { getReporteCompras, getReporteProduccion, compartirReporte, getReporteComprasJunJul, getReporteOP } from '../controllers/reportesController'
import produccionRouter from './produccion'
import {
  getTareas, getTarea, updateTarea, getTareasStats,
  updateTareaSchema,
} from '../controllers/tareasController'
import {
  getMuestras, getMuestra, createMuestra, updateMuestra,
  transicionarMuestra, registrarEnvio, confirmarRecepcion, getMuestrasKpis, getMuestrasEsperandoCompras, getMisMuestrasEnProceso,
  aprobarQC,
  uploadArchivo, getArchivos, deleteArchivo, uploadMuestraArchivo,
  uploadEnvioFoto, uploadEnvioFotoMulter,
  createMuestraSchema, updateMuestraSchema, transicionEstadoSchema,
  registrarEnvioSchema,
} from '../controllers/muestrasController'
import { muestrasModuleRouter } from '../modules/muestras'
import { scheduleModuleRouter } from '../modules/schedule'
import { ingenieriaModuleRouter } from '../modules/ingenieria'
import { shippingSystemRouter } from '../modules/shipping/routes'
import diagnosticRouter from './diagnostic'
// teamsBotRouter se monta directamente en src/index.ts (antes de authenticate),
// porque su autenticación la hace el Bot Framework SDK internamente.

const router = Router()

// ─── Módulo de Producción ────────────────────────────────────────────────────
// Sub-router con sus propias rutas/permisos (ver routes/produccion.ts).
router.use('/produccion', produccionRouter)


// Role shorthand helpers
const ADMIN      = requireRole('ADMIN')
const WRITE      = requireRole('ADMIN', 'PROCUREMENT')
// Estimados/PM crea y edita proyectos (alta desde el wizard, hoja de intake).
// PROJECT_MANAGEMENT agregado 2026-08-28 (rediseño Estimados→PM).
const PROY_WRITE = requireRole('ADMIN', 'PROCUREMENT', 'PROJECT_MANAGEMENT', 'SCHEDULER', 'ESTIMADOS')
// SHOP_MANAGER agregado 2026-06-13: el rol coordina el taller y debe poder
// registrar recepciones (caso de uso real: operario hace la entrega física
// y el SHOP_MANAGER la asienta en el sistema).
const REC_WRITE  = requireRole('ADMIN', 'PROCUREMENT', 'PRODUCTION', 'SHOP_MANAGER')

// ─── Usuarios (ADMIN only) ────────────────────────────────────────────────────
router.get('/usuarios',      ADMIN, getUsuarios)
router.post('/usuarios',     ADMIN, createUsuario)
router.put('/usuarios/:id',  ADMIN, updateUsuario)

// ─── Dashboard ────────────────────────────────────────────────────────────────
router.get('/dashboard/stats',               getStats)
router.get('/dashboard/gasto-por-mes',       getGastoPorMes)
router.get('/dashboard/kpis',                getDashboardKpis)
router.get('/dashboard/charts',              getDashboardCharts)
router.get('/dashboard/resumen-estados',     getDashboardResumenEstados)
router.get('/dashboard/proyectos-recientes', getDashboardProyectosRecientes)
router.get('/dashboard/daily-briefing',      requireRole('ADMIN', 'PROCUREMENT'), getDashboardDailyBriefing)

// Endpoints móvil-específicos — feature "Buscar" (2026-07-12). Auth via
// requireAuth global (montado antes de este router). Sin restricción de rol
// porque cualquier user auth puede consultar.
router.get('/mobile/search',                 mobileSearch)
router.get('/mobile/proyectos',              mobileProyectos)
router.get('/mobile/proyectos/:id/vendors',  mobileProyectoVendors)

// Panel operativo MTO-céntrico (2026-07-14) — vista cruzada de todos los
// MTOs activos para PROCUREMENT. READ-ONLY, cero cambios de schema.
router.get('/mtos/activos',                  getMtosActivos)

// ─── Precios: buscador histórico ────────────────────────────────────────────
router.get('/precios/filtros',               getFiltrosPrecios)
router.get('/precios/buscar',                buscarPrecios)
router.get('/precios/evolucion',             getEvolucionPrecio)
router.get('/precios/rankings',              getRankingsMateriales)

// ─── Proyectos ────────────────────────────────────────────────────────────────
router.get('/proyectos',                      getProyectos)
router.get('/proyectos/:id/resumen',          getProyectoResumen)
router.get('/proyectos/:id/actividad',        getProyectoActividad)
router.get('/proyectos/:id/items-readiness',  getProyectoItemsReadiness)
// Notas del INFORME de materiales (tabla informe_notas, separadas de la app).
// Lectura: cualquier usuario del proyecto. Escritura: ADMIN ("solo yo").
router.get('/proyectos/:id/informe-notas',    getInformeNotas)
router.put('/proyectos/:id/informe-notas',    ADMIN, upsertInformeNota)
// Planos por (proyecto, item) — solicitud shop manager 2026-07-17. Ver
// planos PDF ANTES de definir la ruta de la OP. Compartidos entre OPs.
// Lectura ampliada 2026-09-20: PM, Producción y Field también necesitan ver los
// planos (Field los consulta en obra desde el móvil). La subida sigue restringida.
router.get('/proyectos/:id/items/:numero/planos',  requireRole('ADMIN', 'SHOP_MANAGER', 'PROCUREMENT', 'ENGINEERING', 'PROJECT_MANAGEMENT', 'PRODUCTION', 'FIELD'), getPlanosItem)
router.post('/proyectos/:id/items/:numero/planos', requireRole('ADMIN', 'SHOP_MANAGER', 'PROCUREMENT', 'ENGINEERING'), uploadPlano.single('plano'), uploadPlanoItem)
router.get('/proyectos/:id/muestras-aprobadas', getProyectoMuestrasAprobadas)
router.get('/proyectos/:id/materiales-timeline', getMaterialesTimeline)
router.get('/proyectos/:id/compras-por-lote',    getComprasPorLote)
router.get('/proyectos/:id',                  getProyecto)
router.post('/proyectos',                     PROY_WRITE, validateBody(createProyectoSchema), createProyecto)
router.put('/proyectos/:id',                  PROY_WRITE, validateBody(updateProyectoSchema), updateProyecto)
router.delete('/proyectos/:id',               WRITE, deleteProyecto)

// ─── Informes guardados (armador transversal "Materiales por ítem") ───────────
// Lectura: cualquier usuario. Crear: solo ADMIN y PM; editar/borrar solo el
// creador o ADMIN (se chequea en el controlador).
const INFORMES_WRITE = requireRole('ADMIN', 'PROJECT_MANAGEMENT', 'SCHEDULER')
router.get('/informes',        getInformes)
router.get('/informes/:id',    getInforme)
router.post('/informes',       INFORMES_WRITE, createInforme)
router.put('/informes/:id',    INFORMES_WRITE, updateInforme)
router.put('/informes/:id/compartir', INFORMES_WRITE, setCompartir)
router.delete('/informes/:id', INFORMES_WRITE, deleteInforme)

// ─── Proveedores ──────────────────────────────────────────────────────────────
router.get('/proveedores',        getProveedores)
router.get('/proveedores/:id',    getProveedor)
router.post('/proveedores',       WRITE, validateBody(createProveedorSchema), createProveedor)
router.put('/proveedores/:id',    WRITE, validateBody(updateProveedorSchema), updateProveedor)
router.delete('/proveedores/:id', WRITE, deleteProveedor)

// ─── Materiales MTO ──────────────────────────────────────────────────────────
router.get('/materiales',                    getMateriales)
router.get('/materiales/kpis',               getMaterialesKpis)
router.get('/materiales/import-dates',       getMaterialesImportDates)
router.get('/materiales/freight',            getPreciosFreight)
router.get('/materiales/:id/oc-info',        getMaterialOcInfo)
router.get('/materiales/:id',                getMaterial)
router.post('/materiales',                   WRITE, createMaterial)
// El MTO/BOM lo sube el INGENIERO desde su escritorio (paso material_proc, entregable='mto'):
// el ingeniero produce la lista y al importarla pasa a Compras. Por eso ENGINEERING puede
// importar (además de ADMIN/PROCUREMENT). El resto de escrituras de materiales sigue en WRITE.
router.post('/materiales/importar',          requireRole('ADMIN', 'PROCUREMENT', 'ENGINEERING'), uploadExcel.single('archivo'), importarMateriales)
router.patch('/materiales/precios-lote',     WRITE, updatePreciosLote)
router.put('/materiales/:id',                WRITE, updateMaterial)
router.delete('/materiales/:id',             WRITE, deleteMaterial)

// ─── Órdenes de Compra ───────────────────────────────────────────────────────
router.get('/ordenes-compra',                  getOrdenesCompra)
router.get('/ordenes-compra/kpis',             getOrdenesCompraKpis)
router.get('/ordenes-compra/import-dates',     getOrdenesCompraImportDates)
router.get('/ordenes-compra/vendors-cotizados', getVendorsCotizados)
router.post('/ordenes-compra/generar',          WRITE, generarOCs)
router.post('/ordenes-compra/no-mto',           WRITE, crearOCNoMTO)
router.get('/ordenes-compra/:id',                   getOrdenCompra)
router.get('/ordenes-compra/:id/materiales-lote',   getOrdenCompraMaterialesLote)
router.get('/ordenes-compra/:id/imagenes',          getImagenes)
router.post('/ordenes-compra/:id/imagenes',    REC_WRITE, upload.single('imagen'), uploadImagen)
router.delete('/imagenes/:imagenId',           REC_WRITE, deleteImagen)
router.post('/ordenes-compra',           WRITE, createOrdenCompra)
router.put('/ordenes-compra/:id',        WRITE, updateOrdenCompra)
router.get('/ordenes-compra/:id/seguimiento',  getSeguimientoOC)
router.post('/ordenes-compra/:id/seguimiento', WRITE, registrarSeguimientoOC)
router.patch('/ordenes-compra/:id/estado', WRITE, updateEstadoOrden)
router.delete('/ordenes-compra/:id',     WRITE, deleteOrdenCompra)

// ─── Recepciones ─────────────────────────────────────────────────────────────
router.get('/recepciones',                   getRecepciones)
router.get('/recepciones/historial',         getRecepcionesHistorial)
router.get('/recepciones/:id',               getRecepcion)
router.post('/recepciones',                  REC_WRITE, createRecepcion)
router.post('/recepciones/completa',         REC_WRITE, createRecepcionCompleta)
router.post('/recepciones/inicializar',      REC_WRITE, inicializarMateriales)
router.put('/recepciones/:id',               REC_WRITE, updateRecepcion)

// ─── Reportes ─────────────────────────────────────────────────────────────────
router.get('/reportes/compras',      getReporteCompras)
router.get('/reportes/produccion',   getReporteProduccion)
router.post('/reportes/compartir',   WRITE, compartirReporte)
// Reporte HTML self-contained del período jun–jul 2026 (2026-07-16). Devuelve
// HTML directo (no JSON). Abrir en navegador logueado. ADMIN + PROCUREMENT.
router.get('/reportes/compras-2026-06-07',  requireRole('ADMIN', 'PROCUREMENT'), getReporteComprasJunJul)
// Reporte HTML self-contained de una OP de producción (2026-07-16). Timeline
// + fotos + plazos. Para mostrar a la dirección/cliente. Fotos vía signed
// URLs de Supabase (TTL 1h). ADMIN + PROCUREMENT + SHOP_MANAGER.
router.get('/reportes/op/:numero',           requireRole('ADMIN', 'PROCUREMENT', 'SHOP_MANAGER'), getReporteOP)

// ─── Tareas — buzón de Muestras por rol ──────────────────────────────────────
// Dedicado a Muestras: cada rol ve/gestiona sus tareas (scoping en el controller).
// El viejo motor de reglas (sync-system) fue retirado — Tareas es solo Muestras.
const TAREAS_ROLES = requireRole('ADMIN', 'PROCUREMENT', 'SHOP_MANAGER', 'ENGINEERING', 'PROJECT_MANAGEMENT', 'SCHEDULER')
router.get('/tareas',                TAREAS_ROLES, getTareas)
router.get('/tareas/stats',          TAREAS_ROLES, getTareasStats)
router.get('/tareas/:id',            TAREAS_ROLES, getTarea)
router.patch('/tareas/:id',          TAREAS_ROLES, validateBody(updateTareaSchema), updateTarea)

// ─── Cotizaciones ────────────────────────────────────────────────────────────
router.get('/cotizaciones',                   WRITE, getCotizaciones)
router.get('/cotizaciones/:id',               WRITE, getCotizacion)
router.post('/cotizaciones/enviar',           WRITE, marcarCotizacionesEnviadas)
router.post('/cotizaciones',                  WRITE, createCotizacion)
router.put('/cotizaciones/:id',               WRITE, updateCotizacion)
router.patch('/cotizaciones/:id/aprobar',     WRITE, aprobarCotizacion)
router.delete('/cotizaciones/:id',            WRITE, deleteCotizacion)

// ─── Muestras ────────────────────────────────────────────────────────────────
// Permisos:
//   - GET    todos los roles que ven proyectos (ADMIN, ENGINEERING, SHOP_MANAGER, PROCUREMENT)
//   - CREATE ADMIN, ENGINEERING, SHOP_MANAGER
//   - UPDATE ADMIN, ENGINEERING, SHOP_MANAGER (mismos)
//   - Transición de estado ADMIN, SHOP_MANAGER (ENGINEERING solo puede archivar/solicitar)
//   - Registro de envío ADMIN, SHOP_MANAGER
// VIEWER agregado 2026-07-12: rol de solo lectura, ve todo pero no
// modifica nada. Se agrega a las listas de READ para que tenga acceso
// a los módulos que están gated (Muestras). Los GET generales ya son
// abiertos, no necesitan cambio.
// SCHEDULER agregado 2026-12-15 (pedido de Chali): solo-lectura, para ver el estado de
// las muestras (compuerta del journey que coordina). NO entra en ningún guard de escritura.
const MUESTRAS_READ  = requireRole('ADMIN', 'SCHEDULER', 'ENGINEERING', 'SHOP_MANAGER', 'PROCUREMENT', 'VIEWER')
const MUESTRAS_WRITE = requireRole('ADMIN', 'ENGINEERING', 'SHOP_MANAGER')
// Subir archivos/fotos: también PROCUREMENT (logística registra envíos y fotos). Borrar sigue solo con MUESTRAS_WRITE.
const MUESTRAS_UPLOAD = requireRole('ADMIN', 'ENGINEERING', 'SHOP_MANAGER', 'PROCUREMENT')
const MUESTRAS_FLOW  = requireRole('ADMIN', 'SHOP_MANAGER')
// /transicion incluye APROBADA/RECHAZADA (decisión de INGENIERIA) además del flow de
// taller: se deja pasar a ENGINEERING y el handler enforce qué transición hace cada rol.
const MUESTRAS_TRANSICION = requireRole('ADMIN', 'SHOP_MANAGER', 'ENGINEERING')
// F5: logística de envío es responsabilidad de procurement (ya no shop_manager).
const MUESTRAS_ENVIO = requireRole('ADMIN', 'PROCUREMENT')
// "Marcar como recibido por el cliente" lo dan los INGENIEROS (Chali 2026-09-28):
// son quienes gestionan la respuesta del cliente (luego aprueban/rechazan).
const MUESTRAS_RECEPCION = requireRole('ADMIN', 'ENGINEERING')

router.get   ('/muestras',                                MUESTRAS_READ,  getMuestras)
router.get   ('/muestras/kpis',                           MUESTRAS_READ,  getMuestrasKpis)
router.get   ('/muestras/esperando-compras',              MUESTRAS_READ,  getMuestrasEsperandoCompras)  // aviso al escritorio de Compras
router.get   ('/muestras/mias-en-proceso',                MUESTRAS_READ,  getMisMuestrasEnProceso)      // aviso al escritorio del ingeniero (owner)
router.get   ('/muestras/:id',                            MUESTRAS_READ,  getMuestra)
router.post  ('/muestras',                                MUESTRAS_WRITE, validateBody(createMuestraSchema), createMuestra)
router.patch ('/muestras/:id',                            MUESTRAS_WRITE, validateBody(updateMuestraSchema), updateMuestra)
router.post  ('/muestras/:id/transicion',                 MUESTRAS_TRANSICION, validateBody(transicionEstadoSchema), transicionarMuestra)
router.post  ('/muestras/:id/aprobar-qc',                 MUESTRAS_FLOW,  aprobarQC)
router.post  ('/muestras/:id/envios',                     MUESTRAS_ENVIO, validateBody(registrarEnvioSchema), registrarEnvio)
router.post  ('/muestras/:id/envios/:envioId/foto',       MUESTRAS_ENVIO, uploadEnvioFotoMulter.single('foto'), uploadEnvioFoto)
router.patch ('/muestras/:id/envios/:envioId/recepcion',  MUESTRAS_RECEPCION, confirmarRecepcion)
router.get   ('/muestras/:id/archivos',                   MUESTRAS_READ,  getArchivos)
router.post  ('/muestras/:id/archivos',                   MUESTRAS_UPLOAD, uploadMuestraArchivo.single('archivo'), uploadArchivo)
router.delete('/muestras/:id/archivos/:archivoId',        MUESTRAS_WRITE, deleteArchivo)

// Fase 2 — endpoints nuevos del módulo modules/muestras/ (patrón canónico
// del workflow estratégico 2026-06-07). Los CRUD viejos siguen arriba
// apuntando a muestrasController.ts hasta migración completa.
router.use('/muestras', muestrasModuleRouter)

// Life of a Deal — schedule inteligente de proyectos (Etapa 1: motor + captura)
router.use('/schedule', scheduleModuleRouter)

// Plan de Ingeniería — schedule con recursos (réplica nativa del Master.Sched)
router.use('/ingenieria', ingenieriaModuleRouter)

// Control de carga (shipping): consulta de despachos + documento (llave SHIPPING_CONTROL)
router.use('/shipping', shippingSystemRouter)

// ─── Diagnóstico (solo ADMIN) ────────────────────────────────────────────────
// GET /api/admin/storage-status: para debuggear el bug de imágenes 2026-06-08
router.use('/admin', diagnosticRouter)

export default router
