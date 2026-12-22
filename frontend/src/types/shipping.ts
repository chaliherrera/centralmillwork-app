// Control de carga (shipping) — tipos compartidos por el kiosko y la web.

export type ShippingDestino = 'cliente' | 'instaladores'
export type ShippingTipoFoto = 'paquete' | 'camion' | 'carga'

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
  paquete_id: number | null
  numero_item: string | null
  fecha: string
  url: string | null
  origen: 'captura' | 'heredada'
  created_at: string
  tomada_por: string | null
}

export interface ShippingPaquete {
  id: number
  item_id: number
  numero: number          // n de N dentro del ítem
  total: number
  descripcion: string
  cantidad: number
  qc: boolean
  cargado: boolean
  cargado_at: string | null
  entregado_at: string | null
  notas: string | null
  registrado_por: string | null
  cargado_por_nombre: string | null
  created_at: string
  fotos: ShippingFoto[]
  // Etiqueta (migr 129): última impresión y lo que decía.
  etiqueta_impresa_at?: string | null
  etiqueta_datos?: Record<string, unknown> | null
  etiqueta_impresiones?: number
}

export interface ShippingCheckDef { clave: string; en: string; es: string }

export interface ShippingItem {
  id: number
  despacho_id: number
  numero_item: string
  nombre_item: string | null
  op_id: number | null
  completado_at: string | null
  created_at: string
  paquetes: ShippingPaquete[]
  completo: boolean
  puede_completar: boolean
  paquetes_sin_foto: number
  paquetes_sin_qc: number
  paquetes_cargados: number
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
  chofer?: string | null
  items: number
  items_completos: number
  paquetes: number
  paquetes_cargados: number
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
  direccion_entrega: string | null
  chofer: string | null
  chofer_telefono: string | null
  transportista: string | null
  patente: string | null
  precinto: string | null
  bol: string | null
  preparado_por: string | null
  cargado_por: string | null
  notas: string | null
  checklist: Record<string, boolean>
  checklist_def: ShippingCheckDef[]
  firma_envio_url: string | null
  firma_envio_nombre: string | null
  firmado_at: string | null
  creado_por: string | null
  cerrado_por_nombre: string | null
  created_at: string
  cerrado_at: string | null
  items: ShippingItem[]
  fotos_camion: ShippingFoto[]
  fotos_carga: ShippingFoto[]
  resumen: { items: number; items_completos: number; paquetes: number; paquetes_cargados: number; unidades: number; fotos: number; checks: number }
  items_completos: boolean
  carga_completa: boolean
  puede_cerrar: boolean
  faltan: string[]
}

export type ShippingDatosEnvio = Partial<Pick<ShippingDespacho,
  'destino' | 'direccion_entrega' | 'chofer' | 'chofer_telefono' | 'transportista' | 'patente'
  | 'precinto' | 'bol' | 'preparado_por' | 'cargado_por' | 'notas'>>

/** Ficha de un paquete (lo que abre el QR de la etiqueta). */
export interface FichaPaquete {
  codigo: string
  despacho: Pick<ShippingDespacho, 'id' | 'numero' | 'estado' | 'proyecto_id' | 'proyecto_codigo' | 'proyecto_codigo_corto'
    | 'proyecto_nombre' | 'cliente' | 'destino' | 'direccion_entrega' | 'chofer' | 'transportista' | 'created_at' | 'cerrado_at'>
  item: { id: number; numero_item: string; nombre_item: string | null; completo: boolean; paquetes: number }
  paquete: ShippingPaquete
}
