import { kioskApi } from './kioskApi'
import type {
  ShippingProyecto, ShippingItemSugerido, ShippingDespacho, ShippingDespachoResumen,
  ShippingDatosEnvio,
} from '@/types/shipping'

// Control de carga (shipping) desde el kiosko — /api/kiosk/shipping/*

/** client_id para que un reintento de subida no duplique la foto. */
function nuevoClientId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  // Respaldo para navegadores viejos (RFC4122 v4 aproximado).
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
  })
}

/**
 * Achica la foto antes de subirla (lado mayor 2400 px, JPEG 0.85): una foto del
 * iPad pasa de ~4 MB a ~0.8 MB y sube rápido aunque el wifi del muelle sea flojo.
 * Si algo falla, sube el original.
 */
async function achicarFoto(file: File, max = 2400): Promise<File> {
  try {
    const bmp = await createImageBitmap(file)
    const escala = Math.min(1, max / Math.max(bmp.width, bmp.height))
    if (escala === 1 && file.size < 1.5 * 1024 * 1024) { bmp.close(); return file }
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bmp.width * escala)
    canvas.height = Math.round(bmp.height * escala)
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    bmp.close()
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.85))
    if (!blob) return file
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' })
  } catch {
    return file
  }
}

async function subir(url: string, file: File, extra: Record<string, string> = {}) {
  const form = new FormData()
  form.append('foto', await achicarFoto(file))
  form.append('client_id', nuevoClientId())
  for (const [k, v] of Object.entries(extra)) form.append(k, v)
  return kioskApi.post<{ foto_id: number }>(url, form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 90000,
  }).then((r) => r.data)
}

export const kioskShipping = {
  habilitado: () =>
    kioskApi.get<{ habilitado: boolean }>('/shipping/habilitado').then((r) => r.data.habilitado),

  buscarProyectos: (q: string) =>
    kioskApi.get<ShippingProyecto[]>('/shipping/proyectos', { params: { q } }).then((r) => r.data),

  itemsSugeridos: (proyectoId: number) =>
    kioskApi.get<ShippingItemSugerido[]>(`/shipping/proyectos/${proyectoId}/items-sugeridos`).then((r) => r.data),

  despachos: (estado: 'en_carga' | 'cerrado' = 'en_carga') =>
    kioskApi.get<ShippingDespachoResumen[]>('/shipping/despachos', { params: { estado } }).then((r) => r.data),

  despacho: (id: number) =>
    kioskApi.get<ShippingDespacho>(`/shipping/despachos/${id}`).then((r) => r.data),

  crear: (proyectoId: number) =>
    kioskApi.post<ShippingDespacho>('/shipping/despachos', { proyecto_id: proyectoId }).then((r) => r.data),

  actualizarDatos: (id: number, datos: ShippingDatosEnvio) =>
    kioskApi.patch<ShippingDespacho>(`/shipping/despachos/${id}`, datos).then((r) => r.data),

  agregarItem: (id: number, body: { numero_item: string; nombre_item?: string | null; op_id?: number | null }) =>
    kioskApi.post<{ item_id: number; despacho: ShippingDespacho }>(`/shipping/despachos/${id}/items`, body).then((r) => r.data),

  eliminarItem: (itemId: number) => kioskApi.delete(`/shipping/items/${itemId}`),

  completarItem: (itemId: number, completo = true) =>
    kioskApi.post(`/shipping/items/${itemId}/completar`, { completo }),

  agregarPieza: (itemId: number, body: { mueble: string; pieza: string; cantidad?: number; notas?: string }) =>
    kioskApi.post<{ pieza_id: number }>(`/shipping/items/${itemId}/piezas`, body).then((r) => r.data),

  eliminarPieza: (piezaId: number) => kioskApi.delete(`/shipping/piezas/${piezaId}`),

  fotoPieza: (piezaId: number, file: File) => subir(`/shipping/piezas/${piezaId}/fotos`, file),

  fotoGeneral: (id: number, tipo: 'camion' | 'carga', file: File) =>
    subir(`/shipping/despachos/${id}/fotos`, file, { tipo }),

  eliminarFoto: (fotoId: number) => kioskApi.delete(`/shipping/fotos/${fotoId}`),

  cerrar: (id: number) =>
    kioskApi.post<ShippingDespacho>(`/shipping/despachos/${id}/cerrar`).then((r) => r.data),

  reporteHtml: (id: number) =>
    kioskApi.get<string>(`/shipping/despachos/${id}/reporte`, {
      responseType: 'text', transformResponse: [(d) => d],
    }).then((r) => r.data),
}
