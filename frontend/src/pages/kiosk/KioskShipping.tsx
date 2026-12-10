import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Truck, Search, Loader2, ChevronRight, FileText, Plus } from 'lucide-react'
import clsx from 'clsx'
import { kioskShipping } from '@/services/kioskShipping'
import type { ShippingDespachoResumen } from '@/types/shipping'

// /kiosk/shipping — inicio del control de carga: retomar un despacho abierto o
// empezar uno nuevo escribiendo el número de proyecto.

export default function KioskShipping() {
  const nav = useNavigate()
  const qc = useQueryClient()
  const [q, setQ] = useState('')
  const [qDeb, setQDeb] = useState('')
  const [verCerrados, setVerCerrados] = useState(false)

  useEffect(() => { const t = setTimeout(() => setQDeb(q.trim()), 250); return () => clearTimeout(t) }, [q])

  const abiertos = useQuery({ queryKey: ['kiosk', 'shipping', 'despachos', 'en_carga'], queryFn: () => kioskShipping.despachos('en_carga'), staleTime: 0 })
  const cerrados = useQuery({ queryKey: ['kiosk', 'shipping', 'despachos', 'cerrado'], queryFn: () => kioskShipping.despachos('cerrado'), enabled: verCerrados, staleTime: 0 })
  const proyectos = useQuery({
    queryKey: ['kiosk', 'shipping', 'proyectos', qDeb],
    queryFn: () => kioskShipping.buscarProyectos(qDeb),
    enabled: qDeb.length >= 2,
  })

  const crear = useMutation({
    mutationFn: (proyectoId: number) => kioskShipping.crear(proyectoId),
    onSuccess: (d) => {
      qc.invalidateQueries({ queryKey: ['kiosk', 'shipping', 'despachos'] })
      nav(`/kiosk/shipping/${d.id}`)
    },
  })

  return (
    <div className="min-h-[100dvh] bg-gray-100">
      <header className="bg-forest-700 text-white px-4 sm:px-6 py-3 flex items-center gap-3 shadow-md sticky top-0 z-30 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button onClick={() => nav('/kiosk/home')} className="p-2.5 -ml-1 rounded-xl hover:bg-forest-600" aria-label="Volver">
          <ArrowLeft size={22} />
        </button>
        <Truck className="text-gold-400 shrink-0" size={22} />
        <div className="min-w-0">
          <div className="font-semibold text-lg leading-tight">Control de carga</div>
          <div className="text-forest-300 text-xs">Lo que sube al camión, ítem por ítem, con fotos</div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-5 space-y-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        {/* Nuevo despacho */}
        <section className="bg-white rounded-2xl border-2 border-gray-200 p-4 sm:p-5">
          <div className="flex items-center gap-2 mb-3">
            <Plus size={18} className="text-forest-600" />
            <h2 className="font-semibold text-gray-900">Nuevo despacho</h2>
          </div>
          <label className="block text-sm font-medium text-gray-600 mb-1.5">Número de proyecto</label>
          <div className="relative">
            <Search size={20} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              inputMode="search"
              autoCapitalize="characters"
              autoCorrect="off"
              placeholder="Ej: 562 o 26-562"
              className="w-full pl-12 pr-4 py-4 rounded-2xl border-2 border-gray-200 text-xl font-semibold tracking-wide focus:border-forest-500 focus:outline-none"
            />
          </div>
          {qDeb.length >= 2 && (
            <div className="mt-3 space-y-2">
              {proyectos.isLoading && <div className="flex items-center gap-2 text-gray-500 text-sm py-2"><Loader2 size={16} className="animate-spin" /> Buscando…</div>}
              {proyectos.data?.length === 0 && <div className="text-sm text-gray-500 py-2">No hay proyectos con “{qDeb}”.</div>}
              {proyectos.data?.map((p) => (
                <button
                  key={p.id}
                  disabled={crear.isPending}
                  onClick={() => {
                    const abierto = abiertos.data?.find((d) => d.proyecto_id === p.id)
                    if (abierto && confirm(`El ${p.codigo_corto} ya tiene un despacho en carga (${abierto.numero}). ¿Seguir con ese?\n\nAceptar = seguir con ese · Cancelar = empezar uno nuevo`)) {
                      nav(`/kiosk/shipping/${abierto.id}`)
                      return
                    }
                    crear.mutate(p.id)
                  }}
                  className="w-full text-left flex items-center gap-3 p-4 rounded-2xl border-2 border-gray-200 hover:border-forest-400 active:scale-[0.99] transition disabled:opacity-50"
                >
                  <div className="font-mono font-bold text-lg text-forest-700 shrink-0">{p.codigo_corto}</div>
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-gray-900 truncate">{p.nombre}</div>
                    <div className="text-xs text-gray-500 truncate">{p.cliente}</div>
                  </div>
                  {crear.isPending && crear.variables === p.id
                    ? <Loader2 size={20} className="animate-spin text-forest-600" />
                    : <span className="text-sm font-semibold text-gold-600 shrink-0">Empezar</span>}
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Abiertos */}
        <section>
          <h2 className="text-sm font-semibold text-gray-500 uppercase tracking-wide mb-2 px-1">En carga</h2>
          {abiertos.isLoading && <Loader2 className="animate-spin text-gray-400 mx-auto" />}
          {abiertos.data?.length === 0 && (
            <div className="text-sm text-gray-500 bg-white rounded-2xl border border-dashed border-gray-300 p-4 text-center">
              No hay despachos abiertos.
            </div>
          )}
          <div className="space-y-2">
            {abiertos.data?.map((d) => <FilaDespacho key={d.id} d={d} onClick={() => nav(`/kiosk/shipping/${d.id}`)} />)}
          </div>
        </section>

        {/* Cerrados */}
        <section>
          <button onClick={() => setVerCerrados((v) => !v)} className="text-sm font-semibold text-forest-600 px-1 py-2">
            {verCerrados ? 'Ocultar despachos cerrados' : 'Ver despachos cerrados'}
          </button>
          {verCerrados && (
            <div className="space-y-2 mt-1">
              {cerrados.isLoading && <Loader2 className="animate-spin text-gray-400 mx-auto" />}
              {cerrados.data?.length === 0 && <div className="text-sm text-gray-500 px-1">Todavía no hay despachos cerrados.</div>}
              {cerrados.data?.map((d) => <FilaDespacho key={d.id} d={d} onClick={() => nav(`/kiosk/shipping/${d.id}/documento`)} />)}
            </div>
          )}
        </section>
      </main>
    </div>
  )
}

function FilaDespacho({ d, onClick }: { d: ShippingDespachoResumen; onClick: () => void }) {
  const cerrado = d.estado === 'cerrado'
  return (
    <button
      onClick={onClick}
      className={clsx(
        'w-full text-left flex items-center gap-3 p-4 rounded-2xl bg-white border-2 active:scale-[0.99] transition',
        cerrado ? 'border-gray-200' : 'border-gold-300 bg-gold-50/40',
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2 flex-wrap">
          <span className="font-mono font-bold text-forest-700">{d.proyecto_codigo_corto}</span>
          <span className="text-xs font-mono text-gray-400">{d.numero}</span>
        </div>
        <div className="text-sm text-gray-800 truncate">{d.proyecto_nombre}</div>
        <div className="text-xs text-gray-500 mt-0.5">
          {d.items_completos}/{d.items} ítems · {d.paquetes} paquetes · {d.paquetes_cargados}/{d.paquetes} cargados · {d.fotos} fotos
          {' · '}{new Date(cerrado && d.cerrado_at ? d.cerrado_at : d.created_at).toLocaleDateString('es-MX', { day: '2-digit', month: 'short' })}
        </div>
      </div>
      {cerrado ? <FileText size={20} className="text-gray-400" /> : <ChevronRight size={22} className="text-gold-600" />}
    </button>
  )
}
