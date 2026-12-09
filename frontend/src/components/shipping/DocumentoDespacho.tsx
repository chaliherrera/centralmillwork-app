import { useEffect, useRef, useState } from 'react'
import { Loader2, AlertCircle, Printer, ExternalLink } from 'lucide-react'

// Muestra el documento del despacho (HTML del backend) en un iframe, con
// "Imprimir / Guardar PDF". Lo usan el kiosko y la web: cada uno pasa su fetch
// (token de kiosko o de sistema).

export default function DocumentoDespacho({ cargar, nombre }: { cargar: () => Promise<string>; nombre: string }) {
  const [html, setHtml] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const frame = useRef<HTMLIFrameElement>(null)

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
  const abrir = () => {
    if (!html) return
    const win = window.open('', '_blank')
    if (win) { win.document.write(html); win.document.close() }
  }

  if (error) {
    return <div className="flex items-center gap-2 text-red-700 bg-red-50 rounded-xl p-4"><AlertCircle size={18} /> {error}</div>
  }
  if (!html) {
    return <div className="flex items-center justify-center py-20"><Loader2 size={28} className="animate-spin text-forest-600" /></div>
  }
  return (
    <div className="flex flex-col gap-3 h-full">
      <div className="flex gap-2 flex-wrap">
        <button onClick={imprimir} className="inline-flex items-center gap-2 px-4 py-3 rounded-xl bg-forest-700 text-white font-semibold">
          <Printer size={18} /> Imprimir / Guardar PDF
        </button>
        <button onClick={abrir} className="inline-flex items-center gap-2 px-4 py-3 rounded-xl border-2 border-gray-200 bg-white text-gray-700 font-semibold">
          <ExternalLink size={18} /> Abrir en otra pestaña
        </button>
      </div>
      <iframe
        ref={frame}
        title={nombre}
        srcDoc={html}
        sandbox="allow-same-origin allow-modals"
        className="w-full flex-1 min-h-[70vh] bg-white rounded-xl border border-gray-200"
      />
    </div>
  )
}
