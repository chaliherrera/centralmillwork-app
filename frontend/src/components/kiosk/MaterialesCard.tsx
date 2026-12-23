import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Package, ChevronRight } from 'lucide-react'
import { kioskMateriales } from '@/services/kioskMateriales'

// Tarjeta "Materiales recibidos" del inicio del kiosko. Solo la ve la estación final.
export default function MaterialesCard() {
  const nav = useNavigate()
  const { data: habilitado } = useQuery({
    queryKey: ['kiosk', 'materiales', 'habilitado'],
    queryFn: kioskMateriales.habilitado,
    staleTime: 5 * 60_000,
    retry: false,
  })
  if (!habilitado) return null

  return (
    <button
      onClick={() => nav('/kiosk/materiales')}
      className="w-full text-left bg-white rounded-2xl border-2 border-gold-300 p-5 flex items-center gap-4 active:scale-[0.99] transition shadow-sm"
    >
      <div className="w-14 h-14 rounded-2xl bg-gold-50 flex items-center justify-center shrink-0">
        <Package size={28} className="text-gold-600" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="font-bold text-lg text-gray-900">Materiales recibidos</div>
        <div className="text-sm text-gray-500">Buscar por proyecto y CM code, con la foto de la caja</div>
      </div>
      <ChevronRight size={24} className="text-gold-600" />
    </button>
  )
}
