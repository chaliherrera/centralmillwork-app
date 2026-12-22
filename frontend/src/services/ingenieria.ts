import api from './api'
import type { ApiResponse } from '@/types'

export interface IngProyecto {
  proyecto_ext: string
  n_tareas: number
  fecha_inicio: string | null
  fecha_fin: string | null
  status_ext: string | null
}
export interface IngTarea {
  id: number
  proyecto_ext: string | null
  fase: string | null
  tipo_clave: string | null
  hito_codigo: string | null
  nombre: string
  asignado_nombre: string | null
  allocation_pct: number
  dur_dias: number
  orden_visual: number | null       // orden de la FILA en la lista (drag visual, no toca fechas)
  no_antes_de: string | null        // restricción: "no empieza antes de" (fecha fijada)
  avance_pct: number | null         // % de avance efectivo (0..1)
  fecha_inicio: string | null
  fecha_fin: string | null
  fecha_compromiso: string | null   // "comprometida + cumplida": cuándo se hará
  fecha_fin_real: string | null     // cuándo se cumplió
  estado: string
  status_ext: string | null
  comentario: string | null
  reprogramacion_pedida: boolean    // el ingeniero pidió reprogramación al PM (#2)
  reprogramacion_motivo: string | null
  decision: string | null           // respuesta del cliente en la revisión (#7)
  decision_comentarios: string | null
  envio_metodo: string | null       // cómo se envió al cliente (#5): correo|portal|ambos
}
export interface Reprogramacion {
  id: number
  proyecto_ext: string | null
  nombre: string
  tipo_clave: string | null
  asignado_nombre: string | null
  motivo: string | null
  fecha_inicio: string | null
}
export interface PagoPorCobrar {
  proyecto_id: number
  proyecto_codigo: string
  nombre: string | null
  hito: string
  dias_pendiente: number | null
}
// Instalación para la bandeja del PM (handoff 3 etapas: iniciar / completar).
export interface InstalacionPM {
  tarea_id: number
  proyecto_id: number | null
  proyecto_ext: string | null
  proyecto_nombre: string | null
  estado: string
  etapa: 'iniciar' | 'completar'
  fecha_fin: string | null
  items_total: number
  items_instalados: number
  punch_abiertos: number
  firmada: boolean
}
export interface DepositoBloqueando {
  proyecto_ext: string
  nombre: string | null
  dias_pendiente: number | null
}
export interface MuestrasProyecto {
  proyecto_ext: string
  total: number
  aprobadas: number
  rechazadas: number
  pendientes: number
  todas_aprobadas: boolean
}
export interface ComprasProyecto {
  proyecto_ext: string
  n_materiales: number
  con_precio: number
  en_oc: number
  recibidos: number
  fecha_mto: string | null
}
export interface IngCargaIngeniero {
  nombre: string
  cargas: number[]
  n_tareas: number[]
  pico: number
  promedio: number
}
export interface IngCarga {
  semanas: string[]
  ingenieros: IngCargaIngeniero[]
  tope: number
}
export interface IngTareaCelda {
  nombre: string
  proyecto_ext: string | null
  tipo_clave: string | null
  fecha_inicio: string | null
  fecha_fin: string | null
  allocation_pct: number
}
// Mapa de calor de etapas del portafolio
export interface IngEtapaCarga { clave: string; nombre: string; orden: number; hito: string | null; counts: number[]; overlay?: number[] }
export interface IngCargaEtapas { semanas: string[]; etapas: IngEtapaCarga[]; sugerencia?: string }
export interface IngProyectoEtapa { proyecto_ext: string | null; nombre: string; asignado_nombre: string | null; fecha_inicio: string | null; fecha_fin: string | null }
// Lookahead: día a día de una etapa en un rango, across proyectos.
export interface IngLookaheadProyecto { proyecto_ext: string | null; nombre: string; asignado_nombre: string | null; inicio: string | null; fin: string | null; n_items: number | null; dias: boolean[] }
export interface IngLookahead { etapa: { clave: string; nombre: string } | null; dias: string[]; simultaneos: number[]; proyectos: IngLookaheadProyecto[] }
// Deal en curso (handoff Estimados → Cliente → Scheduler)
export type DealEstado = 'borrador' | 'esperando_scheduler' | 'esperando_pm' | 'plan_propuesto' | 'esperando_cliente' | 'aprobado'
export interface IngDealEnCurso { proyecto_id: number; codigo: string; nombre: string; cliente: string | null; estado: string; deal_estado: DealEstado; fecha_objetivo: string | null; n_tareas: number; portal_token: string | null; deal_aprobado_at: string | null }
// Bandeja del Scheduler: take-offs esperando que arme el plan.
export interface PendienteScheduler { proyecto_id: number; codigo: string; nombre: string; cliente: string | null; deal_estado: 'esperando_scheduler' | 'esperando_pm'; fecha_solicitada: string | null; fecha_objetivo: string | null; items_qty: number | null; n_tareas: number }
export interface ReservaTarea { id: number; nombre: string; asignado_nombre: string | null; fecha_inicio: string | null; fecha_fin: string | null; tipo_clave: string | null }
export interface ReservaProyecto { proyecto_id: number; proyecto_codigo: string; proyecto_nombre: string; proyecto_ext: string | null; fecha_objetivo: string | null; tareas: ReservaTarea[] }

// Plan de un proyecto con holgura/riesgo (CPM sobre fecha fija)
export interface IngTareaPlan extends IngTarea {
  early_start: string | null
  early_finish: string | null
  late_finish: string | null
  holgura_dias: number | null
  critico: boolean
  fila: number                  // número 1..N (el "#" de MS Project)
  predecesores_txt: string      // columna de predecesoras ("5FF+2d,3SS")
  baseline_inicio: string | null
  baseline_fin: string | null
  variance_dias: number | null  // fin − línea base (días hábiles; >0 = atrasada)
  avance_auto: boolean          // true = el % lo calcula el sistema (read-only)
}
export interface IngArista { tarea_id: number; depende_de_id: number; tipo: string; lag_dias: number; ignorada_at?: string | null }
export interface EstadoDeposito {
  confirmado_finanzas: boolean
  fecha_confirmacion: string | null
  override_pm: boolean
  override_por: string | null
  override_at: string | null
  abierto: boolean
  fecha_resolucion: string | null
  dias_atribuibles_cliente: number | null
}
export interface EstadoMuestras {
  hay: boolean
  total: number
  aprobadas: number
  rechazadas: number
  pendientes: number
  todas_aprobadas: boolean
  fecha_solicitud: string | null
  fecha_aprobacion: string | null
}
export interface EstadoCompras {
  hay: boolean
  fecha_mto: string | null
  n_materiales: number
  solicitudes: number
  fecha_solicitud: string | null
  con_precio: number
  en_oc: number
  recibidos: number
  en_stock: number
  fecha_primera_oc: string | null
  fecha_ultima_recepcion: string | null
  pct_disponible: number
}
export interface EstadoInstalacion {
  hay: boolean
  total: number
  instalados: number
  pct: number
  fecha_ultima: string | null
  punch_total: number
  punch_abiertos: number
  completa: boolean
}
// Detalle ítem×ítem + punch para el panel del PM (#15) — leído del módulo de campo.
export interface InstalacionItem {
  op_id: number; numero_orden: string; numero_item: string; cantidad: number; unidad: string | null
  op_status: string; instalado: boolean; foto_url: string | null; nota: string | null; instalado_at: string | null
  nombre_item: string | null; resultado: 'ok' | 'observado' | null; punch_abiertos: number; fotos: string[]
}
export interface InstalacionPunch {
  id: number; descripcion: string; area: string | null; estado: string
  foto_problema_url: string | null; foto_resuelto_url: string | null; created_at: string
  nota_resuelto: string | null; op_id: number | null; numero_item: string | null; nombre_item: string | null
  tipo: 'dano' | 'imperfeccion' | 'error_instalacion' | null
}
export interface InstalacionFirma { id: number; nombre_cliente: string | null; nota: string | null; firma_url: string | null; created_at: string }
export interface InstalacionDetalle { items: InstalacionItem[]; punch: InstalacionPunch[]; firmas?: InstalacionFirma[] }
// Escritorio por rol: tu próxima tarea desbloqueada, cross-project.
export interface EscritorioTarea {
  id: number; proyecto_ext: string | null; proyecto_id: number | null; nombre: string; tipo_clave: string | null
  entregable: string | null; cierre: string | null
  rol: string | null; asignado_nombre: string | null; fecha_inicio: string | null
  fecha_fin: string | null; fecha_entrega: string | null; es_critico: boolean | null; holgura_dias: number | null
  dur_dias: number; estado: string
  reprogramacion_pedida: boolean; reprogramacion_motivo: string | null
}
export interface EnEspera { id: number; proyecto_ext: string | null; nombre: string; espera_nombre: string; espera_rol: string | null }
export interface EscritorioResp { tareas: EscritorioTarea[]; bloqueadas: EnEspera[] }
// Novedades del cliente (portal): decisiones que el ingeniero debe cotejar (#8).
export interface NovedadCliente {
  id: number; proyecto_ext: string | null; proyecto_nombre: string | null; hito_codigo: string | null
  decision: string | null; comentario: string | null; contacto: string | null; descripcion: string | null; created_at: string
}
export interface Ingeniero { nombre: string; activo: boolean; hace_cnc: boolean; usuario_id: string | null; tareas_activas: number }
export interface IngPlan {
  proyecto_ext: string
  proyecto_id: number | null
  nombre: string | null
  cliente: string | null
  millwork_total: number | null
  stone_total: number | null
  intake_comments: string | null
  fecha_inicio: string | null
  fecha_entrega: string | null
  status_ext: string | null
  proyecto_estado: string | null
  deal_estado: string | null      // esperando_pm = el Scheduler lo está armando; plan_propuesto = ya enviado a Estimados
  propuesta_generada: boolean     // false = borrador (Gantt y totales vacíos hasta "Generar plan propuesto")
  n_items: number | null
  presupuesto: number | null
  fin_proyectado: string | null
  holgura_proyecto: number
  en_riesgo: boolean
  deposito: EstadoDeposito
  muestras: EstadoMuestras
  compras: EstadoCompras
  instalacion: EstadoInstalacion
  tareas: IngTareaPlan[]
  aristas: IngArista[]
  error_cpm: string | null       // aviso si hay un ciclo de dependencias (el CPM no recalcula)
}

// Resultado de editar predecesoras por texto (preview o aplicado)
export interface ErrorPred { codigo: string; mensaje: string; fragmento?: string; fila?: number }
export interface SetPredecesoresResp {
  ok: boolean
  texto_normalizado: string
  diffs: Array<{ id: number; nombre: string; ef_antes: string | null; ef_despues: string | null }>
  fin_antes: string | null; fin_despues: string | null; holgura: number; en_riesgo: boolean
}

export interface TareaInput {
  proyecto_ext?: string | null
  nombre: string
  asignado_nombre?: string | null
  allocation_pct?: number
  dur_dias?: number
  fecha_inicio?: string | null
  fecha_fin?: string | null
  estado?: string
  comentario?: string | null
  avance_pct?: number | null
}

export const ingenieriaService = {
  getResumen: () =>
    api.get<ApiResponse<{ resumen: { tareas: number; proyectos: number; ingenieros: number; con_tipo: number }; proyectos: IngProyecto[] }>>(
      '/ingenieria/resumen').then((r) => r.data),
  getTareas: (proyecto?: string) =>
    api.get<ApiResponse<IngTarea[]>>('/ingenieria/tareas', { params: proyecto ? { proyecto } : {} }).then((r) => r.data),
  getCarga: () =>
    api.get<ApiResponse<IngCarga>>('/ingenieria/carga').then((r) => r.data),
  getCargaDetalle: (ingeniero: string, semana: string) =>
    api.get<ApiResponse<IngTareaCelda[]>>('/ingenieria/carga/detalle', { params: { ingeniero, semana } }).then((r) => r.data),
  getCargaEtapas: (sugerencia?: string) =>
    api.get<ApiResponse<IngCargaEtapas>>('/ingenieria/carga-etapas', { params: sugerencia ? { sugerencia } : undefined }).then((r) => r.data),
  getEtapaDetalle: (etapa: string, semana: string) =>
    api.get<ApiResponse<IngProyectoEtapa[]>>('/ingenieria/carga-etapas/detalle', { params: { etapa, semana } }).then((r) => r.data),
  getLookahead: (etapa: string, desde: string, semanas: number) =>
    api.get<ApiResponse<IngLookahead>>('/ingenieria/lookahead', { params: { etapa, desde, semanas } }).then((r) => r.data),
  getPlan: (proyecto: string) =>
    api.get<ApiResponse<IngPlan>>('/ingenieria/plan', { params: { proyecto } }).then((r) => r.data),
  // Gate del depósito: el PM lo abre/cierra a mano (la confirmación de Finanzas se lee sola)
  overrideDeposito: (proyectoExt: string, abrir: boolean) =>
    api.post<ApiResponse<EstadoDeposito>>(`/ingenieria/proyecto/${encodeURIComponent(proyectoExt)}/deposito`, { abrir }).then((r) => r.data),
  crearTarea: (t: TareaInput) =>
    api.post<ApiResponse<{ id: number }>>('/ingenieria/tareas', t).then((r) => r.data),

  // ── Reserva de capacidad ──
  reservar: (proyectoId: number) =>
    api.post<ApiResponse<{ creadas: number }>>(`/ingenieria/proyecto/${proyectoId}/reservar`).then((r) => r.data),
  liberarReserva: (proyectoId: number) =>
    api.delete<ApiResponse<{ liberadas: number }>>(`/ingenieria/proyecto/${proyectoId}/reserva`).then((r) => r.data),
  reservasPendientes: () =>
    api.get<ApiResponse<ReservaProyecto[]>>('/ingenieria/reservas-pendientes').then((r) => r.data),
  confirmarReserva: (proyectoId: number, asignaciones?: { id: number; asignado_nombre: string }[]) =>
    api.post<ApiResponse<{ confirmadas: number }>>(`/ingenieria/reserva/${proyectoId}/confirmar`, { asignaciones }).then((r) => r.data),

  // ── Scheduler arma el plan (proceso simplificado), todo desde "por proyecto" ──
  proponerFechas: (proyectoId: number) =>
    api.post<ApiResponse<{ ok: boolean }>>(`/ingenieria/proyecto/${proyectoId}/proponer-fechas`).then((r) => r.data),
  generarPropuesto: (proyectoId: number) =>
    api.post<ApiResponse<{ ok: boolean }>>(`/ingenieria/proyecto/${proyectoId}/generar-propuesto`).then((r) => r.data),
  enviarEstimados: (proyectoId: number) =>
    api.post<ApiResponse<{ ok: boolean }>>(`/ingenieria/proyecto/${proyectoId}/enviar-estimados`).then((r) => r.data),

  // ── Handoff Estimados → Cliente → Scheduler ──
  dealsEnCurso: () =>
    api.get<ApiResponse<IngDealEnCurso[]>>('/ingenieria/deals').then((r) => r.data),
  pendientesScheduler: () =>
    api.get<ApiResponse<PendienteScheduler[]>>('/ingenieria/scheduler/pendientes').then((r) => r.data),
  enviarCliente: (proyectoId: number) =>
    api.post<ApiResponse<{ ok: boolean }>>(`/ingenieria/proyecto/${proyectoId}/enviar-cliente`).then((r) => r.data),
  clienteAprobo: (proyectoId: number) =>
    api.post<ApiResponse<{ ok: boolean }>>(`/ingenieria/proyecto/${proyectoId}/cliente-aprobo`).then((r) => r.data),
  activarProyecto: (proyectoId: number) =>
    api.post<ApiResponse<{ ok: boolean }>>(`/ingenieria/proyecto/${proyectoId}/activar`).then((r) => r.data),
  actualizarTarea: (id: number, t: Partial<TareaInput>) =>
    api.patch<ApiResponse<{ ok: boolean }>>(`/ingenieria/tareas/${id}`, t).then((r) => r.data),
  // Ingeniería reporta avance de su tarea (solo estado/comentario)
  avanceTarea: (id: number, data: { estado?: string; comentario?: string | null; fecha_compromiso?: string | null; fecha_fin_real?: string | null; reprogramacion_pedida?: boolean; reprogramacion_motivo?: string | null; decision?: string | null; decision_comentarios?: string | null; envio_metodo?: string | null }) =>
    api.patch<ApiResponse<{ ok: boolean }>>(`/ingenieria/tareas/${id}/avance`, data).then((r) => r.data),
  reprogramaciones: () =>
    api.get<ApiResponse<Reprogramacion[]>>('/ingenieria/reprogramaciones').then((r) => r.data),
  depositosBloqueando: () =>
    api.get<ApiResponse<DepositoBloqueando[]>>('/ingenieria/depositos-bloqueando').then((r) => r.data),
  pagosPorCobrar: () =>
    api.get<ApiResponse<PagoPorCobrar[]>>('/ingenieria/pagos-por-cobrar').then((r) => r.data),
  instalacionesPM: () =>
    api.get<ApiResponse<InstalacionPM[]>>('/ingenieria/instalaciones-pm').then((r) => r.data),
  muestrasEstado: () =>
    api.get<ApiResponse<MuestrasProyecto[]>>('/ingenieria/muestras-estado').then((r) => r.data),
  comprasEstado: () =>
    api.get<ApiResponse<ComprasProyecto[]>>('/ingenieria/compras-estado').then((r) => r.data),
  instalacionDetalle: (proyectoExt: string) =>
    api.get<ApiResponse<InstalacionDetalle>>(`/ingenieria/proyecto/${encodeURIComponent(proyectoExt)}/instalacion-detalle`).then((r) => r.data),
  escritorio: (params?: { rol?: string; asignado?: string }) =>
    api.get<ApiResponse<EscritorioResp>>('/ingenieria/escritorio', { params }).then((r) => r.data),
  // Resumen liviano para el badge "te toca: N" del menú: { <rol>: cantidad }.
  escritorioResumen: () =>
    api.get<ApiResponse<Record<string, number>>>('/ingenieria/escritorio/resumen').then((r) => r.data),

  novedadesCliente: () =>
    api.get<ApiResponse<NovedadCliente[]>>('/ingenieria/escritorio/novedades-cliente').then((r) => r.data),
  // Gestión de ingenieros (el PM administra el recurso: activo / hace_cnc).
  getIngenieros: () =>
    api.get<ApiResponse<Ingeniero[]>>('/ingenieria/ingenieros').then((r) => r.data),
  updateIngeniero: (nombre: string, campos: { activo?: boolean; hace_cnc?: boolean }) =>
    api.patch<ApiResponse<{ ok: boolean }>>('/ingenieria/ingenieros', { nombre, ...campos }).then((r) => r.data),
  borrarTarea: (id: number) =>
    api.delete<ApiResponse<{ ok: boolean; reconectadas: number }>>(`/ingenieria/tareas/${id}`).then((r) => r.data),

  // Dependencias. tipo: FS (default, "después de"), SS ("arranca junto con"), FF
  // ("termina junto con") o SF (inicio→fin). El backend valida los 4.
  agregarDep: (tareaId: number, depende_de_id: number, lag_dias = 0, tipo: 'FS' | 'SS' | 'FF' | 'SF' = 'FS') =>
    api.post<ApiResponse<{ ok: boolean }>>(`/ingenieria/tareas/${tareaId}/dep`, { depende_de_id, lag_dias, tipo }).then((r) => r.data),
  borrarDep: (tareaId: number, dependeDeId: number) =>
    api.delete<ApiResponse<{ ok: boolean }>>(`/ingenieria/tareas/${tareaId}/dep/${dependeDeId}`).then((r) => r.data),
  // Drag & drop: mover una tarea (recablea dependencias). dry_run = preview sin escribir.
  moverTarea: (id: number, after_id: number | null, before_id: number | null, dry_run = false) =>
    api.post<ApiResponse<MoverResult>>(`/ingenieria/tareas/${id}/mover`, { after_id, before_id, dry_run }).then((r) => r.data),
  // Drag VISUAL: reordena la FILA de la lista sin tocar dependencias ni fechas.
  reordenarVisual: (ext: string, orden: number[]) =>
    api.post<ApiResponse<{ ok: boolean; actualizadas: number }>>(`/ingenieria/proyecto/${ext}/orden-visual`, { orden }).then((r) => r.data),
  // Edición atómica de dependencias (para deshacer / EditModal).
  bulkDeps: (ext: string, remove: CambioDep[], add: CambioDep[], dry_run = false) =>
    api.put<ApiResponse<MoverResult>>(`/ingenieria/proyecto/${ext}/deps`, { remove, add, dry_run }).then((r) => r.data),
  // Columna "Predecesoras" estilo MS Project: texto "5FF+2d,3SS". dry_run = preview.
  // Lanza con response 422 { message, errores } si el texto es inválido.
  setPredecesores: (tareaId: number, texto: string, dry_run = false) =>
    api.put<ApiResponse<SetPredecesoresResp>>(`/ingenieria/tareas/${tareaId}/predecesores`, { texto, dry_run }).then((r) => r.data),
  // Fase 3: congelar la línea base del proyecto (histórico; la más reciente es la activa).
  guardarBaseline: (ext: string, nota?: string) =>
    api.post<ApiResponse<{ ok: boolean; baseline_id: number; n: number }>>(`/ingenieria/proyecto/${ext}/baseline`, { nota }).then((r) => r.data),
  // Fijar/liberar una fecha (restricción tipo MS Project vía piso no_antes_de). fecha=null libera.
  fijarFecha: (id: number, campo: 'inicio' | 'fin', fecha: string | null) =>
    api.put<ApiResponse<{ ok: boolean }>>(`/ingenieria/tareas/${id}/fecha`, { campo, fecha }).then((r) => r.data),
  // Cambiar el ingeniero propuesto (reasigna todas las tareas de ingeniería + re-ancla).
  reasignarIngeniero: (ext: string, ingeniero: string, dry_run = false) =>
    api.post<ApiResponse<ReasignarPreview>>(`/ingenieria/proyecto/${ext}/reasignar-ingeniero`, { ingeniero, dry_run }).then((r) => r.data),
}

export interface ReasignarPreview {
  ok: boolean; error?: string
  ingeniero_actual: string | null; ingeniero_nuevo: string; disponible_desde: string
  fin_actual: string | null; fin_nuevo: string; entrega: string
  holgura_dias: number; entra: boolean; n_tareas: number
  sin_fechas?: boolean   // borrador sin fechas: se asigna sin preview de fechas
}

export interface CambioDep { tarea_id: number; depende_de_id: number; tipo?: string; lag_dias?: number }
export interface MoverResult {
  ok: boolean; error?: string; dryRun: boolean; noop?: boolean
  diffs: Array<{ id: number; nombre: string; ef_antes: string | null; ef_despues: string | null }>
  fin_antes: string | null; fin_despues: string | null; holgura: number; en_riesgo: boolean
  inverso: { remove: CambioDep[]; add: CambioDep[] }
  explicacion?: { quita: string[]; agrega: string[] }
}
