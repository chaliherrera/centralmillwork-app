import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { HardHat, Check, Loader2, PenLine, Eye } from 'lucide-react'
import toast from 'react-hot-toast'
import api from '@/services/api'
import { ingenieriaService, type InstalacionDetalle } from '@/services/ingenieria'
import InstalacionPanel from './InstalacionPanel'

// Escritorio del PM — Novedades de obra (Chali 2026-12-07). Lo que Campo registra en la
// obra llega acá, NO al menú Tareas (se va a quitar):
//  · 'item'    → resumen del ítem inspeccionado/actualizado: fotos + observaciones
//                (nuevas y arregladas marcadas). Un resumen nuevo reemplaza al anterior.
//  · 'visita'  → el cliente firmó la visita.
//  · 'general' → observación que no es de un ítem.
// Se oculta si no hay nada.

interface FotoAviso { path: string; url: string | null; nueva?: boolean }
interface ObsAviso {
  id: number; tipo: string | null; descripcion: string; estado: string
  foto_problema_url: string | null; foto_resuelto_url: string | null; nota_resuelto: string | null
  nueva?: boolean; arreglada_ahora?: boolean
}
interface AvisoObra {
  id: number; proyecto_id: number; proyecto_codigo: string; proyecto_nombre: string
  op_id: number | null; tipo: 'item' | 'visita' | 'general'; titulo: string
  contenido: Record<string, any>; created_at: string
}

const TIPO: Record<string, string> = { dano: 'Daño', imperfeccion: 'Imperfección', error_instalacion: 'Error de instalación' }
const tipoLabel = (t: string | null) => (t && TIPO[t]) || 'Observación'

function Thumb({ url, badge }: { url: string | null; badge?: string }) {
  const [roto, setRoto] = useState(false)
  if (!url) return null
  // Si el navegador no puede mostrarla (ej. HEIC de iPhone), link en vez de un cuadro vacío.
  if (roto) return (
    <a href={url} target="_blank" rel="noreferrer"
      className="relative w-20 h-20 rounded-lg border border-stone-200 bg-stone-50 flex items-center justify-center text-[11px] font-semibold text-stone-500 hover:bg-stone-100 shrink-0">
      Abrir foto
      {badge && <span className="absolute top-1 left-1 rounded bg-amber-500 text-white text-[9px] font-bold px-1">{badge}</span>}
    </a>
  )
  return (
    <a href={url} target="_blank" rel="noreferrer" className="relative block shrink-0">
      <img src={url} alt="" onError={() => setRoto(true)} className="w-20 h-20 rounded-lg object-cover border border-stone-200 hover:opacity-90" />
      {badge && <span className="absolute top-1 left-1 rounded bg-amber-500 text-white text-[9px] font-bold px-1">{badge}</span>}
    </a>
  )
}

export default function NovedadesObraPM() {
  const qc = useQueryClient()
  const { data } = useQuery({
    queryKey: ['obra-avisos'],
    queryFn: () => api.get<{ data: AvisoObra[] }>('/schedule/obra-avisos').then((r) => r.data),
    refetchInterval: 20_000,
    refetchOnMount: 'always',
    staleTime: 0,
  })
  const avisos = data?.data ?? []
  // "Ver todo": abre el detalle completo de la inspección del proyecto (lo que queda
  // después de marcar Visto).
  const [panel, setPanel] = useState<{ codigo: string; det: InstalacionDetalle | null } | null>(null)
  async function verTodo(codigo: string) {
    setPanel({ codigo, det: null })
    try { setPanel({ codigo, det: (await ingenieriaService.instalacionDetalle(codigo)).data }) }
    catch { toast.error('No se pudo cargar el detalle'); setPanel(null) }
  }

  const visto = useMutation({
    mutationFn: (id: number) => api.post(`/schedule/obra-avisos/${id}/visto`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['obra-avisos'] }),
    onError: (e: any) => toast.error(e?.response?.data?.message ?? 'No se pudo marcar como visto'),
  })

  if (!avisos.length) return null
  return (
    <div className="rounded-2xl border border-amber-200 bg-white overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-3 border-b border-stone-100 bg-amber-50/60">
        <HardHat size={16} className="text-amber-700" />
        <h2 className="font-bold text-stone-800">Novedades de obra</h2>
        <span className="text-xs text-stone-400 hidden sm:inline">lo que registró Campo, por ítem</span>
        <span className="ml-auto text-[11px] font-bold rounded-full bg-amber-100 text-amber-700 px-2 py-0.5">{avisos.length}</span>
      </div>
      <div className="divide-y divide-stone-100">
        {avisos.map((a) => {
          const c = a.contenido ?? {}
          return (
            <div key={a.id} className="px-4 py-3">
              <div className="flex items-start gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-[12px] font-bold text-amber-700">{a.proyecto_codigo}</span>
                    <span className="text-sm font-semibold text-stone-800">{a.titulo}</span>
                  </div>
                  <div className="text-[11px] text-stone-400 mt-0.5">{a.created_at}{c.usuario ? ` · ${c.usuario}` : ''}</div>
                </div>
                <button onClick={() => verTodo(a.proyecto_codigo)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 hover:bg-stone-50 text-stone-600 text-xs font-semibold px-3 py-1.5 shrink-0">
                  <Eye size={14} /> Ver todo
                </button>
                <button onClick={() => visto.mutate(a.id)} disabled={visto.isPending}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 hover:bg-stone-50 disabled:opacity-50 text-stone-600 text-xs font-semibold px-3 py-1.5 shrink-0">
                  {visto.isPending ? <Loader2 className="animate-spin" size={14} /> : <Check size={14} />} Visto
                </button>
              </div>

              {a.tipo === 'item' && (
                <div className="mt-3 space-y-3">
                  {Array.isArray(c.observaciones) && c.observaciones.length > 0 && (
                    <div className="space-y-2">
                      {(c.observaciones as ObsAviso[]).map((o) => (
                        <div key={o.id} className="flex gap-3 rounded-lg bg-stone-50 p-2">
                          <Thumb url={o.foto_problema_url} />
                          {o.estado === 'resuelto' && <Thumb url={o.foto_resuelto_url} badge="ARREGLO" />}
                          <div className="min-w-0 text-sm">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-[11px] font-bold text-amber-700">{tipoLabel(o.tipo)}</span>
                              {o.estado === 'resuelto'
                                ? <span className="text-[10px] font-bold rounded-full bg-emerald-100 text-emerald-700 px-1.5">ARREGLADA{o.arreglada_ahora ? ' · nuevo' : ''}</span>
                                : <span className="text-[10px] font-bold rounded-full bg-rose-100 text-rose-700 px-1.5">ABIERTA{o.nueva ? ' · nueva' : ''}</span>}
                            </div>
                            <div className="text-stone-700 mt-0.5">{o.descripcion}</div>
                            {o.nota_resuelto && <div className="text-[12px] text-stone-500 mt-0.5">Arreglo: {o.nota_resuelto}</div>}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  {Array.isArray(c.fotos) && c.fotos.length > 0 && (
                    <div>
                      <div className="text-[11px] font-semibold text-stone-500 mb-1">Fotos de inspección ({c.fotos.length})</div>
                      <div className="flex flex-wrap gap-2">
                        {(c.fotos as FotoAviso[]).map((f, i) => <Thumb key={i} url={f.url} badge={f.nueva && !c.primera ? 'NUEVA' : undefined} />)}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {a.tipo === 'visita' && (
                <div className="mt-3 flex items-center gap-3">
                  {c.firma_url
                    ? <a href={c.firma_url} target="_blank" rel="noreferrer"><img src={c.firma_url} alt="Firma" className="h-16 rounded-lg border border-stone-200 bg-white" /></a>
                    : <PenLine size={18} className="text-stone-400" />}
                  <div className="text-sm text-stone-600">
                    Firmó <b>{c.nombre_cliente || 'el cliente'}</b> · {c.abiertas ? `${c.abiertas} pendiente(s) abiertos en el punch list` : 'sin pendientes abiertos'}
                    {c.nota && <div className="text-[12px] text-stone-500">{c.nota}</div>}
                  </div>
                </div>
              )}

              {a.tipo === 'general' && (
                <div className="mt-3 flex gap-3">
                  <Thumb url={c.foto_url ?? null} />
                  <div className="text-sm">
                    <span className="text-[11px] font-bold text-amber-700">{tipoLabel(c.tipo ?? null)}</span>
                    <div className="text-stone-700 mt-0.5">{c.descripcion}</div>
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>
      {panel && <InstalacionPanel det={panel.det} busy={!panel.det} proyecto={panel.codigo} onClose={() => setPanel(null)} />}
    </div>
  )
}
