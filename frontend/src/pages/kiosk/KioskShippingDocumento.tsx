import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, FileText } from 'lucide-react'
import { kioskShipping } from '@/services/kioskShipping'
import DocumentoDespacho from '@/components/shipping/DocumentoDespacho'

// /kiosk/shipping/:id/documento — el documento del despacho (vista previa o final).
export default function KioskShippingDocumento() {
  const { id } = useParams()
  const nav = useNavigate()
  const n = Number(id)
  return (
    <div className="apple-ui min-h-[100dvh] bg-[#f2f2f7] flex flex-col">
      <header className="bg-white/80 backdrop-blur-xl backdrop-saturate-150 text-[#1d1d1f] border-b border-black/[0.08] px-3 sm:px-5 py-3 flex items-center gap-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button onClick={() => nav(-1)} className="p-2.5 rounded-full text-[#0a6cdf] hover:bg-black/5" aria-label="Volver"><ArrowLeft size={22} /></button>
        <FileText className="text-[#0a6cdf] hidden sm:block shrink-0" size={20} />
        <div className="font-semibold text-lg truncate min-w-0">Documento<span className="hidden sm:inline"> del despacho</span></div>
        <button onClick={() => nav('/kiosk/shipping')} className="ml-auto shrink-0 text-sm text-[#6e6e73] px-3 py-2 rounded-lg text-[#0a6cdf] hover:bg-black/5">Despachos</button>
      </header>
      <main className="flex-1 p-3 sm:p-5 flex flex-col pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <DocumentoDespacho nombre={`despacho-${n}`} cargar={() => kioskShipping.reporteHtml(n)} cargarPdf={() => kioskShipping.reportePdf(n)} />
      </main>
    </div>
  )
}
