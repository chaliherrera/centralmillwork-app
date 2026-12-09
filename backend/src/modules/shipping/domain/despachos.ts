// ─────────────────────────────────────────────────────────────────────────────
// Dominio — Control de carga (shipping) desde el kiosko
// ─────────────────────────────────────────────────────────────────────────────
// Flujo: proyecto → ítem → filas "mueble + pieza" (cada fila se cierra con ≥1 foto)
// → ✓ ítem → siguiente ítem… → fotos del camión y de la carga → cerrar.
// Reglas:
//   · Una fila (pieza) está completa cuando tiene al menos 1 foto.
//   · Un ítem se puede tildar (✓) si tiene ≥1 pieza y TODAS tienen foto.
//   · El despacho se cierra si tiene ≥1 ítem, todos tildados, ≥1 foto del camión
//     y ≥1 foto de la carga.
//   · Cerrado = INMUTABLE: ninguna escritura pasa (se valida con FOR UPDATE).
// Independiente del avance de las OPs (no mueve estaciones ni cierra hitos).
// ─────────────────────────────────────────────────────────────────────────────

import { PoolClient } from 'pg'
import pool from '../../../db/pool'
import { createError } from '../../../middleware/errorHandler'
import { supabase, OBRA_BUCKET, OBRA_PREFIX, SUPABASE_BUCKET } from '../../../utils/supabase'

export const TIPOS_FOTO_GENERAL = ['camion', 'carga'] as const
export type TipoFotoGeneral = typeof TIPOS_FOTO_GENERAL[number]
export const DESTINOS = ['cliente', 'instaladores'] as const

/** Zona horaria del taller (Dallas): la "fecha" de cada foto es la del día en planta, no la UTC del servidor. */
export const TZ_TALLER = process.env.APP_TZ || 'America/Chicago'
/** Fecha de hoy en el taller, AAAA-MM-DD. */
export function fechaTaller(d = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ_TALLER, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}

/** PRY-2026-562 → 26-562 (mismo criterio que codigoCliente() del frontend). */
export function codigoCorto(codigo: string): string {
  const m = /^PRY-\d{2}(\d{2})-(.+)$/i.exec(codigo)
  return m ? `${m[1]}-${m[2]}` : codigo
}

// ─── Lecturas ────────────────────────────────────────────────────────────────

/** Busca proyectos por lo que tipea el encargado: "562", "26-562" o "PRY-2026-562". */
export async function buscarProyectos(q: string) {
  const term = q.trim()
  if (term.length < 2) return []
  // "26-562" → buscar también "%562"; el resto, por código o nombre.
  const corto = /^(\d{2})-(.+)$/.exec(term)
  const patron = corto ? `%20${corto[1]}-${corto[2]}%` : `%${term}%`
  const { rows } = await pool.query(
    `SELECT id, codigo, nombre, cliente
       FROM proyectos
      WHERE codigo ILIKE $1 OR nombre ILIKE $2
      ORDER BY (codigo ILIKE $3) DESC, created_at DESC
      LIMIT 10`,
    [patron, `%${term}%`, `%-${term}`],
  )
  return rows.map((r) => ({ ...r, codigo_corto: codigoCorto(r.codigo) }))
}

/**
 * Ítems sugeridos = OPs de producción del proyecto (herencia E2E). Si el proyecto
 * no tiene OPs, la lista viene vacía y el ítem se escribe a mano.
 */
export async function itemsSugeridos(proyectoId: number) {
  const { rows } = await pool.query(
    `SELECT DISTINCT ON (lower(numero_item)) id AS op_id, numero_item, nombre_item, estacion_actual, status
       FROM ordenes_produccion
      WHERE proyecto_id = $1 AND tipo = 'PRODUCCION' AND status <> 'Cancelada'
      ORDER BY lower(numero_item), created_at DESC`,
    [proyectoId],
  )
  // Orden natural: 1, 2, 10 (no 1, 10, 2).
  return rows.sort((a, b) => a.numero_item.localeCompare(b.numero_item, undefined, { numeric: true }))
}

export async function listDespachos(opts: { estado?: string; proyectoId?: number; limit?: number }) {
  const params: unknown[] = []
  const where: string[] = []
  if (opts.estado) { params.push(opts.estado); where.push(`d.estado = $${params.length}`) }
  if (opts.proyectoId) { params.push(opts.proyectoId); where.push(`d.proyecto_id = $${params.length}`) }
  params.push(Math.min(opts.limit ?? 50, 200))
  const { rows } = await pool.query(
    `SELECT d.id, d.numero, d.estado, d.destino, d.created_at, d.cerrado_at,
            p.id AS proyecto_id, p.codigo AS proyecto_codigo, p.nombre AS proyecto_nombre, p.cliente,
            pt.nombre_completo AS creado_por,
            (SELECT COUNT(*)::int FROM shipping_items i WHERE i.despacho_id = d.id) AS items,
            (SELECT COUNT(*)::int FROM shipping_items i WHERE i.despacho_id = d.id AND i.completado_at IS NOT NULL) AS items_completos,
            (SELECT COUNT(*)::int FROM shipping_piezas s JOIN shipping_items i ON i.id = s.item_id WHERE i.despacho_id = d.id) AS piezas,
            (SELECT COUNT(*)::int FROM shipping_fotos f WHERE f.despacho_id = d.id) AS fotos
       FROM shipping_despachos d
       JOIN proyectos p ON p.id = d.proyecto_id
       LEFT JOIN personal_taller pt ON pt.id = d.personal_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY (d.estado = 'en_carga') DESC, d.created_at DESC
      LIMIT $${params.length}`,
    params,
  )
  return rows.map((r) => ({ ...r, proyecto_codigo_corto: codigoCorto(r.proyecto_codigo) }))
}

/**
 * URLs firmadas en LOTE (una llamada a Supabase por bucket, no una por foto).
 * Si Storage falla, las fotos vienen sin URL pero el despacho se abre igual.
 */
async function firmarLote(paths: string[], ttlSeg: number): Promise<(string | null)[]> {
  const out: (string | null)[] = paths.map(() => null)
  if (!supabase || paths.length === 0) return out
  const grupos = new Map<string, { idx: number; key: string }[]>()
  paths.forEach((p, idx) => {
    const priv = p.startsWith(OBRA_PREFIX)
    const bucket = priv ? OBRA_BUCKET : SUPABASE_BUCKET
    const arr = grupos.get(bucket) ?? []
    arr.push({ idx, key: priv ? p.slice(OBRA_PREFIX.length) : p })
    grupos.set(bucket, arr)
  })
  await Promise.all([...grupos.entries()].map(async ([bucket, arr]) => {
    try {
      const { data } = await supabase!.storage.from(bucket).createSignedUrls(arr.map((a) => a.key), ttlSeg)
      data?.forEach((d, i) => { out[arr[i].idx] = d.signedUrl ?? null })
    } catch { /* sin vista previa; el registro sigue válido */ }
  }))
  return out
}

export interface FotoDTO {
  id: number; tipo: string; item_id: number | null; pieza_id: number | null
  numero_item: string | null; fecha: string; url: string | null
  origen: string; created_at: string; tomada_por: string | null
}

/** Despacho completo (ítems → piezas → fotos) con URLs firmadas y el estado de cada regla. */
export async function getDespacho(id: number, ttlSeg = 3600) {
  const { rows: [d] } = await pool.query(
    `SELECT d.*, p.codigo AS proyecto_codigo, p.nombre AS proyecto_nombre, p.cliente,
            pt.nombre_completo AS creado_por, pc.nombre_completo AS cerrado_por_nombre
       FROM shipping_despachos d
       JOIN proyectos p ON p.id = d.proyecto_id
       LEFT JOIN personal_taller pt ON pt.id = d.personal_id
       LEFT JOIN personal_taller pc ON pc.id = d.cerrado_por
      WHERE d.id = $1`,
    [id],
  )
  if (!d) throw createError('Despacho no encontrado', 404)

  const [{ rows: items }, { rows: piezas }, { rows: fotos }] = await Promise.all([
    pool.query(`SELECT * FROM shipping_items WHERE despacho_id = $1 ORDER BY id`, [id]),
    pool.query(
      `SELECT s.*, pt.nombre_completo AS cargado_por
         FROM shipping_piezas s JOIN shipping_items i ON i.id = s.item_id
         LEFT JOIN personal_taller pt ON pt.id = s.personal_id
        WHERE i.despacho_id = $1 ORDER BY s.id`,
      [id],
    ),
    pool.query(
      `SELECT f.*, f.fecha::text AS fecha, pt.nombre_completo AS tomada_por
         FROM shipping_fotos f LEFT JOIN personal_taller pt ON pt.id = f.personal_id
        WHERE f.despacho_id = $1 ORDER BY f.id`,
      [id],
    ),
  ])

  const urls = await firmarLote(fotos.map((f) => f.filename as string), ttlSeg)
  const fotosDTO: FotoDTO[] = fotos.map((f, i) => ({
    id: f.id, tipo: f.tipo, item_id: f.item_id, pieza_id: f.pieza_id,
    numero_item: f.numero_item, fecha: f.fecha, origen: f.origen,
    created_at: f.created_at, tomada_por: f.tomada_por,
    url: urls[i],
  }))

  const itemsDTO = items.map((it) => {
    const ps = piezas.filter((p) => p.item_id === it.id).map((p) => ({
      ...p, fotos: fotosDTO.filter((f) => f.pieza_id === p.id),
    }))
    const piezasSinFoto = ps.filter((p) => p.fotos.length === 0).length
    return {
      ...it,
      piezas: ps,
      completo: it.completado_at !== null,
      puede_completar: ps.length > 0 && piezasSinFoto === 0,
      piezas_sin_foto: piezasSinFoto,
    }
  })

  const fotosCamion = fotosDTO.filter((f) => f.tipo === 'camion')
  const fotosCarga = fotosDTO.filter((f) => f.tipo === 'carga')
  const itemsCompletos = itemsDTO.length > 0 && itemsDTO.every((i) => i.completo)
  const faltan: string[] = []
  if (itemsDTO.length === 0) faltan.push('Cargar al menos un ítem')
  else if (!itemsCompletos) faltan.push('Terminar (✓) todos los ítems')
  if (fotosCamion.length === 0) faltan.push('Foto del camión')
  if (fotosCarga.length === 0) faltan.push('Foto de la carga dentro del camión')

  return {
    ...d,
    proyecto_codigo_corto: codigoCorto(d.proyecto_codigo),
    items: itemsDTO,
    fotos_camion: fotosCamion,
    fotos_carga: fotosCarga,
    resumen: {
      items: itemsDTO.length,
      items_completos: itemsDTO.filter((i) => i.completo).length,
      piezas: piezas.length,
      unidades: piezas.reduce((s, p) => s + Number(p.cantidad || 0), 0),
      fotos: fotosDTO.length,
    },
    items_completos: itemsCompletos,
    puede_cerrar: d.estado === 'en_carga' && faltan.length === 0,
    faltan,
  }
}

// ─── Escrituras (todas en transacción, con el despacho bloqueado) ─────────────

/** Bloquea el despacho y exige que siga abierto. Devuelve la fila. */
async function lockAbierto(client: PoolClient, despachoId: number) {
  const { rows: [d] } = await client.query(
    `SELECT d.*, p.codigo AS proyecto_codigo
       FROM shipping_despachos d JOIN proyectos p ON p.id = d.proyecto_id
      WHERE d.id = $1 FOR UPDATE OF d`,
    [despachoId],
  )
  if (!d) throw createError('Despacho no encontrado', 404)
  if (d.estado !== 'en_carga') throw createError('Este despacho ya está cerrado: no se puede modificar', 409)
  return d as { id: number; proyecto_id: number; proyecto_codigo: string }
}

async function despachoDeItem(client: PoolClient, itemId: number): Promise<number> {
  const { rows: [r] } = await client.query(`SELECT despacho_id FROM shipping_items WHERE id = $1`, [itemId])
  if (!r) throw createError('Ítem no encontrado', 404)
  return r.despacho_id
}

async function itemDePieza(client: PoolClient, piezaId: number) {
  const { rows: [r] } = await client.query(
    `SELECT s.id, s.item_id, i.despacho_id, i.numero_item, i.completado_at
       FROM shipping_piezas s JOIN shipping_items i ON i.id = s.item_id WHERE s.id = $1`,
    [piezaId],
  )
  if (!r) throw createError('Fila no encontrada', 404)
  return r as { id: number; item_id: number; despacho_id: number; numero_item: string; completado_at: string | null }
}

export async function crearDespacho(client: PoolClient, p: { proyectoId: number; personalId: number; dispositivo?: string | null }) {
  const { rows: [proy] } = await client.query(`SELECT id FROM proyectos WHERE id = $1`, [p.proyectoId])
  if (!proy) throw createError('Proyecto no encontrado', 404)
  const { rows: [d] } = await client.query(
    `INSERT INTO shipping_despachos (proyecto_id, personal_id, dispositivo)
     VALUES ($1, $2, $3) RETURNING id, created_at`,
    [p.proyectoId, p.personalId, p.dispositivo ?? null],
  )
  // Número legible y correlativo por id (sin carreras): SHP-2026-0007.
  const anio = new Date(d.created_at).getFullYear()
  await client.query(
    `UPDATE shipping_despachos SET numero = $2 WHERE id = $1`,
    [d.id, `SHP-${anio}-${String(d.id).padStart(4, '0')}`],
  )
  return d.id as number
}

export async function actualizarDatos(client: PoolClient, despachoId: number, datos: Partial<Record<'destino' | 'transportista' | 'chofer' | 'patente' | 'precinto' | 'bol' | 'notas', string | null>>) {
  await lockAbierto(client, despachoId)
  const cols = Object.keys(datos) as (keyof typeof datos)[]
  if (cols.length === 0) return
  const sets = cols.map((c, i) => `${c} = $${i + 2}`)
  await client.query(
    `UPDATE shipping_despachos SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $1`,
    [despachoId, ...cols.map((c) => datos[c])],
  )
}

export async function agregarItem(client: PoolClient, despachoId: number, p: { numeroItem: string; nombreItem?: string | null; opId?: number | null }) {
  const d = await lockAbierto(client, despachoId)
  const numero = p.numeroItem.trim()
  if (!numero) throw createError('Falta el número de ítem', 400)
  let opId = p.opId ?? null
  let nombre = p.nombreItem?.trim() || null
  if (opId) {
    // La OP tiene que ser de este proyecto (si no, se ignora la herencia).
    const { rows: [op] } = await client.query(
      `SELECT id, nombre_item FROM ordenes_produccion WHERE id = $1 AND proyecto_id = $2`, [opId, d.proyecto_id],
    )
    if (!op) opId = null
    else nombre = nombre ?? op.nombre_item ?? null
  }
  const { rows: [dup] } = await client.query(
    `SELECT id FROM shipping_items WHERE despacho_id = $1 AND lower(numero_item) = lower($2)`, [despachoId, numero],
  )
  if (dup) return dup.id as number   // ya existe en este despacho → se retoma
  const { rows: [it] } = await client.query(
    `INSERT INTO shipping_items (despacho_id, numero_item, nombre_item, op_id) VALUES ($1, $2, $3, $4) RETURNING id`,
    [despachoId, numero, nombre, opId],
  )
  return it.id as number
}

export async function eliminarItem(client: PoolClient, itemId: number) {
  const despachoId = await despachoDeItem(client, itemId)
  await lockAbierto(client, despachoId)
  const { rows: fotos } = await client.query(`SELECT filename FROM shipping_fotos WHERE item_id = $1`, [itemId])
  await client.query(`DELETE FROM shipping_items WHERE id = $1`, [itemId])
  return fotos.map((f) => f.filename as string)
}

export async function setItemCompleto(client: PoolClient, itemId: number, completo: boolean) {
  const despachoId = await despachoDeItem(client, itemId)
  await lockAbierto(client, despachoId)
  if (completo) {
    const { rows: [c] } = await client.query(
      `SELECT COUNT(*)::int AS piezas,
              COUNT(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM shipping_fotos f WHERE f.pieza_id = s.id))::int AS sin_foto
         FROM shipping_piezas s WHERE s.item_id = $1`,
      [itemId],
    )
    if (c.piezas === 0) throw createError('El ítem no tiene piezas cargadas', 422)
    if (c.sin_foto > 0) throw createError(`Faltan fotos en ${c.sin_foto} fila(s) del ítem`, 422)
  }
  await client.query(
    `UPDATE shipping_items SET completado_at = ${completo ? 'NOW()' : 'NULL'} WHERE id = $1`, [itemId],
  )
  await client.query(`UPDATE shipping_despachos SET updated_at = NOW() WHERE id = $1`, [despachoId])
}

export async function agregarPieza(client: PoolClient, itemId: number, p: { mueble: string; pieza: string; cantidad?: number; notas?: string | null; personalId: number }) {
  const despachoId = await despachoDeItem(client, itemId)
  await lockAbierto(client, despachoId)
  const { rows: [it] } = await client.query(`SELECT completado_at FROM shipping_items WHERE id = $1`, [itemId])
  if (it.completado_at) throw createError('El ítem ya está terminado: reabrilo para agregar filas', 409)
  const mueble = p.mueble.trim(); const pieza = p.pieza.trim()
  if (!mueble || !pieza) throw createError('Completá mueble y pieza', 400)
  const { rows: [r] } = await client.query(
    `INSERT INTO shipping_piezas (item_id, mueble, pieza, cantidad, notas, personal_id)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [itemId, mueble, pieza, p.cantidad ?? 1, p.notas?.trim() || null, p.personalId],
  )
  return r.id as number
}

export async function eliminarPieza(client: PoolClient, piezaId: number) {
  const { despacho_id } = await itemDePieza(client, piezaId)
  await lockAbierto(client, despacho_id)
  const pz = await itemDePieza(client, piezaId)   // releído con el despacho bloqueado
  if (pz.completado_at) throw createError('El ítem ya está terminado: reabrilo para borrar filas', 409)
  const { rows: fotos } = await client.query(`SELECT filename FROM shipping_fotos WHERE pieza_id = $1`, [piezaId])
  await client.query(`DELETE FROM shipping_piezas WHERE id = $1`, [piezaId])
  return fotos.map((f) => f.filename as string)
}

interface FotoInput { filename: string; fecha: string; mimeType?: string | null; sizeBytes?: number | null; clientId?: string | null; personalId: number }

/** Inserta la ficha de una foto. Con client_id repetido devuelve la existente (reintento). */
async function insertarFoto(client: PoolClient, row: {
  despachoId: number; itemId: number | null; piezaId: number | null; tipo: string
  proyectoId: number; proyectoCodigo: string; numeroItem: string | null
} & FotoInput) {
  const { rows: [f] } = await client.query(
    `INSERT INTO shipping_fotos
       (despacho_id, item_id, pieza_id, tipo, proyecto_id, proyecto_codigo, numero_item,
        filename, mime_type, size_bytes, personal_id, client_id, fecha)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     ON CONFLICT (client_id) WHERE client_id IS NOT NULL DO NOTHING
     RETURNING id`,
    [row.despachoId, row.itemId, row.piezaId, row.tipo, row.proyectoId, row.proyectoCodigo,
      row.numeroItem, row.filename, row.mimeType ?? null, row.sizeBytes ?? null, row.personalId, row.clientId ?? null, row.fecha],
  )
  if (f) return { id: f.id as number, duplicada: false }
  const { rows: [e] } = await client.query(`SELECT id FROM shipping_fotos WHERE client_id = $1`, [row.clientId])
  return { id: e.id as number, duplicada: true }
}

/** Datos para armar el path de la foto ANTES de subirla (proyecto/ítem/fecha). */
export async function contextoFotoPieza(piezaId: number) {
  const { rows: [r] } = await pool.query(
    `SELECT s.id, i.numero_item, i.completado_at, d.id AS despacho_id, d.estado, p.codigo AS proyecto_codigo
       FROM shipping_piezas s JOIN shipping_items i ON i.id = s.item_id
       JOIN shipping_despachos d ON d.id = i.despacho_id JOIN proyectos p ON p.id = d.proyecto_id
      WHERE s.id = $1`,
    [piezaId],
  )
  if (!r) throw createError('Fila no encontrada', 404)
  if (r.estado !== 'en_carga') throw createError('Este despacho ya está cerrado: no se puede modificar', 409)
  if (r.completado_at) throw createError('El ítem ya está terminado: reabrilo para agregar fotos', 409)
  return r as { numero_item: string; despacho_id: number; proyecto_codigo: string }
}

export async function contextoFotoGeneral(despachoId: number) {
  const { rows: [r] } = await pool.query(
    `SELECT d.estado, p.codigo AS proyecto_codigo FROM shipping_despachos d
       JOIN proyectos p ON p.id = d.proyecto_id WHERE d.id = $1`,
    [despachoId],
  )
  if (!r) throw createError('Despacho no encontrado', 404)
  if (r.estado !== 'en_carga') throw createError('Este despacho ya está cerrado: no se puede modificar', 409)
  return r as { proyecto_codigo: string }
}

export async function agregarFotoPieza(client: PoolClient, piezaId: number, foto: FotoInput) {
  const d = await lockAbierto(client, (await itemDePieza(client, piezaId)).despacho_id)
  const pz = await itemDePieza(client, piezaId)   // releído con el despacho bloqueado
  if (pz.completado_at) throw createError('El ítem ya está terminado: reabrilo para agregar fotos', 409)
  return insertarFoto(client, {
    ...foto, despachoId: pz.despacho_id, itemId: pz.item_id, piezaId, tipo: 'pieza',
    proyectoId: d.proyecto_id, proyectoCodigo: d.proyecto_codigo, numeroItem: pz.numero_item,
  })
}

export async function agregarFotoGeneral(client: PoolClient, despachoId: number, tipo: TipoFotoGeneral, foto: FotoInput) {
  const d = await lockAbierto(client, despachoId)
  return insertarFoto(client, {
    ...foto, despachoId, itemId: null, piezaId: null, tipo,
    proyectoId: d.proyecto_id, proyectoCodigo: d.proyecto_codigo, numeroItem: null,
  })
}

export async function eliminarFoto(client: PoolClient, fotoId: number) {
  const leer = async () => (await client.query(
    `SELECT f.id, f.despacho_id, f.filename, i.completado_at
       FROM shipping_fotos f LEFT JOIN shipping_items i ON i.id = f.item_id WHERE f.id = $1`,
    [fotoId],
  )).rows[0]
  const previo = await leer()
  if (!previo) throw createError('Foto no encontrada', 404)
  await lockAbierto(client, previo.despacho_id)
  const f = await leer()                          // releído con el despacho bloqueado
  if (!f) throw createError('Foto no encontrada', 404)
  if (f.completado_at) throw createError('El ítem ya está terminado: reabrilo para borrar fotos', 409)
  await client.query(`DELETE FROM shipping_fotos WHERE id = $1`, [fotoId])
  return f.filename as string
}

export async function cerrarDespacho(client: PoolClient, despachoId: number, personalId: number) {
  await lockAbierto(client, despachoId)
  const { rows: [c] } = await client.query(
    `SELECT
       (SELECT COUNT(*)::int FROM shipping_items WHERE despacho_id = $1) AS items,
       (SELECT COUNT(*)::int FROM shipping_items WHERE despacho_id = $1 AND completado_at IS NULL) AS abiertos,
       (SELECT COUNT(*)::int FROM shipping_fotos WHERE despacho_id = $1 AND tipo = 'camion') AS camion,
       (SELECT COUNT(*)::int FROM shipping_fotos WHERE despacho_id = $1 AND tipo = 'carga') AS carga`,
    [despachoId],
  )
  const faltan: string[] = []
  if (c.items === 0) faltan.push('al menos un ítem')
  if (c.abiertos > 0) faltan.push(`terminar ${c.abiertos} ítem(s)`)
  if (c.camion === 0) faltan.push('foto del camión')
  if (c.carga === 0) faltan.push('foto de la carga')
  if (faltan.length) throw createError(`No se puede cerrar todavía: falta ${faltan.join(', ')}`, 422)
  await client.query(
    `UPDATE shipping_despachos SET estado = 'cerrado', cerrado_at = NOW(), cerrado_por = $2, updated_at = NOW() WHERE id = $1`,
    [despachoId, personalId],
  )
}
