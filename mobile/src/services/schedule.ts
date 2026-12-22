import { api } from './api'
import { submitAction, OutboxAction } from './outbox'

// ─────────────────────────────────────────────────────────────────────────────
// Servicio Install — el Field Specialist releva la instalación desde el móvil.
// Las LECTURAS van directo al backend. Las ESCRITURAS de obra pasan por la outbox
// (submitAction): se intentan directo y, si no hay señal, se encolan y sincronizan
// al reconectar. Devuelven { queued } para que la UI avise.
// ─────────────────────────────────────────────────────────────────────────────

export interface InstallHito {
  codigo: string
  nombre: string
  fecha_real: string | null
  fecha_planeada: string | null
}

export interface InstallProyecto {
  proyecto_id: number
  codigo: string
  nombre: string
  cliente: string | null
  fecha_objetivo: string | null
  punch_abiertos: number
  items_total: number
  items_instalados: number
  hitos: InstallHito[]
}

export interface InstallItem {
  op_id: number
  numero_orden: string
  numero_item: string
  cantidad: number
  unidad: string | null
  op_status: string
  nombre_item: string | null   // nombre legible ("Reception desk"); null = no cargado
  instalado: boolean           // = inspeccionado
  resultado: 'ok' | 'observado' | null
  punch_abiertos: number       // daños abiertos de este ítem
  foto_url: string | null
  fotos: string[]            // todas las fotos del ítem (portada + adicionales)
  nota: string | null
  instalado_at: string | null
}

export interface PunchItem {
  id: number
  descripcion: string
  area: string | null
  estado: string // 'abierto' | 'resuelto'
  foto_problema_url: string | null
  foto_resuelto_url: string | null
  nota_resuelto: string | null
  created_at: string
  op_id: number | null          // ítem donde se encontró (null = no es de un ítem)
  numero_item: string | null
  nombre_item: string | null
  origen: 'manual' | 'inspeccion'
  tipo: TipoObservacion | null
}

// Tipo de observación del punch list (no todo es "daño").
export type TipoObservacion = 'dano' | 'imperfeccion' | 'error_instalacion'
export const TIPOS_OBSERVACION: { value: TipoObservacion; label: string }[] = [
  { value: 'dano', label: 'Daño' },
  { value: 'imperfeccion', label: 'Imperfección' },
  { value: 'error_instalacion', label: 'Error de instalación' },
]
export const tipoLabel = (t: TipoObservacion | null) =>
  TIPOS_OBSERVACION.find((x) => x.value === t)?.label ?? 'Observación'

export interface FirmaVisita {
  id: number
  nombre_cliente: string | null
  nota: string | null
  firma_url: string | null
  created_at: string
}

export interface PlanoItem {
  id: number
  filename: string
  original_name: string | null
  url: string | null
  created_at: string
}

export type SubmitResult = { queued: boolean; data?: any }

// UUID v4 (client_id = idempotency key). Math.random alcanza para deduplicar reenvíos.
export function uuidv4(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

// Arma una acción de la outbox con su client_id/client_ts.
function buildAction(
  kind: string, proyectoId: number, endpoint: string,
  fields: Record<string, string>, fileField?: string, fileUri?: string
): OutboxAction {
  const id = uuidv4()
  return {
    id, kind, proyecto_id: proyectoId, endpoint,
    file_field: fileField ?? null, file_uri: fileUri ?? null,
    fields: { ...fields, client_id: id, client_ts: new Date().toISOString() },
    created_at: Date.now(),
  }
}

export const scheduleService = {
  // ── LECTURAS (directo) ──────────────────────────────────────────────────────
  getInstallQueue: () =>
    api.get('/schedule/install-queue').then((r) => r.data.data as InstallProyecto[]),
  getPlan: (proyectoId: number) =>
    api.get(`/schedule/proyecto/${proyectoId}`).then((r) => r.data.data),
  getItems: (proyectoId: number) =>
    api.get(`/schedule/proyecto/${proyectoId}/items`).then((r) => r.data.data as InstallItem[]),
  getFirmasVisita: (proyectoId: number) =>
    api.get(`/schedule/proyecto/${proyectoId}/firmas-visita`).then((r) => r.data.data as FirmaVisita[]),
  getPunch: (proyectoId: number) =>
    api.get(`/schedule/proyecto/${proyectoId}/punch`).then((r) => r.data.data as PunchItem[]),
  getPlanos: (proyectoId: number, numeroItem: string) =>
    api.get(`/proyectos/${proyectoId}/items/${encodeURIComponent(numeroItem)}/planos`).then((r) => r.data.data as PlanoItem[]),

  // CSV de la punch list (texto) — para compartir/exportar desde el móvil.
  getPunchCsv: (proyectoId: number) =>
    api.get(`/schedule/proyecto/${proyectoId}/punch/export`, { responseType: 'text', transformResponse: (d) => d })
      .then((r) => r.data as string),

  // ── ESCRITURAS DE OBRA (outbox: directo o cola si no hay señal) ─────────────

  // Marcar un item como instalado (foto y nota opcionales).
  marcarItem: (proyectoId: number, opId: number, uri?: string, nota?: string): Promise<SubmitResult> => {
    const fields: Record<string, string> = {}
    if (nota) fields.nota = nota
    return submitAction(buildAction('instalar', proyectoId,
      `/schedule/proyecto/${proyectoId}/items/${opId}/instalar`, fields, uri ? 'foto' : undefined, uri))
  },

  // Terminar el ítem: queda inspeccionado y al PM le llega UN resumen del ítem
  // (fotos + observaciones nuevas/arregladas desde el último envío).
  enviarItem: (proyectoId: number, opId: number): Promise<SubmitResult> =>
    submitAction(buildAction('enviar_item', proyectoId,
      `/schedule/proyecto/${proyectoId}/items/${opId}/enviar`, {})),

  // Agregar una foto ADICIONAL a un ítem instalado (pasa por la cola offline).
  agregarFotoItem: (proyectoId: number, opId: number, uri: string): Promise<SubmitResult> =>
    submitAction(buildAction('instalar_foto', proyectoId,
      `/schedule/proyecto/${proyectoId}/items/${opId}/foto`, {}, 'foto', uri)),

  // Deshacer instalación (no lleva archivo; sin cola — es correctivo y online).
  desmarcarItem: (proyectoId: number, opId: number) =>
    api.post(`/schedule/proyecto/${proyectoId}/items/${opId}/desmarcar`).then((r) => r.data),

  // Check-in (I-04) y avance (I-05): endpoint de obra (permiso FIELD). GPS opcional.
  registrarConFoto: (
    proyectoId: number, codigo: 'I-04' | 'I-05', uri: string,
    opts?: { nota?: string; gps?: { lat: number; lng: number } }
  ): Promise<SubmitResult> => {
    const fields: Record<string, string> = {}
    if (opts?.nota) fields.nota = opts.nota
    if (opts?.gps) { fields.lat = String(opts.gps.lat); fields.lng = String(opts.gps.lng) }
    return submitAction(buildAction(codigo === 'I-04' ? 'checkin' : 'avance', proyectoId,
      `/schedule/proyecto/${proyectoId}/hito/${codigo}/archivo-field`, fields, 'archivo', uri))
  },

  // Crear un ítem de punch list (foto opcional del problema).
  crearPunch: (proyectoId: number, descripcion: string, area?: string, uri?: string,
    opts?: { opId?: number; tipo?: TipoObservacion }): Promise<SubmitResult> => {
    const fields: Record<string, string> = { descripcion }
    if (area) fields.area = area
    if (opts?.opId) fields.op_id = String(opts.opId)
    if (opts?.tipo) fields.tipo = opts.tipo
    return submitAction(buildAction('punch_crear', proyectoId,
      `/schedule/proyecto/${proyectoId}/punch`, fields, uri ? 'foto' : undefined, uri))
  },

  // Resolver un ítem (foto y nota opcionales). Al cerrarse todos, I-06 se completa.
  resolverPunch: (proyectoId: number, itemId: number, uri?: string, nota?: string): Promise<SubmitResult> => {
    const fields: Record<string, string> = {}
    if (nota) fields.nota = nota
    return submitAction(buildAction('punch_resolver', proyectoId,
      `/schedule/punch/${itemId}/resolver`, fields, uri ? 'foto' : undefined, uri))
  },

  // Sign-off del cliente en obra (completa I-07). firma = PNG local.
  signoff: (proyectoId: number, cliente?: string, uri?: string): Promise<SubmitResult> => {
    const fields: Record<string, string> = {}
    if (cliente) fields.cliente = cliente
    return submitAction(buildAction('signoff', proyectoId,
      `/schedule/proyecto/${proyectoId}/signoff`, fields, uri ? 'firma' : undefined, uri))
  },

  // Daño en obra → punch list (atado al ítem si viene opId) + tarea al PM.
  reporteObra: (proyectoId: number, descripcion: string, uri?: string, opId?: number, tipo?: TipoObservacion): Promise<SubmitResult> => {
    const fields: Record<string, string> = { descripcion }
    if (opId) fields.op_id = String(opId)
    if (tipo) fields.tipo = tipo
    return submitAction(buildAction('reporte', proyectoId,
      `/schedule/proyecto/${proyectoId}/reporte-obra`, fields, uri ? 'foto' : undefined, uri))
  },

  // Firma de VISITA: el cliente deja constancia de que estuvo. No cierra la entrega.
  firmaVisita: (proyectoId: number, cliente: string, uri: string, nota?: string): Promise<SubmitResult> => {
    const fields: Record<string, string> = { cliente }
    if (nota) fields.nota = nota
    return submitAction(buildAction('firma_visita', proyectoId,
      `/schedule/proyecto/${proyectoId}/firma-visita`, fields, 'firma', uri))
  },
}
