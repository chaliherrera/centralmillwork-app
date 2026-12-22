import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { Loader2, AlertTriangle, Package, Truck, Check, X, ArrowRight, Tag } from 'lucide-react'
import { shippingEtiquetas } from '@/services/shippingEtiquetas'
import { cambiosDesdeImpresion, datosEtiqueta } from '@/components/shipping/EtiquetaPaquete'

// ─────────────────────────────────────────────────────────────────────────────
// /p/:codigo — Ficha del paquete (Chali 2026-12-21). Es lo que abre el QR de la
// etiqueta: se escanea con la cámara del iPhone y muestra qué caja es, a qué
// proyecto/envío/ítem pertenece, su contenido, QC, carga y fotos al salir.
// Solo lectura y con login (mismos roles que ven la pestaña Envíos).
// Pensada para el teléfono: una columna, sin el menú lateral.
// ─────────────────────────────────────────────────────────────────────────────

const TZ = 'America/Chicago'
const fmtDT = (s: string | null | undefined) =>
  s ? new Date(s).toLocaleString('en-US', { timeZone: TZ, month: '2-digit', day: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—'
const itemLabel = (n: string) => (/^\d$/.test(n) ? `0${n}` : n)

export default function FichaPaquete() {
  const { codigo = '' } = useParams()
  const [foto, setFoto] = useState<string | null>(null)
  const q = useQuery({ queryKey: ['shipping', 'paquete', codigo], queryFn: () => shippingEtiquetas.ficha(codigo), retry: false })

  if (q.isLoading) {
    return <div className="min-h-[100dvh] flex items-center justify-center bg-gray-50"><Loader2 size={28} className="animate-spin text-forest-600" /></div>
  }
  if (q.isError || !q.data) {
    const st = (q.error as { response?: { status?: number } } | null)?.response?.status
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center gap-3 bg-gray-50 p-6 text-center">
        <AlertTriangle className="text-amber-500" size={36} />
        <p className="text-gray-800 font-semibold">
          {st === 403 ? 'Tu usuario no tiene acceso a los envíos.' : st === 404 || st === 400 ? `No existe el paquete ${codigo}.` : 'No se pudo abrir la ficha del paquete.'}
        </p>
        <Link to="/" className="btn-secondary">Ir al inicio</Link>
      </div>
    )
  }

  const { despacho: d, item, paquete: p } = q.data
  const cambios = cambiosDesdeImpresion(p.etiqueta_datos as never, datosEtiqueta(d, item, p))
  const marcas: [string, boolean, string | null][] = [
    ['QC', p.qc, p.registrado_por ? `registró ${p.registrado_por}` : null],
    ['Foto', p.fotos.length > 0, p.fotos.length ? `${p.fotos.length} foto(s)` : null],
    ['Cargado al camión', p.cargado, p.cargado ? `${fmtDT(p.cargado_at)}${p.cargado_por_nombre ? ` · ${p.cargado_por_nombre}` : ''}` : null],
    ['Entregado', !!p.entregado_at, p.entregado_at ? fmtDT(p.entregado_at) : null],
  ]

  return (
    <div className="min-h-[100dvh] bg-gray-50">
      <header className="bg-forest-700 text-white px-4 py-4 pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="max-w-xl mx-auto">
          <div className="flex items-center gap-2 text-forest-200 text-xs font-semibold tracking-wider">
            <Tag size={14} /> PAQUETE
          </div>
          <div className="font-mono text-3xl font-bold text-gold-300">{q.data.codigo}</div>
          <div className="text-sm text-forest-100 mt-1">{d.proyecto_codigo_corto} · {d.proyecto_nombre}</div>
        </div>
      </header>

      <main className="max-w-xl mx-auto p-4 space-y-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <section className="bg-white rounded-2xl border border-gray-200 p-4">
          <div className="flex items-baseline justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Ítem</div>
              <div className="text-2xl font-bold text-gray-900">{itemLabel(item.numero_item)}</div>
              {item.nombre_item && <div className="text-sm text-gray-600">{item.nombre_item}</div>}
            </div>
            <div className="text-right">
              <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Paquete</div>
              <div className="text-2xl font-bold text-gray-900 tabular-nums">{p.numero} de {p.total}</div>
            </div>
          </div>
          <div className="mt-3 pt-3 border-t border-gray-100">
            <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Contenido</div>
            <div className="text-lg text-gray-900">{p.descripcion} <span className="text-gray-500 text-base">× {p.cantidad}</span></div>
            {p.notas && <div className="text-sm text-gray-600 mt-1">{p.notas}</div>}
          </div>
        </section>

        <section className="bg-white rounded-2xl border border-gray-200 divide-y divide-gray-100">
          {marcas.map(([t, on, det]) => (
            <div key={t} className="flex items-center gap-3 px-4 py-3">
              <span className={clsx('w-7 h-7 rounded-full flex items-center justify-center shrink-0',
                on ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-400')}>
                {on ? <Check size={16} strokeWidth={3} /> : <X size={16} />}
              </span>
              <span className="font-medium text-gray-900">{t}</span>
              {det && <span className="ml-auto text-xs text-gray-500 text-right">{det}</span>}
            </div>
          ))}
        </section>

        {p.etiqueta_impresa_at && cambios.length > 0 && (
          <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
            <AlertTriangle size={15} className="inline -mt-0.5 mr-1" />
            La etiqueta pegada puede estar desactualizada: después de imprimirla cambió {cambios.join(', ')}.
          </p>
        )}

        <section className="bg-white rounded-2xl border border-gray-200 p-4 space-y-1 text-sm">
          <div className="flex items-center gap-2 font-semibold text-gray-900 mb-1"><Truck size={16} /> Envío {d.numero}</div>
          <div className="text-gray-600">Estado: <b className={d.estado === 'cerrado' ? 'text-emerald-700' : 'text-amber-700'}>{d.estado === 'cerrado' ? 'Cerrado (salió del taller)' : 'En carga'}</b></div>
          <div className="text-gray-600">Cliente: {d.cliente || '—'}</div>
          {d.direccion_entrega && <div className="text-gray-600">Entrega: {d.direccion_entrega}</div>}
          {d.chofer && <div className="text-gray-600">Chofer: {d.chofer}{d.transportista ? ` · ${d.transportista}` : ''}</div>}
          <div className="text-gray-600">{d.estado === 'cerrado' ? `Cerrado ${fmtDT(d.cerrado_at)}` : `Creado ${fmtDT(d.created_at)}`}</div>
          <Link to={`/proyectos/${d.proyecto_id}?tab=envios`} className="inline-flex items-center gap-1 text-forest-700 font-semibold mt-2">
            Ver el envío completo <ArrowRight size={15} />
          </Link>
        </section>

        <section className="space-y-2">
          <div className="flex items-center gap-2 font-semibold text-gray-900 px-1"><Package size={16} /> Fotos al salir del taller</div>
          {p.fotos.length === 0
            ? <div className="text-sm text-gray-500 px-1">Sin fotos.</div>
            : (
              <div className="grid grid-cols-2 gap-2">
                {p.fotos.map((f) => (
                  <button key={f.id} onClick={() => f.url && setFoto(f.url)} className="block rounded-xl overflow-hidden bg-gray-200 aspect-square">
                    {f.url && <img src={f.url} alt={`Foto del paquete ${q.data.codigo}`} className="w-full h-full object-cover" />}
                  </button>
                ))}
              </div>
            )}
        </section>
      </main>

      {foto && (
        <button onClick={() => setFoto(null)} className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-3" aria-label="Cerrar foto">
          <img src={foto} alt="" className="max-w-full max-h-full object-contain" />
        </button>
      )}
    </div>
  )
}
