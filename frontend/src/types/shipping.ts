// Control de carga (shipping) — tipos compartidos por el kiosko y la web.

export type ShippingDestino = 'cliente' | 'instaladores'
export type ShippingTipoFoto = 'pieza' | 'camion' | 'carga'

export interface ShippingProyecto {
  id: number
  codigo: string
  codigo_corto: string
  nombre: string
  cliente: string
}

export interface ShippingItemSugerido {
  op_id: number
  numero_item: string
  nombre_item: string | null
  estacion_actual: string | null
  status: string
}

export interface ShippingFoto {
  id: number
  tipo: ShippingTipoFoto
  item_id: number | null
  pieza_id: number | null
  numero_item: string | null
  fecha: string
  url: string | null
  origen: 'captura' | 'heredada'
  created_at: string
  tomada_por: string | null
}

export interface ShippingPieza {
  id: number
  item_id: number
  mueble: string
  pieza: string
  cantidad: number
  notas: string | null
  cargado_por: string | null
  created_at: string
  fotos: ShippingFoto[]
}

export interface ShippingItem {
  id: number
  despacho_id: number
  numero_item: string
  nombre_item: string | null
  op_id: number | null
  completado_at: string | null
  created_at: string
  piezas: ShippingPieza[]
  completo: boolean
  puede_completar: boolean
  piezas_sin_foto: number
}

export interface ShippingDespachoResumen {
  id: number
  numero: string
  estado: 'en_carga' | 'cerrado'
  destino: ShippingDestino | null
  created_at: string
  cerrado_at: string | null
  proyecto_id: number
  proyecto_codigo: string
  proyecto_codigo_corto: string
  proyecto_nombre: string
  cliente: string
  creado_por: string | null
  items: number
  items_completos: number
  piezas: number
  fotos: number
}

export interface ShippingDespacho {
  id: number
  numero: string
  estado: 'en_carga' | 'cerrado'
  proyecto_id: number
  proyecto_codigo: string
  proyecto_codigo_corto: string
  proyecto_nombre: string
  cliente: string
  destino: ShippingDestino | null
  transportista: string | null
  chofer: string | null
  patente: string | null
  precinto: string | null
  bol: string | null
  notas: string | null
  creado_por: string | null
  cerrado_por_nombre: string | null
  created_at: string
  cerrado_at: string | null
  items: ShippingItem[]
  fotos_camion: ShippingFoto[]
  fotos_carga: ShippingFoto[]
  resumen: { items: number; items_completos: number; piezas: number; unidades: number; fotos: number }
  items_completos: boolean
  puede_cerrar: boolean
  faltan: string[]
}

export type ShippingDatosEnvio = Partial<Pick<ShippingDespacho,
  'destino' | 'transportista' | 'chofer' | 'patente' | 'precinto' | 'bol' | 'notas'>>
