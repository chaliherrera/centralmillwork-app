import { Link, useParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import api from '@/services/api'
import DocumentoDespacho from '@/components/shipping/DocumentoDespacho'
import { nombrePdf } from '@/services/kioskShipping'

// /logistica/despachos/:id — documento de un despacho cargado en el kiosko.
export default function LogisticaDespacho() {
  const { id } = useParams()
  const n = Number(id)
  return (
    <div className="max-w-5xl mx-auto py-6 px-1 space-y-4 flex flex-col min-h-[80vh]">
      <Link to="/logistica" className="inline-flex items-center gap-1.5 text-sm text-stone-500 hover:text-stone-800">
        <ArrowLeft size={16} /> Logística
      </Link>
      <DocumentoDespacho
        nombre={`despacho-${n}`}
        cargar={() => api.get<string>(`/shipping/despachos/${n}/reporte`, { responseType: 'text', transformResponse: [(d) => d] }).then((r) => r.data)}
        cargarPdf={() => api.get<Blob>(`/shipping/despachos/${n}/pdf`, { responseType: 'blob' })
          .then((r) => ({ blob: r.data, filename: nombrePdf(r.headers['content-disposition'], n) }))}
      />
    </div>
  )
}
