import { useEffect, useRef, useState } from 'react'
import { Camera, Loader2, X, Trash2 } from 'lucide-react'
import clsx from 'clsx'
import type { ShippingFoto } from '@/types/shipping'

// Piezas de foto del control de carga: botón de cámara, grilla de miniaturas y
// visor a pantalla completa. La cámara es la nativa del iPad/iPhone (input file
// con capture), igual que las fotos de avance del kiosko.

interface FotoBotonProps {
  onFiles: (files: File[]) => void | Promise<void>
  label?: string
  disabled?: boolean
  subiendo?: boolean
  variante?: 'grande' | 'chico' | 'tile'
  destacar?: boolean
}

export function FotoBoton({ onFiles, label = 'Tomar foto', disabled, subiendo, variante = 'grande', destacar }: FotoBotonProps) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={ref}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''   // permite volver a elegir la misma
          if (files.length) void onFiles(files)
        }}
      />
      <button
        type="button"
        disabled={disabled || subiendo}
        onClick={() => ref.current?.click()}
        className={clsx(
          'inline-flex items-center justify-center gap-2 font-semibold transition active:scale-[0.97] disabled:opacity-50',
          variante === 'grande' && 'w-full py-4 rounded-2xl text-base bg-forest-700 text-white',
          variante === 'chico' && 'px-3 py-2.5 rounded-xl text-sm bg-forest-700 text-white',
          variante === 'tile' && 'aspect-square w-full rounded-xl border-2 border-dashed border-forest-300 text-forest-600 bg-forest-50 flex-col text-xs',
          destacar && 'ring-4 ring-gold-400/60 animate-pulse',
        )}
      >
        {subiendo ? <Loader2 size={variante === 'tile' ? 22 : 18} className="animate-spin" /> : <Camera size={variante === 'tile' ? 22 : 18} />}
        <span>{subiendo ? 'Subiendo…' : label}</span>
      </button>
    </>
  )
}

interface FotoGridProps {
  fotos: ShippingFoto[]
  onBorrar?: (f: ShippingFoto) => void
  /** Botón de cámara como última celda de la grilla. */
  agregar?: React.ReactNode
  columnas?: string
}

export function FotoGrid({ fotos, onBorrar, agregar, columnas = 'grid-cols-3 sm:grid-cols-4 lg:grid-cols-5' }: FotoGridProps) {
  const [abierta, setAbierta] = useState<ShippingFoto | null>(null)
  return (
    <>
      <div className={clsx('grid gap-2', columnas)}>
        {fotos.map((f) => (
          <div key={f.id} className="relative aspect-square rounded-xl overflow-hidden bg-gray-200 border border-gray-200">
            {f.url
              ? <button type="button" className="w-full h-full" onClick={() => setAbierta(f)}>
                  <img src={f.url} alt="" loading="lazy" className="w-full h-full object-cover" />
                </button>
              : <div className="w-full h-full flex items-center justify-center text-[10px] text-gray-500 p-1 text-center">Sin vista previa</div>}
            {onBorrar && (
              <button
                type="button"
                onClick={() => onBorrar(f)}
                className="absolute top-1 right-1 w-8 h-8 rounded-full bg-black/60 text-white flex items-center justify-center"
                aria-label="Borrar foto"
              >
                <Trash2 size={14} />
              </button>
            )}
          </div>
        ))}
        {agregar}
      </div>
      {abierta && <Visor foto={abierta} onClose={() => setAbierta(null)} />}
    </>
  )
}

function Visor({ foto, onClose }: { foto: ShippingFoto; onClose: () => void }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-[80] bg-black/90 flex flex-col" onClick={onClose}>
      <div className="flex items-center justify-between px-4 py-3 text-white text-sm pt-[max(0.75rem,env(safe-area-inset-top))]">
        <span className="opacity-80">
          {new Date(foto.created_at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}
          {foto.tomada_por && <> · {foto.tomada_por}</>}
        </span>
        <button className="p-2 rounded-full bg-white/10" aria-label="Cerrar"><X size={20} /></button>
      </div>
      <div className="flex-1 flex items-center justify-center p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        {foto.url && <img src={foto.url} alt="" className="max-w-full max-h-full object-contain rounded-lg" />}
      </div>
    </div>
  )
}
