import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { Eraser } from 'lucide-react'

// Lienzo para firmar con el dedo (o el lápiz) en el iPad/iPhone. Exporta un PNG.
// touch-action:none evita que el gesto de firmar haga scroll de la página.

export interface FirmaPadHandle {
  vacia: () => boolean
  limpiar: () => void
  aBlob: () => Promise<Blob | null>
}

const FirmaPad = forwardRef<FirmaPadHandle, { alto?: number; onCambio?: (vacia: boolean) => void }>(
  function FirmaPad({ alto = 180, onCambio }, ref) {
    const canvas = useRef<HTMLCanvasElement>(null)
    const dibujando = useRef(false)
    const ultimo = useRef<{ x: number; y: number } | null>(null)
    const puntero = useRef<number | null>(null)   // un solo dedo/lápiz a la vez (la palma no dibuja)
    const anchoPrevio = useRef(0)
    const [vacia, setVacia] = useState(true)

    // Tamaño real en píxeles = tamaño CSS × densidad de pantalla (trazo nítido en Retina).
    useEffect(() => {
      const c = canvas.current
      if (!c) return
      const ajustar = () => {
        const r = c.getBoundingClientRect()
        // Solo si cambió el ANCHO (girar el iPad, abrir el Duo). Cambios de alto por
        // scroll o barras no deben borrar una firma ya hecha.
        if (Math.round(r.width) === anchoPrevio.current) return
        anchoPrevio.current = Math.round(r.width)
        const dpr = window.devicePixelRatio || 1
        c.width = Math.round(r.width * dpr)
        c.height = Math.round(r.height * dpr)
        const ctx = c.getContext('2d')!
        ctx.scale(dpr, dpr)
        ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 2.4; ctx.strokeStyle = '#111'
        setVacia(true); onCambio?.(true)
      }
      ajustar()
      const ro = new ResizeObserver(ajustar)
      ro.observe(c)
      return () => ro.disconnect()
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    const punto = (e: React.PointerEvent) => {
      const r = canvas.current!.getBoundingClientRect()
      return { x: e.clientX - r.left, y: e.clientY - r.top }
    }
    const down = (e: React.PointerEvent) => {
      if (!e.isPrimary || puntero.current !== null) return
      puntero.current = e.pointerId
      canvas.current!.setPointerCapture(e.pointerId)
      dibujando.current = true
      ultimo.current = punto(e)
    }
    const move = (e: React.PointerEvent) => {
      if (!dibujando.current || !ultimo.current || e.pointerId !== puntero.current) return
      const p = punto(e)
      const ctx = canvas.current!.getContext('2d')!
      ctx.beginPath(); ctx.moveTo(ultimo.current.x, ultimo.current.y); ctx.lineTo(p.x, p.y); ctx.stroke()
      ultimo.current = p
      if (vacia) { setVacia(false); onCambio?.(false) }
    }
    const up = (e?: React.PointerEvent) => {
      if (e && puntero.current !== null && e.pointerId !== puntero.current) return
      dibujando.current = false; ultimo.current = null; puntero.current = null
    }

    const limpiar = () => {
      const c = canvas.current!
      c.getContext('2d')!.clearRect(0, 0, c.width, c.height)
      setVacia(true); onCambio?.(true)
    }

    useImperativeHandle(ref, () => ({
      vacia: () => vacia,
      limpiar,
      aBlob: () => new Promise((ok) => canvas.current ? canvas.current.toBlob(ok, 'image/png') : ok(null)),
    }))

    return (
      <div className="relative">
        <canvas
          ref={canvas}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onPointerLeave={up}
          style={{ height: alto, touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' }}
          className="w-full rounded-xl border-2 border-dashed border-[#d1d1d6] bg-white"
        />
        {vacia && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-[#c7c7cc] text-lg">Firmá acá con el dedo</div>
        )}
        <div className="pointer-events-none absolute left-6 right-6 bottom-8 border-b border-[#d1d1d6]" />
        {!vacia && (
          <button type="button" onClick={limpiar} className="absolute top-2 right-2 inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-[#f2f2f7] text-[#6e6e73]">
            <Eraser size={14} /> Borrar
          </button>
        )}
      </div>
    )
  },
)

export default FirmaPad
