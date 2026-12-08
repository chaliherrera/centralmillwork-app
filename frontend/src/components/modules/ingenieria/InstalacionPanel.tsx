// ── Panel de detalle de la inspección en obra: solo lectura para el PM ──
// Todo lo que Campo registró en la obra, por ítem: estado de la inspección, fotos,
// observaciones (daño / imperfección / error de instalación) con sus arreglos, más
// las observaciones generales y las firmas de visita del cliente. Es donde el PM
// encuentra la información después de marcar "Visto" en Novedades de obra.
// No edita nada: el dueño del dato sigue siendo Campo (móvil).
import { useState } from 'react'
import { Wrench, X, Check, Loader2, PenLine } from 'lucide-react'
import type { InstalacionDetalle, InstalacionPunch } from '@/services/ingenieria'

const MES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']
const d = (iso: string) => new Date(iso.slice(0, 10) + 'T00:00:00')
const fmtD = (iso: string | null) => (iso ? `${d(iso).getDate()} ${MES[d(iso).getMonth()]}` : '—')
const shortProj = (p: string | null) => (p || '—').replace(/^\s*(\d{2}-\d{3})\s*/, '$1 · ')
const TIPO: Record<string, string> = { dano: 'Daño', imperfeccion: 'Imperfección', error_instalacion: 'Error de instalación' }
const etiqueta = (num: string | null, nombre: string | null) => (num ? `Ítem ${num}${nombre ? ` · ${nombre}` : ''}` : 'General')

function Thumb({ url, badge, ok }: { url: string | null; badge?: string; ok?: boolean }) {
  const [roto, setRoto] = useState(false)
  if (!url) return null
  const base = `relative w-14 h-14 rounded-lg border shrink-0 ${ok ? 'border-emerald-300' : 'border-stone-200'}`
  return (
    <a href={url} target="_blank" rel="noreferrer" className={roto ? `${base} bg-stone-50 flex items-center justify-center text-[10px] font-semibold text-stone-500` : 'relative block shrink-0'}>
      {roto ? 'Abrir foto' : <img src={url} alt="" onError={() => setRoto(true)} className={`${base} object-cover hover:opacity-90`} />}
      {badge && <span className="absolute top-0.5 left-0.5 rounded bg-emerald-600 text-white text-[8px] font-bold px-1">{badge}</span>}
    </a>
  )
}

function Observacion({ p }: { p: InstalacionPunch }) {
  const resuelto = p.estado === 'resuelto'
  return (
    <div className={`flex gap-2.5 rounded-lg border px-3 py-2 ${resuelto ? 'border-emerald-200 bg-emerald-50/50' : 'border-amber-200 bg-amber-50/60'}`}>
      <div className="flex gap-1.5">
        <Thumb url={p.foto_problema_url} />
        {resuelto && <Thumb url={p.foto_resuelto_url} badge="ARREGLO" ok />}
      </div>
      <div className="min-w-0 text-sm">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[11px] font-bold text-amber-700">{(p.tipo && TIPO[p.tipo]) || 'Observación'}</span>
          <span className={`rounded-full px-1.5 text-[10px] font-bold ${resuelto ? 'bg-emerald-600 text-white' : 'bg-amber-500 text-white'}`}>{resuelto ? 'arreglada' : 'abierta'}</span>
          <span className="text-[11px] text-stone-400">{fmtD(p.created_at)}</span>
        </div>
        <div className="text-stone-800 mt-0.5">{p.descripcion}</div>
        {p.area && <div className="text-[11px] text-stone-400">{p.area}</div>}
        {resuelto && p.nota_resuelto && <div className="text-[12px] text-stone-500">Arreglo: {p.nota_resuelto}</div>}
      </div>
    </div>
  )
}

export default function InstalacionPanel({ det, busy, proyecto, onClose }: { det: InstalacionDetalle | null; busy: boolean; proyecto: string; onClose: () => void }) {
  const items = det?.items ?? []
  const punch = det?.punch ?? []
  const firmas = det?.firmas ?? []
  const inspeccionados = items.filter((i) => i.instalado).length
  const abiertas = punch.filter((p) => p.estado !== 'resuelto').length
  const generales = punch.filter((p) => !p.op_id)
  return (
    <div className="fixed inset-0 bg-black/30 flex items-center justify-center p-4 z-50" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-3xl max-h-[88vh] overflow-hidden flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-5 py-3.5 border-b border-stone-100">
          <Wrench size={18} className="text-sky-600" />
          <div>
            <div className="font-bold text-stone-800 text-sm">Inspección en obra · {shortProj(proyecto)}</div>
            <div className="text-[11px] text-stone-400">
              {inspeccionados} de {items.length} ítems inspeccionados · {abiertas} observación(es) abierta(s) de {punch.length} · {firmas.length} firma(s) de visita
            </div>
          </div>
          <button onClick={onClose} className="ml-auto text-stone-400 hover:text-stone-700"><X size={20} /></button>
        </div>

        <div className="overflow-y-auto px-5 py-4 space-y-6">
          {busy ? <div className="py-14 text-center text-stone-400"><Loader2 className="animate-spin inline" size={22} /></div> : (
          <>
            {/* Ítems: estado, fotos y sus observaciones */}
            <div>
              <div className="text-xs font-bold uppercase tracking-wide text-stone-500 mb-2">Ítems</div>
              {items.length === 0 ? <div className="text-sm text-stone-400 italic">Este proyecto no tiene ítems cargados.</div> : (
                <div className="space-y-3">
                  {items.map((it) => {
                    const obs = punch.filter((p) => p.op_id === it.op_id)
                    const fotos = it.fotos?.length ? it.fotos : (it.foto_url ? [it.foto_url] : [])
                    return (
                      <div key={it.op_id} className="rounded-xl border border-stone-200 p-3">
                        <div className="flex items-center gap-2.5">
                          {!it.instalado
                            ? <span className="shrink-0 w-4 h-4 rounded-full border-2 border-stone-300 inline-block" />
                            : it.punch_abiertos > 0
                              ? <span className="shrink-0 w-4 h-4 rounded-full bg-amber-500 inline-block" />
                              : <Check size={16} className="shrink-0 text-emerald-600" />}
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-stone-800 truncate">{etiqueta(it.numero_item, it.nombre_item)}</div>
                            <div className="text-[11px] text-stone-400">
                              {it.numero_orden} · {!it.instalado ? 'sin inspeccionar' : it.punch_abiertos > 0 ? `inspeccionado ${fmtD(it.instalado_at)} · ${it.punch_abiertos} abierta(s)` : `inspeccionado OK ${fmtD(it.instalado_at)}`}
                            </div>
                          </div>
                        </div>
                        {fotos.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 mt-2.5">{fotos.map((f, i) => <Thumb key={i} url={f} />)}</div>
                        )}
                        {obs.length > 0 && <div className="space-y-1.5 mt-2.5">{obs.map((p) => <Observacion key={p.id} p={p} />)}</div>}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Observaciones generales (no son de un ítem) */}
            {generales.length > 0 && (
              <div>
                <div className="text-xs font-bold uppercase tracking-wide text-stone-500 mb-2">Observaciones generales</div>
                <div className="space-y-1.5">{generales.map((p) => <Observacion key={p.id} p={p} />)}</div>
              </div>
            )}

            {/* Firmas de visita */}
            <div>
              <div className="text-xs font-bold uppercase tracking-wide text-stone-500 mb-2">Firmas de visita</div>
              {firmas.length === 0 ? <div className="text-sm text-stone-400 italic">Todavía no firmó ninguna visita.</div> : (
                <div className="space-y-1.5">
                  {firmas.map((f) => (
                    <div key={f.id} className="flex items-center gap-3 rounded-lg border border-stone-200 px-3 py-2">
                      {f.firma_url
                        ? <a href={f.firma_url} target="_blank" rel="noreferrer"><img src={f.firma_url} alt="Firma" className="h-12 rounded border border-stone-200 bg-white" /></a>
                        : <PenLine size={16} className="text-stone-400" />}
                      <div className="text-sm">
                        <div className="font-semibold text-stone-800">{f.nombre_cliente || 'Cliente'}</div>
                        <div className="text-[11px] text-stone-400">{f.created_at}{f.nota ? ` · ${f.nota}` : ''}</div>
                      </div>
                    </div>
                  ))}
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
