// Etiqueta de un paquete del despacho (Chali 2026-12-21): 4" × 6", texto + QR, para la
// impresora de etiquetas por AirPrint (Rollo Wireless) desde el iPad del kiosko.
//
// Cómo imprime: se arma un PDF de 4×6 en el mismo iPad (sin pedir nada al servidor) y se
// abre el menú de Compartir → Imprimir. Antes se imprimía la página web, pero Safari le
// agrega URL, fecha y márgenes, y en el rollo corría la etiqueta (21-12, captura de Chali).
//
//   · Código fijo del paquete (P-000123): sale del id, nunca cambia.
//   · QR: abre la ficha del paquete en la web (/p/P-000123, pide login).
//   · Huella: lo que dice la etiqueta. Si cambia después de imprimir → "desactualizada".
//
// Es un módulo sin React a propósito: lo puede usar cualquier pantalla (kiosko, web,
// obra) con solo armar un DatosEtiqueta.

import QRCode from 'qrcode'
import jsPDF from 'jspdf'

export interface DatosEtiqueta {
  paqueteId: number
  proyectoCodigo: string        // "26-562"
  proyectoNombre: string
  cliente?: string | null
  numeroEnvio: string           // SHP-2026-0002
  direccion?: string | null     // dirección de entrega
  numeroItem: string            // "1" → se muestra "01"
  nombreItem?: string | null
  paquete: number               // n
  totalPaquetes: number         // N
  descripcion: string
  cantidad: number
  fecha?: string                // MM/DD/YYYY (por defecto: hoy, hora del taller)
}

/** Lo que dice la etiqueta (se guarda al imprimir y se compara después). */
export interface HuellaEtiqueta {
  envio: string
  direccion: string | null
  numero_item: string
  nombre_item: string | null
  numero: number
  total: number
  descripcion: string
  cantidad: number
}

const TZ = 'America/Chicago'

const itemLabel = (n: string) => (/^\d$/.test(n) ? `0${n}` : n)

/** id 123 → "P-000123" (igual que el backend). */
export const codigoPaquete = (id: number) => `P-${String(id).padStart(6, '0')}`

/** Link de la ficha del paquete (lo que abre el QR). */
export const urlFicha = (id: number) => `${window.location.origin}/p/${codigoPaquete(id)}`

/** Arma los datos de la etiqueta a partir de un despacho, un ítem y un paquete. */
export function datosEtiqueta(
  d: { proyecto_codigo_corto: string; proyecto_nombre: string; cliente?: string | null; numero: string; direccion_entrega?: string | null },
  item: { numero_item: string; nombre_item?: string | null },
  p: { id: number; numero: number; total: number; descripcion: string; cantidad: number },
): DatosEtiqueta {
  return {
    paqueteId: p.id,
    proyectoCodigo: d.proyecto_codigo_corto,
    proyectoNombre: d.proyecto_nombre,
    cliente: d.cliente,
    numeroEnvio: d.numero,
    direccion: d.direccion_entrega,
    numeroItem: item.numero_item,
    nombreItem: item.nombre_item,
    paquete: p.numero,
    totalPaquetes: p.total,
    descripcion: p.descripcion,
    cantidad: p.cantidad,
  }
}

export function huella(e: DatosEtiqueta): HuellaEtiqueta {
  return {
    envio: e.numeroEnvio,
    direccion: e.direccion?.trim() || null,
    numero_item: e.numeroItem,
    nombre_item: e.nombreItem?.trim() || null,
    numero: e.paquete,
    total: e.totalPaquetes,
    descripcion: e.descripcion,
    cantidad: Number(e.cantidad),
  }
}

const NOMBRES: Record<keyof HuellaEtiqueta, string> = {
  envio: 'el envío', direccion: 'la dirección', numero_item: 'el número de ítem', nombre_item: 'el nombre del ítem',
  numero: 'el número de paquete', total: 'el total de paquetes', descripcion: 'el contenido', cantidad: 'la cantidad',
}

/** Qué cambió desde la última impresión ([] = la etiqueta impresa sigue siendo correcta). */
export function cambiosDesdeImpresion(impresa: Partial<HuellaEtiqueta> | null | undefined, actual: DatosEtiqueta): string[] {
  if (!impresa) return []
  const h = huella(actual)
  return (Object.keys(h) as (keyof HuellaEtiqueta)[])
    .filter((k) => String(impresa[k] ?? '') !== String(h[k] ?? ''))
    .map((k) => NOMBRES[k])
}

// ─── PDF 4" × 6" ────────────────────────────────────────────────────────────
// La etiqueta se dibuja como PDF (jsPDF, sincrónico) en vez de imprimir la página:
// Safari en el iPad agrega URL, fecha y márgenes propios al imprimir una página web,
// y en el rollo 4×6 eso corría/cortaba la etiqueta. Un PDF del tamaño exacto lo
// imprime AirPrint centrado y sin agregados.

const W = 288, H = 432          // 4in × 6in en puntos
const MX = 13, MT = 12, MB = 12 // márgenes
const CW = W - MX * 2           // ancho útil
const CAP = 0.72                // alto de mayúsculas de Helvetica (fracción del tamaño)
const QR = 86.4                 // 1.2in

/** jsPDF con fuentes estándar solo dibuja Latin-1: se normaliza el resto. */
const limpio = (s: string | null | undefined) =>
  (s ?? '').normalize('NFC')
    .replace(/[‘’‚′]/g, "'").replace(/[“”„″]/g, '"').replace(/[–—−]/g, '-').replace(/…/g, '...')
    .replace(/[^\x20-\x7E\u00A0-\u00FF]/g, '?').replace(/\s+/g, ' ').trim()

type Fuente = ['helvetica' | 'courier', 'normal' | 'bold']
const HB: Fuente = ['helvetica', 'bold'], HN: Fuente = ['helvetica', 'normal'], CB: Fuente = ['courier', 'bold']

function ancho(doc: jsPDF, t: string, f: Fuente, pt: number): number {
  doc.setFont(f[0], f[1]); doc.setFontSize(pt)
  return doc.getTextWidth(t)
}

/** Tamaño para que una línea entre en `w` (sin pasar `max`). */
const tamLinea = (doc: jsPDF, t: string, f: Fuente, w: number, max: number) => {
  const a = ancho(doc, t, f, 100)
  return a ? Math.min(max, (100 * w) / a) : max
}

/** Una línea; si ni al mínimo entra, se corta con "…". */
function linea(doc: jsPDF, t: string, f: Fuente, x: number, base: number, w: number, max: number, min = 6,
  align: 'left' | 'center' | 'right' = 'left') {
  let pt = Math.max(min, tamLinea(doc, t, f, w, max))
  let s = t
  doc.setFont(f[0], f[1]); doc.setFontSize(pt)
  while (s.length > 1 && doc.getTextWidth(s) > w) s = s.slice(0, -2) + '…'
  doc.text(s, align === 'center' ? x + w / 2 : align === 'right' ? x + w : x, base, { align })
  return pt
}

/** Parte en líneas por palabra; null si alguna palabra sola no entra a lo ancho. */
function envolver(doc: jsPDF, t: string, f: Fuente, pt: number, w: number): string[] | null {
  doc.setFont(f[0], f[1]); doc.setFontSize(pt)
  const out: string[] = []
  let cur = ''
  for (const p of t.split(' ')) {
    if (doc.getTextWidth(p) > w) return null
    const prueba = cur ? `${cur} ${p}` : p
    if (doc.getTextWidth(prueba) <= w) cur = prueba
    else { out.push(cur); cur = p }
  }
  if (cur) out.push(cur)
  return out
}

/**
 * Texto que LLENA un rectángulo (el más grande que entra, entre min y max), sin partir
 * palabras. Nunca se sale de la caja: si ni al mínimo entra, se parte y se recortan líneas.
 */
function bloque(doc: jsPDF, t: string, f: Fuente, x: number, y: number, w: number, h: number,
  min: number, max: number, centrarV = false) {
  if (!t) return
  const LH = 1.08
  let pt = max, lineas: string[] | null = null
  for (; pt >= min; pt -= 0.5) {
    const l = envolver(doc, t, f, pt, w)
    if (l && (l.length - 1) * pt * LH + pt * CAP <= h) { lineas = l; break }
  }
  if (!lineas) {
    pt = min
    doc.setFont(f[0], f[1]); doc.setFontSize(pt)
    lineas = (doc.splitTextToSize(t, w) as string[]).slice(0, Math.max(1, Math.floor((h - pt * CAP) / (pt * LH)) + 1))
  }
  const alto = (lineas.length - 1) * pt * LH + pt * CAP
  const y0 = centrarV ? y + (h - alto) / 2 : y
  doc.setFont(f[0], f[1]); doc.setFontSize(pt)
  lineas.forEach((l, i) => doc.text(l, x, y0 + pt * CAP + i * pt * LH))
}

function qr(doc: jsPDF, texto: string, x: number, y: number, lado: number) {
  const { modules } = QRCode.create(texto, { errorCorrectionLevel: 'M' })
  const n = modules.size, q = 1
  const m = lado / (n + q * 2)
  doc.setFillColor(0, 0, 0)
  for (let r = 0; r < n; r++) {
    let c = 0
    while (c < n) {
      if (!modules.get(r, c)) { c++; continue }
      const ini = c
      while (c < n && modules.get(r, c)) c++
      doc.rect(x + (ini + q) * m, y + (r + q) * m, (c - ini) * m + 0.05, m + 0.05, 'F')
    }
  }
}

const etiqueta = (s: string) => s.toUpperCase()

function dibujar(doc: jsPDF, e: DatosEtiqueta) {
  const fecha = e.fecha ?? new Date().toLocaleDateString('en-US', { timeZone: TZ, month: '2-digit', day: '2-digit', year: 'numeric' })
  doc.setTextColor(0, 0, 0); doc.setDrawColor(0, 0, 0)
  let y = MT

  // Encabezado
  ancho(doc, '', HB, 9)
  doc.text('CENTRAL MILLWORK', MX, y + 9 * CAP)
  doc.text(limpio(e.numeroEnvio), W - MX, y + 9 * CAP, { align: 'right' })
  y += 11; doc.setLineWidth(1.5); doc.line(MX, y, W - MX, y); y += 6

  // Proyecto
  ancho(doc, '', HB, 7.5); doc.text(etiqueta('Project'), MX, y + 7.5 * CAP); y += 9
  const pc = linea(doc, limpio(e.proyectoCodigo), HB, MX, y + 30 * CAP, CW, 30)
  y += Math.max(pc, 18) * CAP + 5
  linea(doc, limpio(e.proyectoNombre), HB, MX, y + 11 * CAP, CW, 11); y += 13
  if (e.cliente) { linea(doc, limpio(e.cliente), HN, MX, y + 9 * CAP, CW, 9); y += 11 }
  if (e.direccion) {
    const lbl = 'SHIP TO '
    const wl = ancho(doc, lbl, HB, 7.5) + 3
    doc.text(lbl, MX, y + 9 * CAP)
    const l = (doc.setFont('helvetica', 'normal'), doc.setFontSize(9), doc.splitTextToSize(limpio(e.direccion), CW - wl) as string[]).slice(0, 2)
    l.forEach((s, i) => doc.text(s, MX + wl, y + 9 * CAP + i * 10.5))
    y += 10.5 * l.length + 1
  }

  // Ítem: número grande + nombre a la derecha (alto fijo = el del número)
  y += 4; doc.setLineWidth(2.25); doc.line(MX, y, W - MX, y); y += 6
  const num = limpio(itemLabel(e.numeroItem))
  let nPt = 46
  const wN46 = ancho(doc, num, HB, 46)
  if (wN46 > CW * 0.45) nPt = (46 * CW * 0.45) / wN46
  const wN = ancho(doc, num, HB, nPt)
  const lPt = Math.min(tamLinea(doc, 'ITEM', HB, wN, 26), 26)
  const wL = ancho(doc, 'ITEM', HB, lPt)
  const wBox = Math.max(wN, wL)
  ancho(doc, '', HB, lPt); doc.text('ITEM', MX + (wBox - wL) / 2, y + lPt * CAP)
  ancho(doc, '', HB, nPt); doc.text(num, MX + (wBox - wN) / 2, y + lPt * CAP + 3 + nPt * CAP)
  const altoItem = lPt * CAP + 3 + nPt * CAP
  if (e.nombreItem) bloque(doc, limpio(e.nombreItem), HB, MX + wBox + 8, y, CW - wBox - 8, altoItem, 7, 34, true)
  y += altoItem + 7

  // Paquete n OF N
  const hPaq = 50
  doc.setLineWidth(2.25); doc.roundedRect(MX + 1, y, CW - 2, hPaq, 6, 6, 'S')
  ancho(doc, '', HB, 7.5); doc.text(etiqueta('Package'), W / 2, y + 6 + 7.5 * CAP, { align: 'center' })
  linea(doc, `${e.paquete} OF ${e.totalPaquetes}`, HB, MX + 8, y + 15 + 40 * CAP, CW - 16, 40, 10, 'center')
  y += hPaq + 6

  // Pie: código / cantidad / fecha a la izquierda del QR
  const pieTop = H - MB - QR - 5
  doc.setLineWidth(1.5); doc.line(MX, pieTop, W - MX, pieTop)
  const top = pieTop + 5, wDat = CW - QR - 8
  qr(doc, urlFicha(e.paqueteId), W - MX - QR, top, QR)
  const fila = (t: string, f: Fuente, alto: number, base: number) => {
    const pt = Math.min(tamLinea(doc, t, f, wDat, 72), alto / CAP)
    ancho(doc, '', f, pt); doc.text(t, MX, base)
  }
  const hC = QR * 0.40, hR = QR * 0.26, gap = (QR - hC - hR * 2) / 2
  fila(codigoPaquete(e.paqueteId), CB, hC, top + hC)
  fila(`QTY: ${e.cantidad}`, HB, hR, top + hC + gap + hR)
  fila(limpio(fecha), HB, hR, top + QR)

  // Contenido: todo el espacio que queda entre PACKAGE y el pie
  ancho(doc, '', HB, 7.5); doc.text(etiqueta('Contents'), MX, y + 7.5 * CAP)
  const yT = y + 10
  bloque(doc, limpio(e.descripcion), HB, MX, yT, CW, pieTop - 5 - yT, 9, 80)
}

/** Una o varias etiquetas → un PDF de 4×6 (una por página). Sincrónico. */
export function etiquetasPdf(lista: DatosEtiqueta[]): File {
  const doc = new jsPDF({ unit: 'pt', format: [W, H], orientation: 'portrait', compress: true })
  lista.forEach((e, i) => { if (i) doc.addPage([W, H], 'portrait'); dibujar(doc, e) })
  doc.setProperties({ title: 'Etiquetas Central Millwork' })
  const nombre = lista.length === 1
    ? `Etiqueta ${codigoPaquete(lista[0].paqueteId)}.pdf`
    : `Etiquetas ${limpio(lista[0].numeroEnvio)} item ${limpio(itemLabel(lista[0].numeroItem))}.pdf`
  return new File([doc.output('blob')], nombre, { type: 'application/pdf' })
}

export type RegistroImpresion = { paquete_id: number; datos: HuellaEtiqueta }[]

/**
 * Arma el PDF y abre el menú del iPad (Compartir → Imprimir → la Rollo). Llamar DENTRO
 * del toque: el PDF se arma sincrónico para no perder el permiso del toque.
 *   · `alAbrir(registro)`: se llama justo antes de abrir el menú (para el "¿Salió?").
 *   · `alCancelar()`: el encargado cerró el menú sin elegir nada.
 * Sin menú de compartir (computadora): abre el PDF en otra pestaña para imprimirlo.
 */
export function imprimirEtiquetas(
  lista: DatosEtiqueta[],
  alAbrir?: (r: RegistroImpresion) => void,
  alCancelar?: () => void,
): RegistroImpresion {
  const registro = lista.map((e) => ({ paquete_id: e.paqueteId, datos: huella(e) }))
  const pdf = etiquetasPdf(lista)
  const puedeCompartir = typeof navigator.canShare === 'function' && navigator.canShare({ files: [pdf] })
  if (puedeCompartir) {
    alAbrir?.(registro)
    navigator.share({ files: [pdf], title: pdf.name }).catch((err: unknown) => {
      if ((err as { name?: string })?.name === 'AbortError') { alCancelar?.(); return }
      // El iPad no dejó abrir el menú (p. ej. se perdió el toque): abrir el PDF igual.
      abrirPdf(pdf)
    })
  } else {
    abrirPdf(pdf)
    alAbrir?.(registro)
  }
  return registro
}

function abrirPdf(pdf: File) {
  const url = URL.createObjectURL(pdf)
  const w = window.open(url, '_blank')
  if (!w) { const a = document.createElement('a'); a.href = url; a.download = pdf.name; a.click() }
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
