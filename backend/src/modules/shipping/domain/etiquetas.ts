// ─────────────────────────────────────────────────────────────────────────────
// Etiquetas de los paquetes (Chali 2026-12-21)
// ─────────────────────────────────────────────────────────────────────────────
//   · Código fijo del paquete: P-000123 (sale del id → nunca cambia aunque el
//     paquete se reordene, se mueva de ítem o se corrija). Va impreso en la
//     etiqueta, junto a un QR que abre la ficha del paquete en la web (con login).
//   · Registro de impresión: qué decía la última etiqueta impresa, para avisar en
//     el kiosko cuando quedó desactualizada.
//   · Ficha del paquete: lo que se ve al escanear el QR (solo lectura).
// Archivo aparte a propósito: no toca el flujo de carga (despachos.ts).
// ─────────────────────────────────────────────────────────────────────────────

import { PoolClient } from 'pg'
import pool from '../../../db/pool'
import { createError } from '../../../middleware/errorHandler'
import { getDespacho } from './despachos'

/** id 123 → "P-000123". */
export function codigoPaquete(id: number): string {
  return `P-${String(id).padStart(6, '0')}`
}

/** "P-000123" / "p123" / "123" → 123. null si no es un código válido. */
export function idDeCodigo(codigo: string): number | null {
  const m = /^(?:P-?)?(\d{1,9})$/i.exec(String(codigo).trim())
  if (!m) return null
  const n = Number(m[1])
  return n > 0 ? n : null
}

/** Lo que dice una etiqueta: si alguno de estos datos cambia, hay que reimprimirla. */
export interface DatosEtiqueta {
  envio: string
  direccion: string | null
  numero_item: string
  nombre_item: string | null
  numero: number
  total: number
  descripcion: string
  cantidad: number
}

/**
 * Guarda que se imprimió la etiqueta de cada paquete y lo que decía.
 * EXCEPCIÓN deliberada a "cerrado = inmutable": también vale en un envío cerrado,
 * para reimprimir una etiqueta perdida después del cierre. Solo toca los campos
 * etiqueta_* (no el contenido, la numeración, la carga ni la firma).
 */
export async function registrarImpresion(client: PoolClient, etiquetas: { paqueteId: number; datos: DatosEtiqueta }[]) {
  const ids = etiquetas.map((e) => e.paqueteId)
  const { rows } = await client.query(`SELECT id FROM shipping_paquetes WHERE id = ANY($1::int[])`, [ids])
  if (rows.length !== new Set(ids).size) throw createError('Paquete no encontrado', 404)
  for (const e of etiquetas) {
    await client.query(
      `UPDATE shipping_paquetes
          SET etiqueta_impresa_at = NOW(), etiqueta_datos = $2::jsonb, etiqueta_impresiones = etiqueta_impresiones + 1
        WHERE id = $1`,
      [e.paqueteId, JSON.stringify(e.datos)],
    )
  }
}

/** Ficha del paquete (lo que abre el QR). Reusa getDespacho: misma numeración y fotos firmadas. */
export async function fichaPaquete(codigo: string) {
  const id = idDeCodigo(codigo)
  if (!id) throw createError('Código de paquete inválido', 400)
  const { rows: [r] } = await pool.query(
    `SELECT i.despacho_id FROM shipping_paquetes s JOIN shipping_items i ON i.id = s.item_id WHERE s.id = $1`,
    [id],
  )
  if (!r) throw createError('Paquete no encontrado', 404)
  const d = await getDespacho(r.despacho_id)
  const item = d.items.find((it: any) => (it.paquetes as any[]).some((p) => p.id === id))
  const paquete = item?.paquetes.find((p: any) => p.id === id)
  if (!item || !paquete) throw createError('Paquete no encontrado', 404)
  return {
    codigo: codigoPaquete(id),
    despacho: {
      id: d.id, numero: d.numero, estado: d.estado,
      proyecto_id: d.proyecto_id, proyecto_codigo: d.proyecto_codigo, proyecto_codigo_corto: d.proyecto_codigo_corto,
      proyecto_nombre: d.proyecto_nombre, cliente: d.cliente,
      destino: d.destino, direccion_entrega: d.direccion_entrega, chofer: d.chofer, transportista: d.transportista,
      created_at: d.created_at, cerrado_at: d.cerrado_at,
    },
    item: { id: item.id, numero_item: item.numero_item, nombre_item: item.nombre_item, completo: item.completo, paquetes: item.paquetes.length },
    paquete,
  }
}
