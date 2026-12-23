import { kioskApi } from './kioskApi'

// Materiales recibidos (estación final) — /api/kiosk/materiales-recibidos/* — solo lectura

export interface ProyectoMateriales { id: number; codigo: string; nombre: string; reciente: boolean }

export interface MaterialRecibido {
  id: string
  cm_code: string | null
  descripcion: string
  categoria: string | null
  oc_id: number
  oc_numero: string
  estado: 'RECIBIDO' | 'PARCIAL' | 'PENDIENTE'
  unidad: string | null
  cantidad_pedida: number
  cantidad_recibida: number | null
  fecha: string | null
}

export interface MaterialesProyecto {
  materiales: MaterialRecibido[]
  /** Fotos por id de orden de compra: son de toda la orden, no de un material. */
  fotos: Record<string, string[]>
}

const BASE = '/materiales-recibidos'

export const kioskMateriales = {
  habilitado: () => kioskApi.get<{ habilitado: boolean }>(`${BASE}/habilitado`).then((r) => r.data.habilitado),
  proyectos: () => kioskApi.get<ProyectoMateriales[]>(`${BASE}/proyectos`).then((r) => r.data),
  materiales: (proyectoId: number) =>
    kioskApi.get<MaterialesProyecto>(`${BASE}/proyectos/${proyectoId}`).then((r) => r.data),
}
