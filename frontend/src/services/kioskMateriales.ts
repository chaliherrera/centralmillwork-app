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

export interface Portada { mini: string | null; original: string | null; cantidad: number }
export interface FotoOrden { mini: string | null; grande: string | null; original: string | null }

export interface MaterialesProyecto {
  materiales: MaterialRecibido[]
  /** Por id de orden de compra: las fotos son de toda la orden, no de un material. */
  fotos: Record<string, Portada>
}

const BASE = '/materiales-recibidos'

export const kioskMateriales = {
  habilitado: () => kioskApi.get<{ habilitado: boolean }>(`${BASE}/habilitado`).then((r) => r.data.habilitado),
  proyectos: () => kioskApi.get<ProyectoMateriales[]>(`${BASE}/proyectos`).then((r) => r.data),
  materiales: (proyectoId: number) =>
    kioskApi.get<MaterialesProyecto>(`${BASE}/proyectos/${proyectoId}`).then((r) => r.data),
  fotos: (ocId: number) => kioskApi.get<FotoOrden[]>(`${BASE}/ordenes/${ocId}/fotos`).then((r) => r.data),
}
