import { useEffect, useRef, useState } from 'react'
import { Loader2, AlertCircle, Printer, ExternalLink, Share } from 'lucide-react'

// Muestra el documento del despacho (HTML del backend) en un iframe, con
// "Imprimir / Guardar PDF" y "Compartir" (el PDF por WhatsApp, Teams, Mail…).
// Lo usan el kiosko y la web: cada uno pasa su fetch (token de kiosko o de sistema).

export interface PdfDespacho { blob: Blob; filename: string }

export default function DocumentoDespacho({ cargar, cargarPdf, nombre }: {
  cargar: () => Promise<string>
  cargarPdf?: () => Promise<PdfDespacho>
  nombre: string
}) {
  const [html, setHtml] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pdf, setPdf] = useState<File | null>(null)
  const [pdfError, setPdfError] = useState<string | null>(null)
  const frame = useRef<HTMLIFrameElement>(null)

  // El PDF se prepara apenas se abre el documento: en iPad, el menú de compartir
  // solo se abre si se llama en el mismo toque, sin esperar una descarga.
  useEffect(() => {
    if (!cargarPdf) return
    let vivo = true
    setPdf(null); setPdfError(null)
    cargarPdf()
      .then(({ blob, filename }) => { if (vivo) setPdf(new File([blob], filename, { type: 'application/pdf' })) })
      .catch(() => { if (vivo) setPdfError('No se pudo preparar el PDF') })
    return () => { vivo = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nombre])

  useEffect(() => {
    let vivo = true
    setHtml(null); setError(null)
    cargar()
      .then((h) => { if (vivo) setHtml(h) })
      .catch((e) => { if (vivo) setError(e?.response?.data?.message || e?.message || 'No se pudo cargar el documento') })
    return () => { vivo = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nombre])

  // En iPad/iPhone imprimir un iframe suele sacar la página de afuera (o nada):
  // ahí se abre el documento solo en otra pestaña y se imprime desde ella.
  const esIOS = /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const imprimir = () => {
    if (esIOS && html) {
      const win = window.open('', '_blank')
      if (win) {
        win.document.write(html)
        win.document.close()
        let listo = false
        const go = () => { if (listo) return; listo = true; try { win.print() } catch { /* pestaña cerrada */ } }
        win.onload = go
        setTimeout(go, 1200)   // document.write no siempre dispara onload
        return
      }
    }
    const w = frame.current?.contentWindow
    if (w) { w.focus(); w.print() }
  }
  const puedeCompartir = !!pdf && typeof navigator.canShare === 'function' && navigator.canShare({ files: [pdf] })
  const compartir = async () => {
    if (!pdf) return
    if (puedeCompartir) {
      try { await navigator.share({ files: [pdf], title: pdf.name }) } catch { /* cerró el menú sin elegir */ }
      return
    }
    // Sin menú de compartir (computadora): se descarga y se adjunta a mano.
    const url = URL.createObjectURL(pdf)
    const a = document.createElement('a')
    a.href = url; a.download = pdf.name
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }
  const abrir = () => {
    if (!html) return
    const win = window.open('', '_blank')
    if (win) { win.document.write(html); win.document.close() }
  }

  if (error) {
    return <div className="flex items-center gap-2 text-red-700 bg-red-50 rounded-xl p-4"><AlertCircle size={18} /> {error}</div>
  }
  if (!html) {
    return <div className="flex items-center justify-center py-20"><Loader2 size={28} className="animate-spin text-[#0a6cdf]" /></div>
  }
  return (
    <div className="flex flex-col gap-3 h-full">
      <div className="flex gap-2 flex-wrap">
        {cargarPdf && (
          <button onClick={compartir} disabled={!pdf}
            className="inline-flex items-center gap-2 px-4 py-3 rounded-xl bg-[#0a6cdf] hover:bg-[#0857b5] text-white font-semibold disabled:opacity-60">
            {pdf ? <Share size={18} /> : pdfError ? <AlertCircle size={18} /> : <Loader2 size={18} className="animate-spin" />}
            {pdf ? (puedeCompartir ? 'Compartir PDF' : 'Descargar PDF') : pdfError ?? 'Preparando PDF…'}
          </button>
        )}
        <button onClick={imprimir} className="inline-flex items-center gap-2 px-4 py-3 rounded-xl bg-[#f2f2f7] hover:bg-[#e9e9ee] text-[#0a6cdf] font-semibold">
          <Printer size={18} /> Imprimir / Guardar PDF
        </button>
        <button onClick={abrir} className="inline-flex items-center gap-2 px-4 py-3 rounded-xl bg-[#f2f2f7] hover:bg-[#e9e9ee] text-[#0a6cdf] font-semibold">
          <ExternalLink size={18} /> Abrir en otra pestaña
        </button>
      </div>
      <iframe
        ref={frame}
        title={nombre}
        srcDoc={html}
        sandbox="allow-same-origin allow-modals"
        className="w-full flex-1 min-h-[70vh] bg-white rounded-xl border border-[#e5e5ea]"
      />
    </div>
  )
}
