import { createClient } from '@supabase/supabase-js'

const url = process.env.SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_KEY

export const supabaseEnabled = Boolean(url && key)

export const supabase = supabaseEnabled
  ? createClient(url!, key!, { auth: { persistSession: false } })
  : null

export const SUPABASE_BUCKET = process.env.SUPABASE_BUCKET || 'oc-imagenes'

// ── Fotos de OBRA: bucket PRIVADO aparte (Chali 2026-12-07) ────────────────────
// Las fotos de obra (inspección, observaciones, arreglos, firmas) no van al bucket
// general (público, compartido con OCs/muestras/QC): van a uno privado y se leen
// SOLO con URLs firmadas que vencen. Los paths nuevos llevan el prefijo 'priv/' para
// saber en qué bucket están (lo viejo sigue en el bucket general y sigue andando).
export const OBRA_BUCKET = process.env.OBRA_BUCKET
  || (SUPABASE_BUCKET.endsWith('-staging') ? 'obra-fotos-staging' : 'obra-fotos')
export const OBRA_PREFIX = 'priv/'

let obraBucketListo: Promise<void> | null = null
/** Crea el bucket privado de obra si todavía no existe (una vez por proceso). */
export function asegurarBucketObra(): Promise<void> {
  if (!supabase) return Promise.resolve()
  if (!obraBucketListo) {
    obraBucketListo = (async () => {
      const { data } = await supabase!.storage.getBucket(OBRA_BUCKET)
      if (!data) {
        const { error } = await supabase!.storage.createBucket(OBRA_BUCKET, { public: false })
        if (error && !/already exists/i.test(error.message)) throw error
      }
    })().catch((e) => { obraBucketListo = null; throw e })
  }
  return obraBucketListo
}

/** URL firmada (vence en ttlSeg) de una foto de obra, esté en el bucket privado o en el viejo. */
export async function urlFirmadaObra(path: string | null, ttlSeg = 3600): Promise<string | null> {
  if (!path || !supabase) return null
  const privado = path.startsWith(OBRA_PREFIX)
  const { data } = await supabase.storage
    .from(privado ? OBRA_BUCKET : SUPABASE_BUCKET)
    .createSignedUrl(privado ? path.slice(OBRA_PREFIX.length) : path, ttlSeg)
  return data?.signedUrl ?? null
}
