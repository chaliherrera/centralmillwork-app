import { kioskApi } from './kioskApi'
import type {
  ShippingProyecto, ShippingItemSugerido, ShippingDespacho, ShippingDespachoResumen,
  ShippingDatosEnvio,
} from '@/types/shipping'

// Control de carga (shipping) desde el kiosko — /api/kiosk/shipping/*

/** client_id para que un reintento de subida no duplique la foto. */
/** Nombre del PDF que manda el backend (Content-Disposition); si no llega, uno genérico. */
export function nombrePdf(disposition: string | undefined, id: number): string {
  const m = /filename="?([^";]+)"?/i.exec(disposition ?? '')
  return m?.[1] || `despacho-${id}.pdf`
}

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

/**
 * Sube la foto con un client_id FIJO para ese archivo: si el wifi del muelle corta
 * la respuesta (timeout / sin señal) se reintenta una vez con el mismo id, y el
 * servidor no la duplica aunque ya la hubiera guardado.
 */
async function subir(url: string, file: File, extra: Record<string, string> = {}) {
  const foto = await achicarFoto(file)
  const clientId = nuevoClientId()
  const enviar = () => {
    const form = new FormData()
    form.append('foto', foto)
    form.append('client_id', clientId)
    for (const [k, v] of Object.entries(extra)) form.append(k, v)
    return kioskApi.post<{ foto_id: number }>(url, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 90000,
    }).then((r) => r.data)
  }
  try {
    return await enviar()
  } catch (e) {
    const sinRespuesta = (e as { response?: unknown })?.response === undefined
    if (!sinRespuesta) throw e
    return enviar()
  }
}

export const kioskShipping = {
  habilitado: () =>
    kioskApi.get<{ habilitado: boolean }>('/shipping/habilitado').then((r) => r.data.habilitado),

  buscarProyectos: (q: string) =>
    kioskApi.get<ShippingProyecto[]>('/shipping/proyectos', { params: { q } }).then((r) => r.data),

  itemsSugeridos: (proyectoId: number) =>
    kioskApi.get<ShippingItemSugerido[]>(`/shipping/proyectos/${proyectoId}/items-sugeridos`).then((r) => r.data),

  despachos: (estado: 'en_carga' | 'cerrado' | 'todos' = 'en_carga', q?: string) =>
    kioskApi.get<ShippingDespachoResumen[]>('/shipping/despachos', { params: { estado, q } }).then((r) => r.data),

  despacho: (id: number) =>
    kioskApi.get<ShippingDespacho>(`/shipping/despachos/${id}`).then((r) => r.data),

  crear: (proyectoId: number) =>
    kioskApi.post<{ id: number }>('/shipping/despachos', { proyecto_id: proyectoId }).then((r) => r.data),

  actualizarDatos: (id: number, datos: ShippingDatosEnvio) =>
    kioskApi.patch(`/shipping/despachos/${id}`, datos).then((r) => r.data),

  agregarItem: (id: number, body: { numero_item: string; nombre_item?: string | null; op_id?: number | null }) =>
    kioskApi.post<{ item_id: number }>(`/shipping/despachos/${id}/items`, body).then((r) => r.data),

  eliminarItem: (itemId: number) => kioskApi.delete(`/shipping/items/${itemId}`),

  completarItem: (itemId: number, completo = true) =>
    kioskApi.post(`/shipping/items/${itemId}/completar`, { completo }),

  agregarPaquete: (itemId: number, body: { descripcion: string; cantidad?: number; notas?: string }) =>
    kioskApi.post<{ paquete_id: number }>(`/shipping/items/${itemId}/paquetes`, body).then((r) => r.data),

  actualizarPaquete: (paqueteId: number, cambios: { qc?: boolean; descripcion?: string; cantidad?: number; notas?: string | null }) =>
    kioskApi.patch(`/shipping/paquetes/${paqueteId}`, cambios),

  editarItem: (itemId: number, cambios: { numero_item?: string; nombre_item?: string | null }) =>
    kioskApi.patch(`/shipping/items/${itemId}`, cambios),

  moverPaquete: (paqueteId: number, itemId: number) =>
    kioskApi.post(`/shipping/paquetes/${paqueteId}/mover`, { item_id: itemId }),

  ordenPaquete: (paqueteId: number, direccion: 'arriba' | 'abajo') =>
    kioskApi.post(`/shipping/paquetes/${paqueteId}/orden`, { direccion }),

  marcarCargado: (paqueteId: number, cargado: boolean) =>
    kioskApi.post(`/shipping/paquetes/${paqueteId}/cargado`, { cargado }),

  eliminarPaquete: (paqueteId: number) => kioskApi.delete(`/shipping/paquetes/${paqueteId}`),

  fotoPaquete: (paqueteId: number, file: File) => subir(`/shipping/paquetes/${paqueteId}/fotos`, file),

  marcarCheck: (id: number, clave: string, valor: boolean) =>
    kioskApi.post(`/shipping/despachos/${id}/checklist`, { clave, valor }),

  /** Firma de quien despacha: PNG del lienzo + nombre en imprenta. */
  firmar: (id: number, firma: Blob, nombre: string) => {
    const form = new FormData()
    form.append('foto', new File([firma], 'firma.png', { type: 'image/png' }))
    form.append('nombre', nombre)
    return kioskApi.post(`/shipping/despachos/${id}/firma`, form, { headers: { 'Content-Type': 'multipart/form-data' } })
  },

  fotoGeneral: (id: number, tipo: 'camion' | 'carga', file: File) =>
    subir(`/shipping/despachos/${id}/fotos`, file, { tipo }),

  eliminarFoto: (fotoId: number) => kioskApi.delete(`/shipping/fotos/${fotoId}`),

  cerrar: (id: number) =>
    kioskApi.post(`/shipping/despachos/${id}/cerrar`).then((r) => r.data),

  reportePdf: (id: number) =>
    kioskApi.get<Blob>(`/shipping/despachos/${id}/pdf`, { responseType: 'blob' })
      .then((r) => ({ blob: r.data, filename: nombrePdf(r.headers['content-disposition'], id) })),
  reporteHtml: (id: number) =>
    kioskApi.get<string>(`/shipping/despachos/${id}/reporte`, {
      responseType: 'text', transformResponse: [(d) => d],
    }).then((r) => r.data),
}
