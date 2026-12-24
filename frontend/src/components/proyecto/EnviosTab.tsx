import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { Truck, FileText, Images, Loader2, Download } from 'lucide-react'
import api from '@/services/api'
import { nombrePdf } from '@/services/kioskShipping'
import DocumentoDespacho from '@/components/shipping/DocumentoDespacho'
import type { ShippingDespacho, ShippingDespachoResumen, ShippingFoto } from '@/types/shipping'

// ─────────────────────────────────────────────────────────────────────────────
// "Envíos" — dentro del proyecto (pedido de Chali 2026-12-17): todos los que ven
// Proyectos acceden a los despachos cargados en el kiosko de shipping: el
// documento (con Compartir / Descargar PDF) y las fotos en grande.
// ─────────────────────────────────────────────────────────────────────────────

const fmtDia = (s: string | null) =>
  s ? new Date(s).toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' }) : '—'
const fmtDT = (s: string) =>
  new Date(s).toLocaleString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })

export default function EnviosTab({ proyectoId }: { proyectoId: number }) {
  const [sel, setSel] = useState<number | null>(null)
  const [vista, setVista] = useState<'documento' | 'fotos'>('documento')

  const lista = useQuery({
    queryKey: ['shipping', 'despachos', 'proyecto', proyectoId],
    queryFn: () => api.get<ShippingDespachoResumen[]>('/shipping/despachos', { params: { proyecto_id: proyectoId } }).then((r) => r.data),
    staleTime: 15_000,
  })

  if (lista.isLoading) return <div className="flex justify-center py-16"><Loader2 className="animate-spin text-[#0a6cdf]" /></div>
  if (lista.isError) return <div className="text-sm text-red-700 bg-red-50 rounded-xl p-4">No se pudieron cargar los envíos.</div>
  const despachos = lista.data ?? []
  if (!despachos.length) {
    return (
      <div className="text-center py-16 text-[#6e6e73]">
        <Truck className="mx-auto mb-3 text-[#c7c7cc]" size={36} />
        Este proyecto todavía no tiene envíos cargados en el kiosko de shipping.
      </div>
    )
  }
  const actual = despachos.find((d) => d.id === sel) ?? despachos[0]

  return (
    <div className="apple-ui grid gap-4 lg:grid-cols-[280px_1fr]">
      {/* Lista de envíos del proyecto */}
      <div className="space-y-2">
        {despachos.map((d) => {
          const on = d.id === actual.id
          return (
            <button key={d.id} onClick={() => setSel(d.id)}
              className={clsx('w-full text-left rounded-xl border p-3 transition',
                on ? 'border-[#0a6cdf] bg-[#e8f0fc]' : 'border-[#e5e5ea] bg-white hover:border-[#d1d1d6]')}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono font-semibold text-sm text-[#0a6cdf]">{d.numero}</span>
                <span className={clsx('text-[11px] font-semibold px-2 py-0.5 rounded-full',
                  d.estado === 'cerrado' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700')}>
                  {d.estado === 'cerrado' ? 'Cerrado' : 'En carga'}
                </span>
              </div>
              <div className="text-xs text-[#6e6e73] mt-1">
                {fmtDia(d.cerrado_at ?? d.created_at)}{d.chofer ? ` · chofer ${d.chofer}` : ''}
              </div>
              <div className="text-xs text-[#6e6e73]">
                {d.items} ítems · {d.paquetes} paquetes · {d.fotos} fotos
              </div>
            </button>
          )
        })}
      </div>

      {/* Envío seleccionado */}
      <div className="min-w-0 flex flex-col gap-3">
        <div className="flex gap-1 bg-[#f2f2f7] rounded-xl p-1 self-start">
          {([['documento', 'Documento', FileText], ['fotos', 'Fotos', Images]] as const).map(([k, label, Icon]) => (
            <button key={k} onClick={() => setVista(k)}
              className={clsx('inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium',
                vista === k ? 'bg-white shadow text-[#0a6cdf]' : 'text-[#6e6e73] hover:text-[#3a3a3c]')}>
              <Icon size={15} /> {label}
            </button>
          ))}
        </div>
        {vista === 'documento'
          ? (
            <DocumentoDespacho
              nombre={`despacho-${actual.id}`}
              cargar={() => api.get<string>(`/shipping/despachos/${actual.id}/reporte`, { responseType: 'text', transformResponse: [(x) => x] }).then((r) => r.data)}
              cargarPdf={() => api.get<Blob>(`/shipping/despachos/${actual.id}/pdf`, { responseType: 'blob' })
                .then((r) => ({ blob: r.data, filename: nombrePdf(r.headers['content-disposition'], actual.id) }))}
            />
          )
          : <FotosEnvio id={actual.id} />}
      </div>
    </div>
  )
}

// ─── Galería: por ítem (cada foto dice de qué paquete es), camión y carga ────
function FotosEnvio({ id }: { id: number }) {
  const q = useQuery({
    queryKey: ['shipping', 'despacho', id],
    queryFn: () => api.get<ShippingDespacho>(`/shipping/despachos/${id}`).then((r) => r.data),
    staleTime: 5 * 60_000,   // las URLs firmadas duran 1 h
  })
  if (q.isLoading) return <div className="flex justify-center py-16"><Loader2 className="animate-spin text-[#0a6cdf]" /></div>
  if (!q.data) return <div className="text-sm text-red-700 bg-red-50 rounded-xl p-4">No se pudieron cargar las fotos.</div>
  const d = q.data
  const bloques: { titulo: string; fotos: (ShippingFoto & { rotulo?: string })[] }[] = [
    ...d.items.map((it) => ({
      titulo: `Ítem ${it.numero_item}${it.nombre_item ? ` · ${it.nombre_item}` : ''}`,
      fotos: it.paquetes.flatMap((p) => p.fotos.map((f) => ({ ...f, rotulo: `Paquete ${p.numero} de ${it.paquetes.length} · ${p.descripcion}` }))),
    })),
    { titulo: 'Camión', fotos: d.fotos_camion },
    { titulo: 'Carga dentro del camión', fotos: d.fotos_carga },
  ]
  return (
    <div className="space-y-6">
      {bloques.map((b) => (
        <section key={b.titulo}>
          <h3 className="text-sm font-semibold text-[#1d1d1f] mb-2">{b.titulo} <span className="text-[#8e8e93] font-normal">({b.fotos.length})</span></h3>
          {!b.fotos.length
            ? <div className="text-sm text-[#8e8e93]">Sin fotos</div>
            : (
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
                {b.fotos.map((f) => (
                  <figure key={f.id} className="rounded-xl overflow-hidden border border-[#e5e5ea] bg-white">
                    {f.url
                      ? (
                        <a href={f.url} target="_blank" rel="noreferrer" title="Abrir en grande">
                          <img src={f.url} alt={f.rotulo ?? b.titulo} loading="lazy" className="w-full aspect-[4/3] object-cover bg-[#f2f2f7]" />
                        </a>
                      )
                      : <div className="w-full aspect-[4/3] flex items-center justify-center text-xs text-[#8e8e93] bg-[#f7f7f9]">Foto no disponible</div>}
                    <figcaption className="px-2 py-1.5 text-[11px] leading-tight">
                      {f.rotulo && <div className="font-medium text-[#1d1d1f] truncate">{f.rotulo}</div>}
                      <div className="flex items-center justify-between gap-2 text-[#6e6e73]">
                        <span className="truncate">{fmtDT(f.created_at)}{f.tomada_por ? ` · ${f.tomada_por}` : ''}</span>
                        {f.url && <a href={f.url} download target="_blank" rel="noreferrer" className="shrink-0 text-[#0a6cdf]" title="Descargar"><Download size={13} /></a>}
                      </div>
                    </figcaption>
                  </figure>
                ))}
              </div>
            )}
        </section>
      ))}
    </div>
  )
}
