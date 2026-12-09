import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import {
  ArrowLeft, Plus, Check, CheckCircle2, Circle, Truck, Package, Loader2, Trash2,
  RotateCcw, FileText, Lock, AlertTriangle, ChevronDown, Camera,
} from 'lucide-react'
import { kioskShipping } from '@/services/kioskShipping'
import { FotoBoton, FotoGrid } from '@/components/kiosk/shipping/Fotos'
import type { ShippingDespacho, ShippingItem, ShippingPieza, ShippingFoto, ShippingDatosEnvio } from '@/types/shipping'

// /kiosk/shipping/:id — carga de un despacho.
// Layout adaptable:
//   · iPhone / Duo cerrado (angosto): una columna; arriba una tira de ítems.
//   · iPad / Duo abierto (≥768 px): ítems a la izquierda, trabajo a la derecha.

type Vista = { tipo: 'item'; id: number } | { tipo: 'nuevo' } | { tipo: 'camion' }

export default function KioskDespacho() {
  const { id: idStr } = useParams()
  const id = Number(idStr)
  const nav = useNavigate()
  const qc = useQueryClient()
  const key = ['kiosk', 'shipping', 'despacho', id]
  const { data: d, isLoading, isError } = useQuery({ queryKey: key, queryFn: () => kioskShipping.despacho(id), enabled: id > 0 })
  const refrescar = () => qc.invalidateQueries({ queryKey: key })

  const [vista, setVista] = useState<Vista | null>(null)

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

  // Vista inicial: el primer ítem sin terminar; si no hay ítems, "nuevo"; si todos están, camión.
  useEffect(() => {
    if (!d || vista) return
    const abierto = d.items.find((i) => !i.completo)
    if (abierto) setVista({ tipo: 'item', id: abierto.id })
    else if (d.items.length === 0) setVista({ tipo: 'nuevo' })
    else setVista({ tipo: 'camion' })
  }, [d, vista])

  // Si el ítem seleccionado se borró, volver a "nuevo".
  useEffect(() => {
    if (d && vista?.tipo === 'item' && !d.items.some((i) => i.id === vista.id)) setVista({ tipo: 'nuevo' })
  }, [d, vista])

  if (isLoading || !vista && !isError) {
    return <div className="min-h-[100dvh] flex items-center justify-center bg-gray-100"><Loader2 size={30} className="animate-spin text-forest-600" /></div>
  }
  if (isError || !d) {
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center gap-4 bg-gray-100 p-6 text-center">
        <AlertTriangle className="text-amber-500" size={36} />
        <p className="text-gray-700">No se pudo abrir el despacho.</p>
        <button className="btn-secondary" onClick={() => nav('/kiosk/shipping')}>Volver</button>
      </div>
    )
  }

  if (d.estado === 'cerrado') return <Navigate to={`/kiosk/shipping/${d.id}/documento`} replace />

  const itemSel = vista?.tipo === 'item' ? d.items.find((i) => i.id === vista.id) ?? null : null

  return (
    <div className="min-h-[100dvh] bg-gray-100 flex flex-col" style={{ '--hdr': `${altoHeader}px` } as React.CSSProperties}>
      <header ref={headerRef} className="bg-forest-700 text-white px-3 sm:px-5 py-3 flex items-center gap-3 shadow-md sticky top-0 z-30 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button onClick={() => nav('/kiosk/shipping')} className="p-2.5 rounded-xl hover:bg-forest-600" aria-label="Volver">
          <ArrowLeft size={22} />
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="font-mono font-bold text-lg text-gold-300">{d.proyecto_codigo_corto}</span>
            <span className="font-mono text-xs text-forest-300">{d.numero}</span>
          </div>
          <div className="text-sm text-forest-200 truncate">{d.proyecto_nombre}</div>
        </div>
        <div className="hidden sm:flex items-center gap-3 text-xs text-forest-200 shrink-0">
          <span><b className="text-white text-base">{d.resumen.items_completos}/{d.resumen.items}</b> ítems</span>
          <span><b className="text-white text-base">{d.resumen.piezas}</b> filas</span>
          <span><b className="text-white text-base">{d.resumen.fotos}</b> fotos</span>
        </div>
      </header>

      <div className="flex-1 md:flex md:min-h-0">
        {/* Lista lateral (iPad / Duo abierto) */}
        <aside className="hidden md:flex md:flex-col w-60 lg:w-80 shrink-0 bg-white border-r border-gray-200 md:sticky md:top-[var(--hdr)] md:h-[calc(100dvh-var(--hdr))]">
          <div className="p-3 flex-1 overflow-y-auto space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-gray-400 px-2 pt-1 pb-1">Ítems</div>
            {d.items.map((it) => (
              <BotonItem key={it.id} it={it} activo={vista?.tipo === 'item' && vista.id === it.id} onClick={() => setVista({ tipo: 'item', id: it.id })} />
            ))}
            <button
              onClick={() => setVista({ tipo: 'nuevo' })}
              className={clsx('w-full flex items-center gap-2 px-3 py-3 rounded-xl border-2 border-dashed font-semibold text-sm transition',
                vista?.tipo === 'nuevo' ? 'border-forest-500 bg-forest-50 text-forest-700' : 'border-gray-300 text-gray-600 hover:border-forest-400')}
            >
              <Plus size={18} /> Nuevo ítem
            </button>
          </div>
          <div className="p-3 border-t border-gray-100">
            <BotonCamion d={d} activo={vista?.tipo === 'camion'} onClick={() => setVista({ tipo: 'camion' })} />
          </div>
        </aside>

        {/* Tira de ítems (iPhone / Duo cerrado) */}
        <div className="md:hidden bg-white border-b border-gray-200 sticky top-[var(--hdr)] z-20">
          <div className="flex gap-2 overflow-x-auto px-3 py-2.5 no-scrollbar">
            {d.items.map((it) => (
              <button
                key={it.id}
                onClick={() => setVista({ tipo: 'item', id: it.id })}
                className={clsx('shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-full border-2 text-sm font-semibold',
                  vista?.tipo === 'item' && vista.id === it.id ? 'border-forest-600 bg-forest-600 text-white'
                    : it.completo ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-gray-200 text-gray-700')}
              >
                {it.completo ? <CheckCircle2 size={15} /> : <Circle size={15} />} {it.numero_item}
              </button>
            ))}
            <button
              onClick={() => setVista({ tipo: 'nuevo' })}
              className={clsx('shrink-0 flex items-center gap-1 px-3 py-2 rounded-full border-2 border-dashed text-sm font-semibold',
                vista?.tipo === 'nuevo' ? 'border-forest-600 text-forest-700 bg-forest-50' : 'border-gray-300 text-gray-600')}
            >
              <Plus size={15} /> Ítem
            </button>
            <button
              onClick={() => setVista({ tipo: 'camion' })}
              className={clsx('shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-full border-2 text-sm font-semibold',
                vista?.tipo === 'camion' ? 'border-gold-500 bg-gold-500 text-white' : 'border-gold-300 text-gold-700')}
            >
              <Truck size={15} /> Camión
            </button>
          </div>
        </div>

        <main className="flex-1 min-w-0 px-3 sm:px-5 lg:px-8 py-4 sm:py-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <div className="max-w-3xl mx-auto">
            {vista?.tipo === 'nuevo' && (
              <NuevoItem d={d} onCreado={async (itemId) => { await refrescar(); setVista({ tipo: 'item', id: itemId }) }} />
            )}
            {vista?.tipo === 'item' && itemSel && (
              <ItemEditor
                key={itemSel.id}
                item={itemSel}
                onCambio={refrescar}
                onTerminado={async () => {
                  const r = await qc.fetchQuery({ queryKey: key, queryFn: () => kioskShipping.despacho(id) })
                  const sig = r.items.find((i) => !i.completo)
                  setVista(sig ? { tipo: 'item', id: sig.id } : { tipo: 'nuevo' })
                }}
              />
            )}
            {vista?.tipo === 'camion' && <CamionYCierre d={d} onCambio={refrescar} />}
          </div>
        </main>
      </div>
    </div>
  )
}

// ─── Lista ───────────────────────────────────────────────────────────────────

function BotonItem({ it, activo, onClick }: { it: ShippingItem; activo: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={clsx('w-full text-left flex items-center gap-3 px-3 py-2.5 rounded-xl border-2 transition',
        activo ? 'border-forest-600 bg-forest-50' : 'border-transparent hover:bg-gray-50')}
    >
      {it.completo
        ? <CheckCircle2 size={22} className="text-emerald-600 shrink-0" />
        : <Circle size={22} className="text-gray-300 shrink-0" />}
      <div className="min-w-0 flex-1">
        <div className="font-semibold text-gray-900">Ítem {it.numero_item}</div>
        <div className="text-xs text-gray-500 truncate">
          {it.nombre_item ? `${it.nombre_item} · ` : ''}{it.piezas.length} fila{it.piezas.length === 1 ? '' : 's'}
          {it.piezas_sin_foto > 0 && <span className="text-amber-600"> · {it.piezas_sin_foto} sin foto</span>}
        </div>
      </div>
    </button>
  )
}

function BotonCamion({ d, activo, onClick }: { d: ShippingDespacho; activo: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={clsx('w-full flex items-center gap-3 px-3 py-3 rounded-xl border-2 text-left transition',
        activo ? 'border-gold-500 bg-gold-50' : 'border-gray-200 hover:border-gold-400')}
    >
      <Truck size={22} className={d.items_completos ? 'text-gold-600' : 'text-gray-400'} />
      <div className="min-w-0 flex-1">
        <div className="font-semibold text-gray-900 text-sm">Camión, carga y cierre</div>
        <div className="text-xs text-gray-500">{d.fotos_camion.length + d.fotos_carga.length} fotos · {d.puede_cerrar ? 'listo para cerrar' : `${d.faltan.length} pendiente(s)`}</div>
      </div>
    </button>
  )
}

// ─── Nuevo ítem ──────────────────────────────────────────────────────────────

function NuevoItem({ d, onCreado }: { d: ShippingDespacho; onCreado: (itemId: number) => void }) {
  const [numero, setNumero] = useState('')
  const [nombre, setNombre] = useState('')
  const [opId, setOpId] = useState<number | null>(null)
  const [guardando, setGuardando] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const sugeridos = useQuery({
    queryKey: ['kiosk', 'shipping', 'sugeridos', d.proyecto_id],
    queryFn: () => kioskShipping.itemsSugeridos(d.proyecto_id),
  })
  const cargados = new Set(d.items.map((i) => i.numero_item.toLowerCase()))
  const pendientes = (sugeridos.data ?? []).filter((s) => !cargados.has(s.numero_item.toLowerCase()))

  const crear = async (num: string, nom: string | null, op: number | null) => {
    if (!num.trim()) { inputRef.current?.focus(); return }
    setGuardando(true)
    try {
      const r = await kioskShipping.agregarItem(d.id, { numero_item: num.trim(), nombre_item: nom?.trim() || null, op_id: op })
      onCreado(r.item_id)
    } catch { /* el interceptor muestra el error */ } finally { setGuardando(false) }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-gray-900">Nuevo ítem</h1>
        <p className="text-sm text-gray-500">
          {d.items.length === 0 ? 'Empezá por el primer ítem que se carga.' : 'Seguí con el próximo ítem del proyecto.'}
          {d.items.length > 0 && d.items_completos && ' Si ya cargaste todos, pasá a “Camión”.'}
        </p>
      </div>

      <div className="bg-white rounded-2xl border-2 border-gray-200 p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,180px)_1fr] gap-3">
          <div>
            <label className="block text-sm font-medium text-gray-600 mb-1.5">Número de ítem</label>
            <input
              ref={inputRef}
              autoFocus
              value={numero}
              onChange={(e) => { setNumero(e.target.value); setOpId(null) }}
              onKeyDown={(e) => { if (e.key === 'Enter') void crear(numero, nombre, opId) }}
              inputMode="text"
              autoCapitalize="characters"
              autoCorrect="off"
              placeholder="Ej: 10"
              className="w-full px-4 py-4 rounded-2xl border-2 border-gray-200 text-2xl font-bold text-center tracking-wide focus:border-forest-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-600 mb-1.5">Nombre <span className="text-gray-400 font-normal">(opcional)</span></label>
            <input
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void crear(numero, nombre, opId) }}
              placeholder="Ej: Reception desk"
              className="w-full px-4 py-4 rounded-2xl border-2 border-gray-200 text-lg focus:border-forest-500 focus:outline-none"
            />
          </div>
        </div>
        <button
          onClick={() => void crear(numero, nombre, opId)}
          disabled={guardando || !numero.trim()}
          className="w-full py-4 rounded-2xl bg-gold-500 text-white font-bold text-lg flex items-center justify-center gap-2 active:scale-[0.99] disabled:opacity-40"
        >
          {guardando ? <Loader2 className="animate-spin" size={20} /> : <Plus size={20} />} Empezar ítem
        </button>
      </div>

      {/* Herencia E2E: ítems que producción ya conoce para este proyecto */}
      {pendientes.length > 0 && (
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-gray-400 mb-2 px-1">Ítems del proyecto en producción — tocá uno para empezarlo</div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
            {pendientes.map((s) => (
              <button
                key={s.op_id}
                disabled={guardando}
                onClick={() => void crear(s.numero_item, s.nombre_item, s.op_id)}
                className="text-left p-3 rounded-xl bg-white border-2 border-gray-200 hover:border-forest-400 active:scale-[0.98] transition disabled:opacity-50"
              >
                <div className="font-bold text-forest-700">Ítem {s.numero_item}</div>
                <div className="text-xs text-gray-500 truncate">{s.nombre_item ?? (s.estacion_actual ? `en ${s.estacion_actual}` : s.status)}</div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Editor de ítem ──────────────────────────────────────────────────────────

function ItemEditor({ item, onCambio, onTerminado }: { item: ShippingItem; onCambio: () => Promise<unknown>; onTerminado: () => void }) {
  const [agregando, setAgregando] = useState(item.piezas.length === 0)
  const [ultimaCreada, setUltimaCreada] = useState<number | null>(null)
  const [terminando, setTerminando] = useState(false)

  const terminar = async () => {
    setTerminando(true)
    try {
      await kioskShipping.completarItem(item.id, true)
      toast.success(`Ítem ${item.numero_item} terminado`)
      await onCambio()
      onTerminado()
    } catch { /* toast del interceptor */ } finally { setTerminando(false) }
  }
  const reabrir = async () => {
    await kioskShipping.completarItem(item.id, false).catch(() => null)
    await onCambio()
  }
  const borrarItem = async () => {
    if (!confirm(`¿Borrar el ítem ${item.numero_item} con sus ${item.piezas.length} fila(s) y fotos?`)) return
    await kioskShipping.eliminarItem(item.id).catch(() => null)
    await onCambio()
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold text-gray-900">Ítem {item.numero_item}</h1>
          {item.nombre_item && <p className="text-gray-500">{item.nombre_item}</p>}
        </div>
        {item.completo
          ? <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-100 text-emerald-800 text-sm font-semibold"><Lock size={14} /> Terminado</span>
          : <button onClick={borrarItem} className="p-2.5 rounded-xl text-gray-400 hover:text-red-600 hover:bg-red-50" aria-label="Borrar ítem"><Trash2 size={20} /></button>}
      </div>

      {/* Encabezado de columnas en pantallas anchas */}
      {item.piezas.length > 0 && (
        <div className="hidden sm:grid grid-cols-[2.5rem_1fr_1fr_4rem] gap-3 px-4 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
          <span>#</span><span>Mueble</span><span>Pieza</span><span className="text-center">Cant.</span>
        </div>
      )}

      <div className="space-y-3">
        {item.piezas.map((p, i) => (
          <FilaPieza
            key={p.id}
            n={i + 1}
            p={p}
            bloqueada={item.completo}
            destacar={p.id === ultimaCreada && p.fotos.length === 0}
            onCambio={onCambio}
          />
        ))}
      </div>

      {!item.completo && (agregando
        ? <NuevaFila
            itemId={item.id}
            sugerencia={item.piezas.at(-1)?.mueble ?? ''}
            onCreada={async (pid) => { setUltimaCreada(pid); setAgregando(false); await onCambio() }}
            onCancelar={item.piezas.length ? () => setAgregando(false) : undefined}
          />
        : <button
            onClick={() => setAgregando(true)}
            className="w-full py-4 rounded-2xl border-2 border-dashed border-forest-300 text-forest-700 font-semibold flex items-center justify-center gap-2 bg-white hover:bg-forest-50 active:scale-[0.99]"
          >
            <Plus size={22} /> Agregar fila (mueble + pieza)
          </button>)}

      {/* Barra de acción: ✓ terminar ítem */}
      <div className="sticky bottom-0 -mx-3 sm:mx-0 px-3 sm:px-0 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-gradient-to-t from-gray-100 via-gray-100 to-transparent">
        {item.completo ? (
          <button onClick={reabrir} className="w-full py-3.5 rounded-2xl border-2 border-gray-300 bg-white text-gray-700 font-semibold flex items-center justify-center gap-2">
            <RotateCcw size={18} /> Reabrir ítem para corregir
          </button>
        ) : (
          <>
            {!item.puede_completar && item.piezas.length > 0 && (
              <p className="text-center text-sm text-amber-700 mb-2">Falta foto en {item.piezas_sin_foto} fila{item.piezas_sin_foto === 1 ? '' : 's'}.</p>
            )}
            <button
              onClick={terminar}
              disabled={!item.puede_completar || terminando}
              className="w-full py-4 rounded-2xl bg-emerald-600 text-white font-bold text-lg flex items-center justify-center gap-2 shadow-lg active:scale-[0.99] disabled:opacity-40 disabled:shadow-none"
            >
              {terminando ? <Loader2 size={22} className="animate-spin" /> : <Check size={24} strokeWidth={3} />} Terminar ítem {item.numero_item}
            </button>
          </>
        )}
      </div>
    </div>
  )
}

function FilaPieza({ n, p, bloqueada, destacar, onCambio }: { n: number; p: ShippingPieza; bloqueada: boolean; destacar: boolean; onCambio: () => Promise<unknown> }) {
  const [subiendo, setSubiendo] = useState(false)
  const [abierta, setAbierta] = useState(p.fotos.length === 0)
  const ok = p.fotos.length > 0

  useEffect(() => { if (p.fotos.length === 0) setAbierta(true) }, [p.fotos.length])

  const subir = async (files: File[]) => {
    setSubiendo(true)
    let okCount = 0
    for (const f of files) {
      try { await kioskShipping.fotoPieza(p.id, f); okCount++ } catch { /* toast */ }
    }
    if (okCount) await onCambio()
    setSubiendo(false)
  }
  const borrarFoto = async (f: ShippingFoto) => {
    if (!confirm('¿Borrar esta foto?')) return
    await kioskShipping.eliminarFoto(f.id).catch(() => null)
    await onCambio()
  }
  const borrarFila = async () => {
    if (!confirm(`¿Borrar la fila “${p.mueble} — ${p.pieza}”?`)) return
    await kioskShipping.eliminarPieza(p.id).catch(() => null)
    await onCambio()
  }

  return (
    <div className={clsx('bg-white rounded-2xl border-2 overflow-hidden', ok ? 'border-gray-200' : 'border-amber-300')}>
      <button
        type="button"
        onClick={() => setAbierta((v) => !v)}
        className="w-full text-left grid grid-cols-[2.5rem_1fr_auto] sm:grid-cols-[2.5rem_1fr_1fr_4rem_auto] gap-x-3 gap-y-0.5 items-center px-4 py-3"
      >
        <span className={clsx('w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold',
          ok ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700')}>
          {ok ? <Check size={16} strokeWidth={3} /> : n}
        </span>
        {/* En el teléfono mueble/pieza van apilados; en anchas, en columnas */}
        <span className="min-w-0 sm:contents">
          <span className="block font-semibold text-gray-900 truncate sm:whitespace-normal sm:break-words">{p.mueble}</span>
          <span className="block text-gray-600 truncate sm:whitespace-normal sm:break-words sm:text-gray-900 sm:font-medium">{p.pieza}{p.cantidad > 1 && <span className="sm:hidden text-gray-400"> · ×{p.cantidad}</span>}</span>
          <span className="hidden sm:block text-center font-semibold tabular-nums">{p.cantidad}</span>
        </span>
        <span className="flex items-center gap-1.5 text-xs text-gray-500">
          {p.fotos.length > 0 && <span className="inline-flex items-center gap-1 tabular-nums">{p.fotos.length} <Camera size={14} /></span>}
          <ChevronDown size={18} className={clsx('transition', abierta && 'rotate-180')} />
        </span>
      </button>

      {abierta && (
        <div className="px-4 pb-4 space-y-3 border-t border-gray-100 pt-3">
          {p.notas && <p className="text-sm text-gray-600 italic">{p.notas}</p>}
          {p.fotos.length === 0 && !bloqueada && (
            <FotoBoton onFiles={subir} subiendo={subiendo} destacar={destacar} label="Tomar foto para cerrar la fila" />
          )}
          {p.fotos.length > 0 && (
            <FotoGrid
              fotos={p.fotos}
              onBorrar={bloqueada ? undefined : borrarFoto}
              agregar={!bloqueada && <FotoBoton variante="tile" onFiles={subir} subiendo={subiendo} label="Otra foto" />}
            />
          )}
          {!bloqueada && (
            <div className="flex justify-end">
              <button onClick={borrarFila} className="text-sm text-gray-400 hover:text-red-600 inline-flex items-center gap-1 px-2 py-1.5">
                <Trash2 size={15} /> Borrar fila
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function NuevaFila({ itemId, sugerencia, onCreada, onCancelar }: { itemId: number; sugerencia: string; onCreada: (piezaId: number) => void; onCancelar?: () => void }) {
  const [mueble, setMueble] = useState(sugerencia)
  const [pieza, setPieza] = useState('')
  const [cantidad, setCantidad] = useState(1)
  const [guardando, setGuardando] = useState(false)
  const piezaRef = useRef<HTMLInputElement>(null)
  const muebleRef = useRef<HTMLInputElement>(null)

  useEffect(() => { (sugerencia ? piezaRef : muebleRef).current?.focus() }, [sugerencia])

  const guardar = async () => {
    if (guardando) return
    if (!mueble.trim()) { muebleRef.current?.focus(); return }
    if (!pieza.trim()) { piezaRef.current?.focus(); return }
    setGuardando(true)
    try {
      const r = await kioskShipping.agregarPieza(itemId, { mueble: mueble.trim(), pieza: pieza.trim(), cantidad })
      onCreada(r.pieza_id)
    } catch { /* toast */ } finally { setGuardando(false) }
  }

  return (
    <div className="bg-white rounded-2xl border-2 border-forest-400 p-4 space-y-3 shadow-sm">
      <div className="text-sm font-semibold text-forest-700">Nueva fila</div>
      <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_7rem] gap-3">
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">Mueble</label>
          <input ref={muebleRef} value={mueble} onChange={(e) => setMueble(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') piezaRef.current?.focus() }}
            placeholder="Ej: Base cabinet B1" enterKeyHint="next"
            className="w-full px-4 py-3.5 rounded-xl border-2 border-gray-200 text-lg focus:border-forest-500 focus:outline-none" />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">Pieza</label>
          <input ref={piezaRef} value={pieza} onChange={(e) => setPieza(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void guardar() }}
            placeholder="Ej: Puerta izquierda" enterKeyHint="done"
            className="w-full px-4 py-3.5 rounded-xl border-2 border-gray-200 text-lg focus:border-forest-500 focus:outline-none" />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">Cantidad</label>
          <div className="flex items-stretch rounded-xl border-2 border-gray-200 overflow-hidden h-[3.6rem]">
            <button type="button" onClick={() => setCantidad((c) => Math.max(1, c - 1))} className="px-3 text-xl font-bold text-gray-500 active:bg-gray-100">−</button>
            <input value={cantidad} inputMode="numeric"
              onChange={(e) => setCantidad(Math.max(1, Math.min(9999, parseInt(e.target.value.replace(/\D/g, ''), 10) || 1)))}
              className="w-full min-w-0 text-center text-lg font-bold focus:outline-none" />
            <button type="button" onClick={() => setCantidad((c) => Math.min(9999, c + 1))} className="px-3 text-xl font-bold text-gray-500 active:bg-gray-100">+</button>
          </div>
        </div>
      </div>
      <div className="flex gap-2">
        {onCancelar && (
          <button onClick={onCancelar} className="px-5 py-3.5 rounded-xl border-2 border-gray-200 text-gray-600 font-semibold">Cancelar</button>
        )}
        <button onClick={guardar} disabled={guardando}
          className="flex-1 py-3.5 rounded-xl bg-forest-700 text-white font-semibold flex items-center justify-center gap-2 active:scale-[0.99] disabled:opacity-50">
          {guardando ? <Loader2 size={18} className="animate-spin" /> : <Plus size={18} />} Agregar fila — después, la foto
        </button>
      </div>
    </div>
  )
}

// ─── Camión, carga y cierre ──────────────────────────────────────────────────

function CamionYCierre({ d, onCambio }: { d: ShippingDespacho; onCambio: () => Promise<unknown> }) {
  const nav = useNavigate()
  const [subiendo, setSubiendo] = useState<null | 'camion' | 'carga'>(null)
  const [cerrando, setCerrando] = useState(false)
  const datosRef = useRef<DatosEnvioHandle>(null)
  const qc = useQueryClient()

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

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Camión, carga y cierre</h1>
        {!d.items_completos && (
          <p className="mt-1 text-sm text-amber-700 flex items-center gap-1.5">
            <AlertTriangle size={16} /> Primero terminá todos los ítems ({d.resumen.items_completos}/{d.resumen.items}).
          </p>
        )}
      </div>

      <SeccionFotos
        icono={<Truck size={20} className="text-gold-600" />}
        titulo="El camión"
        ayuda="De afuera: el camión entero y la patente visible."
        fotos={d.fotos_camion}
        subiendo={subiendo === 'camion'}
        disabled={!d.items_completos}
        onFiles={subir('camion')}
        onBorrar={borrar}
      />
      <SeccionFotos
        icono={<Package size={20} className="text-gold-600" />}
        titulo="Los paquetes dentro del camión"
        ayuda="La carga acomodada y sujeta, desde la puerta y de cerca."
        fotos={d.fotos_carga}
        subiendo={subiendo === 'carga'}
        disabled={!d.items_completos}
        onFiles={subir('carga')}
        onBorrar={borrar}
      />

      <DatosEnvio ref={datosRef} d={d} onCambio={onCambio} />

      <div className="bg-white rounded-2xl border-2 border-gray-200 p-4 sm:p-5 space-y-3">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
          {[['Ítems', d.resumen.items], ['Filas', d.resumen.piezas], ['Unidades', d.resumen.unidades], ['Fotos', d.resumen.fotos]].map(([k, v]) => (
            <div key={k} className="rounded-xl bg-gray-50 py-2">
              <div className="text-2xl font-bold text-forest-700 tabular-nums">{v}</div>
              <div className="text-[11px] uppercase tracking-wider text-gray-500 font-semibold">{k}</div>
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
            className="sm:w-auto py-3.5 px-5 rounded-2xl border-2 border-gray-200 text-gray-700 font-semibold flex items-center justify-center gap-2"
          >
            <FileText size={18} /> Vista previa del documento
          </button>
          <button
            onClick={cerrar}
            disabled={!d.puede_cerrar || cerrando}
            className="flex-1 py-4 rounded-2xl bg-gold-500 text-white font-bold text-lg flex items-center justify-center gap-2 shadow-lg active:scale-[0.99] disabled:opacity-40 disabled:shadow-none"
          >
            {cerrando ? <Loader2 size={20} className="animate-spin" /> : <Lock size={20} />} Cerrar despacho
          </button>
        </div>
      </div>
    </div>
  )
}

function SeccionFotos({ icono, titulo, ayuda, fotos, subiendo, disabled, onFiles, onBorrar }: {
  icono: React.ReactNode; titulo: string; ayuda: string; fotos: ShippingFoto[]
  subiendo: boolean; disabled: boolean; onFiles: (f: File[]) => void; onBorrar: (f: ShippingFoto) => void
}) {
  return (
    <section className={clsx('bg-white rounded-2xl border-2 p-4 sm:p-5 space-y-3', fotos.length ? 'border-gray-200' : 'border-amber-200')}>
      <div className="flex items-center gap-2">
        {icono}
        <h2 className="font-semibold text-gray-900 flex-1">{titulo}</h2>
        {fotos.length > 0 && <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-1 rounded-full">{fotos.length} foto{fotos.length === 1 ? '' : 's'}</span>}
      </div>
      <p className="text-sm text-gray-500 -mt-1">{ayuda}</p>
      {fotos.length === 0
        ? <FotoBoton onFiles={onFiles} subiendo={subiendo} disabled={disabled} />
        : <FotoGrid fotos={fotos} onBorrar={onBorrar} agregar={<FotoBoton variante="tile" onFiles={onFiles} subiendo={subiendo} disabled={disabled} label="Otra foto" />} />}
    </section>
  )
}

interface DatosEnvioHandle { guardarPendiente: () => Promise<void> }

const DatosEnvio = forwardRef<DatosEnvioHandle, { d: ShippingDespacho; onCambio: () => Promise<unknown> }>(function DatosEnvio({ d, onCambio }, ref) {
  const inicial = useMemo<ShippingDatosEnvio>(() => ({
    destino: d.destino, transportista: d.transportista ?? '', chofer: d.chofer ?? '',
    patente: d.patente ?? '', precinto: d.precinto ?? '', bol: d.bol ?? '', notas: d.notas ?? '',
  }), [d.destino, d.transportista, d.chofer, d.patente, d.precinto, d.bol, d.notas])
  const [v, setV] = useState<ShippingDatosEnvio>(inicial)
  const [guardando, setGuardando] = useState(false)
  const sucio = JSON.stringify(v) !== JSON.stringify(inicial)
  // Solo se re-sincroniza con el servidor si no hay nada tipeado sin guardar
  // (sacar una foto refresca el despacho y no debe borrar lo escrito).
  const sucioRef = useRef(sucio)
  sucioRef.current = sucio
  useEffect(() => { if (!sucioRef.current) setV(inicial) }, [inicial])

  const guardar = async (aviso = true) => {
    setGuardando(true)
    try {
      await kioskShipping.actualizarDatos(d.id, v)
      await onCambio()
      if (aviso) toast.success('Datos guardados')
    } finally { setGuardando(false) }
  }
  // Al cerrar el despacho se guarda primero lo pendiente (si falla, no se cierra).
  useImperativeHandle(ref, () => ({ guardarPendiente: async () => { if (sucio) await guardar(false) } }))
  const campo = (k: keyof ShippingDatosEnvio, label: string, ph: string) => (
    <div>
      <label className="block text-xs font-medium text-gray-500 mb-1">{label}</label>
      <input value={(v[k] as string) ?? ''} onChange={(e) => setV({ ...v, [k]: e.target.value })} placeholder={ph}
        className="w-full px-3.5 py-3 rounded-xl border-2 border-gray-200 focus:border-forest-500 focus:outline-none" />
    </div>
  )

  return (
    <section className="bg-white rounded-2xl border-2 border-gray-200 p-4 sm:p-5 space-y-3">
      <h2 className="font-semibold text-gray-900">Datos del envío <span className="text-gray-400 font-normal text-sm">(opcional)</span></h2>
      <div>
        <label className="block text-xs font-medium text-gray-500 mb-1">Destino</label>
        <div className="grid grid-cols-2 gap-2">
          {([['cliente', 'Al cliente'], ['instaladores', 'A instaladores']] as const).map(([val, lbl]) => (
            <button key={val} type="button" onClick={() => setV({ ...v, destino: v.destino === val ? null : val })}
              className={clsx('py-3 rounded-xl border-2 font-semibold', v.destino === val ? 'border-forest-600 bg-forest-50 text-forest-800' : 'border-gray-200 text-gray-600')}>
              {lbl}
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {campo('transportista', 'Transportista', 'Empresa')}
        {campo('chofer', 'Chofer', 'Nombre')}
        {campo('patente', 'Patente', 'Placa del camión')}
        {campo('precinto', 'Precinto', 'N° de sello')}
        {campo('bol', 'BOL', 'N° de BOL')}
      </div>
      <div>
        <label className="block text-xs font-medium text-gray-500 mb-1">Notas</label>
        <textarea value={v.notas ?? ''} onChange={(e) => setV({ ...v, notas: e.target.value })} rows={2}
          className="w-full px-3.5 py-3 rounded-xl border-2 border-gray-200 focus:border-forest-500 focus:outline-none" />
      </div>
      {sucio && (
        <button onClick={() => guardar().catch(() => null)} disabled={guardando} className="w-full py-3 rounded-xl bg-forest-700 text-white font-semibold flex items-center justify-center gap-2 disabled:opacity-50">
          {guardando && <Loader2 size={16} className="animate-spin" />} Guardar datos del envío
        </button>
      )}
    </section>
  )
})
