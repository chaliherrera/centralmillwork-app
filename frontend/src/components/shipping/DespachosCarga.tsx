import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Package, Loader2, ChevronRight } from 'lucide-react'
import clsx from 'clsx'
import api from '@/services/api'
import type { ShippingDespachoResumen } from '@/types/shipping'

// Web → Logística: despachos cargados desde el kiosko (control de carga).
// Solo aparece si la llave SHIPPING_CONTROL está encendida en el backend.
export default function DespachosCarga() {
  const config = useQuery({
    queryKey: ['shipping', 'config'],
    queryFn: () => api.get<{ habilitado: boolean }>('/shipping/config').then((r) => r.data.habilitado),
    staleTime: 10 * 60_000,
    retry: false,
  })
  const lista = useQuery({
    queryKey: ['shipping', 'despachos'],
    queryFn: () => api.get<ShippingDespachoResumen[]>('/shipping/despachos').then((r) => r.data),
    enabled: config.data === true,
    refetchInterval: 60_000,
  })
  if (!config.data) return null

  return (
    <section className="space-y-2">
      <div className="flex items-center gap-2">
        <Package size={18} className="text-forest-600" />
        <h2 className="text-base font-semibold text-stone-900">Control de carga</h2>
        <span className="text-xs text-stone-500">— lo registrado en el kiosko, con fotos</span>
      </div>
      {lista.isLoading && <Loader2 className="animate-spin text-stone-400" />}
      {lista.data?.length === 0 && (
        <div className="text-sm text-stone-500 bg-white rounded-xl border border-dashed border-stone-300 p-4">
          Todavía no se registró ningún despacho desde el kiosko.
        </div>
      )}
      <div className="bg-white rounded-2xl border border-stone-200 divide-y divide-stone-100 overflow-hidden">
        {lista.data?.map((d) => (
          <Link key={d.id} to={`/logistica/despachos/${d.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-stone-50">
            <span className={clsx('text-[11px] font-bold uppercase tracking-wide px-2 py-1 rounded-full shrink-0',
              d.estado === 'cerrado' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700')}>
              {d.estado === 'cerrado' ? 'Cerrado' : 'En carga'}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-sm">
                <span className="font-mono font-semibold text-forest-700">{d.proyecto_codigo_corto}</span>
                <span className="text-stone-400 font-mono text-xs ml-2">{d.numero}</span>
              </div>
              <div className="text-xs text-stone-500 truncate">
                {d.proyecto_nombre} · {d.items_completos}/{d.items} ítems · {d.paquetes} paquetes · {d.paquetes_cargados}/{d.paquetes} cargados · {d.fotos} fotos
                {d.creado_por && <> · {d.creado_por}</>}
              </div>
            </div>
            <span className="text-xs text-stone-400 shrink-0">
              {new Date(d.cerrado_at ?? d.created_at).toLocaleDateString('es-MX', { day: '2-digit', month: 'short' })}
            </span>
            <ChevronRight size={16} className="text-stone-300" />
          </Link>
        ))}
      </div>
    </section>
  )
}
