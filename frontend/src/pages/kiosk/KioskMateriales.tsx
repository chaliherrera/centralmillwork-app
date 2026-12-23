import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ChevronDown, ImageOff, Loader2, Package, Search } from 'lucide-react'
import clsx from 'clsx'
import { kioskMateriales, type MaterialRecibido, type Portada, type ProyectoMateriales } from '@/services/kioskMateriales'

// /kiosk/materiales — consulta de solo lectura para la estación final:
// proyecto (lista desplegable) → CM code o descripción → foto de la caja.

type Filtro = 'todos' | 'recibidos' | 'falta'
const FILTROS: [Filtro, string][] = [['todos', 'Todos'], ['recibidos', 'Recibidos'], ['falta', 'Falta recibir']]

const ESTADOS = {
  RECIBIDO: { texto: 'Recibido', clase: 'bg-[#e3f6e8] text-[#1b6e35]' },
  PARCIAL: { texto: 'Recibido parcial', clase: 'bg-[#fff0d6] text-[#8a4b00]' },
  PENDIENTE: { texto: 'Falta recibir', clase: 'bg-[#e9e9ee] text-[#48484d]' },
} as const

/** "hw 1" encuentra "HW-1": sin acentos, espacios, guiones ni comillas (el iPad pone “ ”). */
const normal = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[\s\-–—_'"“”‘’´`]/g, '')

const num = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 3 })

export default function KioskMateriales() {
  const nav = useNavigate()
  const [proyectoId, setProyectoId] = useState<number | null>(null)
  const [q, setQ] = useState('')
  const [filtro, setFiltro] = useState<Filtro>('todos')
  const [abierto, setAbierto] = useState<MaterialRecibido | null>(null)
  const scroll = useRef(0)

  const proyectos = useQuery({ queryKey: ['kiosk', 'materiales', 'proyectos'], queryFn: kioskMateriales.proyectos })
  const lista = useQuery({
    queryKey: ['kiosk', 'materiales', 'proyecto', proyectoId],
    queryFn: () => kioskMateriales.materiales(proyectoId!),
    enabled: proyectoId !== null,
    staleTime: 60_000,
    // Los links de las fotos vencen a la hora: se renuevan antes.
    refetchInterval: 30 * 60_000,
  })
  const fotos = lista.data?.fotos ?? {}

  const visibles = useMemo(() => {
    const t = normal(q)
    return (lista.data?.materiales ?? []).filter((m) =>
      (!t || normal(m.cm_code ?? '').includes(t) || normal(m.descripcion).includes(t))
      && (filtro === 'todos' || (filtro === 'recibidos' ? m.estado === 'RECIBIDO' : m.estado !== 'RECIBIDO')))
  }, [lista.data, q, filtro])

  // Al volver de la foto, la lista queda donde estaba.
  useEffect(() => { window.scrollTo(0, abierto ? 0 : scroll.current) }, [abierto])

  if (abierto) {
    return <VistaFoto m={abierto} volver={() => setAbierto(null)} />
  }

  const recientes = proyectos.data?.filter((p) => p.reciente) ?? []
  const demas = proyectos.data?.filter((p) => !p.reciente) ?? []

  return (
    <div className="apple-ui min-h-[100dvh] bg-[#f2f2f7] text-[#1d1d1f]">
      <Encabezado titulo="Materiales recibidos" volver={() => nav('/kiosk/home')} derecha="Solo consulta" />
      <main className="max-w-3xl mx-auto px-4 py-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <label htmlFor="proyecto" className="block text-sm font-semibold text-[#6e6e73] mb-1.5 ml-1">Proyecto</label>
        <div className="relative">
          <select
            id="proyecto"
            value={proyectoId ?? ''}
            disabled={!proyectos.data?.length}
            onChange={(e) => { setProyectoId(Number(e.target.value)); setQ(''); setFiltro('todos'); scroll.current = 0 }}
            className="w-full h-[58px] appearance-none rounded-2xl border border-black/10 bg-white pl-4 pr-12 text-lg font-semibold truncate focus:border-[#0a6cdf] focus:outline-none"
          >
            <option value="" disabled>{proyectos.isLoading ? 'Cargando proyectos…' : 'Elegí un proyecto'}</option>
            {recientes.length > 0 && <optgroup label="Con recepciones recientes">{recientes.map(opcion)}</optgroup>}
            {demas.length > 0 && <optgroup label="Todos los demás">{demas.map(opcion)}</optgroup>}
          </select>
          <ChevronDown size={22} className="absolute right-4 top-1/2 -translate-y-1/2 text-[#0a6cdf] pointer-events-none" />
        </div>

        {proyectos.isError && <Aviso texto="No se pudieron cargar los proyectos." reintentar={() => proyectos.refetch()} />}
        {proyectos.data?.length === 0 && <Aviso texto="Todavía no hay materiales para consultar." />}
        {!!proyectos.data?.length && proyectoId === null && <Aviso texto="Elegí un proyecto para ver sus materiales." />}

        {proyectoId !== null && (
          <>
            <label htmlFor="cm" className="block text-sm font-semibold text-[#6e6e73] mt-4 mb-1.5 ml-1">CM code</label>
            <div className="relative">
              <Search size={20} className="absolute left-4 top-1/2 -translate-y-1/2 text-[#8e8e93]" />
              <input
                id="cm" type="search" value={q} onChange={(e) => setQ(e.target.value)}
                autoComplete="off" autoCorrect="off" autoCapitalize="characters" spellCheck={false}
                placeholder="CM code o descripción"
                className="w-full h-[58px] rounded-2xl border border-black/10 bg-white pl-12 pr-4 text-lg focus:border-[#0a6cdf] focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap gap-2 mt-3">
              {FILTROS.map(([k, texto]) => (
                <button
                  key={k} onClick={() => setFiltro(k)} aria-pressed={filtro === k}
                  className={clsx('min-h-[46px] px-5 rounded-full font-semibold border',
                    filtro === k ? 'bg-[#0a6cdf] text-white border-[#0a6cdf]' : 'bg-white border-black/10')}
                >{texto}</button>
              ))}
            </div>

            {lista.isLoading && <div className="flex justify-center py-16"><Loader2 className="animate-spin text-[#0a6cdf]" /></div>}
            {lista.isError && !lista.data && <Aviso texto="No se pudieron cargar los materiales." reintentar={() => lista.refetch()} />}
            {lista.data && (
              <>
                <div className="text-sm text-[#6e6e73] mt-4 mb-2 ml-1">{visibles.length} {visibles.length === 1 ? 'material' : 'materiales'}</div>
                {visibles.length === 0 && <Aviso texto="No hay materiales con esa búsqueda." />}
                <div className="space-y-3">
                  {visibles.map((m) => (
                    <Tarjeta key={m.id} m={m} portada={fotos[m.oc_id]}
                      abrir={() => { scroll.current = window.scrollY; setAbierto(m) }} />
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </main>
    </div>
  )
}

const opcion = (p: ProyectoMateriales) => <option key={p.id} value={p.id}>{p.codigo} · {p.nombre}</option>

function Encabezado({ titulo, volver, derecha }: { titulo: string; volver: () => void; derecha: string }) {
  return (
    <header className="bg-white/80 backdrop-blur-xl backdrop-saturate-150 border-b border-black/[0.08] px-4 sm:px-6 py-3 flex items-center gap-3 sticky top-0 z-30 pt-[max(0.75rem,env(safe-area-inset-top))]">
      <button onClick={volver} className="p-2.5 -ml-1 rounded-full text-[#0a6cdf] hover:bg-black/5" aria-label="Volver">
        <ArrowLeft size={22} />
      </button>
      <Package className="text-[#0a6cdf] shrink-0" size={22} />
      <h1 className="font-semibold text-lg leading-tight min-w-0 flex-1 truncate">{titulo}</h1>
      <span className="text-sm text-[#6e6e73] shrink-0">{derecha}</span>
    </header>
  )
}

function Aviso({ texto, reintentar }: { texto: string; reintentar?: () => void }) {
  return (
    <div className="text-center text-[#6e6e73] py-14 px-4">
      <p>{texto}</p>
      {reintentar && <button onClick={reintentar} className="mt-3 min-h-[46px] px-5 rounded-full bg-[#0a6cdf] text-white font-semibold">Reintentar</button>}
    </div>
  )
}

/** Prueba la versión achicada; si no carga, la original; y si tampoco, lo dice en vez de quedar rota. */
function Foto({ src, respaldo, alt, clase }: { src: string | null; respaldo: string | null; alt: string; clase: string }) {
  const opciones = [...new Set([src, respaldo])].filter((u): u is string => !!u)
  const [intento, setIntento] = useState(0)
  useEffect(() => setIntento(0), [src, respaldo])
  const url = opciones[intento]
  if (!url) return <div className="w-full h-full min-h-[70px] flex flex-col items-center justify-center text-xs text-[#8e8e93] gap-1"><ImageOff size={20} />No cargó</div>
  return <img key={url} src={url} alt={alt} loading="lazy" decoding="async" onError={() => setIntento((n) => n + 1)} className={clase} />
}

function Datos({ m }: { m: MaterialRecibido }) {
  const e = ESTADOS[m.estado]
  return (
    <>
      <div className="min-w-0 flex-1">
        <div className="font-mono font-bold text-xl break-words">{m.cm_code ?? 'Sin CM code'}</div>
        <div className="text-[17px] leading-snug break-words">{m.descripcion}</div>
        <div className="text-sm text-[#6e6e73] mt-0.5">{[m.categoria, m.oc_numero].filter(Boolean).join(' · ')}</div>
        <span className={clsx('inline-block mt-2 px-3 py-1 rounded-full text-sm font-semibold', e.clase)}>{e.texto}</span>
      </div>
      <div className="text-right shrink-0 max-w-[34%]">
        <div className="font-bold text-lg">
          {m.cantidad_recibida !== null ? `${num(m.cantidad_recibida)} de ${num(m.cantidad_pedida)}` : num(m.cantidad_pedida)}
          {m.unidad && <span className="text-sm font-medium text-[#6e6e73]"> {m.unidad}</span>}
        </div>
        {m.cantidad_recibida === null && <div className="text-sm text-[#6e6e73]">Pedido</div>}
        {m.fecha && <div className="text-sm text-[#6e6e73]">Llegó {m.fecha}</div>}
      </div>
    </>
  )
}

function Tarjeta({ m, portada, abrir }: { m: MaterialRecibido; portada?: Portada; abrir: () => void }) {
  // Las fotos son de la orden: si este material no llegó, mostrarlas confundiría.
  const clase = 'w-full text-left bg-white rounded-2xl border border-black/[0.06] shadow-[0_1px_3px_rgba(0,0,0,0.05)] p-3.5 flex items-center gap-4'
  if (m.estado === 'PENDIENTE' || !portada) {
    return (
      <div className={clase}>
        <div className="w-32 h-32 shrink-0 rounded-xl border-2 border-dashed border-black/15 flex items-center justify-center text-sm text-[#6e6e73]">
          {m.estado === 'PENDIENTE' ? 'No llegó' : 'Sin foto'}
        </div>
        <Datos m={m} />
      </div>
    )
  }
  return (
    <button onClick={abrir} className={clsx(clase, 'active:scale-[0.99] transition')}>
      <div className="relative w-32 h-32 shrink-0 rounded-xl overflow-hidden bg-[#e5e5ea]">
        <Foto src={portada.mini} respaldo={portada.original} alt={`Foto de la orden ${m.oc_numero}`} clase="w-full h-full object-cover" />
        <span className="absolute right-1.5 bottom-1.5 bg-black/70 text-white text-xs font-semibold rounded-full px-2 py-0.5">
          {portada.cantidad} {portada.cantidad === 1 ? 'foto' : 'fotos'}
        </span>
      </div>
      <Datos m={m} />
    </button>
  )
}

function VistaFoto({ m, volver }: { m: MaterialRecibido; volver: () => void }) {
  const [n, setN] = useState(0)
  const consulta = useQuery({
    queryKey: ['kiosk', 'materiales', 'fotos', m.oc_id],
    queryFn: () => kioskMateriales.fotos(m.oc_id),
    staleTime: 30 * 60_000,
    gcTime: 30 * 60_000,
  })
  const fotos = consulta.data ?? []
  const i = Math.min(n, Math.max(0, fotos.length - 1))
  return (
    <div className="apple-ui min-h-[100dvh] bg-[#f2f2f7] text-[#1d1d1f]">
      <Encabezado titulo={m.cm_code ?? m.descripcion} volver={volver} derecha={fotos.length ? `Foto ${i + 1} de ${fotos.length}` : ''} />
      <main className="max-w-3xl mx-auto px-4 py-5 space-y-3">
        {consulta.isLoading && <div className="flex justify-center py-24"><Loader2 className="animate-spin text-[#0a6cdf]" /></div>}
        {consulta.isError && <Aviso texto="No se pudieron cargar las fotos." reintentar={() => consulta.refetch()} />}
        {consulta.data?.length === 0 && <Aviso texto="No se encontraron las fotos de esta orden." />}
        {fotos[i] && (
          <div className="rounded-2xl overflow-hidden bg-[#1d1d1f] flex items-center justify-center min-h-[40vh]">
            <Foto src={fotos[i].grande} respaldo={fotos[i].original} alt={`Foto ${i + 1} de la orden ${m.oc_numero}`} clase="w-full max-h-[62vh] object-contain" />
          </div>
        )}
        {fotos.length > 1 && (
          <div className="flex gap-2.5 overflow-x-auto p-1">
            {fotos.map((f, k) => (
              <button key={k} onClick={() => setN(k)} aria-label={`Foto ${k + 1}`} aria-pressed={k === i}
                className={clsx('w-24 h-20 shrink-0 rounded-xl overflow-hidden bg-[#e5e5ea] ring-offset-2', k === i && 'ring-[3px] ring-[#0a6cdf]')}>
                <Foto src={f.mini} respaldo={f.original} alt="" clase="w-full h-full object-cover" />
              </button>
            ))}
          </div>
        )}
        <div className="bg-white rounded-2xl border border-black/[0.06] p-4 flex items-center gap-4"><Datos m={m} /></div>
        <p className="text-sm text-[#6e6e73] px-1">
          Estas fotos son de toda la orden {m.oc_numero}: puede haber cajas de otros materiales.
        </p>
      </main>
    </div>
  )
}
