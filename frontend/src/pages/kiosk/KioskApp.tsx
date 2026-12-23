import { Routes, Route, Navigate } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { KioskAuthProvider, useKioskAuth } from '@/context/KioskAuthContext'
import KioskLogin from './KioskLogin'
import KioskHome  from './KioskHome'
import KioskShipping from './KioskShipping'
import KioskDespacho from './KioskDespacho'
import KioskShippingDocumento from './KioskShippingDocumento'
import KioskMateriales from './KioskMateriales'

function KioskRoutes() {
  const { personal, isLoading } = useKioskAuth()

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-forest-700">
        <Loader2 size={32} className="animate-spin text-gold-400" />
      </div>
    )
  }

  return (
    <Routes>
      <Route index element={personal ? <Navigate to="home" replace /> : <KioskLogin />} />
      <Route path="home" element={personal ? <KioskHome /> : <Navigate to="/kiosk" replace />} />
      {/* Control de carga (shipping) — el backend decide si está habilitado */}
      <Route path="shipping" element={personal ? <KioskShipping /> : <Navigate to="/kiosk" replace />} />
      <Route path="shipping/:id" element={personal ? <KioskDespacho /> : <Navigate to="/kiosk" replace />} />
      <Route path="shipping/:id/documento" element={personal ? <KioskShippingDocumento /> : <Navigate to="/kiosk" replace />} />
      {/* Materiales recibidos (estación final) — solo consulta; el backend valida el acceso */}
      <Route path="materiales" element={personal ? <KioskMateriales /> : <Navigate to="/kiosk" replace />} />
      <Route path="*"    element={<Navigate to="/kiosk" replace />} />
    </Routes>
  )
}

export default function KioskApp() {
  return (
    <KioskAuthProvider>
      <KioskRoutes />
    </KioskAuthProvider>
  )
}
