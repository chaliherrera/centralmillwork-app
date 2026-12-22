import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Truck, Search, Loader2, ChevronRight, FileText, Plus, X } from 'lucide-react'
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
  // Buscador de envíos (abiertos y cerrados): proyecto, SHP-…, cliente, chofer, dirección o fecha.
  const [buscando, setBuscando] = useState(false)
  const [b, setB] = useState('')
  const [bDeb, setBDeb] = useState('')

  useEffect(() => { const t = setTimeout(() => setQDeb(q.trim()), 250); return () => clearTimeout(t) }, [q])
  useEffect(() => { const t = setTimeout(() => setBDeb(b.trim()), 250); return () => clearTimeout(t) }, [b])

  const abiertos = useQuery({ queryKey: ['kiosk', 'shipping', 'despachos', 'en_carga'], queryFn: () => kioskShipping.despachos('en_carga'), staleTime: 0 })
  const cerrados = useQuery({ queryKey: ['kiosk', 'shipping', 'despachos', 'cerrado'], queryFn: () => kioskShipping.despachos('cerrado'), enabled: verCerrados, staleTime: 0 })
  const encontrados = useQuery({
    queryKey: ['kiosk', 'shipping', 'despachos', 'buscar', bDeb],
    queryFn: () => kioskShipping.despachos('todos', bDeb),
    enabled: buscando && bDeb.length >= 2,
    staleTime: 0,
  })
  const abrir = (d: ShippingDespachoResumen) => nav(d.estado === 'cerrado' ? `/kiosk/shipping/${d.id}/documento` : `/kiosk/shipping/${d.id}`)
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
    <div className="apple-ui min-h-[100dvh] bg-[#f2f2f7]">
      <header className="bg-white/80 backdrop-blur-xl backdrop-saturate-150 text-[#1d1d1f] border-b border-black/[0.08] px-4 sm:px-6 py-3 flex items-center gap-3 sticky top-0 z-30 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button onClick={() => nav('/kiosk/home')} className="p-2.5 -ml-1 rounded-full text-[#0a6cdf] hover:bg-black/5" aria-label="Volver">
          <ArrowLeft size={22} />
        </button>
        <Truck className="text-[#0a6cdf] shrink-0" size={22} />
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-lg leading-tight">Control de carga</div>
          <div className="text-[#8e8e93] text-xs truncate">Lo que sube al camión, ítem por ítem, con fotos</div>
        </div>
        <button
          onClick={() => { setBuscando((v) => !v); setB('') }}
          className={clsx('shrink-0 inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl font-semibold text-sm',
            buscando ? 'bg-white text-[#0a6cdf]' : 'bg-[#0a6cdf] hover:bg-[#0a6cdf]')}
        >
          {buscando ? <X size={18} /> : <Search size={18} />}
          <span className="hidden sm:inline">{buscando ? 'Cerrar búsqueda' : 'Buscar envíos'}</span>
        </button>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-5 space-y-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        {buscando && (
          <section className="bg-white rounded-2xl border border-[#b9d3f5] p-4 sm:p-5">
            <div className="flex items-center gap-2 mb-3">
              <Search size={18} className="text-[#0a6cdf]" />
              <h2 className="font-semibold text-[#1d1d1f]">Buscar envíos</h2>
            </div>
            <input
              value={b}
              onChange={(e) => setB(e.target.value)}
              autoFocus
              inputMode="search"
              autoCorrect="off"
              placeholder="Proyecto, SHP-…, cliente, chofer o fecha (12/17/2026)"
              className="w-full px-4 py-4 rounded-2xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] text-lg focus:border-[#0a6cdf] focus:outline-none"
            />
            {bDeb.length >= 2 && (
              <div className="mt-3 space-y-2">
                {encontrados.isLoading && <div className="flex items-center gap-2 text-[#6e6e73] text-sm py-2"><Loader2 size={16} className="animate-spin" /> Buscando…</div>}
                {encontrados.data?.length === 0 && <div className="text-sm text-[#6e6e73] py-2">No hay envíos con “{bDeb}”.</div>}
                {encontrados.data?.map((d) => <FilaDespacho key={d.id} d={d} onClick={() => abrir(d)} />)}
              </div>
            )}
          </section>
        )}

        {/* Nuevo despacho */}
        <section className="bg-white rounded-2xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] p-4 sm:p-5">
          <div className="flex items-center gap-2 mb-3">
            <Plus size={18} className="text-[#0a6cdf]" />
            <h2 className="font-semibold text-[#1d1d1f]">Nuevo despacho</h2>
          </div>
          <label className="block text-sm font-medium text-[#6e6e73] mb-1.5">Número de proyecto</label>
          <div className="relative">
            <Search size={20} className="absolute left-4 top-1/2 -translate-y-1/2 text-[#8e8e93]" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              inputMode="search"
              autoCapitalize="characters"
              autoCorrect="off"
              placeholder="Ej: 562 o 26-562"
              className="w-full pl-12 pr-4 py-4 rounded-2xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] text-xl font-semibold tracking-wide focus:border-[#0a6cdf] focus:outline-none"
            />
          </div>
          {qDeb.length >= 2 && (
            <div className="mt-3 space-y-2">
              {proyectos.isLoading && <div className="flex items-center gap-2 text-[#6e6e73] text-sm py-2"><Loader2 size={16} className="animate-spin" /> Buscando…</div>}
              {proyectos.data?.length === 0 && <div className="text-sm text-[#6e6e73] py-2">No hay proyectos con “{qDeb}”.</div>}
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
                  className="w-full text-left flex items-center gap-3 p-4 rounded-2xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] hover:border-[#b9d3f5] active:scale-[0.99] transition disabled:opacity-50"
                >
                  <div className="font-mono font-bold text-lg text-[#0a6cdf] shrink-0">{p.codigo_corto}</div>
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-[#1d1d1f] truncate">{p.nombre}</div>
                    <div className="text-xs text-[#6e6e73] truncate">{p.cliente}</div>
                  </div>
                  {crear.isPending && crear.variables === p.id
                    ? <Loader2 size={20} className="animate-spin text-[#0a6cdf]" />
                    : <span className="text-sm font-semibold text-[#0a6cdf] shrink-0">Empezar</span>}
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Abiertos */}
        <section>
          <h2 className="text-sm font-semibold text-[#6e6e73] uppercase tracking-wide mb-2 px-1">En carga</h2>
          {abiertos.isLoading && <Loader2 className="animate-spin text-[#8e8e93] mx-auto" />}
          {abiertos.data?.length === 0 && (
            <div className="text-sm text-[#6e6e73] bg-white rounded-2xl border-2 border-dashed border-[#d1d1d6] p-4 text-center">
              No hay despachos abiertos.
            </div>
          )}
          <div className="space-y-2">
            {abiertos.data?.map((d) => <FilaDespacho key={d.id} d={d} onClick={() => nav(`/kiosk/shipping/${d.id}`)} />)}
          </div>
        </section>

        {/* Cerrados */}
        <section>
          <button onClick={() => setVerCerrados((v) => !v)} className="text-sm font-semibold text-[#0a6cdf] px-1 py-2">
            {verCerrados ? 'Ocultar despachos cerrados' : 'Ver despachos cerrados'}
          </button>
          {verCerrados && (
            <div className="space-y-2 mt-1">
              {cerrados.isLoading && <Loader2 className="animate-spin text-[#8e8e93] mx-auto" />}
              {cerrados.data?.length === 0 && <div className="text-sm text-[#6e6e73] px-1">Todavía no hay despachos cerrados.</div>}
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
        'w-full text-left flex items-center gap-3 p-4 rounded-2xl bg-white border active:scale-[0.99] transition',
        cerrado ? 'border-[#e5e5ea]' : 'border-[#b9d3f5] bg-[#f5f9ff]',
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2 flex-wrap">
          <span className="font-mono font-bold text-[#0a6cdf]">{d.proyecto_codigo_corto}</span>
          <span className="text-xs font-mono text-[#8e8e93]">{d.numero}</span>
        </div>
        <div className="text-sm text-[#1d1d1f] truncate">{d.proyecto_nombre}</div>
        <div className="text-xs text-[#6e6e73] mt-0.5">
          {d.items_completos}/{d.items} ítems · {d.paquetes} paquetes · {d.paquetes_cargados}/{d.paquetes} cargados · {d.fotos} fotos
          {' · '}{new Date(cerrado && d.cerrado_at ? d.cerrado_at : d.created_at).toLocaleDateString('es-MX', { day: '2-digit', month: 'short' })}
          {d.chofer ? ` · chofer ${d.chofer}` : ''}{cerrado ? ' · cerrado' : ''}
        </div>
      </div>
      {cerrado ? <FileText size={20} className="text-[#8e8e93]" /> : <ChevronRight size={22} className="text-[#0a6cdf]" />}
    </button>
  )
}
