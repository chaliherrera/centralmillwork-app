import { Fragment, useEffect, useMemo, useState } from 'react'
import { Users, Layers, ClipboardList, Plus, X, Loader2, Trash2, Gauge, Check, FolderKanban, Activity, AlertTriangle, Wallet, Lock, LockOpen, FlaskConical, Package, Wrench, CalendarClock, ChevronUp, ChevronDown, GripVertical, Split, MoreHorizontal, Flag, Pin, BarChart3 } from 'lucide-react'
import toast from 'react-hot-toast'
import { ingenieriaService, type IngProyecto, type IngTarea, type TareaInput, type IngPlan, type IngTareaPlan, type IngArista, type IngCarga, type IngTareaCelda, type InstalacionDetalle } from '@/services/ingenieria'
import MapaEtapas from '@/components/modules/ingenieria/MapaEtapas'
import CronogramaCliente, { ganttDesdePlan } from '@/components/schedule/CronogramaCliente'
import CambiarIngeniero from '@/components/modules/ingenieria/CambiarIngeniero'
import CronogramaPM from '@/components/schedule/CronogramaPM'

// Rediseño Apple-native del cronograma PM (handoff design_handoff_cronograma_pm).
// Flag para volver a la vista anterior al instante si hace falta.
const USA_CRONO_NUEVO = true

// ─────────────────────────────────────────────────────────────────────────────
// Plan de Ingeniería — réplica de la estructura del Master.Sched (Smartsheet):
// el PROYECTO agrupa las tareas (por fase), y cada tarea tiene un responsable.
// Vista secundaria: carga por ingeniero (agenda tipo Gantt).
// ─────────────────────────────────────────────────────────────────────────────

const MES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']
const DAY = 86400000
const d = (iso: string) => new Date(iso + 'T00:00:00')
const mondayOf = (dt: Date) => { const x = new Date(dt); const wd = (x.getDay() + 6) % 7; x.setDate(x.getDate() - wd); x.setHours(0, 0, 0, 0); return x }
const fmtD = (iso: string | null) => iso ? `${d(iso).getDate()} ${MES[d(iso).getMonth()]}` : '—'
const shortProj = (p: string | null) => (p || '—').replace(/^\s*(\d{2}-\d{3})\s*/, '$1 · ')
const PAL = ['#2563eb', '#0d9488', '#ea580c', '#7c3aed', '#059669', '#db2777', '#ca8a04', '#4f46e5', '#0891b2', '#dc2626', '#65a30d', '#9333ea']
// Orden de la FILA en la lista/Gantt: manda orden_visual (persistido por el drag
// visual); si falta, se cae a la fecha temprana + id. Las FECHAS de las barras no
// dependen de esto (las decide el CPM) — esto solo ordena las filas.
const cmpOrden = (a: IngTareaPlan, b: IngTareaPlan) => {
  const oa = a.orden_visual, ob = b.orden_visual
  if (oa != null && ob != null && oa !== ob) return oa - ob
  if (oa != null && ob == null) return -1
  if (oa == null && ob != null) return 1
  const ka = a.early_start || a.fecha_inicio || '9999-12-31', kb = b.early_start || b.fecha_inicio || '9999-12-31'
  return ka < kb ? -1 : ka > kb ? 1 : a.id - b.id
}

// Tokens Apple compartidos por las vistas Disponibilidad / Carga (mismo look que el
// Cronograma PM y el Lookahead). Se inyectan con <style> y se aplican vía .lk-root/.lk-card.
const ACC = '#0a6cdf'
const SCHED_CSS = `
.lk-root{font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text','Helvetica Neue',Helvetica,Arial,sans-serif;letter-spacing:-0.01em;color:#1d1d1f;font-variant-numeric:tabular-nums;}
.lk-card{background:#fff;border-radius:16px;box-shadow:0 0 0 .5px rgba(0,0,0,.06),0 1px 3px rgba(0,0,0,.05);overflow:hidden;}
.lk-modalcard{background:#fff;border-radius:16px;box-shadow:0 20px 50px rgba(0,0,0,.25);}
`
// Paleta de celdas (semáforo de congestión) en tonos Apple
const cellApple = (n: number, uno = 1, dos = 2): { bg: string; txt: string } => {
  if (n <= 0) return { bg: 'transparent', txt: '' }
  if (n <= uno) return { bg: '#d6efe1', txt: '#1a7f4b' }
  if (n <= dos) return { bg: '#fdf0dc', txt: '#a65f00' }
  return { bg: '#fde4e4', txt: '#c4262c' }
}

export default function IngenieriaPlan({ embedded, initialProyecto, initialMode }: { embedded?: boolean; initialProyecto?: string; initialMode?: 'disponibilidad' | 'proyecto' | 'carga' | 'indicadores' | 'etapas' }) {
  const [resumen, setResumen] = useState<{ tareas: number; proyectos: number; ingenieros: number } | null>(null)
  const [proyectos, setProyectos] = useState<IngProyecto[]>([])
  const [all, setAll] = useState<IngTarea[]>([])
  const [mode, setMode] = useState<'disponibilidad' | 'proyecto' | 'carga' | 'indicadores' | 'etapas'>(initialMode ?? 'disponibilidad')
  const [selProj, setSelProj] = useState<string>(initialProyecto ?? '')
  const [selEng, setSelEng] = useState<string>('')
  const [loading, setLoading] = useState(true)
  const [edit, setEdit] = useState<IngTarea | 'new' | null>(null)
  const [plan, setPlan] = useState<IngPlan | null>(null)
  const [planLoading, setPlanLoading] = useState(false)

  const [carga, setCarga] = useState<IngCarga | null>(null)
  async function loadAll() {
    const [r, t, c] = await Promise.all([ingenieriaService.getResumen(), ingenieriaService.getTareas(), ingenieriaService.getCarga()])
    setResumen(r.data.resumen); setProyectos(r.data.proyectos); setAll(t.data); setCarga(c.data)
    if (!selProj && r.data.proyectos[0]) setSelProj(r.data.proyectos[0].proyecto_ext)
  }
  useEffect(() => { loadAll().finally(() => setLoading(false)) }, [])
  // Abrir un proyecto puntual (ej: el PM hace "Revisar plan" desde su bandeja).
  useEffect(() => { if (initialProyecto) { setSelProj(initialProyecto); setMode('proyecto') } }, [initialProyecto])

  // Plan (con holgura) del proyecto seleccionado — para el Gantt y el modal.
  async function loadPlan() {
    if (!selProj) { setPlan(null); return }
    setPlanLoading(true)
    try { setPlan((await ingenieriaService.getPlan(selProj)).data) } catch { setPlan(null) } finally { setPlanLoading(false) }
  }
  useEffect(() => { if (mode === 'proyecto') loadPlan() }, [selProj, mode])

  // #8: precargar el ingeniero PROPUESTO del proyecto en foco (el más asignado en su
  // plan), una sola vez, para que "Carga por ingeniero" abra en él y no en el alfabético.
  useEffect(() => {
    if (selEng || !selProj || !all.length) return
    const freq = new Map<string, number>()
    for (const t of all) if (t.proyecto_ext === selProj && t.asignado_nombre) freq.set(t.asignado_nombre, (freq.get(t.asignado_nombre) ?? 0) + 1)
    const propuesto = [...freq.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
    if (propuesto) setSelEng(propuesto)
  }, [selProj, all, selEng])

  if (loading) return <div className="py-20 text-center text-stone-400">Cargando plan de Ingeniería…</div>

  return (
    <div className={`w-full px-1 space-y-4 ${embedded ? '' : 'py-6'}`}>
      {/* Header: título solo fuera del Scheduler (embebido = ya tiene el título del Scheduler arriba) */}
      {!embedded && (
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-forest-50 flex items-center justify-center"><Gauge className="text-forest-600" size={22} /></div>
          <div>
            <h1 className="text-xl font-bold text-stone-900">Plan de Ingeniería</h1>
            <p className="text-sm text-stone-500">La estructura del Master.Sched: cada proyecto agrupa sus tareas, con su responsable.</p>
          </div>
        </div>
      )}

      {/* Toggle de vista + stats en UNA sola línea (vistas a la izquierda, totales a la derecha) */}
      <div className="flex items-center gap-3 flex-wrap">
      <div className="inline-flex rounded-xl border border-stone-200 bg-white p-1 text-sm">
        <button onClick={() => setMode('disponibilidad')} className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold ${mode === 'disponibilidad' ? 'bg-forest-600 text-white' : 'text-stone-500 hover:text-stone-800'}`}><Activity size={15} /> Disponibilidad</button>
        <button onClick={() => setMode('proyecto')} className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold ${mode === 'proyecto' ? 'bg-forest-600 text-white' : 'text-stone-500 hover:text-stone-800'}`}><FolderKanban size={15} /> Por proyecto</button>
        <button onClick={() => setMode('carga')} className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold ${mode === 'carga' ? 'bg-forest-600 text-white' : 'text-stone-500 hover:text-stone-800'}`}><Gauge size={15} /> Carga por ingeniero</button>
        <button onClick={() => setMode('indicadores')} className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold ${mode === 'indicadores' ? 'bg-forest-600 text-white' : 'text-stone-500 hover:text-stone-800'}`}><BarChart3 size={15} /> Indicadores</button>
        <button onClick={() => setMode('etapas')} className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold ${mode === 'etapas' ? 'bg-forest-600 text-white' : 'text-stone-500 hover:text-stone-800'}`}><Layers size={15} /> Lookahead</button>
      </div>
        <div className="ml-auto flex gap-5 text-center">
          <Stat icon={<Layers size={15} />} n={resumen?.proyectos ?? 0} l="proyectos" />
          <Stat icon={<ClipboardList size={15} />} n={resumen?.tareas ?? 0} l="tareas" />
          <Stat icon={<Users size={15} />} n={resumen?.ingenieros ?? 0} l="ingenieros" />
        </div>
      </div>

      {mode === 'disponibilidad'
        ? <VistaDisponibilidad carga={carga} />
        : mode === 'proyecto'
          ? (USA_CRONO_NUEVO
              ? <CronogramaPM proyectos={proyectos} all={all} plan={plan} planLoading={planLoading} sel={selProj} setSel={setSelProj} onEdit={setEdit} onRefresh={loadPlan} />
              : <VistaProyecto proyectos={proyectos} all={all} plan={plan} planLoading={planLoading} sel={selProj} setSel={setSelProj} onEdit={setEdit} onRefresh={loadPlan} />)
          : mode === 'indicadores'
            ? <VistaIndicadores all={all} proyectos={proyectos} onOpenProyecto={(ext) => { setSelProj(ext); setMode('proyecto') }} />
          : mode === 'etapas'
            ? <MapaEtapas />
            : <VistaCarga all={all} proyectos={proyectos} selEng={selEng} setSelEng={setSelEng} onEdit={setEdit} />}

      {edit && <EditModal tarea={edit === 'new' ? null : edit} proyecto={selProj}
        engineers={[...new Set(all.map((t) => t.asignado_nombre).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b))}
        planTareas={mode === 'proyecto' ? plan?.tareas ?? null : null} aristas={mode === 'proyecto' ? plan?.aristas ?? null : null}
        onClose={() => setEdit(null)} onSaved={async () => { setEdit(null); await Promise.all([loadAll(), loadPlan()]) }} />}
    </div>
  )
}

// ── Vista de arranque: DISPONIBILIDAD — heatmap de CANTIDAD DE TAREAS por ingeniero/semana ──
// `foco` = nombre del ingeniero propuesto: cuando viene, la vista arranca mostrando SOLO
// su fila (resaltada) y ofrece un botón para desplegar a todos (buscar alternativa).
// `ruta` = por semana, si ESTE proyecto ocupa al propuesto — se dibuja como banda debajo
// de su fila (la ruta tentativa sobrepuesta a su carga).
export function VistaDisponibilidad({ carga, foco, ruta }: { carga: IngCarga | null; foco?: string; ruta?: boolean[] }) {
  const [sel, setSel] = useState<{ ing: string; sem: string } | null>(null)
  const [detail, setDetail] = useState<IngTareaCelda[] | null>(null)
  const [loadingDet, setLoadingDet] = useState(false)
  const [verTodos, setVerTodos] = useState(false)
  const mostrarTodos = !foco || verTodos

  const g = useMemo(() => {
    if (!carga || !carga.semanas.length || !carga.ingenieros.length) return null
    const semanas = carga.semanas, nWeeks = semanas.length
    const months: { label: string; startPct: number }[] = []
    semanas.forEach((w, i) => { const wd = d(w); const label = `${MES[wd.getMonth()]} ${String(wd.getFullYear()).slice(2)}`; const last = months[months.length - 1]; if (!last || last.label !== label) months.push({ label, startPct: (i / nWeeks) * 100 }) })
    const today = new Date(); today.setHours(0, 0, 0, 0)
    let hoyIdx = -1
    for (let i = 0; i < nWeeks; i++) { const ws = d(semanas[i]).getTime(); if (today.getTime() >= ws && today.getTime() < ws + 7 * DAY) { hoyIdx = i; break } }
    const hoyPct = hoyIdx >= 0 ? ((hoyIdx + (today.getTime() - d(semanas[hoyIdx]).getTime()) / (7 * DAY)) / nWeeks) * 100 : null
    // libres por semana = ingenieros sin ninguna tarea esa semana
    const libres: number[] = []
    for (let i = 0; i < nWeeks; i++) libres.push(carga.ingenieros.filter((e) => (e.n_tareas[i] ?? 0) <= 0).length)
    return { semanas, nWeeks, months, hoyPct, ingenieros: carga.ingenieros, libres, total: carga.ingenieros.length }
  }, [carga])

  const abrirCelda = async (ing: string, sem: string) => {
    setSel({ ing, sem }); setDetail(null); setLoadingDet(true)
    try { const r = await ingenieriaService.getCargaDetalle(ing, sem); setDetail(r.data ?? []) }
    catch { setDetail([]) } finally { setLoadingDet(false) }
  }

  if (!carga) return <div className="py-20 text-center text-stone-400"><Loader2 className="animate-spin inline" size={22} /></div>
  if (!g) return <div className="py-16 text-center text-stone-400">Sin datos de carga de ingeniería.</div>
  // color por CANTIDAD de tareas: libre / 1 verde / 2 ámbar / 3+ rojo (sobrecarga)
  const cell = (n: number) => cellApple(n, 1, 2)
  const libCls = (l: number) => l <= 0 ? 'bg-rose-100 text-rose-700' : l === 1 ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-700'
  const fmtW = (w: string) => `${d(w).getDate()} ${MES[d(w).getMonth()]}`
  const GUT = 176

  return (
    <div className="lk-root space-y-4">
      <style>{SCHED_CSS}</style>
      <div className="lk-card">
        <div className="flex items-center gap-2 px-4 py-3 border-b border-stone-100">
          <Activity size={17} style={{ color: ACC }} />
          <h2 className="font-bold text-stone-800">{foco && !verTodos ? `Carga de ${foco} · el ingeniero propuesto` : 'Carga por ingeniero · tareas cada semana'}</h2>
          <span className="ml-auto text-xs text-stone-400">cuántas tareas tiene encimadas · click en una celda para verlas</span>
        </div>
        <div className="overflow-x-auto"><div className="min-w-[880px]">
          {/* header meses */}
          <div className="flex items-stretch border-b border-stone-100 bg-stone-50/60">
            <div className="shrink-0 px-3 py-1.5 text-[10px] uppercase tracking-wide text-stone-400 font-semibold" style={{ width: GUT }}>Ingeniero</div>
            <div className="relative flex-1 h-7">
              {g.months.map((m, i) => <div key={i} className="absolute top-0 bottom-0 border-l border-stone-200 flex items-center pl-1.5 text-[10.5px] font-semibold" style={{ left: `${m.startPct}%`, color: ACC }}>{m.label}</div>)}
              {g.hoyPct !== null && <div className="absolute top-0 bottom-0 border-l-2 border-rose-400 z-10" style={{ left: `${g.hoyPct}%` }}><span className="absolute top-0 left-1 text-[9px] font-bold text-rose-500">hoy</span></div>}
            </div>
          </div>
          {/* fila resumen: libres (solo con todos a la vista) */}
          {mostrarTodos && (
          <div className="flex items-center border-b border-stone-200 bg-stone-50/40">
            <div className="shrink-0 px-3 py-1.5 text-[11px] font-bold text-stone-600" style={{ width: GUT }}>Ingenieros libres</div>
            <div className="flex-1 flex gap-px py-1">
              {g.libres.map((l, i) => <div key={i} title={`${fmtW(g.semanas[i])}: ${l} de ${g.total} libres`} className={`flex-1 h-6 rounded-sm flex items-center justify-center text-[10px] font-bold ${libCls(l)}`}>{l}</div>)}
            </div>
          </div>
          )}
          {/* cuando el propuesto no tiene ninguna carga (arranca libre) */}
          {foco && !g.ingenieros.some((e) => e.nombre === foco) && (
            <div className="px-4 py-3 text-sm text-stone-500 border-b border-stone-50">{foco} no tiene tareas pendientes registradas — arranca libre.</div>
          )}
          {/* una fila por ingeniero — heatmap de cantidad de tareas */}
          {(mostrarTodos ? g.ingenieros : g.ingenieros.filter((e) => e.nombre === foco)).map((e) => { const picoN = Math.max(0, ...e.n_tareas); const esFoco = e.nombre === foco; return (
            <Fragment key={e.nombre}>
            <div className={`flex items-center border-b border-stone-50 ${esFoco ? 'ring-1 ring-inset' : 'hover:bg-stone-50/40'}`} style={esFoco ? { background: '#eef4fd', boxShadow: 'inset 0 0 0 1px rgba(10,108,223,.25)' } : undefined}>
              <div className="shrink-0 px-3 py-1.5 flex items-center gap-1.5" style={{ width: GUT }}>
                <span className="text-[12.5px] truncate flex-1 font-semibold" style={{ color: esFoco ? '#0a5cc2' : '#44403c', fontWeight: esFoco ? 700 : 600 }}>{e.nombre}</span>
                {esFoco && <span className="text-[9px] font-bold uppercase tracking-wide rounded-full px-1.5 py-0.5 shrink-0" style={{ color: ACC, background: '#e8f0fc' }}>propuesto</span>}
                <span className={`text-[11px] font-bold tabular-nums ${picoN > 2 ? 'text-rose-600' : 'text-stone-400'}`} title="pico: máximo de tareas en una semana">{picoN}</span>
              </div>
              <div className="flex-1 flex gap-px py-1">
                {g.semanas.map((wk, i) => { const n = e.n_tareas[i] ?? 0; const pct = e.cargas[i] ?? 0; const c = cell(n); return (
                  <button key={i} onClick={() => n > 0 && abrirCelda(e.nombre, wk)} disabled={n <= 0}
                    title={`${e.nombre} · ${fmtW(wk)}: ${n} tarea${n === 1 ? '' : 's'} · ${Math.round(pct * 100)}% de asignación${n > 0 ? ' — click para ver' : ''}`}
                    className={`flex-1 h-6 rounded-md flex items-center justify-center text-[10px] font-bold transition-shadow ${n > 0 ? 'cursor-pointer hover:ring-2' : 'cursor-default'}`}
                    style={{ background: c.bg, color: c.txt, ['--tw-ring-color' as any]: 'rgba(10,108,223,.4)' }}>
                    {n > 0 ? n : ''}
                  </button>
                ) })}
              </div>
            </div>
            {esFoco && ruta && ruta.some(Boolean) && (
              <div className="flex items-stretch border-b border-stone-100" style={{ background: '#eef4fd' }}>
                <div className="shrink-0 px-3 py-1 text-[10px] font-semibold flex items-center gap-1" style={{ width: GUT, color: ACC }}><span className="w-2 h-2 rounded-sm inline-block" style={{ background: ACC }} /> ruta de este proyecto</div>
                <div className="flex-1 flex gap-px py-1.5 items-center">
                  {g.semanas.map((_, i) => <div key={i} title={ruta[i] ? 'este proyecto ocupa esta semana' : ''} className="flex-1 h-2 rounded-sm" style={{ background: ruta[i] ? ACC : 'transparent' }} />)}
                </div>
              </div>
            )}
            </Fragment>
          ) })}
        </div></div>
        {foco && (
          <div className="px-4 py-2 border-t border-stone-100">
            <button onClick={() => setVerTodos((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold hover:opacity-80" style={{ color: ACC }}>
              {verTodos ? <><ChevronUp size={14} /> Ver solo el ingeniero propuesto</> : <><ChevronDown size={14} /> Ver la carga de todos los ingenieros ({g.total})</>}
            </button>
          </div>
        )}
        <div className="px-4 py-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-stone-500 items-center border-t border-stone-100">
          <span className="inline-flex items-center gap-1.5"><span className="w-3.5 h-3.5 rounded inline-block border border-stone-200" style={{ background: '#f0f0f2' }} /> libre</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-3.5 h-3.5 rounded inline-block" style={{ background: '#d6efe1' }} /> 1 tarea</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-3.5 h-3.5 rounded inline-block" style={{ background: '#fdf0dc' }} /> 2 tareas</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-3.5 h-3.5 rounded inline-block" style={{ background: '#fde4e4' }} /> 3+ sobrecarga</span>
          <span className="italic text-stone-400">El número es cuántas tareas tiene encimadas esa semana. A la izquierda, el pico. Click en una celda para ver cuáles.</span>
        </div>
      </div>

      {/* Modal: detalle de tareas de una celda */}
      {sel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={() => setSel(null)}>
          <div className="lk-root lk-modalcard max-w-lg w-full max-h-[80vh] overflow-hidden flex flex-col" onClick={(ev) => ev.stopPropagation()}>
            <style>{SCHED_CSS}</style>
            <div className="flex items-center gap-2 px-4 py-3 border-b border-stone-100">
              <Activity size={16} style={{ color: ACC }} />
              <div>
                <div className="font-bold text-stone-800 text-sm">{sel.ing}</div>
                <div className="text-xs text-stone-400">semana del {fmtW(sel.sem)}{detail ? ` · ${detail.length} tarea${detail.length === 1 ? '' : 's'}` : ''}</div>
              </div>
              <button onClick={() => setSel(null)} className="ml-auto text-stone-400 hover:text-stone-700"><X size={18} /></button>
            </div>
            <div className="overflow-y-auto">
              {loadingDet ? <div className="py-10 text-center text-stone-400"><Loader2 className="animate-spin inline" size={18} /></div>
                : !detail || !detail.length ? <div className="py-10 text-center text-stone-400 text-sm">Sin tareas esa semana.</div>
                : <div className="divide-y divide-stone-100">
                    {detail.map((t, i) => (
                      <div key={i} className="px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          <span className="text-[13px] font-medium text-stone-800 flex-1">{t.nombre}</span>
                          <span className="text-[10px] font-bold text-stone-500 tabular-nums shrink-0">{Math.round(t.allocation_pct * 100)}%</span>
                        </div>
                        <div className="text-[11px] text-stone-400 mt-0.5">{t.proyecto_ext ?? '—'} · {t.fecha_inicio ? fmtW(t.fecha_inicio) : '?'} → {t.fecha_fin ? fmtW(t.fecha_fin) : '?'}</div>
                      </div>
                    ))}
                  </div>}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ── Vista PRINCIPAL: Gantt del proyecto con holgura/riesgo (CPM sobre fecha fija) ──
// ── Grilla tipo MS Project (columnas: #, Tarea, Resp, %, Días, Predecesoras, Inicio, Fin, Estado) ──
const EST_GRILLA: Record<string, { t: string; c: string }> = {
  pendiente: { t: 'Pendiente', c: 'bg-stone-100 text-stone-600' },
  en_curso: { t: 'En curso', c: 'bg-sky-100 text-sky-700' },
  hecha: { t: 'Completado', c: 'bg-emerald-100 text-emerald-700' },
  na: { t: 'N/A', c: 'bg-stone-100 text-stone-400' },
}

// Celda editable de Predecesoras: escribir "5FF+2d,3SS" (atajo estilo MS Project).
// Al confirmar (Enter/salir) llama al endpoint; si hay error de texto, revierte y avisa.
function PredCell({ t, onRefresh }: { t: IngTareaPlan; onRefresh: () => void }) {
  const [val, setVal] = useState(t.predecesores_txt)
  const [busy, setBusy] = useState(false)
  useEffect(() => { setVal(t.predecesores_txt) }, [t.predecesores_txt])
  const commit = async () => {
    if (val.trim() === (t.predecesores_txt ?? '')) return
    setBusy(true)
    try {
      const r = await ingenieriaService.setPredecesores(t.id, val.trim())
      const n = r.data?.diffs?.length ?? 0
      toast.success(n ? `Guardado · ${n} tarea${n === 1 ? '' : 's'} recalculada${n === 1 ? '' : 's'}` : 'Guardado')
      await onRefresh()
    } catch (e: any) {
      const errs = e?.response?.data?.errores as { mensaje: string }[] | undefined
      toast.error(errs?.[0]?.mensaje || e?.response?.data?.message || 'No se pudo guardar')
      setVal(t.predecesores_txt)
    } finally { setBusy(false) }
  }
  return (
    <input value={val} disabled={busy} placeholder="—"
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setVal(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') { if (e.key === 'Escape') setVal(t.predecesores_txt); (e.target as HTMLInputElement).blur() } }}
      onBlur={commit}
      title='Escribí "5FF+2d,3SS": número de fila + tipo (FS/SS/FF/SF) + desfase'
      className="w-full bg-transparent border border-transparent hover:border-stone-200 focus:border-forest-400 rounded px-1 py-0.5 text-[12px] font-mono tabular-nums outline-none disabled:opacity-50" />
  )
}

// Editores de celda INLINE para la grilla integrada (edita y guarda sin modal).
const stopEv = (e: any) => e.stopPropagation()
const CELL_CLS = 'w-full bg-transparent border border-transparent hover:border-stone-300 focus:border-forest-400 rounded px-1 py-0.5 text-[12px] outline-none disabled:opacity-50'
async function commitTarea(id: number, payload: Record<string, unknown>, onRefresh: () => void) {
  try { await ingenieriaService.actualizarTarea(id, payload); await onRefresh() }
  catch (e: any) { toast.error(e?.response?.data?.message || 'No se pudo guardar') }
}
function InlineText({ t, onRefresh }: { t: IngTareaPlan; onRefresh: () => void }) {
  const [v, setV] = useState(t.nombre); const [busy, setBusy] = useState(false)
  useEffect(() => setV(t.nombre), [t.nombre])
  const commit = async () => { const n = v.trim(); if (!n || n === t.nombre) { setV(t.nombre); return } setBusy(true); await commitTarea(t.id, { nombre: n }, onRefresh); setBusy(false) }
  return <input value={v} disabled={busy} onClick={stopEv} onChange={(e) => setV(e.target.value)}
    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setV(t.nombre); (e.target as HTMLInputElement).blur() } }}
    onBlur={commit} className={CELL_CLS + ' text-stone-800 font-medium truncate'} />
}
function InlineNum({ t, field, value, pct, onRefresh }: { t: IngTareaPlan; field: 'allocation_pct' | 'dur_dias'; value: number; pct?: boolean; onRefresh: () => void }) {
  const show = () => String(pct ? Math.round(value * 100) : value)
  const [v, setV] = useState(show()); const [busy, setBusy] = useState(false)
  useEffect(() => setV(show()), [value])   // eslint-disable-line react-hooks/exhaustive-deps
  const commit = async () => {
    const num = Number(v); if (!Number.isFinite(num)) { setV(show()); return }
    const val = pct ? num / 100 : num; if (val === value) return
    setBusy(true); await commitTarea(t.id, { [field]: val }, onRefresh); setBusy(false)
  }
  return <input type="number" value={v} disabled={busy} onClick={stopEv} onChange={(e) => setV(e.target.value)}
    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
    onBlur={commit} className={CELL_CLS + ' text-right tabular-nums text-stone-700'} />
}
// Celda de fecha: muestra la fecha calculada; al clickear, un selector para FIJARLA
// (restricción MSP vía no_antes_de). Vaciar = liberar. El pin marca que está fijada.
function InlineFecha({ t, campo, value, pinned, onRefresh }: { t: IngTareaPlan; campo: 'inicio' | 'fin'; value: string | null; pinned?: boolean; onRefresh: () => void }) {
  const [editing, setEditing] = useState(false); const [busy, setBusy] = useState(false)
  const commit = async (fecha: string | null) => {
    setEditing(false); setBusy(true)
    try { await ingenieriaService.fijarFecha(t.id, campo, fecha); await onRefresh() }
    catch (e: any) { toast.error(e?.response?.data?.message || 'No se pudo fijar la fecha') }
    finally { setBusy(false) }
  }
  if (editing) return (
    <input type="date" autoFocus defaultValue={value ?? ''} onClick={stopEv}
      onBlur={(e) => commit(e.target.value || null)}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setEditing(false) }}
      className="w-full text-[11px] tabular-nums border border-forest-400 rounded px-0.5 outline-none" />
  )
  return (
    <button type="button" disabled={busy} onClick={(e) => { e.stopPropagation(); setEditing(true) }}
      title={`Click para fijar: la tarea no ${campo === 'inicio' ? 'empieza' : 'termina'} antes de esa fecha (restricción). Vaciar = libre.`}
      className="flex items-center gap-0.5 w-full text-left text-[11px] text-stone-500 tabular-nums hover:text-forest-700 disabled:opacity-50 truncate">
      {pinned && <Pin size={9} className="text-amber-500 shrink-0" />}{fmtD(value)}
    </button>
  )
}
function InlineResp({ t, options, color, onRefresh }: { t: IngTareaPlan; options: string[]; color?: string; onRefresh: () => void }) {
  const [busy, setBusy] = useState(false)
  return (
    <div className="flex items-center gap-1 min-w-0">
      <span className="w-2 h-2 rounded-full shrink-0" style={{ background: t.asignado_nombre ? color : '#d6d3d1' }} />
      <select value={t.asignado_nombre ?? ''} disabled={busy} onClick={stopEv}
        onChange={async (e) => { setBusy(true); await commitTarea(t.id, { asignado_nombre: e.target.value || null }, onRefresh); setBusy(false) }}
        className={CELL_CLS + ' text-stone-700'}>
        <option value="">— sin asignar —</option>
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </div>
  )
}

function VistaProyecto({ proyectos, all, plan, planLoading, sel, setSel, onEdit, onRefresh }: { proyectos: IngProyecto[]; all: IngTarea[]; plan: IngPlan | null; planLoading: boolean; sel: string; setSel: (s: string) => void; onEdit: (t: IngTarea | 'new') => void; onRefresh: () => void }) {
  const loadingPlan = planLoading
  const [depBusy, setDepBusy] = useState(false)
  async function toggleDeposito(abrir: boolean) {
    if (!sel) return
    setDepBusy(true)
    try { await ingenieriaService.overrideDeposito(sel, abrir); await onRefresh() } catch { /* noop */ } finally { setDepBusy(false) }
  }
  // Panel de detalle de instalación (#15): ítem×ítem + punch, leído del módulo de campo.
  const [instOpen, setInstOpen] = useState(false)
  const [instDet, setInstDet] = useState<InstalacionDetalle | null>(null)
  const [instBusy, setInstBusy] = useState(false)
  async function abrirInstalacion() {
    if (!sel) return
    setInstOpen(true); setInstBusy(true); setInstDet(null)
    try { setInstDet((await ingenieriaService.instalacionDetalle(sel)).data) }
    catch { setInstDet({ items: [], punch: [] }) } finally { setInstBusy(false) }
  }
  // color por ingeniero (estable en todo el sistema)
  const engColor = useMemo(() => { const m = new Map<string, string>(); [...new Set(all.map((t) => t.asignado_nombre).filter(Boolean))].forEach((e, i) => m.set(e as string, PAL[i % PAL.length])); return m }, [all])
  const tareas = plan?.tareas ?? []
  const ingenieros = useMemo(() => [...new Set(tareas.map((t) => t.asignado_nombre).filter(Boolean))], [tareas])
  // El ingeniero propuesto = el más asignado en el plan (para "Cambiar ingeniero").
  const propuesto = useMemo(() => {
    const freq = new Map<string, number>()
    for (const t of tareas) if (t.asignado_nombre) freq.set(t.asignado_nombre, (freq.get(t.asignado_nombre) ?? 0) + 1)
    return [...freq.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
  }, [tareas])

  // ── Drag & drop VISUAL: reordena la FILA sin tocar fechas. El orden lo manda
  //    orden_visual (persistido); si falta, se cae a la fecha temprana + id. ──
  const taskOrder = useMemo(() => [...tareas].sort(cmpOrden), [tareas])
  const [dragId, setDragId] = useState<number | null>(null)
  const [dropIdx, setDropIdx] = useState<number | null>(null)   // índice de inserción en taskOrder (0..N)
  const [dndBusy, setDndBusy] = useState(false)
  const [cronoOpen, setCronoOpen] = useState(false)
  const [zoom, setZoom] = useState<'dia' | 'semana' | 'mes'>('mes')   // escala del Gantt
  const [baseBusy, setBaseBusy] = useState(false)
  // Congela la línea base del proyecto (histórico). Después aparece como barra gris en el Gantt
  // y alimenta la Variación. Se puede re-guardar cuando el scheduler quiera.
  async function guardarLineaBase() {
    if (!sel) return
    setBaseBusy(true)
    try { const r = await ingenieriaService.guardarBaseline(sel); toast.success(`Línea base guardada (${r.data.n} tareas)`); await onRefresh() }
    catch (e: any) { toast.error(e?.response?.data?.message || 'No se pudo guardar la línea base') }
    finally { setBaseBusy(false) }
  }

  // Soltar = reordenar la FILA (visual), SIN tocar fechas ni dependencias. Después
  // se abre el modal de la tarea para que, si se quiere, se la secuencie de verdad
  // (predecesores / sucesores / paralela a).
  async function soltarEn(idx: number) {
    const X = dragId; setDragId(null); setDropIdx(null)
    if (X == null || dndBusy) return
    const cur = taskOrder.findIndex((t) => t.id === X)
    if (cur === -1) return
    const sinX = taskOrder.filter((t) => t.id !== X)
    const insertAt = idx > cur ? idx - 1 : idx
    const nuevo = [...sinX.slice(0, insertAt), taskOrder[cur], ...sinX.slice(insertAt)]
    if (nuevo.every((t, i) => t.id === taskOrder[i].id)) return   // no cambió de lugar
    const xt = taskOrder[cur]
    setDndBusy(true)
    try {
      await ingenieriaService.reordenarVisual(sel, nuevo.map((t) => t.id))
      await onRefresh()
      onEdit(xt)   // abre el modal (Predecesores / Sucesores / Paralela a)
    } catch (e: any) { toast.error(e?.response?.data?.message || 'No se pudo reordenar') }
    finally { setDndBusy(false) }
  }

  // Validación vs Excel: la app calcula la fecha (early_finish); el Excel la trae (fecha_fin).
  // Si difieren, suele faltar una dependencia (o el experto la puso a mano) — a revisar.
  const difExcel = (t: IngTareaPlan) => !!(t.early_finish && t.fecha_fin && t.early_finish !== t.fecha_fin)
  const valida = useMemo(() => { const con = tareas.filter((t) => t.early_finish && t.fecha_fin); return { match: con.filter((t) => t.early_finish === t.fecha_fin).length, total: con.length } }, [tareas])

  // ── Geometría del Gantt (usa las fechas tempranas del CPM + la entrega fija) ──
  // GUT = ancho de la TABLA de columnas (izquierda). GRID = sus columnas (estilo MS Project):
  // [arrastre][#][Tarea][Resp][%][Días][Predec][Inicio][Fin][Estado/avanzado]
  const GUT = 760, ROW_H = 40, PH_H = 26, BAR_H = 22
  const GRID = '16px 26px minmax(130px,1fr) 104px 42px 44px 116px 62px 62px 96px'
  const todosIng = useMemo(() => [...new Set(all.map((t) => t.asignado_nombre).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b)), [all])
  const g = useMemo(() => {
    // fases en orden, tareas por fecha temprana
    const fasesMap = new Map<string, typeof tareas>()
    for (const t of tareas) { const k = t.fase || '— Sin fase —'; if (!fasesMap.has(k)) fasesMap.set(k, []); fasesMap.get(k)!.push(t) }
    for (const arr of fasesMap.values()) arr.sort(cmpOrden)
    const fases = [...fasesMap.entries()]

    // layout vertical: y de cada tarea (para alinear barras y conectores)
    const rows: { type: 'phase'; label: string; count: number; y: number }[] & any[] = [] as any
    const yOf = new Map<number, number>()
    let y = 0
    for (const [fase, ts] of fases) {
      rows.push({ type: 'phase', label: fase, count: ts.length, y }); y += PH_H
      for (const t of ts) { rows.push({ type: 'task', tarea: t, y }); yOf.set(t.id, y); y += ROW_H }
    }
    const totalH = y

    // rango temporal: incluye tareas + la entrega fija
    const fechas: string[] = []
    for (const t of tareas) { if (t.early_start) fechas.push(t.early_start); if (t.late_finish) fechas.push(t.late_finish); if (t.fecha_inicio) fechas.push(t.fecha_inicio); if (t.fecha_fin) fechas.push(t.fecha_fin) }
    if (plan?.fecha_inicio) fechas.push(plan.fecha_inicio)
    if (plan?.fecha_entrega) fechas.push(plan.fecha_entrega)
    if (!fechas.length) return { fases, rows, totalH, months: [] as any[], pct: () => 0, hoyPct: null as number | null, entregaPct: null as number | null, spanDays: 0, nWeeks: 0 }
    let min = d(fechas[0]), max = d(fechas[0])
    for (const f of fechas) { const dd = d(f); if (dd < min) min = dd; if (dd > max) max = dd }
    const week0 = mondayOf(min); const nWeeks = Math.max(1, Math.ceil((max.getTime() - week0.getTime()) / (7 * DAY)) + 2)
    const span = nWeeks * 7 * DAY
    const pct = (iso: string) => ((d(iso).getTime() - week0.getTime()) / span) * 100
    const months: { label: string; startPct: number }[] = []
    for (let i = 0; i < nWeeks; i++) { const wd = new Date(week0.getTime() + i * 7 * DAY); const label = `${MES[wd.getMonth()]} ${String(wd.getFullYear()).slice(2)}`; const last = months[months.length - 1]; if (!last || last.label !== label) months.push({ label, startPct: (i / nWeeks) * 100 }) }
    const today = new Date(); today.setHours(0, 0, 0, 0)
    const hoyPct = today >= week0 && today <= max ? pct(today.toISOString().slice(0, 10)) : null
    const entregaPct = plan?.fecha_entrega ? pct(plan.fecha_entrega) : null
    return { fases, rows, totalH, months, pct, hoyPct, entregaPct, yOf, spanDays: nWeeks * 7, nWeeks }
  }, [tareas, plan])

  // Zoom: px por día según la escala. Día = barras anchas (mucho scroll); Mes = compacto.
  const PX_DIA = ({ dia: 26, semana: 9, mes: 3.4 } as const)[zoom]
  const timelineW = Math.max(440, Math.round(g.spanDays * PX_DIA))

  // barra mínima (para hitos de 0 días): medio % de una semana
  const minW = 0.7
  const barGeom = (t: IngTareaPlan) => {
    const s = t.early_start || t.fecha_inicio, e = t.early_finish || t.fecha_fin
    if (!s || !e) return null
    const x = g.pct(s)
    const w = Math.max(g.pct(e) - x, minW)
    const lf = t.late_finish ? g.pct(t.late_finish) : g.pct(e)
    const slackW = Math.max(0, lf - (x + w))   // sombreado de holgura tras la barra
    return { x, w, slackW, hito: (t.early_start === t.early_finish) }
  }

  return (
    <div className="space-y-4">
      {/* selector + estado del proyecto */}
      <div className="flex items-center gap-3 flex-wrap">
        <select value={sel} onChange={(e) => setSel(e.target.value)}
          className="rounded-lg border border-stone-300 px-3 py-2 text-sm font-semibold text-stone-800 bg-white focus:outline-none focus:ring-2 focus:ring-forest-300 min-w-[280px]">
          {proyectos.map((pr) => <option key={pr.proyecto_ext} value={pr.proyecto_ext}>{pr.proyecto_ext} · {pr.n_tareas} tareas</option>)}
        </select>
        <span className="text-xs text-stone-400 inline-flex items-center gap-1"><Users size={13} /> {ingenieros.length ? ingenieros.join(', ') : 'sin responsables'}</span>
        {/* Cambiar ingeniero en cualquier etapa (reasigna todo + recalcula vs la entrega fija). */}
        <CambiarIngeniero proyectoExt={sel} propuesto={propuesto} onDone={onRefresh} label="Cambiar ingeniero" />
        <button onClick={guardarLineaBase} disabled={baseBusy || !plan} title="Congela una foto del plan (inicio/fin de cada tarea). Aparece como barra gris en el Gantt y alimenta la Variación."
          className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-stone-300 text-stone-600 hover:bg-stone-50 disabled:opacity-50 text-sm font-semibold px-3 py-1.5"><Flag size={15} /> {baseBusy ? 'Guardando…' : 'Guardar línea base'}</button>
        <button onClick={() => setCronoOpen(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-forest-200 text-forest-700 hover:bg-forest-50 text-sm font-semibold px-3 py-1.5"><CalendarClock size={15} /> Cronograma cliente</button>
        <button onClick={() => onEdit('new')} className="inline-flex items-center gap-1.5 rounded-lg bg-forest-600 hover:bg-forest-700 text-white text-sm font-semibold px-3 py-1.5"><Plus size={15} /> Nueva tarea</button>
      </div>

      {/* tarjeta de estado: entrega fija + holgura/riesgo */}
      {plan && plan.fecha_entrega && (
        <div className={`rounded-2xl border px-4 py-3 flex flex-wrap items-center gap-x-8 gap-y-2 ${plan.en_riesgo ? 'border-rose-200 bg-rose-50' : 'border-emerald-200 bg-emerald-50'}`}>
          <div><div className="text-[10px] uppercase tracking-wide text-stone-400 font-semibold">Entrega (fija)</div><div className="text-lg font-bold text-stone-900 tabular-nums">{fmtD(plan.fecha_entrega)}</div></div>
          <div><div className="text-[10px] uppercase tracking-wide text-stone-400 font-semibold">Termina</div><div className="text-lg font-bold text-stone-900 tabular-nums">{fmtD(plan.fin_proyectado)}</div></div>
          <div>
            <div className="text-[10px] uppercase tracking-wide text-stone-400 font-semibold">{plan.en_riesgo ? 'Atraso' : 'Holgura'}</div>
            <div className={`text-lg font-bold tabular-nums ${plan.en_riesgo ? 'text-rose-700' : 'text-emerald-700'}`}>{Math.abs(plan.holgura_proyecto)} <span className="text-xs font-medium text-stone-500">días</span></div>
          </div>
          {valida.total > 0 && (
            <div title="Tareas cuya fecha calculada por la app coincide con la del Excel. Las que no, suelen tener una dependencia faltante.">
              <div className="text-[10px] uppercase tracking-wide text-stone-400 font-semibold">vs Excel</div>
              <div className={`text-lg font-bold tabular-nums ${valida.match === valida.total ? 'text-emerald-700' : 'text-amber-700'}`}>{valida.match}/{valida.total} <span className="text-xs font-medium text-stone-500">coinciden</span></div>
            </div>
          )}
          <div className={`ml-auto inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-bold ${plan.en_riesgo ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white'}`}>
            {plan.en_riesgo ? <><AlertTriangle size={15} /> En riesgo</> : <><Check size={15} /> En fecha</>}
          </div>
        </div>
      )}

      {/* Gate del depósito: la confirmación de Finanzas se LEE; el PM puede abrirlo a mano.
          Solo se muestra cuando el proyecto está ACTIVO — en un prospecto/reserva el gate
          todavía no aplica (no confunde al PM mientras revisa el plan). */}
      {plan && plan.proyecto_estado === 'activo' && tareas.some((t) => t.tipo_clave === 'material_deposit') && (() => {
        const dep = plan.deposito
        if (dep.confirmado_finanzas) return (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 flex items-center gap-2.5 text-sm">
            <Wallet size={17} className="text-emerald-600 shrink-0" />
            <span className="font-semibold text-emerald-800">Depósito confirmado por Finanzas</span>
            <span className="text-emerald-700">· {fmtD(dep.fecha_confirmacion)} · compras habilitadas</span>
            {(dep.dias_atribuibles_cliente ?? 0) > 0 && <span className="ml-auto inline-flex items-center rounded-full bg-emerald-100 text-emerald-700 text-[11px] font-semibold px-2 py-0.5" title="Días que el cliente tardó en pagar el depósito — justificativo si la entrega queda en riesgo">{dep.dias_atribuibles_cliente} d del cliente</span>}
          </div>
        )
        if (dep.override_pm) return (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2.5 flex flex-wrap items-center gap-2.5 text-sm">
            <LockOpen size={17} className="text-amber-600 shrink-0" />
            <span className="font-semibold text-amber-800">Gate abierto a mano</span>
            <span className="text-amber-700">· por {dep.override_por ?? '—'}{dep.override_at ? ` · ${fmtD(dep.override_at)}` : ''} · las compras siguen desde acá{(dep.dias_atribuibles_cliente ?? 0) > 0 ? ` · ${dep.dias_atribuibles_cliente} d atribuibles al cliente` : ''}</span>
            <button onClick={() => toggleDeposito(false)} disabled={depBusy}
              className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white hover:bg-amber-100 text-amber-800 text-xs font-semibold px-2.5 py-1 disabled:opacity-50">
              {depBusy ? <Loader2 size={13} className="animate-spin" /> : <Lock size={13} />} Cerrar gate
            </button>
          </div>
        )
        return (
          <div className="rounded-2xl border border-stone-200 bg-stone-50 px-4 py-2.5 flex flex-wrap items-center gap-2.5 text-sm">
            <Lock size={17} className="text-stone-400 shrink-0" />
            <span className="font-semibold text-stone-700">Depósito pendiente</span>
            <span className="text-stone-500">· Finanzas aún no lo confirmó · long leads y compra de materiales frenados</span>
            <button onClick={() => toggleDeposito(true)} disabled={depBusy}
              className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 text-stone-700 text-xs font-semibold px-2.5 py-1 disabled:opacity-50">
              {depBusy ? <Loader2 size={13} className="animate-spin" /> : <LockOpen size={13} />} Abrir gate igual
            </button>
          </div>
        )
      })()}

      {/* Estado de Muestras (leído del módulo de Muestras) — señal E-05, NO bloquea */}
      {plan && plan.muestras.hay && (() => {
        const m = plan.muestras
        const cls = m.todas_aprobadas ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
          : m.rechazadas > 0 ? 'border-rose-200 bg-rose-50 text-rose-800'
          : 'border-sky-200 bg-sky-50 text-sky-800'
        const iconCls = m.todas_aprobadas ? 'text-emerald-600' : m.rechazadas > 0 ? 'text-rose-500' : 'text-sky-600'
        return (
          <div className={`rounded-2xl border px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm ${cls}`}>
            <FlaskConical size={17} className={`shrink-0 ${iconCls}`} />
            <span className="font-semibold">Muestras: {m.total}</span>
            <span className="opacity-90">· {m.aprobadas} aprobada{m.aprobadas === 1 ? '' : 's'}{m.pendientes > 0 ? ` · ${m.pendientes} en curso` : ''}{m.rechazadas > 0 ? ` · ${m.rechazadas} rechazada${m.rechazadas === 1 ? '' : 's'}` : ''}</span>
            {m.todas_aprobadas && m.fecha_aprobacion && <span className="opacity-90">· aprobadas {fmtD(m.fecha_aprobacion)}</span>}
            <span className="ml-auto text-[11px] opacity-70 italic">no bloquea el flujo · corre en paralelo</span>
          </div>
        )
      })()}

      {/* Compras: 5 hitos leídos del módulo (MTO → cotización → precio → OC → recepción) */}
      {plan && plan.compras.hay && (() => {
        const c = plan.compras
        const completo = c.n_materiales > 0 && (c.recibidos + c.en_stock) >= c.n_materiales
        const cls = completo ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-sky-200 bg-sky-50 text-sky-800'
        const paso = (n: number, label: string, done: boolean) => (
          <span className={done ? 'font-semibold' : 'opacity-60'}>{n} {label}</span>
        )
        return (
          <div className={`rounded-2xl border px-4 py-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm ${cls}`}>
            <Package size={17} className={`shrink-0 ${completo ? 'text-emerald-600' : 'text-sky-600'}`} />
            <span className="font-semibold">Compras</span>
            {c.fecha_mto && <span className="opacity-90">· MTO {fmtD(c.fecha_mto)}</span>}
            <span className="opacity-60">·</span>
            {paso(c.n_materiales, 'mat.', true)}
            <span className="opacity-40">→</span>
            {paso(c.con_precio, 'c/precio', c.con_precio > 0)}
            <span className="opacity-40">→</span>
            {paso(c.en_oc, 'en OC', c.en_oc > 0)}
            <span className="opacity-40">→</span>
            {paso(c.recibidos, 'recibidos', c.recibidos > 0)}
            {c.en_stock > 0 && <span className="opacity-75">(+{c.en_stock} stock)</span>}
            <span className={`ml-auto inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold ${completo ? 'bg-emerald-600 text-white' : 'bg-sky-600 text-white'}`}>{Math.round(c.pct_disponible * 100)}% disponible</span>
          </div>
        )
      })()}

      {/* Instalación (leída del módulo de campo) — solo si el proyecto lleva instalación */}
      {plan && plan.instalacion.hay && tareas.some((t) => t.tipo_clave === 'installation') && (() => {
        const i = plan.instalacion
        const cls = i.completa ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
          : i.punch_abiertos > 0 ? 'border-amber-200 bg-amber-50 text-amber-800'
          : 'border-sky-200 bg-sky-50 text-sky-800'
        const iconCls = i.completa ? 'text-emerald-600' : i.punch_abiertos > 0 ? 'text-amber-600' : 'text-sky-600'
        return (
          <button type="button" onClick={abrirInstalacion}
            className={`w-full text-left rounded-2xl border px-4 py-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm hover:brightness-[0.97] transition ${cls}`}>
            <Wrench size={17} className={`shrink-0 ${iconCls}`} />
            <span className="font-semibold">Instalación</span>
            <span className="opacity-90">· {i.instalados} de {i.total} instalados</span>
            {i.fecha_ultima && <span className="opacity-75">· última {fmtD(i.fecha_ultima)}</span>}
            {i.punch_abiertos > 0 && <span className="font-semibold">· {i.punch_abiertos} punch abierto{i.punch_abiertos === 1 ? '' : 's'}</span>}
            {i.completa && <span className="font-semibold">· lista ✓</span>}
            <span className="opacity-70 text-[12px]">· ver detalle →</span>
            <span className={`ml-auto inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold ${i.completa ? 'bg-emerald-600 text-white' : 'bg-sky-600 text-white'}`}>{Math.round(i.pct * 100)}%</span>
          </button>
        )
      })()}

      {/* Zoom de la escala del Gantt */}
      <div className="flex items-center gap-2">
        <span className="text-[11px] text-stone-400 font-semibold uppercase tracking-wide">Escala</span>
        <div className="inline-flex rounded-lg border border-stone-200 bg-white p-0.5 text-xs">
          {([['dia', 'Día'], ['semana', 'Semana'], ['mes', 'Mes']] as const).map(([k, lbl]) => (
            <button key={k} onClick={() => setZoom(k)} className={`rounded-md px-2.5 py-1 font-semibold ${zoom === k ? 'bg-forest-600 text-white' : 'text-stone-500 hover:text-stone-800'}`}>{lbl}</button>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border border-stone-200 bg-white overflow-hidden">
        {loadingPlan && !plan ? <div className="py-16 text-center text-stone-400"><Loader2 className="animate-spin inline" size={22} /></div> : (
        <div className="overflow-x-auto"><div style={{ width: GUT + timelineW }}>
          {/* header: gutter + meses + marca de entrega */}
          <div className="flex items-stretch border-b border-stone-100 bg-stone-50/60">
            <div className="shrink-0 grid items-center py-2 text-[10px] uppercase tracking-wide text-stone-400 font-semibold" style={{ width: GUT, gridTemplateColumns: GRID }}>
              <span /><span className="text-right pr-1">#</span><span className="px-1">Tarea</span>
              <span className="px-1">Resp.</span><span className="px-1 text-right">%</span><span className="px-1 text-right">Días</span>
              <span className="px-1">Predec.</span><span className="px-1">Inicio</span><span className="px-1">Fin</span><span className="px-1">Estado</span>
            </div>
            <div className="relative h-7 shrink-0" style={{ width: timelineW }}>
              {g.months.map((m, i) => <div key={i} className="absolute top-0 bottom-0 border-l border-stone-200 flex items-center pl-1.5 text-[10.5px] font-semibold text-forest-700" style={{ left: `${m.startPct}%` }}>{m.label}</div>)}
              {g.hoyPct !== null && <div className="absolute top-0 bottom-0 border-l-2 border-rose-400 z-10" style={{ left: `${g.hoyPct}%` }}><span className="absolute -top-0 left-1 text-[9px] font-bold text-rose-500">hoy</span></div>}
              {g.entregaPct !== null && <div className="absolute top-0 bottom-0 z-10" style={{ left: `${g.entregaPct}%`, borderLeft: '2px dashed #059669' }}><span className="absolute top-0 -left-8 text-[9px] font-bold text-emerald-700">entrega</span></div>}
            </div>
          </div>

          {/* cuerpo: columna izquierda (nombres) + columna derecha (barras + conectores) */}
          <div className="flex items-stretch">
            {/* gutter: filas de nombres */}
            <div className="shrink-0" style={{ width: GUT }}>
              {g.rows.map((r: any, i: number) => r.type === 'phase'
                ? <div key={i} className="bg-forest-50/40 px-4 text-[11px] font-bold text-forest-700 uppercase tracking-wide flex items-center" style={{ height: PH_H }}>{r.label} <span className="text-forest-400 font-normal normal-case ml-1">· {r.count}</span></div>
                : (() => { const t = r.tarea as IngTareaPlan; const holg = t.holgura_dias
                    const est = EST_GRILLA[t.estado] ?? { t: t.estado, c: 'bg-stone-100 text-stone-500' }
                    const vi = taskOrder.findIndex((x) => x.id === t.id); const arrastrable = t.estado !== 'hecha' && t.estado !== 'na'
                    return (
                      <div key={i}
                        draggable={arrastrable}
                        onDragStart={() => setDragId(t.id)}
                        onDragEnd={() => { setDragId(null); setDropIdx(null) }}
                        onDragOver={(e) => { if (dragId == null || dragId === t.id) return; e.preventDefault(); const rc = e.currentTarget.getBoundingClientRect(); setDropIdx(e.clientY > rc.top + rc.height / 2 ? vi + 1 : vi) }}
                        onDrop={(e) => { e.preventDefault(); if (dropIdx != null) soltarEn(dropIdx) }}
                        className={`group grid items-center border-b border-stone-50 border-r border-stone-100 hover:bg-forest-50/30 ${dragId === t.id ? 'opacity-40' : ''} ${dropIdx === vi ? 'shadow-[inset_0_2px_0_0_#16a34a]' : ''} ${dropIdx === vi + 1 ? 'shadow-[inset_0_-2px_0_0_#16a34a]' : ''}`}
                        style={{ height: ROW_H, gridTemplateColumns: GRID }}>
                        {/* arrastre */}
                        <span className="flex justify-center cursor-grab" title="Arrastrá para reordenar">{arrastrable && <GripVertical size={12} className="text-stone-300 group-hover:text-stone-500" />}</span>
                        {/* # */}
                        <span className="text-right pr-1 text-[10px] text-stone-400 tabular-nums">{t.fila}</span>
                        {/* Tarea (editable) + avisos/badges compactos */}
                        <div className="min-w-0 flex items-center gap-1 overflow-hidden">
                          {difExcel(t) && <span className="shrink-0 flex" title={`No coincide con el Excel\nExcel: ${fmtD(t.fecha_fin)} · app: ${fmtD(t.early_finish)}`}><AlertTriangle size={11} className="text-amber-500" /></span>}
                          {t.reprogramacion_pedida && <span className="shrink-0 flex" title="El ingeniero dejó un aviso"><CalendarClock size={11} className="text-amber-600" /></span>}
                          <div className="min-w-0 flex-1"><InlineText t={t} onRefresh={onRefresh} /></div>
                          {t.decision && <span className={`shrink-0 rounded px-1 text-[9px] font-bold ${t.decision === 'aprobado' ? 'bg-emerald-100 text-emerald-700' : t.decision === 'rechazado' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-700'}`} title={`Cliente: ${t.decision}`}>{t.decision === 'aprobado' ? 'APROB' : t.decision === 'rechazado' ? 'RECH' : 'COM'}</span>}
                          {t.tipo_clave === 'long_leads' && plan?.compras?.fecha_primera_oc && <span className="shrink-0 rounded px-1 text-[9px] font-bold bg-emerald-100 text-emerald-700" title={`Long leads ordenados ${fmtD(plan.compras.fecha_primera_oc)}`}>OC</span>}
                          {t.tipo_clave === 'samples' && plan?.muestras?.hay && <span className={`shrink-0 rounded px-1 text-[9px] font-bold ${plan.muestras.todas_aprobadas ? 'bg-emerald-100 text-emerald-700' : plan.muestras.rechazadas > 0 ? 'bg-rose-100 text-rose-700' : 'bg-sky-100 text-sky-700'}`} title="Muestras aprobadas / total">{plan.muestras.aprobadas}/{plan.muestras.total}</span>}
                          {t.tipo_clave === 'material_proc' && plan?.compras?.hay && <span className={`shrink-0 rounded px-1 text-[9px] font-bold ${(plan.compras.recibidos + plan.compras.en_stock) >= plan.compras.n_materiales ? 'bg-emerald-100 text-emerald-700' : 'bg-sky-100 text-sky-700'}`} title="Compras: recibidos / total">{Math.round(plan.compras.pct_disponible * 100)}%</span>}
                          {holg !== null && <span className={`shrink-0 text-[9px] font-bold rounded px-1 tabular-nums ${t.critico ? 'bg-forest-100 text-forest-700' : holg < 0 ? 'bg-rose-100 text-rose-700' : 'bg-stone-100 text-stone-500'}`} title="Holgura">{t.critico ? 'crít' : (holg < 0 ? holg : '+' + holg) + 'd'}</span>}
                        </div>
                        {/* Responsable */}
                        <div className="min-w-0 px-0.5"><InlineResp t={t} options={todosIng} color={t.asignado_nombre ? engColor.get(t.asignado_nombre) : undefined} onRefresh={onRefresh} /></div>
                        {/* % */}
                        <div className="px-0.5"><InlineNum t={t} field="allocation_pct" value={t.allocation_pct} pct onRefresh={onRefresh} /></div>
                        {/* Días */}
                        <div className="px-0.5"><InlineNum t={t} field="dur_dias" value={t.dur_dias} onRefresh={onRefresh} /></div>
                        {/* Predecesoras (texto estilo MS Project) */}
                        <div className="px-0.5" title='Escribí "5FF+2d,3SS"'><PredCell t={t} onRefresh={onRefresh} /></div>
                        {/* Inicio / Fin (click para FIJAR = restricción; variación en Fin) */}
                        <div className="px-0.5 min-w-0"><InlineFecha t={t} campo="inicio" value={t.early_start || t.fecha_inicio} pinned={!!t.no_antes_de} onRefresh={onRefresh} /></div>
                        <div className="px-0.5 flex items-center gap-1 min-w-0">
                          <InlineFecha t={t} campo="fin" value={t.early_finish || t.fecha_fin} onRefresh={onRefresh} />
                          {t.variance_dias != null && t.variance_dias !== 0 && <span className={`text-[9px] font-bold shrink-0 ${t.variance_dias > 0 ? 'text-rose-600' : 'text-emerald-600'}`} title="Variación vs línea base">{t.variance_dias > 0 ? '+' : ''}{t.variance_dias}d</span>}
                        </div>
                        {/* Estado + avanzado (modal) */}
                        <div className="px-0.5 flex items-center gap-1">
                          <span className={`shrink-0 rounded px-1 py-0.5 text-[9px] font-bold ${est.c}`}>{est.t}</span>
                          <button onClick={(e) => { e.stopPropagation(); onEdit(t) }} title="Avanzado: sucesores, paralela a, comentario, borrar" className="ml-auto text-stone-300 hover:text-stone-700"><MoreHorizontal size={15} /></button>
                        </div>
                      </div>
                    ) })()
              )}
            </div>

            {/* timeline: barras + slack + conectores (SVG) */}
            <div className="relative shrink-0" style={{ height: g.totalH, width: timelineW }}>
              {/* gridlines de semana (solo en zoom fino) + meses + hoy + entrega */}
              {zoom !== 'mes' && g.nWeeks > 0 && Array.from({ length: g.nWeeks }, (_, i) => <div key={`w${i}`} className="absolute top-0 bottom-0 border-l border-stone-100/70" style={{ left: `${(i / g.nWeeks) * 100}%` }} />)}
              {g.months.map((m: any, i: number) => <div key={i} className="absolute top-0 bottom-0 border-l border-stone-200" style={{ left: `${m.startPct}%` }} />)}
              {g.hoyPct !== null && <div className="absolute top-0 bottom-0 border-l-2 border-rose-200" style={{ left: `${g.hoyPct}%` }} />}
              {g.entregaPct !== null && <div className="absolute top-0 bottom-0 z-20" style={{ left: `${g.entregaPct}%`, borderLeft: '2px dashed #059669' }} />}

              {/* conectores entre dependencias (predecesor -> sucesor) */}
              {plan && g.yOf && (
                <svg className="absolute inset-0 w-full pointer-events-none" style={{ height: g.totalH }} viewBox={`0 0 100 ${g.totalH}`} preserveAspectRatio="none">
                  {plan.aristas.map((a, i) => {
                    const pre = tareas.find((t) => t.id === a.depende_de_id), suc = tareas.find((t) => t.id === a.tarea_id)
                    if (!pre || !suc) return null
                    const gp = barGeom(pre), gs = barGeom(suc)
                    const yp = g.yOf.get(pre.id), ys = g.yOf.get(suc.id)
                    if (!gp || !gs || yp === undefined || ys === undefined) return null
                    const x1 = gp.x + gp.w, y1 = yp + ROW_H / 2
                    const x2 = gs.x, y2 = ys + ROW_H / 2
                    const midX = Math.max(x1 + 0.4, x2 - 0.6)
                    return <path key={i} d={`M ${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2} ${y2}`} fill="none" stroke="#a8a29e" strokeWidth={1} vectorEffect="non-scaling-stroke" />
                  })}
                </svg>
              )}

              {/* barras */}
              {g.rows.filter((r: any) => r.type === 'task').map((r: any, i: number) => {
                const t = r.tarea as IngTareaPlan; const geo = barGeom(t); if (!geo) return null
                const col = t.asignado_nombre ? engColor.get(t.asignado_nombre)! : '#78716c'
                const done = t.estado === 'hecha'
                return (
                  <div key={i} className="absolute" style={{ top: r.y, height: ROW_H, left: 0, right: 0 }}>
                    {/* línea base (inamovible) — barra fina gris bajo la barra de la tarea */}
                    {t.baseline_inicio && t.baseline_fin && (() => {
                      const bx = g.pct(t.baseline_inicio!); const bw = Math.max(g.pct(t.baseline_fin!) - bx, minW)
                      return <div className="absolute rounded-sm" title={`Línea base: ${fmtD(t.baseline_inicio)} → ${fmtD(t.baseline_fin)}`}
                        style={{ top: (ROW_H - BAR_H) / 2 + BAR_H - 1, height: 3, left: `${bx}%`, width: `calc(${bw}% - 1px)`, background: '#a8a29e' }} />
                    })()}
                    {/* holgura sombreada tras la barra */}
                    {geo.slackW > 0.3 && (
                      <div className="absolute rounded-r-sm" title={`holgura ${t.holgura_dias}d`}
                        style={{ top: (ROW_H - BAR_H) / 2 + 4, height: BAR_H - 8, left: `${geo.x + geo.w}%`, width: `${geo.slackW}%`,
                          background: 'repeating-linear-gradient(45deg,#e7e5e4,#e7e5e4 3px,transparent 3px,transparent 6px)' }} />
                    )}
                    {/* barra de la tarea (crítica: borde fuerte forest; normal: color del ingeniero) */}
                    <div onClick={() => onEdit(t)} title={`${t.nombre}\n${t.asignado_nombre || 'sin responsable'}\n${geo.hito ? 'hito ' + fmtD(t.early_start) : fmtD(t.early_start) + ' → ' + fmtD(t.early_finish)}\nholgura ${t.holgura_dias ?? '—'}d${t.critico ? ' · CRÍTICO' : ''}`}
                      className="absolute rounded-md flex items-center px-1.5 gap-1 overflow-hidden cursor-pointer hover:ring-2 hover:ring-stone-400"
                      style={{ top: (ROW_H - BAR_H) / 2, height: BAR_H, left: `${geo.x}%`, width: `calc(${geo.w}% - 1px)`,
                        background: done ? '#d1fae5' : col + '26',
                        borderLeft: `3px solid ${done ? '#059669' : col}`,
                        boxShadow: t.critico ? 'inset 0 0 0 1.5px #3b4233' : undefined }}>
                      {/* relleno de avance (se llena según el % completado) — tinte oscuro para que
                          se vea sobre cualquier barra (gris o de color) */}
                      {!geo.hito && t.avance_pct != null && t.avance_pct > 0 && (
                        <div className="absolute inset-y-0 left-0 pointer-events-none" title={`avance ${Math.round(t.avance_pct * 100)}%`}
                          style={{ width: `${Math.min(100, t.avance_pct * 100)}%`, background: done ? '#34d399' : 'rgba(41,37,36,0.30)', borderRight: done ? '2px solid #047857' : '2px solid rgba(41,37,36,0.6)' }} />
                      )}
                      {done && <Check size={11} className="text-emerald-700 shrink-0 relative" />}
                      {!geo.hito && <span className="relative text-[9.5px] font-semibold text-stone-600 whitespace-nowrap">{fmtD(t.early_start)}→{fmtD(t.early_finish)}</span>}
                      {geo.hito && <span className="text-[9px] font-bold" style={{ color: col }}>◆</span>}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
          {tareas.length === 0 && <div className="px-4 py-10 text-center text-stone-400">Sin tareas en este proyecto.</div>}
        </div></div>)}

        <div className="px-4 py-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-stone-500 items-center border-t border-stone-100">
          <span className="inline-flex items-center gap-1"><span className="w-4 h-3 rounded" style={{ boxShadow: 'inset 0 0 0 1.5px #3b4233', background: '#f5f5f4' }} /> camino crítico</span>
          <span className="inline-flex items-center gap-1"><span className="w-4 h-3 rounded" style={{ background: 'repeating-linear-gradient(45deg,#e7e5e4,#e7e5e4 3px,transparent 3px,transparent 6px)' }} /> holgura</span>
          <span className="inline-flex items-center gap-1"><span className="w-0.5 h-3.5 inline-block" style={{ borderLeft: '2px dashed #059669' }} /> entrega fija</span>
          <span className="inline-flex items-center gap-1"><span className="w-0.5 h-3.5 bg-rose-400 inline-block" /> hoy</span>
          <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-stone-400 inline-block" /> = ingeniero</span>
          <span className="italic text-stone-400">Barras = fechas calculadas (CPM). Editá una tarea y la holgura se recalcula.</span>
        </div>
      </div>

      {instOpen && <InstalacionPanel det={instDet} busy={instBusy} proyecto={sel} onClose={() => setInstOpen(false)} />}

      {/* Cronograma del cliente (la propuesta): mismo Gantt que ve el cliente, descargable. */}
      {cronoOpen && (
        <div className="fixed inset-0 bg-black/30 flex items-center justify-center p-4 z-50" onClick={() => setCronoOpen(false)}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-3xl max-h-[88vh] overflow-y-auto p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 mb-3">
              <CalendarClock size={18} className="text-forest-600" />
              <h3 className="font-bold text-stone-800 text-sm">Cronograma del cliente · {shortProj(sel)}</h3>
              <button onClick={() => setCronoOpen(false)} className="ml-auto text-stone-400 hover:text-stone-700"><X size={18} /></button>
            </div>
            <p className="text-[11px] text-stone-400 mb-3">Es lo que ve el cliente en el portal. Descargalo para adjuntarlo a un email.</p>
            <CronogramaCliente nombre={shortProj(sel)} fechaObjetivo={plan?.fecha_entrega ?? null} gantt={ganttDesdePlan(plan?.tareas ?? [])} />
          </div>
        </div>
      )}
    </div>
  )
}

// ── Panel de detalle de instalación (#15): solo lectura para el PM ──
// Lee el avance ítem×ítem + punch list del módulo de campo (el instalador lo captura
// en el móvil). No edita nada: el dueño del dato sigue siendo Instalación.
function InstalacionPanel({ det, busy, proyecto, onClose }: { det: InstalacionDetalle | null; busy: boolean; proyecto: string; onClose: () => void }) {
  const items = det?.items ?? []
  const punch = det?.punch ?? []
  const inst = items.filter((i) => i.instalado).length
  return (
    <div className="fixed inset-0 bg-black/30 flex items-center justify-center p-4 z-50" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[85vh] overflow-hidden flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-5 py-3.5 border-b border-stone-100">
          <Wrench size={18} className="text-sky-600" />
          <div>
            <div className="font-bold text-stone-800 text-sm">Instalación · {shortProj(proyecto)}</div>
            <div className="text-[11px] text-stone-400">Avance del módulo de campo (solo lectura)</div>
          </div>
          <button onClick={onClose} className="ml-auto text-stone-400 hover:text-stone-700"><X size={20} /></button>
        </div>

        <div className="overflow-y-auto px-5 py-4 space-y-5">
          {busy ? <div className="py-14 text-center text-stone-400"><Loader2 className="animate-spin inline" size={22} /></div> : (
          <>
            {/* Muebles a instalar */}
            <div>
              <div className="flex items-center gap-2 mb-2">
                <span className="text-xs font-bold uppercase tracking-wide text-stone-500">Muebles</span>
                <span className="text-[11px] text-stone-400">{inst} de {items.length} instalados</span>
              </div>
              {items.length === 0 ? <div className="text-sm text-stone-400 italic">Todavía no hay muebles en producción.</div> : (
                <div className="space-y-1.5">
                  {items.map((it) => (
                    <div key={it.op_id} className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 ${it.instalado ? 'border-emerald-200 bg-emerald-50/60' : 'border-stone-200 bg-white'}`}>
                      {it.instalado
                        ? <Check size={16} className="shrink-0 text-emerald-600" />
                        : <span className="shrink-0 w-4 h-4 rounded-full border-2 border-stone-300 inline-block" />}
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-stone-800 truncate">{it.numero_orden} · ítem {it.numero_item}</div>
                        <div className="text-[11px] text-stone-400">
                          {it.instalado ? `Instalado ${fmtD(it.instalado_at)}` : it.op_status}
                          {it.nota ? ` · ${it.nota}` : ''}
                        </div>
                      </div>
                      {it.foto_url && <a href={it.foto_url} target="_blank" rel="noreferrer" className="ml-auto shrink-0"><img src={it.foto_url} alt="foto" className="w-11 h-11 rounded object-cover border border-stone-200" /></a>}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Punch list */}
            <div>
              <div className="flex items-center gap-2 mb-2">
                <span className="text-xs font-bold uppercase tracking-wide text-stone-500">Punch list</span>
                {punch.length > 0 && <span className="text-[11px] text-stone-400">{punch.filter((p) => p.estado !== 'resuelto').length} abierto(s) · {punch.length} total</span>}
              </div>
              {punch.length === 0 ? <div className="text-sm text-stone-400 italic">Sin pendientes.</div> : (
                <div className="space-y-1.5">
                  {punch.map((p) => {
                    const resuelto = p.estado === 'resuelto'
                    return (
                      <div key={p.id} className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 ${resuelto ? 'border-emerald-200 bg-emerald-50/60' : 'border-amber-200 bg-amber-50/60'}`}>
                        <span className={`shrink-0 inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold ${resuelto ? 'bg-emerald-600 text-white' : 'bg-amber-500 text-white'}`}>{resuelto ? 'resuelto' : 'abierto'}</span>
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-stone-800 truncate">{p.descripcion}</div>
                          <div className="text-[11px] text-stone-400">{p.area ? `${p.area} · ` : ''}{fmtD(p.created_at)}</div>
                        </div>
                        <div className="ml-auto shrink-0 flex gap-1">
                          {p.foto_problema_url && <a href={p.foto_problema_url} target="_blank" rel="noreferrer"><img src={p.foto_problema_url} alt="problema" className="w-11 h-11 rounded object-cover border border-stone-200" /></a>}
                          {p.foto_resuelto_url && <a href={p.foto_resuelto_url} target="_blank" rel="noreferrer"><img src={p.foto_resuelto_url} alt="resuelto" className="w-11 h-11 rounded object-cover border border-emerald-300" /></a>}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </>
          )}
        </div>
      </div>
    </div>
  )
}
// ── Vista INDICADORES: foto de un vistazo — proyectos activos por ingeniero ──
// Una fila por ingeniero, ordenada por carga (pico semanal). Todo se deriva de las
// tareas ya cargadas (sin backend). "Activo/abierto" = tarea NO terminada (estado ≠
// hecha/na). Los chips de proyecto abren ese proyecto en el plan.
function VistaIndicadores({ all, proyectos, onOpenProyecto }: { all: IngTarea[]; proyectos: IngProyecto[]; onOpenProyecto: (ext: string) => void }) {
  const projColor = useMemo(() => { const m = new Map<string, string>(); proyectos.forEach((p, i) => m.set(p.proyecto_ext, PAL[i % PAL.length])); return m }, [proyectos])
  const todayIso = useMemo(() => { const t = new Date(); t.setHours(0, 0, 0, 0); return t.toISOString().slice(0, 10) }, [])

  const filas = useMemo(() => {
    const abierta = (t: IngTarea) => !!t.asignado_nombre && t.estado !== 'hecha' && t.estado !== 'na'
    const byEng = new Map<string, IngTarea[]>()
    for (const t of all) { if (!abierta(t)) continue; const k = t.asignado_nombre!; if (!byEng.has(k)) byEng.set(k, []); byEng.get(k)!.push(t) }
    return [...byEng.entries()].map(([nombre, tareas]) => {
      // Proyectos activos (distintos), ordenados por código
      const proys = [...new Set(tareas.map((t) => t.proyecto_ext).filter(Boolean) as string[])].sort()
      // Pico de carga: máximo de tareas (con fechas) solapadas en una misma semana
      const conFechas = tareas.filter((t) => t.fecha_inicio && t.fecha_fin)
      let pico = 0
      if (conFechas.length) {
        let min = d(conFechas[0].fecha_inicio!), max = d(conFechas[0].fecha_fin!)
        for (const t of conFechas) { const a = d(t.fecha_inicio!), b = d(t.fecha_fin!); if (a < min) min = a; if (b > max) max = b }
        const w0 = mondayOf(min), nW = Math.ceil((max.getTime() - w0.getTime()) / (7 * DAY)) + 1
        for (let w = 0; w < nW; w++) { const wk = w0.getTime() + w * 7 * DAY; const c = conFechas.filter((t) => d(t.fecha_inicio!).getTime() <= wk + 6 * DAY && d(t.fecha_fin!).getTime() >= wk).length; if (c > pico) pico = c }
      }
      // Próxima entrega: el fin más cercano que todavía no venció (si no, el más cercano)
      const fins = (tareas.map((t) => t.fecha_fin).filter(Boolean) as string[]).sort()
      const prox = fins.find((f) => f >= todayIso) ?? fins[0] ?? null
      const vencidas = fins.filter((f) => f < todayIso).length
      return { nombre, proys, nTareas: tareas.length, pico, prox, vencidas }
    }).sort((a, b) => b.pico - a.pico || b.nTareas - a.nTareas || a.nombre.localeCompare(b.nombre))
  }, [all, todayIso])

  const totProy = useMemo(() => new Set(filas.flatMap((f) => f.proys)).size, [filas])

  if (!filas.length) return (
    <div className="lk-root"><style>{SCHED_CSS}</style>
      <div className="lk-card p-10 text-center text-stone-400 text-sm">No hay tareas activas asignadas a ingenieros.</div>
    </div>
  )

  return (
    <div className="lk-root space-y-3">
      <style>{SCHED_CSS}</style>
      <div className="text-sm text-stone-500">
        <b className="text-stone-800">{filas.length}</b> ingenieros · <b className="text-stone-800">{totProy}</b> proyectos activos · ordenado por carga (más cargado arriba)
      </div>
      <div className="lk-card overflow-x-auto">
        <table className="w-full text-sm" style={{ borderCollapse: 'collapse' }}>
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-stone-400">
              <th className="font-semibold px-4 py-2.5">Ingeniero</th>
              <th className="font-semibold px-4 py-2.5">Proyectos activos</th>
              <th className="font-semibold px-4 py-2.5 text-center whitespace-nowrap">Tareas abiertas</th>
              <th className="font-semibold px-4 py-2.5 text-center whitespace-nowrap">Pico de carga</th>
              <th className="font-semibold px-4 py-2.5 whitespace-nowrap">Próxima entrega</th>
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => {
              const sem = cellApple(f.pico, 2, 4)  // semáforo: 1-2 ok, 3-4 ámbar, 5+ rojo
              return (
                <tr key={f.nombre} className="border-t border-stone-100 align-middle">
                  <td className="px-4 py-3 font-semibold text-stone-900 whitespace-nowrap">{f.nombre}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-stone-400 font-semibold tabular-nums mr-1">{f.proys.length}</span>
                      {f.proys.map((p) => (
                        <button key={p} onClick={() => onOpenProyecto(p)} title={`Abrir ${p} en el plan`}
                          className="inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium hover:brightness-95 transition"
                          style={{ background: (projColor.get(p) ?? '#6b7280') + '1a', color: projColor.get(p) ?? '#374151' }}>
                          {p}
                        </button>
                      ))}
                      {!f.proys.length && <span className="text-stone-300">—</span>}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-center tabular-nums">
                    <span className="font-semibold text-stone-800">{f.nTareas}</span>
                    {f.vencidas > 0 && <span className="text-red-600 text-xs ml-1.5 whitespace-nowrap">· {f.vencidas} vencida{f.vencidas === 1 ? '' : 's'}</span>}
                  </td>
                  <td className="px-4 py-3 text-center">
                    {f.pico > 0
                      ? <span className="inline-block rounded-md px-2 py-0.5 text-xs font-semibold tabular-nums" style={{ background: sem.bg, color: sem.txt }}>{f.pico} <span className="font-normal">/sem</span></span>
                      : <span className="text-stone-300">—</span>}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                    <span className={f.prox && f.prox < todayIso ? 'text-red-600 font-semibold' : 'text-stone-700'}>{fmtD(f.prox)}</span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ── Vista SECUNDARIA: carga por ingeniero (agenda Gantt) ──
function VistaCarga({ all, proyectos, selEng, setSelEng, onEdit }: { all: IngTarea[]; proyectos: IngProyecto[]; selEng: string; setSelEng: (s: string) => void; onEdit: (t: IngTarea) => void }) {
  const projColor = useMemo(() => { const m = new Map<string, string>(); proyectos.forEach((p, i) => m.set(p.proyecto_ext, PAL[i % PAL.length])); return m }, [proyectos])

  const ingenieros = useMemo(() => {
    const byEng = new Map<string, IngTarea[]>()
    for (const t of all) { if (!t.asignado_nombre || !t.fecha_inicio || !t.fecha_fin || t.estado === 'na') continue; const k = t.asignado_nombre; if (!byEng.has(k)) byEng.set(k, []); byEng.get(k)!.push(t) }
    return [...byEng.entries()].map(([nombre, tareas]) => {
      let min = d(tareas[0].fecha_inicio!), max = d(tareas[0].fecha_fin!)
      for (const t of tareas) { const a = d(t.fecha_inicio!), b = d(t.fecha_fin!); if (a < min) min = a; if (b > max) max = b }
      let pico = 0; const w0 = mondayOf(min), nW = Math.ceil((max.getTime() - w0.getTime()) / (7 * DAY)) + 1
      for (let w = 0; w < nW; w++) { const wk = w0.getTime() + w * 7 * DAY; const c = tareas.filter((t) => d(t.fecha_inicio!).getTime() <= wk + 6 * DAY && d(t.fecha_fin!).getTime() >= wk).length; if (c > pico) pico = c }
      return { nombre, nProj: new Set(tareas.map((t) => t.proyecto_ext)).size, nTareas: tareas.length, pico, min, max }
    }).sort((a, b) => b.pico - a.pico)
  }, [all])

  useEffect(() => { if (!selEng && ingenieros[0]) setSelEng(ingenieros[0].nombre) }, [ingenieros, selEng, setSelEng])

  const eng = useMemo(() => {
    const meta = ingenieros.find((e) => e.nombre === selEng); if (!meta) return null
    const tareas = all.filter((t) => t.asignado_nombre === selEng && t.fecha_inicio && t.fecha_fin && t.estado !== 'na')
    const week0 = mondayOf(meta.min)
    const nWeeks = Math.max(1, Math.ceil((meta.max.getTime() - week0.getTime()) / (7 * DAY)) + 1)
    const pct = (iso: string) => ((d(iso).getTime() - week0.getTime()) / (nWeeks * 7 * DAY)) * 100
    const wPct = (a: string, b: string) => Math.max(((d(b).getTime() - d(a).getTime()) / (nWeeks * 7 * DAY)) * 100 + 100 / nWeeks / 2, 100 / nWeeks * 0.6)
    const wkIdx = (iso: string) => Math.floor((d(iso).getTime() - week0.getTime()) / (7 * DAY))
    const months: { label: string; startPct: number }[] = []
    for (let i = 0; i < nWeeks; i++) { const wd = new Date(week0.getTime() + i * 7 * DAY); const label = `${MES[wd.getMonth()]} ${String(wd.getFullYear()).slice(2)}`; const last = months[months.length - 1]; if (!last || last.label !== label) months.push({ label, startPct: (i / nWeeks) * 100 }) }
    const byProj = new Map<string, IngTarea[]>()
    for (const t of tareas) { const k = t.proyecto_ext || '—'; if (!byProj.has(k)) byProj.set(k, []); byProj.get(k)!.push(t) }
    const lanes = [...byProj.entries()].map(([proyecto, ts]) => {
      const sorted = ts.sort((a, b) => d(a.fecha_inicio!).getTime() - d(b.fecha_inicio!).getTime())
      const rows: { endIdx: number; items: IngTarea[] }[] = []
      for (const t of sorted) { const s = wkIdx(t.fecha_inicio!), e = Math.max(s, wkIdx(t.fecha_fin!)); let row = rows.find((r) => r.endIdx < s); if (!row) { row = { endIdx: -1, items: [] }; rows.push(row) } row.items.push(t); row.endIdx = e }
      return { proyecto, tareas: sorted, rows }
    }).sort((a, b) => d(a.tareas[0].fecha_inicio!).getTime() - d(b.tareas[0].fecha_inicio!).getTime())
    const today = new Date(); today.setHours(0, 0, 0, 0)
    const hoyPct = today >= week0 && today <= meta.max ? ((today.getTime() - week0.getTime()) / (nWeeks * 7 * DAY)) * 100 : null
    return { meta, lanes, months, pct, wPct, hoyPct }
  }, [all, selEng, ingenieros])

  return (
    <div className="lk-root space-y-4">
      <style>{SCHED_CSS}</style>
      <div className="flex flex-wrap gap-2">
        {ingenieros.map((e) => {
          const on = e.nombre === selEng
          return (
            <button key={e.nombre} onClick={() => setSelEng(e.nombre)} className="rounded-xl border px-3 py-2 text-left transition-colors"
              style={on ? { borderColor: ACC, background: '#eef4fd', boxShadow: 'inset 0 0 0 1px rgba(10,108,223,.3)' } : { borderColor: '#e5e5ea', background: '#fff' }}>
              <div className="text-sm font-semibold" style={{ color: on ? '#0a5cc2' : '#44403c' }}>{e.nombre}</div>
              <div className="text-[10.5px] text-stone-400">{e.nProj} proyectos · pico <b className={e.pico >= 3 ? 'text-rose-600' : 'text-stone-600'}>{e.pico}</b></div>
            </button>
          )
        })}
      </div>

      {eng && (
        <div className="lk-card">
          <div className="flex items-center gap-3 px-4 py-3 border-b border-stone-100 flex-wrap">
            <Gauge size={17} style={{ color: ACC }} /><h2 className="font-bold text-stone-800">{eng.meta.nombre}</h2>
            <span className="text-xs text-stone-400">{fmtD(eng.meta.min.toISOString().slice(0, 10))} → {fmtD(eng.meta.max.toISOString().slice(0, 10))} · {eng.lanes.length} proyectos · pico <b className={eng.meta.pico >= 3 ? 'text-rose-600' : 'text-stone-600'}>{eng.meta.pico} a la vez</b></span>
          </div>
          <div className="overflow-x-auto"><div className="min-w-[820px]">
            <div className="flex items-stretch border-b border-stone-100 bg-stone-50/60">
              <div className="w-52 shrink-0 px-3 py-1.5 text-[10px] uppercase tracking-wide text-stone-400 font-semibold">Proyecto</div>
              <div className="relative flex-1 h-7">
                {eng.months.map((m, i) => <div key={i} className="absolute top-0 bottom-0 border-l border-stone-200 flex items-center pl-1.5 text-[10.5px] font-semibold" style={{ left: `${m.startPct}%`, color: ACC }}>{m.label}</div>)}
                {eng.hoyPct !== null && <div className="absolute top-0 bottom-0 border-l-2 border-rose-400 z-10" style={{ left: `${eng.hoyPct}%` }} />}
              </div>
            </div>
            {eng.lanes.map((lane) => {
              const col = projColor.get(lane.proyecto) || '#78716c'
              return (
                <div key={lane.proyecto} className="flex border-b border-stone-100">
                  <div className="w-52 shrink-0 px-3 py-2 border-r border-stone-100">
                    <div className="text-[12px] font-semibold text-stone-800 truncate flex items-center gap-1.5"><span className="w-2 h-2 rounded-full shrink-0" style={{ background: col }} />{shortProj(lane.proyecto)}</div>
                    <div className="text-[10px] text-stone-400">{lane.tareas.length} tareas</div>
                  </div>
                  <div className="relative flex-1 py-1.5">
                    {eng.months.map((m, i) => <div key={i} className="absolute top-0 bottom-0 border-l border-stone-50" style={{ left: `${m.startPct}%` }} />)}
                    {eng.hoyPct !== null && <div className="absolute top-0 bottom-0 border-l-2 border-rose-200 z-0" style={{ left: `${eng.hoyPct}%` }} />}
                    <div className="space-y-1">
                      {lane.rows.map((row, ri) => (
                        <div key={ri} className="relative h-6">
                          {row.items.map((t) => (
                            <div key={t.id} onClick={() => onEdit(t)} title={`${t.nombre}\n${t.fecha_inicio} → ${t.fecha_fin} · ${Math.round(t.allocation_pct * 100)}%`}
                              className="absolute top-0 h-6 rounded-md flex items-center px-1.5 cursor-pointer overflow-hidden hover:ring-2 hover:ring-stone-400"
                              style={{ left: `${eng.pct(t.fecha_inicio!)}%`, width: `calc(${eng.wPct(t.fecha_inicio!, t.fecha_fin!)}% - 2px)`, background: (t.estado === 'hecha' ? '#d1fae5' : col + '1f'), borderLeft: `3px solid ${t.estado === 'hecha' ? '#059669' : col}` }}>
                              {t.estado === 'hecha' && <Check size={10} className="text-emerald-700 shrink-0 mr-0.5" />}
                              <span className="text-[9.5px] font-medium text-stone-600 truncate">{t.nombre}</span>
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )
            })}
          </div></div>
        </div>
      )}
    </div>
  )
}

function Stat({ icon, n, l }: { icon: React.ReactNode; n: number; l: string }) {
  return <div><div className="flex items-center justify-center gap-1 text-stone-400">{icon}</div><div className="text-xl font-bold text-stone-900 tabular-nums leading-none mt-0.5">{n}</div><div className="text-[10px] uppercase tracking-wide text-stone-400">{l}</div></div>
}

function EditModal({ tarea, proyecto, engineers, planTareas, aristas, onClose, onSaved }: { tarea: IngTarea | null; proyecto: string; engineers: string[]; planTareas: IngTareaPlan[] | null; aristas: IngArista[] | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<TareaInput>({
    proyecto_ext: tarea?.proyecto_ext ?? proyecto, nombre: tarea?.nombre ?? '', asignado_nombre: tarea?.asignado_nombre ?? '',
    allocation_pct: tarea?.allocation_pct ?? 1, dur_dias: tarea?.dur_dias ?? 1,
    fecha_inicio: tarea?.fecha_inicio ?? '', fecha_fin: tarea?.fecha_fin ?? '', estado: tarea?.estado ?? 'pendiente', comentario: tarea?.comentario ?? '',
  })
  // Responsable por desplegable (evita nombres partidos por tipeo). "Otro…" abre texto libre
  // solo para dar de alta un ingeniero genuinamente nuevo.
  const asignActual = tarea?.asignado_nombre ?? ''
  const [nuevoIng, setNuevoIng] = useState(!!asignActual && !engineers.includes(asignActual))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [decComent, setDecComent] = useState(tarea?.decision_comentarios ?? '')
  const set = (k: keyof TareaInput, v: any) => setF((p) => ({ ...p, [k]: v }))

  // Relaciones (solo en la vista por proyecto, donde tenemos el plan). Tres tipos:
  //  · Predecesores (FS): ESTA empieza después de… → arista (ESTA ← PRED), tipo FS.
  //  · Sucesores (FS): esas empiezan después de ESTA → arista (SUC ← ESTA), tipo FS.
  //  · Paralela a (SS): ESTA arranca junto con… → arista (ESTA ← PAR), tipo SS.
  // Las FS y las SS se separan por a.tipo (una SS no es un predecesor, arrancan juntas).
  const origPreds = useMemo(() => (tarea && aristas ? aristas.filter((a) => a.tarea_id === tarea.id && a.tipo !== 'SS') : []), [tarea, aristas])
  const [preds, setPreds] = useState<{ id: number; lag: number; tipo: 'FS' | 'FF' | 'SF' }[]>(
    origPreds.map((a) => ({ id: a.depende_de_id, lag: a.lag_dias, tipo: (a.tipo === 'FF' || a.tipo === 'SF') ? a.tipo : 'FS' })))
  const origSuccs = useMemo(() => (tarea && aristas ? aristas.filter((a) => a.depende_de_id === tarea.id && a.tipo !== 'SS') : []), [tarea, aristas])
  const [succs, setSuccs] = useState<{ id: number; lag: number }[]>(origSuccs.map((a) => ({ id: a.tarea_id, lag: a.lag_dias })))
  // Paralelas (SS): la relación es simétrica ("arrancan juntas"). Se muestran las de
  // cualquier dirección; el compañero es el "otro" id de la arista SS.
  const origPars = useMemo(() => (tarea && aristas
    ? aristas.filter((a) => a.tipo === 'SS' && (a.tarea_id === tarea.id || a.depende_de_id === tarea.id))
        .map((a) => ({ id: a.tarea_id === tarea.id ? a.depende_de_id : a.tarea_id, outbound: a.tarea_id === tarea.id }))
    : []), [tarea, aristas])
  const [pars, setPars] = useState<number[]>(origPars.map((p) => p.id))
  const nameOf = (id: number) => planTareas?.find((t) => t.id === id)?.nombre ?? `#${id}`
  // Opciones: tareas que no son esta ni ya están como pred/suc/paralela (evita ciclos).
  const opciones = useMemo(() => (planTareas ?? []).filter((t) => t.id !== tarea?.id && !preds.some((p) => p.id === t.id) && !succs.some((s) => s.id === t.id) && !pars.some((p) => p === t.id)), [planTareas, tarea, preds, succs, pars])

  const syncDeps = async (id: number) => {
    for (const p of preds) await ingenieriaService.agregarDep(id, p.id, p.lag, p.tipo)  // upsert (agrega o cambia tipo/lag)
    for (const o of origPreds) if (!preds.some((p) => p.id === o.depende_de_id)) await ingenieriaService.borrarDep(id, o.depende_de_id)
    // Sucesores: la arista es (SUCESOR depende de ESTA) → agregarDep(succId, id).
    for (const s of succs) await ingenieriaService.agregarDep(s.id, id, s.lag)
    for (const o of origSuccs) if (!succs.some((s) => s.id === o.tarea_id)) await ingenieriaService.borrarDep(o.tarea_id, id)
    // Paralela a (SS): las nuevas se guardan como (ESTA ← compañero) tipo SS.
    for (const p of pars) if (!origPars.some((o) => o.id === p)) await ingenieriaService.agregarDep(id, p, 0, 'SS')
    // Quitadas: borro la arista en la dirección en que estaba guardada.
    for (const o of origPars) if (!pars.some((p) => p === o.id)) {
      if (o.outbound) await ingenieriaService.borrarDep(id, o.id); else await ingenieriaService.borrarDep(o.id, id)
    }
  }
  const save = async () => {
    if (!f.nombre.trim()) { setErr('Poné un nombre'); return }
    setBusy(true); setErr(null)
    const payload: TareaInput = { ...f, asignado_nombre: f.asignado_nombre || null, fecha_inicio: f.fecha_inicio || null, fecha_fin: f.fecha_fin || null, comentario: f.comentario || null }
    try {
      let id = tarea?.id
      if (tarea) await ingenieriaService.actualizarTarea(tarea.id, payload)
      else id = (await ingenieriaService.crearTarea(payload)).data.id
      if (planTareas && id) await syncDeps(id)
      onSaved()
    } catch (e: any) { setErr(e?.response?.data?.message || 'No se pudo guardar'); setBusy(false) }
  }
  const del = async () => { if (!tarea) return; setBusy(true); try { const r = await ingenieriaService.borrarTarea(tarea.id); onSaved(); if (r.data.reconectadas) { /* cadena reconectada */ } } catch (e: any) { setErr(e?.response?.data?.message || 'No se pudo borrar'); setBusy(false) } }
  // #7 Revisión: el PM registra la respuesta del cliente (decisión + comentarios + fecha).
  // Aprobado abre el gate #8; Rechazado reabre shop_drawings (el backend lo hace).
  const setDecision = async (d: string) => {
    if (!tarea) return; setBusy(true)
    const nuevo = tarea.decision === d ? null : d
    const hoy = new Date().toISOString().slice(0, 10)
    try {
      await ingenieriaService.avanceTarea(tarea.id, {
        decision: nuevo,
        decision_comentarios: nuevo ? (decComent.trim() || null) : null,
        ...(nuevo ? { fecha_fin_real: hoy } : {}),   // fecha de la decisión = cierre de la revisión
      })
      onSaved()
    } catch (e: any) { setErr(e?.response?.data?.message || 'No se pudo registrar'); setBusy(false) }
  }
  const DEC_OPTS = [
    { k: 'aprobado', label: 'Aprobado', on: 'bg-emerald-100 border-emerald-300 text-emerald-800' },
    { k: 'con_comentarios', label: 'Con comentarios', on: 'bg-amber-100 border-amber-300 text-amber-800' },
    { k: 'rechazado', label: 'Rechazado', on: 'bg-rose-100 border-rose-300 text-rose-800' },
  ]
  return (
    <div className="fixed inset-0 bg-black/30 flex items-center justify-center p-4 z-50" onClick={() => !busy && onClose()}>
      <div className="bg-white rounded-2xl max-w-lg w-full p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 mb-3">
          <ClipboardList size={18} className="text-forest-600" /><h3 className="font-semibold text-stone-800">{tarea ? 'Editar tarea' : 'Nueva tarea'}</h3>
          <span className="text-xs text-stone-400">· {shortProj(f.proyecto_ext ?? '')}</span>
          <button onClick={onClose} className="ml-auto text-stone-400 hover:text-stone-700"><X size={18} /></button>
        </div>
        <div className="space-y-3">
          {tarea?.reprogramacion_pedida && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 flex items-start gap-2 text-[12.5px] text-amber-800">
              <CalendarClock size={15} className="text-amber-600 shrink-0 mt-0.5" />
              <div className="flex-1">
                <span className="font-semibold">El ingeniero dejó un aviso.</span>
                {tarea.reprogramacion_motivo && <div className="text-amber-700 italic mt-0.5">“{tarea.reprogramacion_motivo}”</div>}
                <span className="text-amber-700">Revisá (ajustá fechas si hace falta) y marcá atendido.</span>
              </div>
              <button type="button" onClick={async () => { if (!tarea) return; setBusy(true); try { await ingenieriaService.avanceTarea(tarea.id, { reprogramacion_pedida: false, reprogramacion_motivo: null }); onSaved() } catch (e: any) { setErr(e?.response?.data?.message || 'Error'); setBusy(false) } }}
                disabled={busy} className="shrink-0 rounded-md border border-amber-300 bg-white hover:bg-amber-100 px-2 py-0.5 text-[11px] font-semibold self-center">marcar atendido</button>
            </div>
          )}
          <L t="Tarea"><input value={f.nombre} onChange={(e) => set('nombre', e.target.value)} className="inp" /></L>
          <div className="grid grid-cols-2 gap-3">
            <L t="Responsable">
              {nuevoIng ? (
                <div className="flex items-center gap-1.5">
                  <input value={f.asignado_nombre ?? ''} onChange={(e) => set('asignado_nombre', e.target.value)} placeholder="Nombre del ingeniero" className="inp" autoFocus />
                  <button type="button" onClick={() => { setNuevoIng(false); set('asignado_nombre', '') }} title="Elegir de la lista" className="text-[11px] text-stone-400 hover:text-stone-700 whitespace-nowrap">↩ lista</button>
                </div>
              ) : (
                <select value={f.asignado_nombre ?? ''} onChange={(e) => { if (e.target.value === '__nuevo__') { setNuevoIng(true); set('asignado_nombre', '') } else set('asignado_nombre', e.target.value) }} className="inp">
                  <option value="">— sin asignar —</option>
                  {engineers.map((n) => <option key={n} value={n}>{n}</option>)}
                  <option value="__nuevo__">+ Otro…</option>
                </select>
              )}
            </L>
            <L t="Estado"><select value={f.estado} onChange={(e) => set('estado', e.target.value)} className="inp"><option value="pendiente">Pendiente</option><option value="en_curso">En curso</option><option value="hecha">Completada</option><option value="na">No aplica</option></select></L>
          </div>

          {/* #7 Revisión del cliente: decisión + comentarios. Aprobado abre el gate #8;
              Rechazado reabre shop_drawings (el ingeniero re-dibuja, el PM ajusta los días). */}
          {tarea?.tipo_clave === 'client_review' && (
            <L t="Decisión del cliente">
              <div className="space-y-2">
                <textarea value={decComent} onChange={(e) => setDecComent(e.target.value)} rows={2}
                  placeholder="Comentarios del cliente (qué pidió / por qué rechazó)…"
                  className="inp resize-none text-[12.5px]" />
                <div className="flex gap-2">
                  {DEC_OPTS.map((o) => (
                    <button type="button" key={o.k} onClick={() => setDecision(o.k)} disabled={busy}
                      className={`flex-1 rounded-lg border px-2 py-1.5 text-[12px] font-semibold transition ${tarea.decision === o.k ? o.on : 'border-stone-200 text-stone-500 hover:bg-stone-50'}`}>
                      {o.label}
                    </button>
                  ))}
                </div>
                {tarea.decision === 'rechazado' && <p className="text-[11px] text-rose-600">Al rechazar, Shop Drawings vuelve a pendiente para re-dibujar. Ajustá sus días para mover el schedule.</p>}
              </div>
            </L>
          )}
          <div className="grid grid-cols-2 gap-3">
            <L t="% de asignación"><input type="number" step="0.1" min="0" value={f.allocation_pct} onChange={(e) => set('allocation_pct', Number(e.target.value))} className="inp" /></L>
            <L t="Duración (días)"><input type="number" step="0.5" min="0" value={f.dur_dias} onChange={(e) => set('dur_dias', Number(e.target.value))} className="inp" /></L>
          </div>
          {/* Las fechas las calcula el CPM (duración + predecesores + entrega fija). Solo lectura:
              el PM mueve el schedule ajustando la DURACIÓN y los predecesores, no tipeando fechas. */}
          <L t="Fechas (calculadas)">
            <div className="text-sm text-stone-600 bg-stone-50 border border-stone-200 rounded-lg px-3 py-2">
              {tarea?.fecha_inicio && tarea?.fecha_fin
                ? <><span className="font-semibold">{fmtD(tarea.fecha_inicio)}</span> → <span className="font-semibold">{fmtD(tarea.fecha_fin)}</span></>
                : <span className="text-stone-400 italic">se calculan al guardar</span>}
              <span className="block text-[11px] text-stone-400 mt-0.5">El sistema las recalcula desde la duración y los predecesores.</span>
            </div>
          </L>

          {/* Predecesores — esta tarea empieza después de… (recalcula holgura al guardar) */}
          {planTareas && (
            <L t="Predecesores · depende de">
              <div className="space-y-1.5">
                {preds.length === 0 && <div className="text-[12px] text-stone-400 italic">Sin predecesores (arranca al inicio del proyecto).</div>}
                {preds.map((p) => (
                  <div key={p.id} className="flex items-center gap-2 bg-stone-50 rounded-lg px-2 py-1.5">
                    <span className="flex-1 text-[13px] text-stone-700 truncate">{nameOf(p.id)}</span>
                    <select value={p.tipo} onChange={(e) => setPreds((xs) => xs.map((x) => x.id === p.id ? { ...x, tipo: e.target.value as 'FS' | 'FF' | 'SF' } : x))}
                      className="rounded-md border border-stone-300 px-1 py-1 text-[11px] text-stone-700" title="Tipo de relación (MS Project)">
                      <option value="FS">después de (FS)</option>
                      <option value="FF">termina junto (FF)</option>
                      <option value="SF">inicio→fin (SF)</option>
                    </select>
                    <span className="text-[11px] text-stone-400">lag</span>
                    <input type="number" step="1" value={p.lag} onChange={(e) => setPreds((xs) => xs.map((x) => x.id === p.id ? { ...x, lag: Math.trunc(Number(e.target.value) || 0) } : x))}
                      className="w-14 rounded-md border border-stone-300 px-1.5 py-1 text-[12px] text-stone-800" />
                    <span className="text-[11px] text-stone-400">d</span>
                    <button onClick={() => setPreds((xs) => xs.filter((x) => x.id !== p.id))} className="text-stone-400 hover:text-rose-600"><X size={14} /></button>
                  </div>
                ))}
                {opciones.length > 0 && (
                  <select value="" onChange={(e) => { const id = Number(e.target.value); if (id) setPreds((xs) => [...xs, { id, lag: 0, tipo: 'FS' }]) }}
                    className="inp text-[13px]">
                    <option value="">+ agregar predecesor…</option>
                    {opciones.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
                  </select>
                )}
              </div>
            </L>
          )}

          {/* Sucesores — estas tareas empiezan después de esta (recalcula holgura al guardar).
              Con esto una tarea nueva se inserta "en el medio" de un tiro: predecesor = la de
              antes, sucesor = la de después; la cadena pasa por ella y el schedule se recalcula. */}
          {planTareas && (
            <L t="Sucesores · empiezan después de esta">
              <div className="space-y-1.5">
                {succs.length === 0 && <div className="text-[12px] text-stone-400 italic">Sin sucesores (nada la espera todavía).</div>}
                {succs.map((s) => (
                  <div key={s.id} className="flex items-center gap-2 bg-stone-50 rounded-lg px-2 py-1.5">
                    <span className="flex-1 text-[13px] text-stone-700 truncate">{nameOf(s.id)}</span>
                    <span className="text-[11px] text-stone-400">lag</span>
                    <input type="number" step="1" value={s.lag} onChange={(e) => setSuccs((xs) => xs.map((x) => x.id === s.id ? { ...x, lag: Math.trunc(Number(e.target.value) || 0) } : x))}
                      className="w-14 rounded-md border border-stone-300 px-1.5 py-1 text-[12px] text-stone-800" />
                    <span className="text-[11px] text-stone-400">d</span>
                    <button onClick={() => setSuccs((xs) => xs.filter((x) => x.id !== s.id))} className="text-stone-400 hover:text-rose-600"><X size={14} /></button>
                  </div>
                ))}
                {opciones.length > 0 && (
                  <select value="" onChange={(e) => { const id = Number(e.target.value); if (id) setSuccs((xs) => [...xs, { id, lag: 0 }]) }}
                    className="inp text-[13px]">
                    <option value="">+ agregar sucesor…</option>
                    {opciones.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
                  </select>
                )}
              </div>
            </L>
          )}

          {/* Paralela a — arranca junto con otra tarea (dependencia SS "start-to-start").
              Es lo natural para trabajo que corre en paralelo (ej. Long Lead ∥ Shop Drawings):
              no espera a la otra, arrancan al mismo tiempo. */}
          {planTareas && (
            <L t="Paralela a · arranca junto con">
              <div className="space-y-1.5">
                {pars.length === 0 && <div className="text-[12px] text-stone-400 italic">Sin paralelas (arranca según sus predecesores).</div>}
                {pars.map((pid) => (
                  <div key={pid} className="flex items-center gap-2 bg-forest-50 rounded-lg px-2 py-1.5">
                    <Split size={13} className="text-forest-600 shrink-0" />
                    <span className="flex-1 text-[13px] text-stone-700 truncate">{nameOf(pid)}</span>
                    <button onClick={() => setPars((xs) => xs.filter((x) => x !== pid))} className="text-stone-400 hover:text-rose-600"><X size={14} /></button>
                  </div>
                ))}
                {opciones.length > 0 && (
                  <select value="" onChange={(e) => { const id = Number(e.target.value); if (id) setPars((xs) => [...xs, id]) }}
                    className="inp text-[13px]">
                    <option value="">+ marcar paralela a…</option>
                    {opciones.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
                  </select>
                )}
              </div>
            </L>
          )}

          {err && <div className="text-sm text-rose-600">{err}</div>}
        </div>
        <div className="mt-4 flex items-center gap-2">
          {tarea && <button onClick={del} disabled={busy} className="inline-flex items-center gap-1 text-sm text-rose-600 hover:text-rose-800 px-2 py-2"><Trash2 size={14} /> Borrar</button>}
          <button onClick={onClose} disabled={busy} className="ml-auto px-3 py-2 text-sm text-stone-500">Cancelar</button>
          <button onClick={save} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-forest-600 hover:bg-forest-700 disabled:opacity-50 text-white text-sm font-semibold px-4 py-2">{busy ? <Loader2 className="animate-spin" size={15} /> : 'Guardar'}</button>
        </div>
      </div>
      <style>{`.inp{width:100%;border:1px solid #d6d3d1;border-radius:.5rem;padding:.45rem .6rem;font-size:.875rem;color:#1c1917}.inp:focus{outline:none;box-shadow:0 0 0 2px #86bd8b}`}</style>
    </div>
  )
}
function L({ t, children }: { t: string; children: React.ReactNode }) {
  return <label className="block"><span className="text-[11px] uppercase tracking-wide text-stone-400 font-semibold">{t}</span><div className="mt-1">{children}</div></label>
}
