// Etiquetas de los paquetes de shipping (ver components/shipping/EtiquetaPaquete.ts).
import { kioskApi } from './kioskApi'
import api from './api'
import type { HuellaEtiqueta } from '@/components/shipping/EtiquetaPaquete'
import type { FichaPaquete } from '@/types/shipping'

export const shippingEtiquetas = {
  /** Kiosko: guarda qué etiquetas se imprimieron y qué decían. */
  registrar: (etiquetas: { paquete_id: number; datos: HuellaEtiqueta }[]) =>
    kioskApi.post('/shipping/etiquetas', { etiquetas }),

  /** Web: ficha del paquete (lo que abre el QR). */
  ficha: (codigo: string) => api.get<FichaPaquete>(`/shipping/paquetes/${encodeURIComponent(codigo)}`).then((r) => r.data),
}
