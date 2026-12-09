import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Truck, ChevronRight } from 'lucide-react'
import { kioskShipping } from '@/services/kioskShipping'

// Tarjeta "Control de carga" del inicio del kiosko. Solo aparece si la llave
// SHIPPING_CONTROL está encendida y el operario es de logística / estación shipping.
export default function ShippingCard() {
  const nav = useNavigate()
  const { data: habilitado } = useQuery({
    queryKey: ['kiosk', 'shipping', 'habilitado'],
    queryFn: kioskShipping.habilitado,
    staleTime: 5 * 60_000,
    retry: false,
  })
  const abiertos = useQuery({
    queryKey: ['kiosk', 'shipping', 'despachos', 'en_carga'],
    queryFn: () => kioskShipping.despachos('en_carga'),
    enabled: habilitado === true,
    staleTime: 0,
  })
  if (!habilitado) return null
  const n = abiertos.data?.length ?? 0

  return (
    <button
      onClick={() => nav('/kiosk/shipping')}
      className="w-full text-left bg-white rounded-2xl border-2 border-gold-300 p-5 flex items-center gap-4 active:scale-[0.99] transition shadow-sm"
    >
      <div className="w-14 h-14 rounded-2xl bg-gold-50 flex items-center justify-center shrink-0">
        <Truck size={28} className="text-gold-600" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="font-bold text-lg text-gray-900">Control de carga</div>
        <div className="text-sm text-gray-500">
          {n > 0 ? `${n} despacho${n === 1 ? '' : 's'} en carga — tocá para seguir` : 'Registrar lo que sube al camión, con fotos'}
        </div>
      </div>
      <ChevronRight size={24} className="text-gold-600" />
    </button>
  )
}
