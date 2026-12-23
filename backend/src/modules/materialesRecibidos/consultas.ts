import pool from '../../db/pool'
import { supabase, SUPABASE_BUCKET } from '../../utils/supabase'
import { estadoItemPorCantidad } from '../../utils/recepcionCantidades'
import { logger } from '../../utils/logger'

/** Estación del kiosko que ve esta consulta. */
const ESTACION = 'final'

/**
 * Categorías que en Final NO se consultan (decisión de Chali 2026-12-22).
 * Para ocultar o mostrar otra, se cambia acá y en ningún otro lado.
 * Se compara en mayúsculas y sin espacios de más.
 */
const CATEGORIAS_OCULTAS = ['MILLWORK', 'SHEET GOODS', 'PLYWOOD', 'PAINT', 'SOLID WOOD']
/** "Laminados" está escrito de muchas formas (LAMINATE, LAMINATES & SURFACING…). */
const PATRON_OCULTO = '%LAMINATE%'

const URL_FIRMADA_SEG = 3600

/**
 * Una fila por material pedido en una OC no cancelada. Si el material no tiene
 * categoría (compras sin MTO) vale la de la OC; sin ninguna de las dos, se muestra.
 */
const VISIBLES = `
  WITH visibles AS (
    SELECT i.orden_compra_id AS oc_id, i.material_id, oc.numero AS oc_numero, oc.estado::text AS oc_estado,
           oc.fecha_entrega_real, COALESCE(oc.proyecto_id, m.proyecto_id) AS proyecto_id,
           COALESCE(m.codigo, '') AS codigo, COALESCE(NULLIF(TRIM(m.descripcion), ''), i.descripcion) AS descripcion,
           COALESCE(i.unidad, m.unidad) AS unidad, i.cantidad,
           UPPER(TRIM(COALESCE(NULLIF(TRIM(m.categoria), ''), oc.categoria, ''))) AS categoria
      FROM (SELECT orden_compra_id, material_id, MIN(descripcion) AS descripcion,
                   MIN(unidad) AS unidad, SUM(cantidad) AS cantidad
              FROM items_orden_compra
             GROUP BY orden_compra_id, material_id, CASE WHEN material_id IS NULL THEN id END) i
      JOIN ordenes_compra oc ON oc.id = i.orden_compra_id AND oc.estado <> 'cancelada'
      LEFT JOIN materiales_mto m ON m.id = i.material_id
  ), filtrados AS (
    SELECT * FROM visibles WHERE categoria <> ALL($1::text[]) AND categoria NOT LIKE $2
  )`
const FILTRO = [CATEGORIAS_OCULTAS, PATRON_OCULTO]

export async function puedeVerMateriales(personalId: number): Promise<boolean> {
  const { rows } = await pool.query(
    `SELECT 1 FROM personal_taller pt
       JOIN personal_estaciones pe ON pe.personal_id = pt.id AND pe.estacion = $2 AND pe.activo
      WHERE pt.id = $1 AND pt.activo LIMIT 1`,
    [personalId, ESTACION],
  )
  return rows.length > 0
}

export async function listarProyectos() {
  const { rows } = await pool.query(
    `${VISIBLES}
     SELECT p.id, p.codigo, p.nombre,
            COALESCE(MAX(r.fecha) >= CURRENT_DATE - 60, false) AS reciente
       FROM (SELECT DISTINCT proyecto_id, oc_id FROM filtrados) f
       JOIN proyectos p ON p.id = f.proyecto_id
       LEFT JOIN LATERAL (
         SELECT MAX(fecha_recepcion) AS fecha FROM recepciones
          WHERE orden_compra_id = f.oc_id AND estado <> 'pendiente'
       ) r ON true
      GROUP BY p.id, p.codigo, p.nombre
      ORDER BY reciente DESC,
               CASE WHEN MAX(r.fecha) >= CURRENT_DATE - 60 THEN MAX(r.fecha) END DESC NULLS LAST,
               p.codigo DESC`,
    FILTRO,
  )
  return rows as { id: number; codigo: string; nombre: string; reciente: boolean }[]
}

interface Fila {
  oc_id: number; material_id: number | null; oc_numero: string; oc_estado: string
  codigo: string; descripcion: string; unidad: string | null; cantidad: string; categoria: string
  lineas: number; recibido: boolean | null; ordenada: string | null; acumulada: string | null
  fecha: string | null
}

export async function listarMateriales(proyectoId: number, baseLocal: string) {
  const { rows } = await pool.query<Fila>(
    `${VISIBLES}
     SELECT f.oc_id, f.material_id, f.oc_numero, f.oc_estado, f.codigo, f.descripcion, f.unidad,
            f.cantidad, f.categoria, r.lineas, r.recibido, r.ordenada, r.acumulada,
            TO_CHAR(COALESCE(r.fecha, CASE WHEN r.lineas = 0 AND f.oc_estado = 'recibida'
                                          THEN f.fecha_entrega_real END), 'MM/DD/YYYY') AS fecha
       FROM filtrados f
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS lineas, BOOL_OR(rm.recibido) AS recibido,
                MAX(rm.cantidad_ordenada) AS ordenada, SUM(rm.cantidad_recibida) AS acumulada,
                MAX(rec.fecha_recepcion) FILTER (WHERE rm.recibido OR rm.cantidad_recibida > 0) AS fecha
           FROM recepcion_materiales rm
           JOIN recepciones rec ON rec.id = rm.id_recepcion
          WHERE rec.orden_compra_id = f.oc_id AND rm.id_material = f.material_id
       ) r ON true
      WHERE f.proyecto_id = $3`,
    [...FILTRO, proyectoId],
  )

  const fotos = await portadasPorOC([...new Set(rows.map((r) => r.oc_id))], baseLocal)

  const materiales = rows.map((r) => {
    // Sin renglones de recepción pero con la OC cerrada como recibida: llegó, sin detalle.
    const legado = r.lineas > 0 ? r.recibido === true : r.oc_estado === 'recibida'
    const { estado, sin_cantidad } = estadoItemPorCantidad(
      r.ordenada == null ? null : Number(r.ordenada), Number(r.acumulada ?? 0), legado)
    const llego = estado !== 'PENDIENTE'
    return {
      id: `${r.oc_id}-${r.material_id ?? r.descripcion}`,
      // Las compras sin MTO tienen un código automático que en el taller nadie reconoce.
      cm_code: r.codigo.startsWith('NOMTO') ? null : r.codigo || null,
      descripcion: r.descripcion,
      categoria: r.categoria || null,
      oc_id: r.oc_id,
      oc_numero: r.oc_numero,
      estado,
      unidad: r.unidad,
      cantidad_pedida: Number(r.ordenada ?? r.cantidad),
      cantidad_recibida: sin_cantidad ? null : Number(r.acumulada ?? 0),
      fecha: llego ? r.fecha : null,
    }
  })
  // Hardware siempre arriba (decisión de Chali); después por código, con orden natural.
  const peso = (c: string | null) => (c === 'HARDWARE' ? 0 : 1)
  materiales.sort((a, b) =>
    peso(a.categoria) - peso(b.categoria)
    || Number(!a.cm_code) - Number(!b.cm_code)
    || (a.cm_code ?? a.descripcion).localeCompare(b.cm_code ?? b.descripcion, 'es', { numeric: true }))

  return { materiales, fotos }
}

// ─── Fotos ───────────────────────────────────────────────────────────────────
// Se guardan por orden de compra, no por material. Las originales pesan ~3 MB: al
// kiosko le mandamos versiones achicadas por Supabase (miniatura ~20 KB) y, como
// respaldo por si el achicado no responde (cupo del plan), también la original.
const MINI = { width: 320, height: 320, resize: 'cover', quality: 65 } as const
const GRANDE = { width: 1600, height: 1600, resize: 'contain', quality: 75 } as const

const ES_FOTO = `tipo LIKE 'material_recibido%' AND filename !~* '\\.pdf$'`

async function urlFoto(filename: string, tamano: typeof MINI | typeof GRANDE | null, baseLocal: string): Promise<string | null> {
  if (!supabase) return `${baseLocal}/uploads/${filename}`
  const { data, error } = await supabase.storage.from(SUPABASE_BUCKET)
    .createSignedUrl(filename, URL_FIRMADA_SEG, tamano ? { transform: tamano } : undefined)
  // Sin foto la lista igual sirve: se avisa en el log y se sigue.
  if (error) logger.warn('materiales recibidos: no se pudo firmar la foto', { filename, err: error.message })
  return data?.signedUrl ?? null
}

/** Para la lista: miniatura de la foto más nueva de cada OC y cuántas hay. */
async function portadasPorOC(ocIds: number[], baseLocal: string) {
  const fotos: Record<number, { mini: string | null; original: string | null; cantidad: number }> = {}
  if (!ocIds.length) return fotos
  const { rows } = await pool.query<{ oc_id: number; filename: string; cantidad: number }>(
    `SELECT DISTINCT ON (orden_compra_id) orden_compra_id AS oc_id, filename,
            COUNT(*) OVER (PARTITION BY orden_compra_id)::int AS cantidad
       FROM oc_imagenes WHERE orden_compra_id = ANY($1::int[]) AND ${ES_FOTO}
      ORDER BY orden_compra_id, created_at DESC, id DESC`,
    [ocIds],
  )
  await Promise.all(rows.map(async (r) => {
    const [mini, original] = await Promise.all([urlFoto(r.filename, MINI, baseLocal), urlFoto(r.filename, null, baseLocal)])
    fotos[r.oc_id] = { mini, original, cantidad: r.cantidad }
  }))
  return fotos
}

/** Todas las fotos de una OC, solo si tiene algún material que esta consulta muestra. */
export async function fotosDeOC(ocId: number, baseLocal: string) {
  const { rows } = await pool.query<{ filename: string }>(
    `${VISIBLES}
     SELECT filename FROM oc_imagenes
      WHERE orden_compra_id = $3 AND ${ES_FOTO}
        AND EXISTS (SELECT 1 FROM filtrados WHERE oc_id = $3)
      ORDER BY created_at DESC, id DESC`,
    [...FILTRO, ocId],
  )
  const fotos = await Promise.all(rows.map(async (r) => {
    const [mini, grande, original] = await Promise.all(
      [MINI, GRANDE, null].map((t) => urlFoto(r.filename, t, baseLocal)))
    return { mini, grande, original }
  }))
  return fotos.filter((f) => f.grande || f.original)
}
