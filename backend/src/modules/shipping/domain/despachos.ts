// ─────────────────────────────────────────────────────────────────────────────
// Dominio — Control de carga (shipping) desde el kiosko
// ─────────────────────────────────────────────────────────────────────────────
// Digitaliza el "Packing List & Shipping Manifest" del taller. Tres pasos:
//   1. REGISTRO: proyecto → ítem → paquetes (descripción, cantidad, QC, foto) → ✓ ítem.
//   2. CARGA:    cada paquete se tilda al subir al camión (LOADED).
//   3. CIERRE:   Final Shipping Check (10 controles) + fotos de camión y carga +
//                datos del envío + firma de quien despacha → cerrado (inmutable).
// Reglas:
//   · Un ítem se tilda (✓) si tiene ≥1 paquete y TODOS tienen foto y QC.
//   · Un paquete se marca cargado solo si su ítem ya está tildado.
//   · Cerrar exige: ítems tildados, todos los paquetes cargados, los 10 controles,
//     ≥1 foto de camión y de carga, chofer, y firma con nombre.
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

/** "Final Shipping Check" del formulario del taller (inglés + español, en ese orden). */
export const CHECKLIST = [
  { clave: 'paquete_con_item', en: 'Every package has an ITEM #', es: 'Cada paquete tiene un N.º DE ÍTEM' },
  { clave: 'paquete_numerado', en: 'Every package is numbered Package __ of __', es: 'Cada paquete está numerado Paquete __ de __' },
  { clave: 'conteo_verificado', en: 'Package count verified for each ITEM #', es: 'Cantidad de paquetes verificada para cada N.º DE ÍTEM' },
  { clave: 'sueltos_asignados', en: 'Loose components and hardware assigned to the correct ITEM #', es: 'Componentes sueltos y herrajes asignados al N.º DE ÍTEM correcto' },
  { clave: 'qc_final', en: 'Final QC completed', es: 'Control de calidad final completado' },
  { clave: 'superficies_protegidas', en: 'Finished surfaces, edges, and corners protected', es: 'Superficies, bordes y esquinas terminadas protegidas' },
  { clave: 'todo_en_manifiesto', en: 'Every physical package appears on the Shipping Manifest', es: 'Cada paquete físico aparece en el Manifiesto de Envío' },
  { clave: 'marcado_al_cargar', en: 'Every package checked off as it is loaded', es: 'Cada paquete se marca en la lista al momento de cargarlo' },
  { clave: 'carga_asegurada', en: 'Load properly secured', es: 'Carga correctamente asegurada' },
  { clave: 'fotos_camion', en: 'Final photos of loaded truck taken', es: 'Fotos finales del camión cargado tomadas' },
] as const
export const CLAVES_CHECKLIST: readonly string[] = CHECKLIST.map((c) => c.clave)

/** Campos del envío editables desde el kiosko (los nombres son columnas reales). */
export const CAMPOS_DATOS = [
  'destino', 'direccion_entrega', 'chofer', 'chofer_telefono', 'transportista',
  'patente', 'precinto', 'bol', 'preparado_por', 'cargado_por', 'notas',
] as const
export type CampoDatos = typeof CAMPOS_DATOS[number]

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

const MSG_CERRADO = 'Este despacho ya está cerrado: no se puede modificar'

/** "01" y "1" son el mismo ítem: los números puros se guardan sin ceros a la izquierda. */
export function normalizarItem(n: string): string {
  const t = n.trim()
  return /^\d+$/.test(t) ? String(parseInt(t, 10)) : t
}

// ─── Lecturas ────────────────────────────────────────────────────────────────

/** Busca proyectos por lo que tipea el encargado: "562", "26-562" o "PRY-2026-562". */
export async function buscarProyectos(q: string) {
  const term = q.trim()
  if (term.length < 2) return []
  // "26-562" → buscar "%2026-562%"; el resto, por código o nombre.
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

export async function listDespachos(opts: { estado?: string; proyectoId?: number; q?: string; limit?: number }) {
  const params: unknown[] = []
  const where: string[] = []
  if (opts.estado) { params.push(opts.estado); where.push(`d.estado = $${params.length}`) }
  if (opts.proyectoId) { params.push(opts.proyectoId); where.push(`d.proyecto_id = $${params.length}`) }
  // Buscador del encargado: proyecto (562, 26-562, nombre), envío (SHP-…), cliente,
  // chofer, dirección o fecha (12/17/2026, en hora del taller).
  const q = opts.q?.trim()
  if (q) {
    params.push(`%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%`)
    const k = `$${params.length}`
    params.push(TZ_TALLER)
    const tz = `$${params.length}`
    where.push(`(d.numero ILIKE ${k} OR p.codigo ILIKE ${k} OR p.nombre ILIKE ${k} OR p.cliente ILIKE ${k}
      OR d.chofer ILIKE ${k} OR d.direccion_entrega ILIKE ${k}
      OR to_char(COALESCE(d.cerrado_at, d.created_at) AT TIME ZONE ${tz}, 'MM/DD/YYYY') ILIKE ${k})`)
  }
  params.push(Math.min(opts.limit ?? 50, 200))
  const { rows } = await pool.query(
    `SELECT d.id, d.numero, d.estado, d.destino, d.created_at, d.cerrado_at, d.chofer,
            p.id AS proyecto_id, p.codigo AS proyecto_codigo, p.nombre AS proyecto_nombre, p.cliente,
            pt.nombre_completo AS creado_por,
            (SELECT COUNT(*)::int FROM shipping_items i WHERE i.despacho_id = d.id) AS items,
            (SELECT COUNT(*)::int FROM shipping_items i WHERE i.despacho_id = d.id AND i.completado_at IS NOT NULL) AS items_completos,
            (SELECT COUNT(*)::int FROM shipping_paquetes s JOIN shipping_items i ON i.id = s.item_id WHERE i.despacho_id = d.id) AS paquetes,
            (SELECT COUNT(*)::int FROM shipping_paquetes s JOIN shipping_items i ON i.id = s.item_id WHERE i.despacho_id = d.id AND s.cargado_at IS NOT NULL) AS paquetes_cargados,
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
async function firmarLote(paths: (string | null)[], ttlSeg: number): Promise<(string | null)[]> {
  const out: (string | null)[] = paths.map(() => null)
  if (!supabase) return out
  const grupos = new Map<string, { idx: number; key: string }[]>()
  paths.forEach((p, idx) => {
    if (!p) return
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
  id: number; tipo: string; item_id: number | null; paquete_id: number | null
  numero_item: string | null; fecha: string; url: string | null
  origen: string; created_at: string; tomada_por: string | null
}

/** Despacho completo (ítems → paquetes → fotos) con URLs firmadas y el estado de cada regla. */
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

  const [{ rows: items }, { rows: paquetes }, { rows: fotos }] = await Promise.all([
    pool.query(`SELECT * FROM shipping_items WHERE despacho_id = $1 ORDER BY id`, [id]),
    pool.query(
      `SELECT s.*, pt.nombre_completo AS registrado_por, pc.nombre_completo AS cargado_por_nombre
         FROM shipping_paquetes s JOIN shipping_items i ON i.id = s.item_id
         LEFT JOIN personal_taller pt ON pt.id = s.personal_id
         LEFT JOIN personal_taller pc ON pc.id = s.cargado_personal
        WHERE i.despacho_id = $1 ORDER BY s.item_id, s.orden NULLS LAST, s.id`,
      [id],
    ),
    pool.query(
      `SELECT f.*, f.fecha::text AS fecha, pt.nombre_completo AS tomada_por
         FROM shipping_fotos f LEFT JOIN personal_taller pt ON pt.id = f.personal_id
        WHERE f.despacho_id = $1 ORDER BY f.id`,
      [id],
    ),
  ])

  const urls = await firmarLote([...fotos.map((f) => f.filename as string), d.firma_envio], ttlSeg)
  const firmaUrl = urls.pop() ?? null
  const fotosDTO: FotoDTO[] = fotos.map((f, i) => ({
    id: f.id, tipo: f.tipo, item_id: f.item_id, paquete_id: f.paquete_id,
    numero_item: f.numero_item, fecha: f.fecha, origen: f.origen,
    created_at: f.created_at, tomada_por: f.tomada_por,
    url: urls[i],
  }))

  const itemsDTO = items.map((it) => {
    const ps = paquetes.filter((p) => p.item_id === it.id)
    const total = ps.length
    const paqs = ps.map((p, idx) => ({
      ...p, numero: idx + 1, total, cargado: p.cargado_at !== null,
      fotos: fotosDTO.filter((f) => f.paquete_id === p.id),
    }))
    const sinFoto = paqs.filter((p) => p.fotos.length === 0).length
    const sinQc = paqs.filter((p) => !p.qc).length
    return {
      ...it,
      paquetes: paqs,
      completo: it.completado_at !== null,
      puede_completar: total > 0 && sinFoto === 0 && sinQc === 0,
      paquetes_sin_foto: sinFoto,
      paquetes_sin_qc: sinQc,
      paquetes_cargados: paqs.filter((p) => p.cargado).length,
    }
  })

  const fotosCamion = fotosDTO.filter((f) => f.tipo === 'camion')
  const fotosCarga = fotosDTO.filter((f) => f.tipo === 'carga')
  const itemsCompletos = itemsDTO.length > 0 && itemsDTO.every((i) => i.completo)
  const totalPaquetes = paquetes.length
  const cargados = paquetes.filter((p) => p.cargado_at !== null).length
  const checklist: Record<string, boolean> = d.checklist ?? {}
  const checksOk = CLAVES_CHECKLIST.filter((k) => checklist[k] === true).length

  const faltan: string[] = []
  if (itemsDTO.length === 0) faltan.push('Registrar al menos un ítem')
  else if (!itemsCompletos) faltan.push('Terminar (✓) todos los ítems')
  if (totalPaquetes > 0 && cargados < totalPaquetes) faltan.push(`Cargar los paquetes (${cargados}/${totalPaquetes})`)
  if (checksOk < CHECKLIST.length) faltan.push(`Final Shipping Check (${checksOk}/${CHECKLIST.length})`)
  if (fotosCamion.length === 0) faltan.push('Foto del camión')
  if (fotosCarga.length === 0) faltan.push('Foto de la carga dentro del camión')
  if (!d.chofer) faltan.push('Nombre del chofer')
  if (!d.firma_envio || !d.firma_envio_nombre) faltan.push('Firma de quien despacha')

  const { firma_envio: _path, ...resto } = d
  return {
    ...resto,
    proyecto_codigo_corto: codigoCorto(d.proyecto_codigo),
    firma_envio_url: firmaUrl,
    items: itemsDTO,
    fotos_camion: fotosCamion,
    fotos_carga: fotosCarga,
    checklist,
    checklist_def: CHECKLIST,
    resumen: {
      items: itemsDTO.length,
      items_completos: itemsDTO.filter((i) => i.completo).length,
      paquetes: totalPaquetes,
      paquetes_cargados: cargados,
      unidades: paquetes.reduce((s, p) => s + Number(p.cantidad || 0), 0),
      fotos: fotosDTO.length,
      checks: checksOk,
    },
    items_completos: itemsCompletos,
    carga_completa: totalPaquetes > 0 && cargados === totalPaquetes,
    puede_cerrar: d.estado === 'en_carga' && faltan.length === 0,
    faltan,
  }
}

// ─── Escrituras (todas en transacción, con el despacho bloqueado) ─────────────

/**
 * Bloquea el despacho y exige que siga abierto. Devuelve la fila.
 * Cualquier CAMBIO borra la firma de quien despacha: la firma tiene que avalar el
 * estado final que esa persona vio (si algo cambia después, hay que volver a firmar).
 * El archivo de la firma anterior queda en Storage como rastro.
 */
async function lockAbierto(client: PoolClient, despachoId: number, opts: { conservaFirma?: boolean } = {}) {
  const { rows: [d] } = await client.query(
    `SELECT d.*, p.codigo AS proyecto_codigo
       FROM shipping_despachos d JOIN proyectos p ON p.id = d.proyecto_id
      WHERE d.id = $1 FOR UPDATE OF d`,
    [despachoId],
  )
  if (!d) throw createError('Despacho no encontrado', 404)
  if (d.estado !== 'en_carga') throw createError(MSG_CERRADO, 409)
  if (!opts.conservaFirma && d.firma_envio) {
    await client.query(
      `UPDATE shipping_despachos SET firma_envio = NULL, firma_envio_nombre = NULL, firmado_at = NULL, firmado_por = NULL WHERE id = $1`,
      [despachoId],
    )
  }
  return d as { id: number; proyecto_id: number; proyecto_codigo: string; firma_envio: string | null }
}

async function despachoDeItem(client: PoolClient, itemId: number): Promise<number> {
  const { rows: [r] } = await client.query(`SELECT despacho_id FROM shipping_items WHERE id = $1`, [itemId])
  if (!r) throw createError('Ítem no encontrado', 404)
  return r.despacho_id
}

async function leerPaquete(client: PoolClient, paqueteId: number) {
  const { rows: [r] } = await client.query(
    `SELECT s.id, s.item_id, s.qc, i.despacho_id, i.numero_item, i.completado_at
       FROM shipping_paquetes s JOIN shipping_items i ON i.id = s.item_id WHERE s.id = $1`,
    [paqueteId],
  )
  if (!r) throw createError('Paquete no encontrado', 404)
  return r as { id: number; item_id: number; qc: boolean; despacho_id: number; numero_item: string; completado_at: string | null }
}

/** Bloquea el despacho del paquete y RELEE el paquete ya con el bloqueo puesto. */
async function lockPaquete(client: PoolClient, paqueteId: number) {
  const d = await lockAbierto(client, (await leerPaquete(client, paqueteId)).despacho_id)
  return { d, pq: await leerPaquete(client, paqueteId) }
}

export async function crearDespacho(client: PoolClient, p: { proyectoId: number; personalId: number; dispositivo?: string | null }) {
  const { rows: [proy] } = await client.query(`SELECT id FROM proyectos WHERE id = $1`, [p.proyectoId])
  if (!proy) throw createError('Proyecto no encontrado', 404)
  // La dirección de la obra se repite entre envíos del mismo proyecto: se precarga.
  const { rows: [prev] } = await client.query(
    `SELECT direccion_entrega FROM shipping_despachos
      WHERE proyecto_id = $1 AND direccion_entrega IS NOT NULL ORDER BY created_at DESC LIMIT 1`,
    [p.proyectoId],
  )
  const { rows: [d] } = await client.query(
    `INSERT INTO shipping_despachos (proyecto_id, personal_id, dispositivo, direccion_entrega)
     VALUES ($1, $2, $3, $4) RETURNING id, created_at`,
    [p.proyectoId, p.personalId, p.dispositivo ?? null, prev?.direccion_entrega ?? null],
  )
  // Número legible y correlativo por id (sin carreras): SHP-2026-0007.
  const anio = new Date(d.created_at).getFullYear()
  await client.query(
    `UPDATE shipping_despachos SET numero = $2 WHERE id = $1`,
    [d.id, `SHP-${anio}-${String(d.id).padStart(4, '0')}`],
  )
  return d.id as number
}

export async function actualizarDatos(client: PoolClient, despachoId: number, datos: Partial<Record<CampoDatos, string | null>>) {
  await lockAbierto(client, despachoId)
  const cols = (Object.keys(datos) as CampoDatos[]).filter((c) => (CAMPOS_DATOS as readonly string[]).includes(c))
  if (cols.length === 0) return
  const sets = cols.map((c, i) => `${c} = $${i + 2}`)
  await client.query(
    `UPDATE shipping_despachos SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $1`,
    [despachoId, ...cols.map((c) => datos[c])],
  )
}

export async function marcarCheck(client: PoolClient, despachoId: number, clave: string, valor: boolean) {
  if (!CLAVES_CHECKLIST.includes(clave)) throw createError('Control desconocido', 400)
  await lockAbierto(client, despachoId)
  await client.query(
    `UPDATE shipping_despachos SET checklist = checklist || jsonb_build_object($2::text, $3::boolean), updated_at = NOW() WHERE id = $1`,
    [despachoId, clave, valor],
  )
}

export async function agregarItem(client: PoolClient, despachoId: number, p: { numeroItem: string; nombreItem?: string | null; opId?: number | null }) {
  const d = await lockAbierto(client, despachoId)
  const numero = normalizarItem(p.numeroItem)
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
  await lockAbierto(client, await despachoDeItem(client, itemId))
  const { rows: [it] } = await client.query(`SELECT completado_at FROM shipping_items WHERE id = $1`, [itemId])
  if (!it) throw createError('Ítem no encontrado', 404)
  if (it.completado_at) throw createError('El ítem ya está terminado: reabrilo para borrarlo', 409)
  const { rows: fotos } = await client.query(`SELECT filename FROM shipping_fotos WHERE item_id = $1`, [itemId])
  await client.query(`DELETE FROM shipping_items WHERE id = $1`, [itemId])
  return fotos.map((f) => f.filename as string)
}

export async function setItemCompleto(client: PoolClient, itemId: number, completo: boolean) {
  const despachoId = await despachoDeItem(client, itemId)
  await lockAbierto(client, despachoId)
  if (completo) {
    const { rows: [c] } = await client.query(
      `SELECT COUNT(*)::int AS paquetes,
              COUNT(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM shipping_fotos f WHERE f.paquete_id = s.id))::int AS sin_foto,
              COUNT(*) FILTER (WHERE NOT s.qc)::int AS sin_qc
         FROM shipping_paquetes s WHERE s.item_id = $1`,
      [itemId],
    )
    if (c.paquetes === 0) throw createError('El ítem no tiene paquetes registrados', 422)
    if (c.sin_foto > 0) throw createError(`Faltan fotos en ${c.sin_foto} paquete(s) del ítem`, 422)
    if (c.sin_qc > 0) throw createError(`Falta el QC en ${c.sin_qc} paquete(s) del ítem`, 422)
  } else {
    // Reabrir para corregir: lo cargado de ese ítem se des-marca (se vuelve a cargar).
    await client.query(`UPDATE shipping_paquetes SET cargado_at = NULL, cargado_personal = NULL WHERE item_id = $1`, [itemId])
  }
  await client.query(
    `UPDATE shipping_items SET completado_at = ${completo ? 'NOW()' : 'NULL'} WHERE id = $1`, [itemId],
  )
  await client.query(`UPDATE shipping_despachos SET updated_at = NOW() WHERE id = $1`, [despachoId])
}

export async function agregarPaquete(client: PoolClient, itemId: number, p: { descripcion: string; cantidad?: number; notas?: string | null; personalId: number }) {
  await lockAbierto(client, await despachoDeItem(client, itemId))
  const { rows: [it] } = await client.query(`SELECT completado_at FROM shipping_items WHERE id = $1`, [itemId])
  if (!it) throw createError('Ítem no encontrado', 404)
  if (it.completado_at) throw createError('El ítem ya está terminado: reabrilo para agregar paquetes', 409)
  const descripcion = p.descripcion.trim()
  if (!descripcion) throw createError('Falta la descripción del paquete', 400)
  const { rows: [r] } = await client.query(
    `INSERT INTO shipping_paquetes (item_id, descripcion, cantidad, notas, personal_id, orden)
     VALUES ($1, $2, $3, $4, $5, (SELECT COALESCE(MAX(orden), 0) + 1 FROM shipping_paquetes WHERE item_id = $1))
     RETURNING id`,
    [itemId, descripcion, p.cantidad ?? 1, p.notas?.trim() || null, p.personalId],
  )
  return r.id as number
}

/**
 * Cambios de un paquete. El TEXTO (descripción, cantidad, notas) se puede corregir aunque
 * el ítem ya esté terminado (✓) y cargado: no cambia ni la cantidad de paquetes ni su
 * numeración (decisión de Chali 2026-12-21). El QC sí pide el ítem abierto, porque es una
 * condición para terminarlo. Con el despacho cerrado nada se toca (lockAbierto).
 */
export async function actualizarPaquete(client: PoolClient, paqueteId: number, cambios: { qc?: boolean; descripcion?: string; cantidad?: number; notas?: string | null }) {
  const { pq } = await lockPaquete(client, paqueteId)
  if (cambios.qc !== undefined && pq.completado_at) throw createError('El ítem ya está terminado: reabrilo para cambiar el QC', 409)
  const sets: string[] = []
  const vals: unknown[] = [paqueteId]
  if (cambios.qc !== undefined) { vals.push(cambios.qc); sets.push(`qc = $${vals.length}`) }
  if (cambios.descripcion !== undefined) {
    if (!cambios.descripcion.trim()) throw createError('Falta la descripción del paquete', 400)
    vals.push(cambios.descripcion.trim()); sets.push(`descripcion = $${vals.length}`)
  }
  if (cambios.cantidad !== undefined) { vals.push(cambios.cantidad); sets.push(`cantidad = $${vals.length}`) }
  if (cambios.notas !== undefined) { vals.push(cambios.notas?.trim() || null); sets.push(`notas = $${vals.length}`) }
  if (sets.length) {
    await client.query(`UPDATE shipping_paquetes SET ${sets.join(', ')} WHERE id = $1`, vals)
    await client.query(`UPDATE shipping_despachos SET updated_at = NOW() WHERE id = $1`, [pq.despacho_id])
  }
}

/**
 * Corrige número y/o nombre de un ítem (aunque esté terminado). El número sigue siendo
 * único dentro del despacho. La ficha de las fotos lleva el número copiado, así que se
 * actualiza también (el archivo en Storage conserva su ruta original).
 */
export async function editarItem(client: PoolClient, itemId: number, cambios: { numeroItem?: string; nombreItem?: string | null }) {
  const despachoId = await despachoDeItem(client, itemId)
  await lockAbierto(client, despachoId)
  const sets: string[] = []
  const vals: unknown[] = [itemId]
  if (cambios.numeroItem !== undefined) {
    const numero = normalizarItem(cambios.numeroItem)
    if (!numero) throw createError('Falta el número de ítem', 400)
    const { rows: [dup] } = await client.query(
      `SELECT id FROM shipping_items WHERE despacho_id = $1 AND lower(numero_item) = lower($2) AND id <> $3`,
      [despachoId, numero, itemId],
    )
    if (dup) throw createError(`Ya hay un ítem ${numero} en este despacho`, 409)
    vals.push(numero); sets.push(`numero_item = $${vals.length}`)
  }
  if (cambios.nombreItem !== undefined) { vals.push(cambios.nombreItem?.trim() || null); sets.push(`nombre_item = $${vals.length}`) }
  if (!sets.length) return
  const { rows: [it] } = await client.query(`UPDATE shipping_items SET ${sets.join(', ')} WHERE id = $1 RETURNING numero_item`, vals)
  await client.query(`UPDATE shipping_fotos SET numero_item = $2 WHERE item_id = $1`, [itemId, it.numero_item])
  await client.query(`UPDATE shipping_despachos SET updated_at = NOW() WHERE id = $1`, [despachoId])
}

/** Deja el orden de los paquetes de un ítem como 1..N, respetando el orden actual. */
async function compactarOrden(client: PoolClient, itemId: number) {
  await client.query(
    `UPDATE shipping_paquetes s SET orden = x.rn
       FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY orden NULLS LAST, id) AS rn
               FROM shipping_paquetes WHERE item_id = $1) x
      WHERE x.id = s.id AND s.orden IS DISTINCT FROM x.rn`,
    [itemId],
  )
}

/**
 * Mueve un paquete (con sus fotos) a otro ítem del MISMO despacho. Cambia cuántos
 * paquetes tiene cada ítem, así que los dos tienen que estar abiertos. Queda último
 * en el ítem destino.
 */
export async function moverPaquete(client: PoolClient, paqueteId: number, itemDestinoId: number) {
  const { pq } = await lockPaquete(client, paqueteId)
  if (pq.item_id === itemDestinoId) return
  if (pq.completado_at) throw createError(`El ítem ${pq.numero_item} ya está terminado: reabrilo para sacarle paquetes`, 409)
  const { rows: [dest] } = await client.query(
    `SELECT id, despacho_id, numero_item, completado_at FROM shipping_items WHERE id = $1`, [itemDestinoId],
  )
  if (!dest || dest.despacho_id !== pq.despacho_id) throw createError('El ítem destino no es de este despacho', 400)
  if (dest.completado_at) throw createError(`El ítem ${dest.numero_item} ya está terminado: reabrilo para agregarle paquetes`, 409)
  await client.query(
    `UPDATE shipping_paquetes SET item_id = $2,
            orden = (SELECT COALESCE(MAX(orden), 0) + 1 FROM shipping_paquetes WHERE item_id = $2)
      WHERE id = $1`,
    [paqueteId, itemDestinoId],
  )
  await client.query(
    `UPDATE shipping_fotos SET item_id = $2, numero_item = $3 WHERE paquete_id = $1`,
    [paqueteId, itemDestinoId, dest.numero_item],
  )
  await compactarOrden(client, pq.item_id)
  await client.query(`UPDATE shipping_despachos SET updated_at = NOW() WHERE id = $1`, [pq.despacho_id])
}

/** Sube o baja un paquete un lugar dentro de su ítem (cambia el "n de N": ítem abierto). */
export async function moverOrdenPaquete(client: PoolClient, paqueteId: number, direccion: 'arriba' | 'abajo') {
  const { pq } = await lockPaquete(client, paqueteId)
  if (pq.completado_at) throw createError('El ítem ya está terminado: reabrilo para cambiar el orden', 409)
  await compactarOrden(client, pq.item_id)
  const { rows: [yo] } = await client.query(`SELECT orden FROM shipping_paquetes WHERE id = $1`, [paqueteId])
  const destino = direccion === 'arriba' ? yo.orden - 1 : yo.orden + 1
  const { rows: [otro] } = await client.query(
    `SELECT id FROM shipping_paquetes WHERE item_id = $1 AND orden = $2`, [pq.item_id, destino],
  )
  if (!otro) return   // ya está primero / último
  await client.query(`UPDATE shipping_paquetes SET orden = $2 WHERE id = $1`, [otro.id, yo.orden])
  await client.query(`UPDATE shipping_paquetes SET orden = $2 WHERE id = $1`, [paqueteId, destino])
  await client.query(`UPDATE shipping_despachos SET updated_at = NOW() WHERE id = $1`, [pq.despacho_id])
}

/** Paso CARGA: tildar / destildar un paquete al subirlo al camión. */
export async function marcarCargado(client: PoolClient, paqueteId: number, cargado: boolean, personalId: number) {
  const { pq } = await lockPaquete(client, paqueteId)
  if (!pq.completado_at) throw createError('Primero terminá (✓) el ítem de este paquete', 409)
  await client.query(
    cargado
      ? `UPDATE shipping_paquetes SET cargado_at = COALESCE(cargado_at, NOW()), cargado_personal = COALESCE(cargado_personal, $2) WHERE id = $1`
      : `UPDATE shipping_paquetes SET cargado_at = NULL, cargado_personal = NULL WHERE id = $1`,
    cargado ? [paqueteId, personalId] : [paqueteId],
  )
}

export async function eliminarPaquete(client: PoolClient, paqueteId: number) {
  const { pq } = await lockPaquete(client, paqueteId)
  if (pq.completado_at) throw createError('El ítem ya está terminado: reabrilo para borrar paquetes', 409)
  const { rows: fotos } = await client.query(`SELECT filename FROM shipping_fotos WHERE paquete_id = $1`, [paqueteId])
  await client.query(`DELETE FROM shipping_paquetes WHERE id = $1`, [paqueteId])
  return fotos.map((f) => f.filename as string)
}

interface FotoInput { filename: string; fecha: string; mimeType?: string | null; sizeBytes?: number | null; clientId?: string | null; personalId: number }

/** Inserta la ficha de una foto. Con client_id repetido devuelve la existente (reintento). */
async function insertarFoto(client: PoolClient, row: {
  despachoId: number; itemId: number | null; paqueteId: number | null; tipo: string
  proyectoId: number; proyectoCodigo: string; numeroItem: string | null
} & FotoInput) {
  const { rows: [f] } = await client.query(
    `INSERT INTO shipping_fotos
       (despacho_id, item_id, paquete_id, tipo, proyecto_id, proyecto_codigo, numero_item,
        filename, mime_type, size_bytes, personal_id, client_id, fecha)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     ON CONFLICT (client_id) WHERE client_id IS NOT NULL DO NOTHING
     RETURNING id`,
    [row.despachoId, row.itemId, row.paqueteId, row.tipo, row.proyectoId, row.proyectoCodigo,
      row.numeroItem, row.filename, row.mimeType ?? null, row.sizeBytes ?? null, row.personalId, row.clientId ?? null, row.fecha],
  )
  if (f) return { id: f.id as number, duplicada: false }
  const { rows: [e] } = await client.query(`SELECT id FROM shipping_fotos WHERE client_id = $1`, [row.clientId])
  return { id: e.id as number, duplicada: true }
}

/** Datos para armar el path de la foto ANTES de subirla (proyecto/ítem/fecha). */
export async function contextoFotoPaquete(paqueteId: number) {
  const { rows: [r] } = await pool.query(
    `SELECT s.id, i.numero_item, i.completado_at, d.id AS despacho_id, d.estado, p.codigo AS proyecto_codigo
       FROM shipping_paquetes s JOIN shipping_items i ON i.id = s.item_id
       JOIN shipping_despachos d ON d.id = i.despacho_id JOIN proyectos p ON p.id = d.proyecto_id
      WHERE s.id = $1`,
    [paqueteId],
  )
  if (!r) throw createError('Paquete no encontrado', 404)
  if (r.estado !== 'en_carga') throw createError(MSG_CERRADO, 409)
  if (r.completado_at) throw createError('El ítem ya está terminado: reabrilo para agregar fotos', 409)
  return r as { numero_item: string; despacho_id: number; proyecto_codigo: string }
}

export async function contextoDespacho(despachoId: number) {
  const { rows: [r] } = await pool.query(
    `SELECT d.estado, p.codigo AS proyecto_codigo FROM shipping_despachos d
       JOIN proyectos p ON p.id = d.proyecto_id WHERE d.id = $1`,
    [despachoId],
  )
  if (!r) throw createError('Despacho no encontrado', 404)
  if (r.estado !== 'en_carga') throw createError(MSG_CERRADO, 409)
  return r as { proyecto_codigo: string }
}

export async function agregarFotoPaquete(client: PoolClient, paqueteId: number, foto: FotoInput) {
  const { d, pq } = await lockPaquete(client, paqueteId)
  if (pq.completado_at) throw createError('El ítem ya está terminado: reabrilo para agregar fotos', 409)
  return insertarFoto(client, {
    ...foto, despachoId: pq.despacho_id, itemId: pq.item_id, paqueteId, tipo: 'paquete',
    proyectoId: d.proyecto_id, proyectoCodigo: d.proyecto_codigo, numeroItem: pq.numero_item,
  })
}

export async function agregarFotoGeneral(client: PoolClient, despachoId: number, tipo: TipoFotoGeneral, foto: FotoInput) {
  const d = await lockAbierto(client, despachoId)
  return insertarFoto(client, {
    ...foto, despachoId, itemId: null, paqueteId: null, tipo,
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

/** Guarda la firma de quien despacha. Devuelve el path de la firma anterior (para borrarla). */
export async function guardarFirma(client: PoolClient, despachoId: number, path: string, nombre: string, personalId: number) {
  const d = await lockAbierto(client, despachoId, { conservaFirma: true })
  if (!nombre.trim()) throw createError('Falta el nombre de quien firma', 400)
  await client.query(
    `UPDATE shipping_despachos SET firma_envio = $2, firma_envio_nombre = $3, firmado_at = NOW(), firmado_por = $4, updated_at = NOW() WHERE id = $1`,
    [despachoId, path, nombre.trim(), personalId],
  )
  return d.firma_envio
}

export async function cerrarDespacho(client: PoolClient, despachoId: number, personalId: number) {
  const d = await lockAbierto(client, despachoId, { conservaFirma: true }) as unknown as Record<string, unknown>
  const { rows: [c] } = await client.query(
    `SELECT
       (SELECT COUNT(*)::int FROM shipping_items WHERE despacho_id = $1) AS items,
       (SELECT COUNT(*)::int FROM shipping_items WHERE despacho_id = $1 AND completado_at IS NULL) AS abiertos,
       (SELECT COUNT(*)::int FROM shipping_paquetes s JOIN shipping_items i ON i.id = s.item_id
         WHERE i.despacho_id = $1 AND s.cargado_at IS NULL) AS sin_cargar,
       (SELECT COUNT(*)::int FROM shipping_fotos WHERE despacho_id = $1 AND tipo = 'camion') AS camion,
       (SELECT COUNT(*)::int FROM shipping_fotos WHERE despacho_id = $1 AND tipo = 'carga') AS carga`,
    [despachoId],
  )
  const checklist = (d.checklist ?? {}) as Record<string, boolean>
  const checks = CLAVES_CHECKLIST.filter((k) => checklist[k] === true).length
  const faltan: string[] = []
  if (c.items === 0) faltan.push('al menos un ítem')
  if (c.abiertos > 0) faltan.push(`terminar ${c.abiertos} ítem(s)`)
  if (c.sin_cargar > 0) faltan.push(`cargar ${c.sin_cargar} paquete(s)`)
  if (checks < CHECKLIST.length) faltan.push(`completar el Final Shipping Check (${checks}/${CHECKLIST.length})`)
  if (c.camion === 0) faltan.push('foto del camión')
  if (c.carga === 0) faltan.push('foto de la carga')
  if (!d.chofer) faltan.push('nombre del chofer')
  if (!d.firma_envio || !d.firma_envio_nombre) faltan.push('firma de quien despacha')
  if (faltan.length) throw createError(`No se puede cerrar todavía: falta ${faltan.join(', ')}`, 422)
  await client.query(
    `UPDATE shipping_despachos SET estado = 'cerrado', cerrado_at = NOW(), cerrado_por = $2, updated_at = NOW() WHERE id = $1`,
    [despachoId, personalId],
  )
}
