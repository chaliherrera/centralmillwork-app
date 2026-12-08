import { useState, useEffect } from 'react'
import { ClipboardList, Inbox, Gauge, Users, Loader2 } from 'lucide-react'
import PendientesScheduler from '@/components/modules/estimados/PendientesScheduler'
import DealsEnCurso from '@/components/modules/estimados/DealsEnCurso'
import ReprogramacionesPendientes from '@/components/modules/ingenieria/ReprogramacionesPendientes'
import DepositosBloqueando from '@/components/modules/ingenieria/DepositosBloqueando'
import GestionIngenieros from '@/components/modules/ingenieria/GestionIngenieros'
import CambiarIngeniero from '@/components/modules/ingenieria/CambiarIngeniero'
import { ingenieriaService, type IngCarga } from '@/services/ingenieria'
import IngenieriaPlan, { VistaDisponibilidad } from './IngenieriaPlan'
import Escritorio from '@/components/escritorio/Escritorio'
import PagosPorCobrar from '@/components/modules/ingenieria/PagosPorCobrar'
import InstalacionesPM from '@/components/modules/ingenieria/InstalacionesPM'
import NovedadesObraPM from '@/components/modules/ingenieria/NovedadesObraPM'

// Escritorio del PM. El PM es el dueño del recurso Ingeniería: acá tiene su bandeja
// (planes sugeridos a aceptar + lo que le toca) y el Plan de Ingeniería (capacidad,
// plan por proyecto, asignación). "Revisar plan" desde la bandeja abre el plan del
// proyecto para podar/asignar antes de aceptar.
export default function ProjectMgmt() {
  const [tab, setTab] = useState<'bandeja' | 'plan' | 'ingenieros'>('bandeja')
  const [revisarProy, setRevisarProy] = useState<string | undefined>()
  const [refreshKey, setRefreshKey] = useState(0)  // bump → re-monta heatmap + plan tras reasignar
  const goPlan = () => { setRevisarProy(undefined); setTab('plan') }
  const onRevisar = (ext: string) => { setRevisarProy(ext); setTab('plan') }
  const tabCls = (t: string) =>
    `inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold ${tab === t ? 'bg-forest-600 text-white' : 'text-stone-500 hover:text-stone-800'}`

  return (
    <div className="py-4 px-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-forest-50 flex items-center justify-center shrink-0">
            <ClipboardList className="text-forest-600" size={20} />
          </div>
          <div>
            <h1 className="text-lg font-bold text-stone-900 leading-tight">Scheduler · Dirección de proyecto</h1>
            <p className="text-xs text-stone-500 leading-tight">Tu bandeja y la gestión de recursos de Ingeniería, en un solo lugar.</p>
          </div>
        </div>
        <div className="inline-flex rounded-xl border border-stone-200 bg-white p-1 text-sm">
          <button onClick={() => setTab('bandeja')} className={tabCls('bandeja')}><Inbox size={15} /> Bandeja</button>
          <button onClick={goPlan} className={tabCls('plan')}><Gauge size={15} /> Plan de Ingeniería</button>
          <button onClick={() => setTab('ingenieros')} className={tabCls('ingenieros')}><Users size={15} /> Ingenieros</button>
        </div>
      </div>

      {tab === 'bandeja' && (
        <div className="max-w-3xl mx-auto space-y-5 mt-4">
          {/* Fase 2: take-offs que Estimados mandó, esperando que el Scheduler arme el plan. */}
          <PendientesScheduler onArmar={onRevisar} />
          <PagosPorCobrar />
          {/* Instalaciones (handoff 3 etapas): el PM inicia y, tras la verificación de Campo, cierra. */}
          <InstalacionesPM />
          {/* Novedades de obra: lo que Campo registra por ítem (fotos, observaciones, firmas). */}
          <NovedadesObraPM />
          <DepositosBloqueando onRevisar={onRevisar} />
          <ReprogramacionesPendientes onRevisar={onRevisar} />
          <DealsEnCurso mode="pm" />
          {/* Piedra (countertops): proveedor externo, 100% del PM. Los 3 pasos (medición →
              fabricación → instalación) aparecen acá encadenados. Solo si hay algo (hideWhenEmpty). */}
          <Escritorio rol="externo" hideWhenEmpty titulo="Piedra · countertops"
            subtitulo="Proveedor externo — confirmá cada paso: medición, fabricación e instalación." />
        </div>
      )}
      {tab === 'plan' && (
        <div className="mt-4 space-y-4">
          {revisarProy && (
            <div className="max-w-[1180px] mx-auto">
              <div className="text-[11px] uppercase tracking-wider text-stone-400 font-semibold mb-2">La propuesta del sistema · la carga del ingeniero propuesto</div>
              <HeatIngenieroPropuesto proyectoExt={revisarProy} refreshKey={refreshKey} onChanged={() => setRefreshKey((k) => k + 1)} />
            </div>
          )}
          <IngenieriaPlan key={`${revisarProy ?? 'all'}:${refreshKey}`} embedded initialProyecto={revisarProy} initialMode={revisarProy ? 'proyecto' : undefined} />
        </div>
      )}
      {tab === 'ingenieros' && (
        <div className="max-w-3xl mx-auto mt-4">
          <GestionIngenieros />
        </div>
      )}
    </div>
  )
}

// El PM, al revisar un plan propuesto, ve PRIMERO la carga del ingeniero propuesto (su
// heat map). El propuesto = el ingeniero más asignado en el plan de este proyecto. Desde
// el heatmap puede desplegar a todos los ingenieros para buscar una alternativa.
function HeatIngenieroPropuesto({ proyectoExt, refreshKey, onChanged }: { proyectoExt: string; refreshKey?: number; onChanged?: () => void }) {
  const [carga, setCarga] = useState<IngCarga | null>(null)
  const [propuesto, setPropuesto] = useState<string | undefined>()
  const [ruta, setRuta] = useState<boolean[] | undefined>()
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let live = true
    setLoading(true)
    ;(async () => {
      try {
        const [c, t] = await Promise.all([ingenieriaService.getCarga(), ingenieriaService.getTareas(proyectoExt)])
        if (!live) return
        setCarga(c.data)
        // El propuesto = el más asignado en el plan de este proyecto.
        const freq = new Map<string, number>()
        for (const tarea of t.data ?? []) if (tarea.asignado_nombre) freq.set(tarea.asignado_nombre, (freq.get(tarea.asignado_nombre) ?? 0) + 1)
        const prop = [...freq.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
        setPropuesto(prop)
        // Ruta tentativa: qué semanas ocupan las tareas del propuesto en ESTE proyecto,
        // alineadas a las mismas semanas del heatmap (para sobreponerlas a su carga).
        const semanas = c.data?.semanas ?? []
        const suyas = (t.data ?? []).filter((x) => x.asignado_nombre === prop && x.fecha_inicio && x.fecha_fin)
        const DAY = 86400000
        setRuta(semanas.map((w) => {
          const ws = new Date(w + 'T00:00:00').getTime(), we = ws + 6 * DAY
          return suyas.some((x) => {
            const ti = new Date(x.fecha_inicio! + 'T00:00:00').getTime(), tf = new Date(x.fecha_fin! + 'T00:00:00').getTime()
            return ti <= we && tf >= ws
          })
        }))
      } catch { if (live) { setCarga(null); setPropuesto(undefined); setRuta(undefined) } }
      finally { if (live) setLoading(false) }
    })()
    return () => { live = false }
  }, [proyectoExt, refreshKey])

  if (loading) return <div className="rounded-2xl border border-stone-200 bg-white py-16 text-center text-stone-400"><Loader2 className="animate-spin inline" size={20} /></div>
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-end">
        <CambiarIngeniero proyectoExt={proyectoExt} propuesto={propuesto}
          ingenieros={(carga?.ingenieros ?? []).map((i) => i.nombre)} onDone={() => onChanged?.()} />
      </div>
      <VistaDisponibilidad carga={carga} foco={propuesto} ruta={ruta} />
    </div>
  )
}

