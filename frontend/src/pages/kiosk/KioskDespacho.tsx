import { createContext, forwardRef, useContext, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import {
  ArrowLeft, Plus, Check, CheckCircle2, Circle, Truck, Package, Loader2, Trash2,
  RotateCcw, FileText, Lock, AlertTriangle, ChevronDown, Camera, ClipboardCheck, PenLine,
  Pencil, ArrowUp, ArrowDown, ArrowRightLeft,
} from 'lucide-react'
import { kioskShipping } from '@/services/kioskShipping'
import { datosEtiqueta, imprimirEtiquetas, cambiosDesdeImpresion, codigoPaquete, type DatosEtiqueta, type HuellaEtiqueta } from '@/components/shipping/EtiquetaPaquete'
import { shippingEtiquetas } from '@/services/shippingEtiquetas'
import { Printer, Tag } from 'lucide-react'
import { FotoBoton, FotoGrid } from '@/components/kiosk/shipping/Fotos'
import FirmaPad, { type FirmaPadHandle } from '@/components/kiosk/shipping/FirmaPad'
import type { ShippingDespacho, ShippingItem, ShippingPaquete, ShippingFoto, ShippingDatosEnvio } from '@/types/shipping'

// /kiosk/shipping/:id — un despacho, en tres pasos (como el formulario del taller):
//   1. REGISTRO: ítem por ítem, sus paquetes (descripción, cantidad, QC, foto) → ✓ ítem
//   2. CARGA:    se tilda cada paquete al subirlo al camión
//   3. CIERRE:   Final Shipping Check, fotos del camión y la carga, datos, firma → cerrar
// Layout adaptable:
//   · iPhone / Duo cerrado (angosto): una columna; arriba una tira de ítems y pasos.
//   · iPad / Duo abierto (≥768 px): ítems y pasos a la izquierda, trabajo a la derecha.

type Vista = { tipo: 'item'; id: number } | { tipo: 'nuevo' } | { tipo: 'carga' } | { tipo: 'cierre' }

/** El despacho abierto, para lo que lo necesita sin pasarlo por props (etiquetas). */
const DespachoCtx = createContext<ShippingDespacho | null>(null)

/** Etiquetas mandadas a imprimir que esperan "¿salieron?" (el iPad no avisa si se canceló). */
type RegistroEtiquetas = { paquete_id: number; datos: HuellaEtiqueta }[]
/**
 * La pregunta "¿Salió la etiqueta?" va DENTRO de la tarjeta del paquete (no es un aviso
 * que tapa la pantalla): en el iPad la pantalla no se redibuja hasta el próximo toque
 * después del menú de impresión, y un aviso flotante aparecía recién al volver a tocar
 * "Imprimir" — antes de imprimir (Chali 21-12). En la tarjeta no molesta aparezca cuando aparezca.
 * Desde 22-12 se responde en la ventana de impresión; la de la tarjeta queda de respaldo
 * (si se cierra esa ventana a mano sin responder).
 */
type ConfirmarImpresion = { pendientes: RegistroEtiquetas | null; pedir: (r: RegistroEtiquetas) => void; responder: (salio: boolean, r?: RegistroEtiquetas) => void }
const ConfirmarImpresionCtx = createContext<ConfirmarImpresion>({ pendientes: null, pedir: () => {}, responder: () => {} })

/** "1" → "01", como el formulario. */
const itemLabel = (n: string) => (/^\d$/.test(n) ? `0${n}` : n)

export default function KioskDespacho() {
  const { id: idStr } = useParams()
  const id = Number(idStr)
  const nav = useNavigate()
  const qc = useQueryClient()
  const key = ['kiosk', 'shipping', 'despacho', id]
  const { data: d, isLoading, isError } = useQuery({ queryKey: key, queryFn: () => kioskShipping.despacho(id), enabled: id > 0 })
  const refrescar = () => qc.invalidateQueries({ queryKey: key })

  const [vista, setVista] = useState<Vista | null>(null)
  const [porConfirmar, setPorConfirmar] = useState<RegistroEtiquetas | null>(null)
  const respondidas = useRef(new WeakSet<RegistroEtiquetas>())

  // Corregir algo de un envío ya firmado borra la firma (hay que volver a firmar): avisarlo.
  const firmaPrevia = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    if (!d) return
    if (firmaPrevia.current && !d.firma_envio_url && d.estado === 'en_carga') {
      toast('Se borró la firma del envío por la corrección: hay que volver a firmar en el cierre.', { icon: '✍️', duration: 6000 })
    }
    firmaPrevia.current = d.firma_envio_url
  }, [d])

  // Alto real del encabezado (cambia con el notch / safe area) para que la tira
  // de ítems y la lista lateral queden pegadas justo debajo.
  const headerRef = useRef<HTMLElement>(null)
  const [altoHeader, setAltoHeader] = useState(64)
  useEffect(() => {
    const el = headerRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setAltoHeader(el.offsetHeight))
    ro.observe(el)
    return () => ro.disconnect()
  })

  // Vista inicial según dónde quedó el despacho.
  useEffect(() => {
    if (!d || vista) return
    const abierto = d.items.find((i) => !i.completo)
    if (abierto) setVista({ tipo: 'item', id: abierto.id })
    else if (d.items.length === 0) setVista({ tipo: 'nuevo' })
    else if (!d.carga_completa) setVista({ tipo: 'carga' })
    else setVista({ tipo: 'cierre' })
  }, [d, vista])

  // Si el ítem seleccionado se borró, volver a "nuevo".
  useEffect(() => {
    if (d && vista?.tipo === 'item' && !d.items.some((i) => i.id === vista.id)) setVista({ tipo: 'nuevo' })
  }, [d, vista])

  if (!(id > 0)) return <Navigate to="/kiosk/shipping" replace />
  if (isLoading || !vista && !isError) {
    return <div className="min-h-[100dvh] flex items-center justify-center bg-[#f2f2f7]"><Loader2 size={30} className="animate-spin text-[#0a6cdf]" /></div>
  }
  if (isError || !d) {
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center gap-4 bg-[#f2f2f7] p-6 text-center">
        <AlertTriangle className="text-amber-500" size={36} />
        <p className="text-[#3a3a3c]">No se pudo abrir el despacho.</p>
        <button className="btn-secondary" onClick={() => nav('/kiosk/shipping')}>Volver</button>
      </div>
    )
  }

  if (d.estado === 'cerrado') return <Navigate to={`/kiosk/shipping/${d.id}/documento`} replace />

  const itemSel = vista?.tipo === 'item' ? d.items.find((i) => i.id === vista.id) ?? null : null
  const r = d.resumen

  return (
    <DespachoCtx.Provider value={d}>
    <ConfirmarImpresionCtx.Provider value={{
      pendientes: porConfirmar,
      pedir: setPorConfirmar,
      responder: (salio, registro) => {
        const r = registro ?? porConfirmar
        if (!r || respondidas.current.has(r)) return // ya contestada en el otro lado: no registrar dos veces
        respondidas.current.add(r)
        setPorConfirmar((actual) => (actual === r ? null : actual))
        if (salio) shippingEtiquetas.registrar(r).then(refrescar).catch(() => null)
      },
    }}>
    <div className="apple-ui min-h-[100dvh] bg-[#f2f2f7] flex flex-col" style={{ '--hdr': `${altoHeader}px` } as React.CSSProperties}>
      <header ref={headerRef} className="bg-white/80 backdrop-blur-xl backdrop-saturate-150 text-[#1d1d1f] border-b border-black/[0.08] px-3 sm:px-5 py-3 flex items-center gap-3 sticky top-0 z-30 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button onClick={() => nav('/kiosk/shipping')} className="p-2.5 rounded-full text-[#0a6cdf] hover:bg-black/5" aria-label="Volver">
          <ArrowLeft size={22} />
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="font-mono font-bold text-lg text-[#0a6cdf]">{d.proyecto_codigo_corto}</span>
            <span className="font-mono text-xs text-[#8e8e93]">{d.numero}</span>
          </div>
          <div className="text-sm text-[#6e6e73] truncate">{d.proyecto_nombre}</div>
        </div>
        <div className="hidden sm:flex items-center gap-3 text-xs text-[#6e6e73] shrink-0">
          <span><b className="text-[#1d1d1f] text-base">{r.items_completos}/{r.items}</b> ítems</span>
          <span><b className="text-[#1d1d1f] text-base">{r.paquetes}</b> paquetes</span>
          <span><b className="text-[#1d1d1f] text-base">{r.paquetes_cargados}/{r.paquetes}</b> cargados</span>
        </div>
      </header>

      <div className="flex-1 md:flex md:min-h-0">
        {/* Lista lateral (iPad / Duo abierto) */}
        <aside className="hidden md:flex md:flex-col w-60 lg:w-80 shrink-0 bg-white border-r border-[#e5e5ea] md:sticky md:top-[var(--hdr)] md:h-[calc(100dvh-var(--hdr))]">
          <div className="p-3 flex-1 overflow-y-auto space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8e8e93] px-2 pt-1 pb-1">1 · Registro de ítems</div>
            {d.items.map((it) => (
              <BotonItem key={it.id} it={it} activo={vista?.tipo === 'item' && vista.id === it.id} onClick={() => setVista({ tipo: 'item', id: it.id })} />
            ))}
            <button
              onClick={() => setVista({ tipo: 'nuevo' })}
              className={clsx('w-full flex items-center gap-2 px-3 py-3 rounded-xl border border-dashed font-semibold text-sm transition',
                vista?.tipo === 'nuevo' ? 'border-[#0a6cdf] bg-[#e8f0fc] text-[#0a6cdf]' : 'border-[#d1d1d6] text-[#6e6e73] hover:border-[#b9d3f5]')}
            >
              <Plus size={18} /> Nuevo ítem
            </button>
          </div>
          <div className="p-3 border-t border-[#efeff4] space-y-2">
            <BotonPaso
              icono={<Truck size={22} />} titulo="2 · Carga" activo={vista?.tipo === 'carga'} listo={d.carga_completa}
              detalle={`${r.paquetes_cargados}/${r.paquetes} paquetes en el camión`} onClick={() => setVista({ tipo: 'carga' })}
            />
            <BotonPaso
              icono={<ClipboardCheck size={22} />} titulo="3 · Cierre" activo={vista?.tipo === 'cierre'} listo={d.puede_cerrar}
              detalle={d.puede_cerrar ? 'Listo para cerrar' : `${d.faltan.length} pendiente(s)`} onClick={() => setVista({ tipo: 'cierre' })}
            />
          </div>
        </aside>

        {/* Tira de ítems y pasos (iPhone / Duo cerrado) */}
        <div className="md:hidden bg-white border-b border-[#e5e5ea] sticky top-[var(--hdr)] z-20">
          <div className="flex gap-2 overflow-x-auto px-3 py-2.5 no-scrollbar">
            {d.items.map((it) => (
              <button
                key={it.id}
                onClick={() => setVista({ tipo: 'item', id: it.id })}
                className={clsx('shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-full border text-sm font-semibold',
                  vista?.tipo === 'item' && vista.id === it.id ? 'border-[#0a6cdf] bg-[#0a6cdf] text-white'
                    : it.completo ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-[#e5e5ea] text-[#3a3a3c]')}
              >
                {it.completo ? <CheckCircle2 size={15} /> : <Circle size={15} />} {it.numero_item}
              </button>
            ))}
            <button
              onClick={() => setVista({ tipo: 'nuevo' })}
              className={clsx('shrink-0 flex items-center gap-1 px-3 py-2 rounded-full border border-dashed text-sm font-semibold',
                vista?.tipo === 'nuevo' ? 'border-[#0a6cdf] text-[#0a6cdf] bg-[#e8f0fc]' : 'border-[#d1d1d6] text-[#6e6e73]')}
            >
              <Plus size={15} /> Ítem
            </button>
            <button
              onClick={() => setVista({ tipo: 'carga' })}
              className={clsx('shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-full border text-sm font-semibold',
                vista?.tipo === 'carga' ? 'border-[#0a6cdf] bg-[#0a6cdf] text-white' : 'border-[#b9d3f5] text-[#0a6cdf]')}
            >
              <Truck size={15} /> Carga {r.paquetes_cargados}/{r.paquetes}
            </button>
            <button
              onClick={() => setVista({ tipo: 'cierre' })}
              className={clsx('shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-full border text-sm font-semibold',
                vista?.tipo === 'cierre' ? 'border-[#0a6cdf] bg-[#0a6cdf] text-white' : 'border-[#b9d3f5] text-[#0a6cdf]')}
            >
              <ClipboardCheck size={15} /> Cierre
            </button>
          </div>
        </div>

        <main className="flex-1 min-w-0 px-3 sm:px-5 lg:px-8 py-4 sm:py-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <div className="max-w-3xl mx-auto">
            {vista?.tipo === 'nuevo' && (
              <NuevoItem d={d} onCreado={async (itemId) => { await refrescar(); setVista({ tipo: 'item', id: itemId }) }} onIrCarga={() => setVista({ tipo: 'carga' })} />
            )}
            {vista?.tipo === 'item' && itemSel && (
              <ItemEditor
                key={itemSel.id}
                item={itemSel}
                otrosItems={d.items.filter((x) => x.id !== itemSel.id)}
                onCambio={refrescar}
                onTerminado={async () => {
                  const nuevo = await qc.fetchQuery({ queryKey: key, queryFn: () => kioskShipping.despacho(id) })
                  const sig = nuevo.items.find((i) => !i.completo)
                  setVista(sig ? { tipo: 'item', id: sig.id } : { tipo: 'nuevo' })
                }}
              />
            )}
            {vista?.tipo === 'carga' && <PasoCarga d={d} onCambio={refrescar} onIrCierre={() => setVista({ tipo: 'cierre' })} />}
            {vista?.tipo === 'cierre' && <PasoCierre d={d} onCambio={refrescar} />}
          </div>
        </main>
      </div>
    </div>
    </ConfirmarImpresionCtx.Provider>
    </DespachoCtx.Provider>
  )
}

// ─── Lista ───────────────────────────────────────────────────────────────────

function BotonItem({ it, activo, onClick }: { it: ShippingItem; activo: boolean; onClick: () => void }) {
  const pendientes = it.paquetes.filter((p) => !p.qc || p.fotos.length === 0).length
  return (
    <button
      onClick={onClick}
      className={clsx('w-full text-left flex items-center gap-3 px-3 py-2.5 rounded-xl border transition',
        activo ? 'border-[#0a6cdf] bg-[#e8f0fc]' : 'border-transparent hover:bg-[#f7f7f9]')}
    >
      {it.completo
        ? <CheckCircle2 size={22} className="text-emerald-600 shrink-0" />
        : <Circle size={22} className="text-[#c7c7cc] shrink-0" />}
      <div className="min-w-0 flex-1">
        <div className="font-semibold text-[#1d1d1f]">Ítem {itemLabel(it.numero_item)}</div>
        <div className="text-xs text-[#6e6e73] truncate">
          {it.nombre_item ? `${it.nombre_item} · ` : ''}{it.paquetes.length} paquete{it.paquetes.length === 1 ? '' : 's'}
          {!it.completo && pendientes > 0 && <span className="text-amber-600"> · {pendientes} sin QC/foto</span>}
        </div>
      </div>
    </button>
  )
}

function BotonPaso({ icono, titulo, detalle, activo, listo, onClick }: {
  icono: React.ReactNode; titulo: string; detalle: string; activo: boolean; listo: boolean; onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      className={clsx('w-full flex items-center gap-3 px-3 py-3 rounded-xl border text-left transition',
        activo ? 'border-[#0a6cdf] bg-[#e8f0fc]' : 'border-[#e5e5ea] hover:border-[#b9d3f5]')}
    >
      <span className={listo ? 'text-emerald-600' : 'text-[#0a6cdf]'}>{listo ? <CheckCircle2 size={22} /> : icono}</span>
      <div className="min-w-0 flex-1">
        <div className="font-semibold text-[#1d1d1f] text-sm">{titulo}</div>
        <div className="text-xs text-[#6e6e73]">{detalle}</div>
      </div>
    </button>
  )
}

// ─── 1 · Nuevo ítem ──────────────────────────────────────────────────────────

function NuevoItem({ d, onCreado, onIrCarga }: { d: ShippingDespacho; onCreado: (itemId: number) => void; onIrCarga: () => void }) {
  const [numero, setNumero] = useState('')
  const [nombre, setNombre] = useState('')
  const [opId, setOpId] = useState<number | null>(null)
  const [guardando, setGuardando] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  // Ítems que producción ya conoce (herencia E2E). Hoy el backend devuelve [] (llave apagada).
  const sugeridos = useQuery({
    queryKey: ['kiosk', 'shipping', 'sugeridos', d.proyecto_id],
    queryFn: () => kioskShipping.itemsSugeridos(d.proyecto_id),
  })
  const cargados = new Set(d.items.map((i) => i.numero_item.toLowerCase()))
  const pendientes = (sugeridos.data ?? []).filter((s) => !cargados.has(s.numero_item.toLowerCase()))

  const crear = async (num: string, nom: string | null, op: number | null) => {
    if (guardando) return
    if (!num.trim()) { inputRef.current?.focus(); return }
    setGuardando(true)
    try {
      const res = await kioskShipping.agregarItem(d.id, { numero_item: num.trim(), nombre_item: nom?.trim() || null, op_id: op })
      onCreado(res.item_id)
    } catch { /* el interceptor muestra el error */ } finally { setGuardando(false) }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-[#1d1d1f]">Nuevo ítem</h1>
        <p className="text-sm text-[#6e6e73]">
          {d.items.length === 0 ? 'Empezá por el primer ítem del envío.' : 'Seguí con el próximo ítem del envío.'}
        </p>
      </div>

      {d.items.length > 0 && d.items_completos && (
        <button onClick={onIrCarga} className="w-full flex items-center gap-3 p-4 rounded-2xl bg-[#e8f0fc] border border-[#b9d3f5] text-left active:scale-[0.99]">
          <Truck className="text-[#0a6cdf]" size={24} />
          <div className="flex-1">
            <div className="font-semibold text-[#1d1d1f]">¿Ya registraste todos los ítems?</div>
            <div className="text-sm text-[#6e6e73]">Pasá al paso 2: cargar el camión.</div>
          </div>
        </button>
      )}

      <div className="bg-white rounded-2xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,180px)_1fr] gap-3">
          <div>
            <label className="block text-sm font-medium text-[#6e6e73] mb-1.5">Número de ítem</label>
            <input
              ref={inputRef}
              autoFocus
              value={numero}
              onChange={(e) => { setNumero(e.target.value); setOpId(null) }}
              onKeyDown={(e) => { if (e.key === 'Enter') void crear(numero, nombre, opId) }}
              autoCapitalize="characters"
              autoCorrect="off"
              placeholder="Ej: 01"
              className="w-full px-4 py-4 rounded-2xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] text-2xl font-bold text-center tracking-wide focus:border-[#0a6cdf] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-[#6e6e73] mb-1.5">Nombre <span className="text-[#8e8e93] font-normal">(opcional)</span></label>
            <input
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void crear(numero, nombre, opId) }}
              placeholder="Ej: Reception desk"
              className="w-full px-4 py-4 rounded-2xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] text-lg focus:border-[#0a6cdf] focus:outline-none"
            />
          </div>
        </div>
        <button
          onClick={() => void crear(numero, nombre, opId)}
          disabled={guardando || !numero.trim()}
          className="w-full py-4 rounded-2xl bg-[#0a6cdf] text-white font-bold text-lg flex items-center justify-center gap-2 active:scale-[0.99] disabled:opacity-40"
        >
          {guardando ? <Loader2 className="animate-spin" size={20} /> : <Plus size={20} />} Empezar ítem
        </button>
      </div>

      {pendientes.length > 0 && (
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-[#8e8e93] mb-2 px-1">Ítems del proyecto en producción — tocá uno para empezarlo</div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
            {pendientes.map((s) => (
              <button
                key={s.op_id}
                disabled={guardando}
                onClick={() => void crear(s.numero_item, s.nombre_item, s.op_id)}
                className="text-left p-3 rounded-xl bg-white border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] hover:border-[#b9d3f5] active:scale-[0.98] transition disabled:opacity-50"
              >
                <div className="font-bold text-[#0a6cdf]">Ítem {s.numero_item}</div>
                <div className="text-xs text-[#6e6e73] truncate">{s.nombre_item ?? s.status}</div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// ─── 1 · Editor de ítem (paquetes) ───────────────────────────────────────────

function ItemEditor({ item, otrosItems, onCambio, onTerminado }: {
  item: ShippingItem; otrosItems: ShippingItem[]; onCambio: () => Promise<unknown>; onTerminado: () => void
}) {
  const [agregando, setAgregando] = useState(item.paquetes.length === 0)
  const [editandoItem, setEditandoItem] = useState(false)
  const [ultimo, setUltimo] = useState<number | null>(null)
  const [terminando, setTerminando] = useState(false)

  const terminar = async () => {
    setTerminando(true)
    try {
      await kioskShipping.completarItem(item.id, true)
      toast.success(`Ítem ${itemLabel(item.numero_item)} terminado: ${item.paquetes.length} paquete(s)`)
      await onCambio()
      onTerminado()
    } catch { /* toast del interceptor */ } finally { setTerminando(false) }
  }
  const reabrir = async () => {
    const avisos = ['Si agregás o borrás paquetes, la numeración "n de N" cambia: revisá las etiquetas escritas en los paquetes.']
    if (item.paquetes_cargados > 0) avisos.push('Los paquetes de este ítem que ya estaban cargados se desmarcan y hay que volver a tildarlos en la carga.')
    if (!confirm(`Reabrir el ítem ${itemLabel(item.numero_item)}:\n\n• ${avisos.join('\n• ')}\n\n¿Seguir?`)) return
    await kioskShipping.completarItem(item.id, false).catch(() => null)
    await onCambio()
  }
  const borrarItem = async () => {
    if (!confirm(`¿Borrar el ítem ${item.numero_item} con sus ${item.paquetes.length} paquete(s) y fotos?`)) return
    await kioskShipping.eliminarItem(item.id).catch(() => null)
    await onCambio()
  }

  const sinQc = item.paquetes_sin_qc
  const sinFoto = item.paquetes_sin_foto

  return (
    <div className="space-y-4">
      {editandoItem ? (
        <EditarItemForm item={item} onListo={async (cambio) => { setEditandoItem(false); if (cambio) await onCambio() }} />
      ) : (
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold text-[#1d1d1f]">Ítem {itemLabel(item.numero_item)}</h1>
          <p className="text-[#6e6e73]">{item.nombre_item ? `${item.nombre_item} · ` : ''}{item.paquetes.length} paquete{item.paquetes.length === 1 ? '' : 's'}</p>
        </div>
        <button onClick={() => setEditandoItem(true)} className="p-2.5 rounded-xl text-[#8e8e93] hover:text-[#0a6cdf] hover:bg-[#e8f0fc]" aria-label="Corregir número o nombre del ítem"><Pencil size={20} /></button>
        {item.completo
          ? <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-100 text-emerald-800 text-sm font-semibold"><Lock size={14} /> Terminado</span>
          : <button onClick={borrarItem} className="p-2.5 rounded-xl text-[#8e8e93] hover:text-red-600 hover:bg-red-50" aria-label="Borrar ítem"><Trash2 size={20} /></button>}
      </div>
      )}

      <div className="space-y-3">
        {item.paquetes.map((p, idx) => (
          <FilaPaquete
            key={p.id}
            p={p}
            esPrimero={idx === 0}
            esUltimo={idx === item.paquetes.length - 1}
            destinos={otrosItems.filter((x) => !x.completo)}
            bloqueado={item.completo}
            mostrarTotal={item.completo}
            destacar={p.id === ultimo}
            onCambio={onCambio}
          />
        ))}
      </div>

      {!item.completo && (agregando
        ? <NuevoPaquete
            itemId={item.id}
            numero={item.paquetes.length + 1}
            onCreado={async (pid) => { setUltimo(pid); setAgregando(false); await onCambio() }}
            onCancelar={item.paquetes.length ? () => setAgregando(false) : undefined}
          />
        : <button
            onClick={() => setAgregando(true)}
            className="w-full py-4 rounded-2xl border-2 border-dashed border-[#b9d3f5] text-[#0a6cdf] font-semibold flex items-center justify-center gap-2 bg-white hover:bg-[#e8f0fc] active:scale-[0.99]"
          >
            <Plus size={22} /> Agregar paquete {item.paquetes.length + 1}
          </button>)}

      <EtiquetasItem item={item} />

      {/* Barra de acción: ✓ terminar ítem */}
      <div className="sticky bottom-0 -mx-3 sm:mx-0 px-3 sm:px-0 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-gradient-to-t from-[#f2f2f7] via-[#f2f2f7] to-transparent">
        {item.completo ? (
          <button onClick={reabrir} className="w-full py-3.5 rounded-2xl border border-[#d1d1d6] bg-white text-[#3a3a3c] font-semibold flex items-center justify-center gap-2">
            <RotateCcw size={18} /> Reabrir ítem para corregir
          </button>
        ) : (
          <>
            {item.paquetes.length > 0 && !item.puede_completar && (
              <p className="text-center text-sm text-amber-700 mb-2">
                Falta {[sinQc ? `QC en ${sinQc}` : '', sinFoto ? `foto en ${sinFoto}` : ''].filter(Boolean).join(' y ')} paquete(s).
              </p>
            )}
            <button
              onClick={terminar}
              disabled={!item.puede_completar || terminando}
              className="w-full py-4 rounded-2xl bg-[#34c759] text-white font-bold text-lg flex items-center justify-center gap-2 shadow-lg active:scale-[0.99] disabled:opacity-40 disabled:shadow-none"
            >
              {terminando ? <Loader2 size={22} className="animate-spin" /> : <Check size={24} strokeWidth={3} />} Terminar ítem {itemLabel(item.numero_item)}
            </button>
          </>
        )}
      </div>
    </div>
  )
}

function FilaPaquete({ p, esPrimero, esUltimo, destinos, bloqueado, mostrarTotal, destacar, onCambio }: {
  p: ShippingPaquete; esPrimero: boolean; esUltimo: boolean; destinos: ShippingItem[]
  bloqueado: boolean; mostrarTotal: boolean; destacar: boolean; onCambio: () => Promise<unknown>
}) {
  const [subiendo, setSubiendo] = useState(false)
  const [editando, setEditando] = useState(false)
  const [moviendo, setMoviendo] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [cambiandoQc, setCambiandoQc] = useState(false)
  const listo = p.qc && p.fotos.length > 0
  const [abierta, setAbierta] = useState(!listo)

  useEffect(() => { if (!p.qc || p.fotos.length === 0) setAbierta(true) }, [p.qc, p.fotos.length])

  const subir = async (files: File[]) => {
    setSubiendo(true)
    let okCount = 0
    for (const f of files) {
      try { await kioskShipping.fotoPaquete(p.id, f); okCount++ } catch { /* toast */ }
    }
    if (okCount) await onCambio()
    setSubiendo(false)
  }
  const toggleQc = async () => {
    setCambiandoQc(true)
    try { await kioskShipping.actualizarPaquete(p.id, { qc: !p.qc }); await onCambio() } catch { /* toast */ } finally { setCambiandoQc(false) }
  }
  const borrarFoto = async (f: ShippingFoto) => {
    if (!confirm('¿Borrar esta foto?')) return
    await kioskShipping.eliminarFoto(f.id).catch(() => null)
    await onCambio()
  }
  const borrar = async () => {
    if (!confirm(`¿Borrar el paquete ${p.numero} (“${p.descripcion}”)? Los siguientes se renumeran.`)) return
    await kioskShipping.eliminarPaquete(p.id).catch(() => null)
    await onCambio()
  }
  const correr = async (accion: () => Promise<unknown>, ok?: string) => {
    setOcupado(true)
    try { await accion(); if (ok) toast.success(ok); await onCambio() } catch { /* toast del interceptor */ } finally { setOcupado(false) }
  }
  const ordenar = (dir: 'arriba' | 'abajo') => correr(() => kioskShipping.ordenPaquete(p.id, dir))
  const mover = (it: ShippingItem) => {
    if (!confirm(`¿Mover el paquete “${p.descripcion}” (con sus fotos) al ítem ${itemLabel(it.numero_item)}?\n\nLa numeración "n de N" de los dos ítems cambia.`)) return
    setMoviendo(false)
    void correr(() => kioskShipping.moverPaquete(p.id, it.id), `Paquete movido al ítem ${itemLabel(it.numero_item)}`)
  }

  return (
    <div className={clsx('bg-white rounded-2xl border overflow-hidden shadow-[0_1px_3px_rgba(0,0,0,0.05)]', listo ? 'border-black/[0.06]' : 'border-[#ffd60a]/70', destacar && !listo && 'ring-4 ring-[#0a6cdf]/25')}>
      <button type="button" onClick={() => setAbierta((v) => !v)} className="w-full text-left flex items-center gap-3 px-4 py-3">
        <span className={clsx('shrink-0 min-w-[3.25rem] h-12 px-2 rounded-xl flex flex-col items-center justify-center leading-none',
          listo ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800')}>
          <span className="text-[9px] font-semibold uppercase tracking-wide">Paq.</span>
          <span className="text-lg font-bold tabular-nums">{p.numero}{mostrarTotal && <span className="text-xs font-semibold">/{p.total}</span>}</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-[#1d1d1f] break-words">{p.descripcion}</span>
          <span className="flex items-center gap-2 text-xs text-[#6e6e73] mt-0.5">
            <span>Cant. {p.cantidad}</span>
            <span className={p.qc ? 'text-emerald-700' : 'text-amber-700'}>{p.qc ? '✓ QC' : 'sin QC'}</span>
            <span className={clsx('inline-flex items-center gap-1', p.fotos.length ? 'text-emerald-700' : 'text-amber-700')}><Camera size={13} /> {p.fotos.length}</span>
          </span>
        </span>
        <ChevronDown size={18} className={clsx('text-[#8e8e93] transition shrink-0', abierta && 'rotate-180')} />
      </button>

      {abierta && <BotonEtiqueta p={p} />}
      {abierta && (
        <div className="px-4 pb-4 space-y-3 border-t border-[#efeff4] pt-3">
          {editando ? (
            <EditarPaqueteForm p={p} onListo={async (cambio) => { setEditando(false); if (cambio) await onCambio() }} />
          ) : (<>
          {p.notas && <p className="text-sm text-[#6e6e73] italic">{p.notas}</p>}
          <button type="button" onClick={() => setEditando(true)}
            className="w-full py-3 rounded-xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] bg-white text-[#3a3a3c] font-semibold flex items-center justify-center gap-2 active:scale-[0.99]">
            <Pencil size={17} /> Corregir descripción, cantidad o notas
          </button>
          {!bloqueado && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-[#6e6e73] mr-auto">Orden y ubicación</span>
              <button type="button" disabled={ocupado || esPrimero} onClick={() => void ordenar('arriba')}
                className="h-11 w-11 rounded-xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] bg-white text-[#3a3a3c] flex items-center justify-center disabled:opacity-30" aria-label="Subir un lugar"><ArrowUp size={18} /></button>
              <button type="button" disabled={ocupado || esUltimo} onClick={() => void ordenar('abajo')}
                className="h-11 w-11 rounded-xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] bg-white text-[#3a3a3c] flex items-center justify-center disabled:opacity-30" aria-label="Bajar un lugar"><ArrowDown size={18} /></button>
              <button type="button" disabled={ocupado || destinos.length === 0} onClick={() => setMoviendo((v) => !v)}
                className="h-11 px-3 rounded-xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] bg-white text-[#3a3a3c] font-semibold text-sm inline-flex items-center gap-1.5 disabled:opacity-30">
                <ArrowRightLeft size={16} /> Mover a otro ítem
              </button>
              {moviendo && (
                <div className="w-full grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
                  {destinos.map((it) => (
                    <button key={it.id} type="button" onClick={() => mover(it)}
                      className="py-3 px-2 rounded-xl border border-[#b9d3f5] bg-[#e8f0fc] text-[#0a6cdf] font-semibold text-sm truncate">
                      Ítem {itemLabel(it.numero_item)}{it.nombre_item ? ` · ${it.nombre_item}` : ''}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {!bloqueado && (
            <button
              type="button"
              onClick={toggleQc}
              disabled={cambiandoQc}
              className={clsx('w-full py-3.5 rounded-xl border font-semibold flex items-center justify-center gap-2 active:scale-[0.99] disabled:opacity-60',
                p.qc ? 'border-emerald-500 bg-emerald-50 text-emerald-800' : 'border-[#d1d1d6] bg-white text-[#3a3a3c]')}
            >
              {cambiandoQc ? <Loader2 size={18} className="animate-spin" /> : p.qc ? <CheckCircle2 size={20} /> : <Circle size={20} />}
              {p.qc ? 'QC hecho' : 'Marcar QC hecho'}
            </button>
          )}
          {p.fotos.length === 0 && !bloqueado && (
            <FotoBoton onFiles={subir} subiendo={subiendo} destacar={destacar} label="Tomar foto del paquete" />
          )}
          {p.fotos.length > 0 && (
            <FotoGrid
              fotos={p.fotos}
              onBorrar={bloqueado ? undefined : borrarFoto}
              agregar={!bloqueado && <FotoBoton variante="tile" onFiles={subir} subiendo={subiendo} label="Otra foto" />}
            />
          )}
          {!bloqueado && (
            <div className="flex justify-end">
              <button onClick={borrar} className="text-sm text-[#8e8e93] hover:text-red-600 inline-flex items-center gap-1 px-2 py-1.5">
                <Trash2 size={15} /> Borrar paquete
              </button>
            </div>
          )}
          </>)}
        </div>
      )}
    </div>
  )
}

/** Corrige el texto de un paquete. Vale aunque el ítem ya esté terminado y cargado. */
function EditarPaqueteForm({ p, onListo }: { p: ShippingPaquete; onListo: (cambio: boolean) => void }) {
  const [descripcion, setDescripcion] = useState(p.descripcion)
  const [cantidad, setCantidad] = useState(p.cantidad)
  const [notas, setNotas] = useState(p.notas ?? '')
  const [guardando, setGuardando] = useState(false)
  const guardar = async () => {
    if (!descripcion.trim()) { toast.error('Falta la descripción'); return }
    setGuardando(true)
    try {
      await kioskShipping.actualizarPaquete(p.id, { descripcion: descripcion.trim(), cantidad, notas: notas.trim() || null })
      toast.success('Paquete corregido')
      onListo(true)
    } catch { /* toast del interceptor */ } finally { setGuardando(false) }
  }
  return (
    <div className="space-y-3">
      <label className="block">
        <span className="text-sm font-semibold text-[#3a3a3c]">Descripción / contenido</span>
        <input value={descripcion} onChange={(e) => setDescripcion(e.target.value)} maxLength={500}
          className="mt-1 w-full px-4 py-3 rounded-xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] text-lg focus:border-[#0a6cdf] outline-none" />
      </label>
      <div className="flex items-end gap-3">
        <div>
          <span className="text-sm font-semibold text-[#3a3a3c]">Cantidad</span>
          <div className="mt-1 flex items-stretch h-12 rounded-xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] overflow-hidden bg-white">
            <button type="button" onClick={() => setCantidad((c) => Math.max(1, c - 1))} className="px-3 text-xl font-bold text-[#6e6e73] active:bg-[#f2f2f7]">−</button>
            <input type="number" inputMode="numeric" value={cantidad} min={1} max={9999}
              onChange={(e) => setCantidad(Math.min(9999, Math.max(1, Number(e.target.value) || 1)))}
              className="w-16 text-center text-lg font-semibold outline-none" />
            <button type="button" onClick={() => setCantidad((c) => Math.min(9999, c + 1))} className="px-3 text-xl font-bold text-[#6e6e73] active:bg-[#f2f2f7]">+</button>
          </div>
        </div>
      </div>
      <label className="block">
        <span className="text-sm font-semibold text-[#3a3a3c]">Notas <span className="font-normal text-[#8e8e93]">(opcional)</span></span>
        <input value={notas} onChange={(e) => setNotas(e.target.value)} maxLength={500}
          className="mt-1 w-full px-4 py-3 rounded-xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] focus:border-[#0a6cdf] outline-none" />
      </label>
      <div className="flex gap-2">
        <button type="button" onClick={() => onListo(false)} className="px-5 py-3 rounded-xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] text-[#6e6e73] font-semibold">Cancelar</button>
        <button type="button" onClick={() => void guardar()} disabled={guardando}
          className="flex-1 py-3 rounded-xl bg-[#0a6cdf] text-white font-semibold flex items-center justify-center gap-2 disabled:opacity-50">
          {guardando ? <Loader2 size={18} className="animate-spin" /> : <Check size={18} />} Guardar
        </button>
      </div>
    </div>
  )
}

/** Corrige número y nombre del ítem (aunque esté terminado). */
function EditarItemForm({ item, onListo }: { item: ShippingItem; onListo: (cambio: boolean) => void }) {
  const [numero, setNumero] = useState(item.numero_item)
  const [nombre, setNombre] = useState(item.nombre_item ?? '')
  const [guardando, setGuardando] = useState(false)
  const guardar = async () => {
    if (!numero.trim()) { toast.error('Falta el número de ítem'); return }
    setGuardando(true)
    try {
      await kioskShipping.editarItem(item.id, { numero_item: numero.trim(), nombre_item: nombre.trim() || null })
      toast.success('Ítem corregido')
      onListo(true)
    } catch { /* toast del interceptor (ej. número repetido) */ } finally { setGuardando(false) }
  }
  return (
    <div className="bg-white rounded-2xl border border-[#b9d3f5] p-4 space-y-3">
      <p className="font-semibold text-[#1d1d1f]">Corregir ítem {itemLabel(item.numero_item)}</p>
      <div className="grid grid-cols-[7rem_1fr] gap-3">
        <label className="block">
          <span className="text-sm font-semibold text-[#3a3a3c]">Número</span>
          <input value={numero} onChange={(e) => setNumero(e.target.value)} maxLength={40}
            className="mt-1 w-full px-3 py-3 rounded-xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] text-lg font-semibold focus:border-[#0a6cdf] outline-none" />
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-[#3a3a3c]">Nombre <span className="font-normal text-[#8e8e93]">(opcional)</span></span>
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={200}
            className="mt-1 w-full px-3 py-3 rounded-xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] text-lg focus:border-[#0a6cdf] outline-none" />
        </label>
      </div>
      <div className="flex gap-2">
        <button type="button" onClick={() => onListo(false)} className="px-5 py-3 rounded-xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] text-[#6e6e73] font-semibold">Cancelar</button>
        <button type="button" onClick={() => void guardar()} disabled={guardando}
          className="flex-1 py-3 rounded-xl bg-[#0a6cdf] text-white font-semibold flex items-center justify-center gap-2 disabled:opacity-50">
          {guardando ? <Loader2 size={18} className="animate-spin" /> : <Check size={18} />} Guardar
        </button>
      </div>
    </div>
  )
}

function NuevoPaquete({ itemId, numero, onCreado, onCancelar }: { itemId: number; numero: number; onCreado: (paqueteId: number) => void; onCancelar?: () => void }) {
  const [descripcion, setDescripcion] = useState('')
  const [cantidad, setCantidad] = useState(1)
  const [guardando, setGuardando] = useState(false)
  const ref = useRef<HTMLTextAreaElement>(null)

  useEffect(() => { ref.current?.focus() }, [])

  const guardar = async () => {
    if (guardando) return
    if (!descripcion.trim()) { ref.current?.focus(); return }
    setGuardando(true)
    try {
      const res = await kioskShipping.agregarPaquete(itemId, { descripcion: descripcion.trim(), cantidad })
      onCreado(res.paquete_id)
    } catch { /* toast */ } finally { setGuardando(false) }
  }

  return (
    <div className="bg-white rounded-2xl border border-[#b9d3f5] p-4 space-y-3 shadow-sm">
      <div className="text-sm font-semibold text-[#0a6cdf]">Paquete {numero}</div>
      <div className="grid grid-cols-1 sm:grid-cols-[1fr_8rem] gap-3">
        <div>
          <label className="block text-xs font-medium text-[#6e6e73] mb-1">Descripción / contenido</label>
          <textarea ref={ref} value={descripcion} rows={2} onChange={(e) => setDescripcion(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void guardar() } }}
            placeholder="Ej: Base cabinet B1 — 2 puertas + herrajes" enterKeyHint="done"
            className="w-full px-4 py-3 rounded-xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] text-lg focus:border-[#0a6cdf] focus:outline-none resize-none" />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#6e6e73] mb-1">Cantidad</label>
          <div className="flex items-stretch rounded-xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] overflow-hidden h-[3.6rem]">
            <button type="button" onClick={() => setCantidad((c) => Math.max(1, c - 1))} className="px-3 text-xl font-bold text-[#6e6e73] active:bg-[#f2f2f7]">−</button>
            <input value={cantidad} inputMode="numeric"
              onChange={(e) => setCantidad(Math.max(1, Math.min(9999, parseInt(e.target.value.replace(/\D/g, ''), 10) || 1)))}
              className="w-full min-w-0 text-center text-lg font-bold focus:outline-none" />
            <button type="button" onClick={() => setCantidad((c) => Math.min(9999, c + 1))} className="px-3 text-xl font-bold text-[#6e6e73] active:bg-[#f2f2f7]">+</button>
          </div>
        </div>
      </div>
      <div className="flex gap-2">
        {onCancelar && (
          <button onClick={onCancelar} className="px-5 py-3.5 rounded-xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] text-[#6e6e73] font-semibold">Cancelar</button>
        )}
        <button onClick={guardar} disabled={guardando}
          className="flex-1 py-3.5 rounded-xl bg-[#0a6cdf] text-white font-semibold flex items-center justify-center gap-2 active:scale-[0.99] disabled:opacity-50">
          {guardando ? <Loader2 size={18} className="animate-spin" /> : <Plus size={18} />} Agregar — después QC y foto
        </button>
      </div>
    </div>
  )
}

// ─── 2 · Carga ───────────────────────────────────────────────────────────────

function PasoCarga({ d, onCambio, onIrCierre }: { d: ShippingDespacho; onCambio: () => Promise<unknown>; onIrCierre: () => void }) {
  const [enCurso, setEnCurso] = useState<number | null>(null)
  const r = d.resumen
  const pct = r.paquetes ? Math.round((r.paquetes_cargados / r.paquetes) * 100) : 0

  const toggle = async (p: ShippingPaquete) => {
    setEnCurso(p.id)
    try { await kioskShipping.marcarCargado(p.id, !p.cargado); await onCambio() } catch { /* toast */ } finally { setEnCurso(null) }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[#1d1d1f]">Carga del camión</h1>
        <p className="text-sm text-[#6e6e73]">Tocá cada paquete a medida que sube al camión.</p>
      </div>

      <div className="bg-white rounded-2xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] p-4">
        <div className="flex items-baseline justify-between mb-2">
          <span className="text-3xl font-bold text-[#0a6cdf] tabular-nums">{r.paquetes_cargados}<span className="text-lg text-[#8e8e93]">/{r.paquetes}</span></span>
          <span className="text-sm text-[#6e6e73]">paquetes cargados</span>
        </div>
        <div className="h-3 rounded-full bg-[#f2f2f7] overflow-hidden">
          <div className={clsx('h-full rounded-full transition-all', pct === 100 ? 'bg-emerald-500' : 'bg-[#0a6cdf]')} style={{ width: `${pct}%` }} />
        </div>
      </div>

      {d.items.length === 0 && <div className="text-sm text-[#6e6e73]">Todavía no hay ítems registrados.</div>}

      {d.items.map((it) => (
        <section key={it.id} className="space-y-2">
          <div className="flex items-center gap-2 px-1">
            <h2 className="font-bold text-[#1d1d1f]">Ítem {itemLabel(it.numero_item)}</h2>
            <span className="text-xs text-[#6e6e73]">{it.paquetes_cargados}/{it.paquetes.length}</span>
            {!it.completo && <span className="text-xs font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full">sin terminar el registro</span>}
          </div>
          <div className="bg-white rounded-2xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] divide-y divide-[#efeff4] overflow-hidden">
            {it.paquetes.map((p) => (
              <button
                key={p.id}
                disabled={!it.completo || enCurso === p.id}
                onClick={() => toggle(p)}
                className={clsx('w-full text-left flex items-center gap-3 px-4 py-3.5 transition active:bg-[#f7f7f9] disabled:opacity-50',
                  p.cargado && 'bg-emerald-50/60')}
              >
                <span className={clsx('w-9 h-9 rounded-lg border flex items-center justify-center shrink-0',
                  p.cargado ? 'bg-[#34c759] border-[#34c759] text-white' : 'border-[#d1d1d6] bg-white')}>
                  {enCurso === p.id ? <Loader2 size={18} className="animate-spin text-[#8e8e93]" /> : p.cargado && <Check size={20} strokeWidth={3} />}
                </span>
                <span className="shrink-0 text-sm font-bold text-[#3a3a3c] tabular-nums whitespace-nowrap">{p.numero} de {p.total}</span>
                <span className="min-w-0 flex-1 text-[#1d1d1f] break-words">{p.descripcion}</span>
                <span className="font-mono text-xs text-[#6e6e73] shrink-0">{codigoPaquete(p.id)}</span>
                <span className="text-xs text-[#8e8e93] shrink-0">×{p.cantidad}</span>
              </button>
            ))}
          </div>
        </section>
      ))}

      {d.carga_completa && (
        <button onClick={onIrCierre} className="w-full py-4 rounded-2xl bg-[#0a6cdf] text-white font-bold text-lg flex items-center justify-center gap-2 shadow-lg active:scale-[0.99]">
          <ClipboardCheck size={22} /> Todo cargado — ir al cierre
        </button>
      )}
    </div>
  )
}

// ─── 3 · Cierre ──────────────────────────────────────────────────────────────

function PasoCierre({ d, onCambio }: { d: ShippingDespacho; onCambio: () => Promise<unknown> }) {
  const nav = useNavigate()
  const qc = useQueryClient()
  const [subiendo, setSubiendo] = useState<null | 'camion' | 'carga'>(null)
  const [cerrando, setCerrando] = useState(false)
  const [checkEnCurso, setCheckEnCurso] = useState<string | null>(null)
  const datosRef = useRef<DatosEnvioHandle>(null)

  const subir = (tipo: 'camion' | 'carga') => async (files: File[]) => {
    setSubiendo(tipo)
    let okCount = 0
    for (const f of files) { try { await kioskShipping.fotoGeneral(d.id, tipo, f); okCount++ } catch { /* toast */ } }
    if (okCount) await onCambio()
    setSubiendo(null)
  }
  const borrar = async (f: ShippingFoto) => {
    if (!confirm('¿Borrar esta foto?')) return
    await kioskShipping.eliminarFoto(f.id).catch(() => null)
    await onCambio()
  }
  const toggleCheck = async (clave: string) => {
    setCheckEnCurso(clave)
    try { await kioskShipping.marcarCheck(d.id, clave, !d.checklist[clave]); await onCambio() } catch { /* toast */ } finally { setCheckEnCurso(null) }
  }
  const cerrar = async () => {
    if (!confirm(`Vas a CERRAR el despacho ${d.numero}. Después no se puede modificar. ¿Confirmás?`)) return
    setCerrando(true)
    try {
      await datosRef.current?.guardarPendiente()
      await kioskShipping.cerrar(d.id)
      qc.invalidateQueries({ queryKey: ['kiosk', 'shipping', 'despachos'] })
      toast.success('Despacho cerrado')
      nav(`/kiosk/shipping/${d.id}/documento`, { replace: true })
    } catch { /* toast */ } finally { setCerrando(false) }
  }

  const checks = d.resumen.checks
  const totalChecks = d.checklist_def.length

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[#1d1d1f]">Cierre del despacho</h1>
        {!d.carga_completa && (
          <p className="mt-1 text-sm text-amber-700 flex items-center gap-1.5">
            <AlertTriangle size={16} /> Todavía faltan paquetes por cargar ({d.resumen.paquetes_cargados}/{d.resumen.paquetes}).
          </p>
        )}
      </div>

      {/* Final Shipping Check */}
      <section className="bg-white rounded-2xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] p-4 sm:p-5">
        <div className="flex items-center gap-2 mb-2">
          <ClipboardCheck size={20} className="text-[#0a6cdf]" />
          <h2 className="font-semibold text-[#1d1d1f] flex-1">Final Shipping Check</h2>
          <span className={clsx('text-xs font-semibold px-2 py-1 rounded-full', checks === totalChecks ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700')}>{checks}/{totalChecks}</span>
        </div>
        {d.checklist_def.map((c) => {
          const on = d.checklist[c.clave] === true
          return (
            <button
              key={c.clave}
              type="button"
              disabled={checkEnCurso === c.clave}
              onClick={() => toggleCheck(c.clave)}
              className="w-full text-left flex items-center gap-3 px-1 py-3 border-t border-[#efeff4] first-of-type:border-t-0 transition active:bg-[#f2f2f7]"
            >
              <span className={clsx('w-7 h-7 rounded-full border flex items-center justify-center shrink-0',
                on ? 'bg-[#34c759] border-[#34c759] text-white' : 'border-[#c7c7cc] bg-white')}>
                {checkEnCurso === c.clave ? <Loader2 size={16} className="animate-spin text-[#8e8e93]" /> : on && <Check size={18} strokeWidth={3} />}
              </span>
              <span className="min-w-0">
                <span className="block font-semibold text-[#1d1d1f] text-sm">{c.es}</span>
                <span className="block text-xs text-[#6e6e73] italic">{c.en}</span>
              </span>
            </button>
          )
        })}
      </section>

      <SeccionFotos
        icono={<Truck size={20} className="text-[#0a6cdf]" />}
        titulo="El camión"
        ayuda="De afuera: el camión entero y la patente visible."
        fotos={d.fotos_camion}
        subiendo={subiendo === 'camion'}
        onFiles={subir('camion')}
        onBorrar={borrar}
      />
      <SeccionFotos
        icono={<Package size={20} className="text-[#0a6cdf]" />}
        titulo="Los paquetes dentro del camión"
        ayuda="La carga acomodada y sujeta, desde la puerta y de cerca."
        fotos={d.fotos_carga}
        subiendo={subiendo === 'carga'}
        onFiles={subir('carga')}
        onBorrar={borrar}
      />

      <DatosEnvio ref={datosRef} d={d} onCambio={onCambio} />

      <SeccionFirma d={d} onCambio={onCambio} />

      <div className="bg-white rounded-2xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] p-4 sm:p-5 space-y-3">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
          {[['Ítems', d.resumen.items], ['Paquetes', d.resumen.paquetes], ['Cargados', `${d.resumen.paquetes_cargados}/${d.resumen.paquetes}`], ['Fotos', d.resumen.fotos]].map(([k, v]) => (
            <div key={k} className="rounded-xl bg-[#f7f7f9] py-2">
              <div className="text-2xl font-bold text-[#0a6cdf] tabular-nums">{v}</div>
              <div className="text-[11px] uppercase tracking-wider text-[#6e6e73] font-semibold">{k}</div>
            </div>
          ))}
        </div>
        {d.faltan.length > 0 && (
          <ul className="text-sm text-amber-800 bg-amber-50 rounded-xl p-3 space-y-1">
            {d.faltan.map((f) => <li key={f} className="flex items-center gap-2"><Circle size={10} /> {f}</li>)}
          </ul>
        )}
        <div className="flex flex-col sm:flex-row gap-2">
          <button
            onClick={() => nav(`/kiosk/shipping/${d.id}/documento`)}
            className="sm:w-auto py-3.5 px-5 rounded-2xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] text-[#3a3a3c] font-semibold flex items-center justify-center gap-2"
          >
            <FileText size={18} /> Vista previa del documento
          </button>
          <button
            onClick={cerrar}
            disabled={!d.puede_cerrar || cerrando}
            className="flex-1 py-4 rounded-2xl bg-[#0a6cdf] text-white font-bold text-lg flex items-center justify-center gap-2 shadow-lg active:scale-[0.99] disabled:opacity-40 disabled:shadow-none"
          >
            {cerrando ? <Loader2 size={20} className="animate-spin" /> : <Lock size={20} />} Cerrar despacho
          </button>
        </div>
      </div>
    </div>
  )
}

function SeccionFotos({ icono, titulo, ayuda, fotos, subiendo, onFiles, onBorrar }: {
  icono: React.ReactNode; titulo: string; ayuda: string; fotos: ShippingFoto[]
  subiendo: boolean; onFiles: (f: File[]) => void; onBorrar: (f: ShippingFoto) => void
}) {
  return (
    <section className="bg-white rounded-2xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] p-4 sm:p-5 space-y-3">
      <div className="flex items-center gap-2">
        {icono}
        <h2 className="font-semibold text-[#1d1d1f] flex-1">{titulo}</h2>
        {fotos.length > 0 && <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-1 rounded-full">{fotos.length} foto{fotos.length === 1 ? '' : 's'}</span>}
      </div>
      <p className="text-sm text-[#6e6e73] -mt-1">{ayuda}</p>
      {fotos.length === 0
        ? <FotoBoton onFiles={onFiles} subiendo={subiendo} />
        : <FotoGrid fotos={fotos} onBorrar={onBorrar} agregar={<FotoBoton variante="tile" onFiles={onFiles} subiendo={subiendo} label="Otra foto" />} />}
    </section>
  )
}

function SeccionFirma({ d, onCambio }: { d: ShippingDespacho; onCambio: () => Promise<unknown> }) {
  const pad = useRef<FirmaPadHandle>(null)
  const [nombre, setNombre] = useState(d.firma_envio_nombre ?? '')
  const [vacia, setVacia] = useState(true)
  const [guardando, setGuardando] = useState(false)
  const [rehacer, setRehacer] = useState(!d.firma_envio_url)

  const guardar = async () => {
    if (!nombre.trim()) { toast.error('Escribí el nombre de quien firma'); return }
    const blob = await pad.current?.aBlob()
    if (!blob || pad.current?.vacia()) { toast.error('Falta la firma'); return }
    setGuardando(true)
    try {
      await kioskShipping.firmar(d.id, blob, nombre.trim())
      await onCambio()
      setRehacer(false)
      toast.success('Firma guardada')
    } catch { /* toast */ } finally { setGuardando(false) }
  }

  return (
    <section className="bg-white rounded-2xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] p-4 sm:p-5 space-y-3">
      <div className="flex items-center gap-2">
        <PenLine size={20} className="text-[#0a6cdf]" />
        <h2 className="font-semibold text-[#1d1d1f] flex-1">Firma de quien despacha</h2>
      </div>
      <p className="text-sm text-[#6e6e73] -mt-1">Sender Final Verification — firma y nombre en imprenta. Firmá al final: cualquier cambio después de firmar borra la firma.</p>
      {!rehacer && d.firma_envio_url ? (
        <div className="space-y-2">
          <div className="rounded-xl border border-[#efeff4] bg-[#f7f7f9] p-3 flex items-end gap-4 flex-wrap">
            <img src={d.firma_envio_url} alt="Firma" className="h-20 w-auto bg-white rounded-lg" />
            <div>
              <div className="font-semibold text-[#1d1d1f]">{d.firma_envio_nombre}</div>
              {d.firmado_at && <div className="text-xs text-[#6e6e73]">{new Date(d.firmado_at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}</div>}
            </div>
          </div>
          <button onClick={() => setRehacer(true)} className="text-sm font-semibold text-[#0a6cdf] px-1 py-1.5">Volver a firmar</button>
        </div>
      ) : (
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-[#6e6e73] mb-1">Nombre en imprenta</label>
            <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre y apellido"
              className="w-full px-3.5 py-3 rounded-xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] focus:border-[#0a6cdf] focus:outline-none" />
          </div>
          <FirmaPad ref={pad} onCambio={setVacia} />
          <div className="flex gap-2">
            {d.firma_envio_url && (
              <button onClick={() => setRehacer(false)} className="px-5 py-3 rounded-xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] text-[#6e6e73] font-semibold">Cancelar</button>
            )}
            <button onClick={guardar} disabled={guardando || vacia || !nombre.trim()}
              className="flex-1 py-3 rounded-xl bg-[#0a6cdf] text-white font-semibold flex items-center justify-center gap-2 disabled:opacity-40">
              {guardando && <Loader2 size={16} className="animate-spin" />} Guardar firma
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

interface DatosEnvioHandle { guardarPendiente: () => Promise<void> }

const DatosEnvio = forwardRef<DatosEnvioHandle, { d: ShippingDespacho; onCambio: () => Promise<unknown> }>(function DatosEnvio({ d, onCambio }, ref) {
  const inicial = useMemo<ShippingDatosEnvio>(() => ({
    destino: d.destino, direccion_entrega: d.direccion_entrega ?? '', chofer: d.chofer ?? '',
    chofer_telefono: d.chofer_telefono ?? '', preparado_por: d.preparado_por ?? '', cargado_por: d.cargado_por ?? '',
    transportista: d.transportista ?? '', patente: d.patente ?? '', precinto: d.precinto ?? '', bol: d.bol ?? '', notas: d.notas ?? '',
  }), [d.destino, d.direccion_entrega, d.chofer, d.chofer_telefono, d.preparado_por, d.cargado_por, d.transportista, d.patente, d.precinto, d.bol, d.notas])
  const [v, setV] = useState<ShippingDatosEnvio>(inicial)
  const [guardando, setGuardando] = useState(false)
  const [masDatos, setMasDatos] = useState(Boolean(d.transportista || d.patente || d.precinto || d.bol))
  const sucio = JSON.stringify(v) !== JSON.stringify(inicial)
  // Solo se re-sincroniza con el servidor si no hay nada tipeado sin guardar
  // (sacar una foto refresca el despacho y no debe borrar lo escrito).
  const sucioRef = useRef(sucio)
  sucioRef.current = sucio
  useEffect(() => { if (!sucioRef.current) setV(inicial) }, [inicial])

  const guardar = async (aviso = true) => {
    // Solo los campos que cambiaron: si otra tablet guardó otros, no se pisan.
    const cambios = Object.fromEntries(
      (Object.keys(v) as (keyof ShippingDatosEnvio)[]).filter((k) => v[k] !== inicial[k]).map((k) => [k, v[k]]),
    ) as ShippingDatosEnvio
    if (Object.keys(cambios).length === 0) return
    setGuardando(true)
    try {
      await kioskShipping.actualizarDatos(d.id, cambios)
      await onCambio()
      if (aviso) toast.success('Datos guardados')
    } finally { setGuardando(false) }
  }
  // Al cerrar el despacho se guarda primero lo pendiente (si falla, no se cierra).
  useImperativeHandle(ref, () => ({ guardarPendiente: async () => { if (sucio) await guardar(false) } }))

  const campo = (k: keyof ShippingDatosEnvio, label: string, ph: string, extra?: { inputMode?: 'tel'; requerido?: boolean }) => (
    <div>
      <label className="block text-xs font-medium text-[#6e6e73] mb-1">{label}{extra?.requerido && <span className="text-amber-600"> *</span>}</label>
      <input value={(v[k] as string) ?? ''} onChange={(e) => setV({ ...v, [k]: e.target.value })} placeholder={ph} inputMode={extra?.inputMode}
        onBlur={() => { if (sucioRef.current) guardar(false).catch(() => null) }}
        className="w-full px-3.5 py-3 rounded-xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] focus:border-[#0a6cdf] focus:outline-none" />
    </div>
  )

  return (
    <section className="bg-white rounded-2xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] p-4 sm:p-5 space-y-3">
      <h2 className="font-semibold text-[#1d1d1f]">Datos del envío</h2>
      {campo('direccion_entrega', 'Dirección de la obra', 'Ej: 110 Lexington Ave, San Antonio, TX 78205')}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {campo('chofer', 'Chofer', 'Nombre', { requerido: true })}
        {campo('chofer_telefono', 'Teléfono del chofer', 'Ej: 214 555 0123', { inputMode: 'tel' })}
        {campo('preparado_por', 'Preparado por (Prepared By)', 'Nombre')}
        {campo('cargado_por', 'Cargado por (Loaded By)', 'Nombre')}
      </div>
      <div>
        <label className="block text-xs font-medium text-[#6e6e73] mb-1">Destino</label>
        <div className="grid grid-cols-2 gap-2">
          {([['cliente', 'Al cliente'], ['instaladores', 'A instaladores']] as const).map(([val, lbl]) => (
            <button key={val} type="button" onClick={() => {
              const destino = v.destino === val ? null : val
              setV({ ...v, destino })
              kioskShipping.actualizarDatos(d.id, { destino }).then(() => onCambio()).catch(() => null)
            }}
              className={clsx('py-3 rounded-xl border font-semibold', v.destino === val ? 'border-[#0a6cdf] bg-[#e8f0fc] text-[#0a6cdf]' : 'border-[#e5e5ea] text-[#6e6e73]')}>
              {lbl}
            </button>
          ))}
        </div>
      </div>
      <button type="button" onClick={() => setMasDatos((x) => !x)} className="text-sm font-semibold text-[#0a6cdf] py-1">
        {masDatos ? 'Ocultar otros datos' : 'Otros datos (transportista, patente, precinto, BOL)'}
      </button>
      {masDatos && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {campo('transportista', 'Transportista', 'Empresa')}
          {campo('patente', 'Patente', 'Placa del camión')}
          {campo('precinto', 'Precinto', 'N° de sello')}
          {campo('bol', 'BOL', 'N° de BOL')}
        </div>
      )}
      <div>
        <label className="block text-xs font-medium text-[#6e6e73] mb-1">Notas</label>
        <textarea value={v.notas ?? ''} onChange={(e) => setV({ ...v, notas: e.target.value })} rows={2}
          onBlur={() => { if (sucioRef.current) guardar(false).catch(() => null) }}
          className="w-full px-3.5 py-3 rounded-xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] focus:border-[#0a6cdf] focus:outline-none" />
      </div>
      {sucio && (
        <button onClick={() => guardar().catch(() => null)} disabled={guardando} className="w-full py-3 rounded-xl bg-[#0a6cdf] text-white font-semibold flex items-center justify-center gap-2 disabled:opacity-50">
          {guardando && <Loader2 size={16} className="animate-spin" />} Guardar datos del envío
        </button>
      )}
    </section>
  )
})

// ─── Etiquetas ───────────────────────────────────────────────────────────────

type EstadoEtiqueta = { datos: DatosEtiqueta; impresa: boolean; cambios: string[] }

/** Datos de la etiqueta de cada paquete y si la impresa quedó desactualizada. */
function estadoEtiqueta(d: ShippingDespacho, item: ShippingItem, p: ShippingPaquete): EstadoEtiqueta {
  const datos = datosEtiqueta(d, item, p)
  return { datos, impresa: !!p.etiqueta_impresa_at, cambios: cambiosDesdeImpresion(p.etiqueta_datos as never, datos) }
}

/** Abre el menú de impresión (dentro del toque) y después registra lo impreso. */
function useImprimir() {
  const d = useContext(DespachoCtx)
  const { pedir, responder } = useContext(ConfirmarImpresionCtx)
  return (lista: DatosEtiqueta[]) => {
    if (!d || !lista.length) return
    // Se marca "impresa" recién cuando el encargado confirma que salió (el iPad no
    // distingue imprimir de cancelar). La pregunta se pide DESPUÉS del menú de impresión.
    const registro: RegistroEtiquetas = imprimirEtiquetas(lista, (salio) => responder(salio, registro))
    pedir(registro)
  }
}

/** "¿Salió?" en línea (en la tarjeta del paquete o en el resumen del ítem). */
function PreguntaSalio({ n }: { n: number }) {
  const { responder } = useContext(ConfirmarImpresionCtx)
  return (
    <div className="rounded-xl bg-[#e8f0fc] px-3 py-2.5 flex items-center gap-2 flex-wrap">
      <Printer size={16} className="text-[#0a6cdf] shrink-0" />
      <span className="flex-1 min-w-[10rem] text-sm font-semibold text-[#1d1d1f]">
        ¿Salió{n === 1 ? ' la etiqueta' : `ron las ${n} etiquetas`}?
      </span>
      <button type="button" onClick={() => responder(false)} className="px-3 py-2 rounded-lg bg-white text-[#3a3a3c] text-sm font-semibold active:scale-[0.98]">No salió</button>
      <button type="button" onClick={() => responder(true)} className="px-3 py-2 rounded-lg bg-[#0a6cdf] text-white text-sm font-semibold active:scale-[0.98]">Sí, salió</button>
    </div>
  )
}

const fmtHora = (s: string) =>
  new Date(s).toLocaleString('en-US', { timeZone: 'America/Chicago', month: '2-digit', day: '2-digit', hour: 'numeric', minute: '2-digit' })

/** Etiqueta de un paquete: código fijo, estado (impresa / desactualizada) e imprimir. */
function BotonEtiqueta({ p }: { p: ShippingPaquete }) {
  const d = useContext(DespachoCtx)
  const imprimir = useImprimir()
  const { pendientes } = useContext(ConfirmarImpresionCtx)
  const item = d?.items.find((i) => i.id === p.item_id)
  if (!d || !item) return null
  const preguntar = pendientes?.length === 1 && pendientes[0].paquete_id === p.id
  const e = estadoEtiqueta(d, item, p)
  const vieja = e.impresa && e.cambios.length > 0
  return (
    <div className="px-4 pt-1 space-y-2">
      <div className="flex items-center gap-2 flex-wrap text-sm">
        <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-[#3a3a3c] bg-[#f2f2f7] rounded-lg px-2 py-1">
          <Tag size={14} /> {codigoPaquete(p.id)}
        </span>
        {!e.impresa && <span className="text-[#6e6e73]">Etiqueta sin imprimir</span>}
        {e.impresa && !vieja && (
          <span className="text-emerald-700 font-medium">✓ Etiqueta impresa {fmtHora(p.etiqueta_impresa_at!)}</span>
        )}
      </div>
      {vieja && (
        <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          <AlertTriangle size={15} className="inline -mt-0.5 mr-1" />
          La etiqueta impresa quedó desactualizada (cambió {e.cambios.join(', ')}). Reimprimila y reemplazala.
        </p>
      )}
      {preguntar && <PreguntaSalio n={1} />}
      {!e.impresa && !p.fotos.length && (
        <p className="text-xs text-[#6e6e73]">Pegá la etiqueta en el paquete antes de sacarle la foto: así queda la prueba de qué caja es.</p>
      )}
      <button type="button" onClick={() => imprimir([e.datos])}
        className={clsx('w-full py-3 rounded-xl border font-semibold flex items-center justify-center gap-2 active:scale-[0.99]',
          vieja ? 'border-amber-400 bg-amber-100 text-amber-900' : 'border-[#b9d3f5] bg-[#e8f0fc] text-[#0a6cdf]')}>
        <Printer size={18} /> {e.impresa ? 'Reimprimir' : 'Imprimir'} etiqueta · Paquete {p.numero} de {p.total}
      </button>
    </div>
  )
}

/** Resumen de etiquetas del ítem + imprimir todas / solo las desactualizadas. */
function EtiquetasItem({ item }: { item: ShippingItem }) {
  const d = useContext(DespachoCtx)
  const imprimir = useImprimir()
  const { pendientes } = useContext(ConfirmarImpresionCtx)
  if (!d || !item.paquetes.length) return null
  const ids = new Set(item.paquetes.map((p) => p.id))
  const preguntar = !!pendientes && pendientes.length > 1 && pendientes.every((r) => ids.has(r.paquete_id))
  const estados = item.paquetes.map((p) => estadoEtiqueta(d, item, p))
  const sinImprimir = estados.filter((e) => !e.impresa)
  const viejas = estados.filter((e) => e.impresa && e.cambios.length > 0)
  const ok = estados.length - sinImprimir.length - viejas.length
  return (
    <div className="bg-white rounded-2xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] p-4 space-y-3">
      <div className="flex items-center gap-2 flex-wrap">
        <Tag size={18} className="text-[#0a6cdf]" />
        <span className="font-semibold text-[#1d1d1f]">Etiquetas</span>
        <span className="text-sm text-[#6e6e73]">{ok} de {estados.length} al día</span>
        {viejas.length > 0 && <span className="text-xs font-semibold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">{viejas.length} desactualizada{viejas.length === 1 ? '' : 's'}</span>}
        {sinImprimir.length > 0 && <span className="text-xs font-semibold text-[#3a3a3c] bg-[#f2f2f7] px-2 py-0.5 rounded-full">{sinImprimir.length} sin imprimir</span>}
      </div>
      {preguntar && <PreguntaSalio n={pendientes!.length} />}
      {!item.completo && (
        <p className="text-xs text-[#6e6e73]">Mientras el ítem esté abierto el total de paquetes puede cambiar. Lo más seguro: imprimir cada etiqueta al registrar el paquete y pegarla antes de la foto.</p>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        {viejas.length > 0 && (
          <button type="button" onClick={() => imprimir(viejas.map((e) => e.datos))}
            className="py-3 rounded-xl border border-amber-400 bg-amber-100 text-amber-900 font-semibold flex items-center justify-center gap-2 active:scale-[0.99]">
            <Printer size={18} /> Reimprimir desactualizadas ({viejas.length})
          </button>
        )}
        {item.completo && (
          <button type="button" onClick={() => imprimir(estados.map((e) => e.datos))}
            className="py-3 rounded-xl border border-[#b9d3f5] bg-[#e8f0fc] text-[#0a6cdf] font-semibold flex items-center justify-center gap-2 active:scale-[0.99]">
            <Printer size={18} /> Imprimir todas las del ítem ({estados.length})
          </button>
        )}
      </div>
    </div>
  )
}
