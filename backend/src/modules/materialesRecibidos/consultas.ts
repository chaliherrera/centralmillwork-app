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

  const fotos = await fotosPorOC([...new Set(rows.map((r) => r.oc_id))], baseLocal)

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

/** Fotos de la recepción por OC (la foto se guarda por orden de compra, no por material). */
async function fotosPorOC(ocIds: number[], baseLocal: string): Promise<Record<number, string[]>> {
  if (!ocIds.length) return {}
  const { rows } = await pool.query<{ orden_compra_id: number; filename: string }>(
    `SELECT orden_compra_id, filename FROM oc_imagenes
      WHERE orden_compra_id = ANY($1::int[]) AND tipo LIKE 'material_recibido%'
        AND filename !~* '\\.pdf$'
      ORDER BY created_at DESC, id DESC`,
    [ocIds],
  )
  const urls = new Map<string, string>()
  if (supabase && rows.length) {
    const { data, error } = await supabase.storage.from(SUPABASE_BUCKET)
      .createSignedUrls(rows.map((r) => r.filename), URL_FIRMADA_SEG)
    // Sin fotos la lista igual sirve: se avisa en el log y se sigue.
    if (error) logger.warn('materiales recibidos: no se pudieron firmar las fotos', { err: error.message })
    for (const d of data ?? []) if (d.path && d.signedUrl && !d.error) urls.set(d.path, d.signedUrl)
  } else {
    for (const r of rows) urls.set(r.filename, `${baseLocal}/uploads/${r.filename}`)
  }
  const porOC: Record<number, string[]> = {}
  for (const r of rows) {
    const url = urls.get(r.filename)
    if (url) (porOC[r.orden_compra_id] ??= []).push(url)
  }
  return porOC
}
