// ─────────────────────────────────────────────────────────────────────────────
// Documento del despacho en PDF — para COMPARTIR (WhatsApp, Teams, Mail, AirDrop)
// ─────────────────────────────────────────────────────────────────────────────
// Mismo contenido y orden que el HTML de reporte.ts (pedido de Chali 2026-12-17:
// "mandar el archivo generado por Teams, WhatsApp, email"):
//   · Hoja 1: datos del envío, FINAL SHIPPING CHECK, SHIPMENT SUMMARY + firma.
//   · Hojas por ítem (22 paquetes por hoja, repite encabezado y "ITEM nn").
//   · Registro de fotos + datos del chofer y del envío debajo de las fotos.
// Las fotos se achican (1200 px, JPEG 70) para que el archivo pase por WhatsApp y
// por email: ~150 KB por foto en vez de ~1 MB.
// Si cambia el HTML, cambiar acá también (son dos vistas del mismo documento).
// ─────────────────────────────────────────────────────────────────────────────

import fs from 'fs'
import path from 'path'
import { getDespacho, TZ_TALLER, CHECKLIST } from './despachos'
import { codigoPaquete } from './etiquetas'

// pdfkit y sharp están en el package.json de la raíz; pdfkit no trae tipos.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const PDFDocument = require('pdfkit')

let sharpMod: any | null | undefined
function sharp(): any | null {
  if (sharpMod === undefined) {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    try { sharpMod = require('sharp') } catch { sharpMod = null }
  }
  return sharpMod
}

let logoBuf: Buffer | null | undefined
function logo(): Buffer | null {
  if (logoBuf === undefined) {
    try { logoBuf = fs.readFileSync(path.join(__dirname, '../../../../templates/logo_cm_reporte.jpg')) } catch { logoBuf = null }
  }
  return logoBuf
}

const fmtFecha = (s: string | Date | null | undefined) => {
  if (!s) return ''
  const d = new Date(s)
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric', timeZone: TZ_TALLER })
}
const fmtDT = (s: string | Date | null | undefined) => {
  if (!s) return ''
  const d = new Date(s)
  return isNaN(d.getTime()) ? '' : d.toLocaleString('en-US', {
    month: '2-digit', day: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: TZ_TALLER,
  })
}
const itemLabel = (n: string) => (/^\d$/.test(n) ? `0${n}` : n)
const txt = (v: unknown) => String(v ?? '')

/** Baja una foto (URL firmada) y la achica. null = no se pudo (sale "Photo unavailable"). */
async function bajarImagen(url: string | null, achicar: boolean): Promise<Buffer | null> {
  if (!url) return null
  try {
    const r = await fetch(url)
    if (!r.ok) return null
    const buf = Buffer.from(await r.arrayBuffer())
    const s = achicar ? sharp() : null
    if (!s) return buf
    return await s(buf).rotate().resize(1200, 1200, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 70 }).toBuffer()
  } catch { return null }
}

/** Corre fn sobre la lista con a lo sumo `n` a la vez (no saturar Storage ni la memoria). */
async function enLotes<T, R>(lista: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(lista.length)
  let i = 0
  await Promise.all(Array.from({ length: Math.min(n, lista.length) }, async () => {
    while (i < lista.length) { const k = i++; out[k] = await fn(lista[k]) }
  }))
  return out
}

// Carta en puntos; márgenes como el HTML impreso.
const W = 612, H = 792, M = 36, CW = W - 2 * M
const GRIS = '#555555', SUAVE = '#666666'

export async function renderPdfDespacho(id: number): Promise<{ pdf: Buffer; filename: string }> {
  const d = await getDespacho(id, 3600)
  const cerrado = d.estado === 'cerrado'
  const items = d.items as any[]
  const fechaEnvio = cerrado ? fmtFecha(d.cerrado_at) : ''

  // Todas las imágenes primero, en paralelo (6 a la vez).
  // Un bloque por ítem (todas sus fotos en grilla, cada una dice de qué paquete es),
  // y después camión y carga.
  type F = { url: string | null; created_at: string; tomada_por: string | null; rotulo?: string }
  const bloques: { titulo: string; fotos: F[] }[] = []
  for (const it of items) {
    const fotos = (it.paquetes as any[]).flatMap((p) => (p.fotos as F[]).map((f) => ({ ...f, rotulo: `Pkg ${p.numero} of ${p.total} · ${txt(p.descripcion)}` })))
    if (fotos.length) bloques.push({ titulo: `ITEM ${itemLabel(it.numero_item)}`, fotos })
  }
  bloques.push({ titulo: 'Truck', fotos: d.fotos_camion })
  bloques.push({ titulo: 'Load inside the truck', fotos: d.fotos_carga })
  const todas = bloques.flatMap((b) => b.fotos)
  const imgs = await enLotes(todas, 6, (f) => bajarImagen(f.url, true))
  const imgDe = new Map<F, Buffer | null>(todas.map((f, k) => [f, imgs[k]]))
  const firma = await bajarImagen(d.firma_envio_url ?? null, false)

  const doc = new PDFDocument({ size: 'LETTER', margin: M, bufferPages: true, autoFirstPage: false,
    info: { Title: `${d.proyecto_codigo_corto} · Packing List & Shipping Manifest · ${d.numero}`, Author: 'Central Millwork' } })
  const partes: Buffer[] = []
  doc.on('data', (b: Buffer) => partes.push(b))
  const fin = new Promise<Buffer>((ok) => doc.on('end', () => ok(Buffer.concat(partes))))
  const pies: string[] = []   // texto extra del pie de cada página

  const caja = (x: number, y: number, on: boolean, t = 12) => {
    doc.save().lineWidth(1).strokeColor('#333333')
    if (on) doc.rect(x, y, t, t).fillAndStroke('#ECFDF5', '#333333')
    else doc.rect(x, y, t, t).stroke()
    if (on) doc.lineWidth(1.6).strokeColor('#065F46').moveTo(x + t * 0.2, y + t * 0.52).lineTo(x + t * 0.42, y + t * 0.75).lineTo(x + t * 0.82, y + t * 0.25).stroke()
    doc.restore()
  }
  const nuevaPagina = (pie = '') => {
    doc.addPage(); pies.push(pie)
    const lg = logo()
    if (lg) doc.image(lg, W - M - 90, M - 4, { fit: [90, 34], align: 'right' })
    doc.fillColor('#111111').font('Helvetica-Bold').fontSize(13)
      .text(txt(d.proyecto_nombre).toUpperCase(), M + 90, M, { width: CW - 180, align: 'center' })
    doc.font('Helvetica').fontSize(10).text('Packing List & Shipping Manifest', M + 90, doc.y + 2, { width: CW - 180, align: 'center', underline: true })
    let y = Math.max(doc.y, M + 34) + 12
    if (!cerrado) {
      doc.save().rect(M, y, CW, 16).fillAndStroke('#FEF3C7', '#F59E0B').restore()
      doc.fillColor('#92400E').font('Helvetica-Bold').fontSize(8.5).text('DRAFT — loading in progress (not closed)', M, y + 4, { width: CW, align: 'center' })
      y += 24
    }
    doc.fillColor('#111111')
    return y
  }
  const celda = (x: number, y: number, w: number, h: number) => doc.save().lineWidth(0.8).strokeColor(GRIS).rect(x, y, w, h).stroke().restore()
  const etiquetaValor = (x: number, y: number, lbl: string, val: string, w: number) => {
    doc.font('Helvetica').fontSize(9).fillColor('#333333').text(lbl + ' ', x, y, { continued: true, width: w })
      .font('Helvetica-Bold').fillColor('#111111').text(val || ' ')
  }

  // ── Hoja 1 ────────────────────────────────────────────────────────────────
  let y = nuevaPagina()
  const side = CW * 0.3, main = CW - side
  celda(M, y, main, 24); celda(M + main, y, side, 48)
  doc.font('Helvetica').fontSize(9).fillColor('#333333').text('Project Reference:', M + 6, y + 8)
  doc.font('Helvetica-Bold').fontSize(14).fillColor('#111111').text(txt(d.proyecto_codigo_corto), M + 6, y + 5, { width: main - 12, align: 'right' })
  doc.font('Helvetica').fontSize(9).fillColor('#333333').text('Shipment Date:', M + main + 6, y + 6)
  doc.font('Helvetica-Bold').fontSize(10).fillColor('#111111').text(fechaEnvio || ' ', M + main + 6, y + 22)
  celda(M, y + 24, main, 24)
  doc.font('Helvetica-Bold').fontSize(10).text(txt(d.direccion_entrega), M + 6, y + 31, { width: main - 12, align: 'center', height: 14, ellipsis: true })
  celda(M, y + 48, main, 24); celda(M + main, y + 48, side, 24)
  etiquetaValor(M + 6, y + 56, 'Driver:', `${txt(d.chofer)}     Phone #: ${txt(d.chofer_telefono)}`, main - 12)
  etiquetaValor(M + main + 6, y + 56, 'Total Packages:', String(d.resumen.paquetes), side - 12)
  y += 78
  const extras = [
    d.destino ? `Destination: ${d.destino === 'cliente' ? 'Client' : 'Installers'}` : '',
    d.transportista ? `Carrier: ${d.transportista}` : '',
    d.patente ? `Truck plate: ${d.patente}` : '',
    d.precinto ? `Seal #: ${d.precinto}` : '',
    d.bol ? `BOL #: ${d.bol}` : '',
  ].filter(Boolean)
  if (extras.length) { doc.font('Helvetica').fontSize(8.5).fillColor('#333333').text(extras.join('  ·  '), M, y, { width: CW }); y = doc.y + 4 }

  doc.font('Helvetica-Bold').fontSize(11).fillColor('#111111').text('FINAL SHIPPING CHECK', M, y + 8, { width: CW, align: 'center' })
  y = doc.y + 10
  for (const c of CHECKLIST) {
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#111111').text(c.en, M, y, { width: CW - 40, align: 'right' })
    doc.font('Helvetica-Oblique').fontSize(8.5).fillColor(GRIS).text(c.es, M, doc.y + 1, { width: CW - 40, align: 'right' })
    caja(M + CW - 28, y + 3, d.checklist?.[c.clave] === true, 13)
    y = doc.y + 8
  }

  const sy = y + 6
  doc.font('Helvetica-Bold').fontSize(11).fillColor('#111111').text('SHIPMENT SUMMARY', M, sy + 10, { width: CW, align: 'center' })
  y = doc.y + 12
  etiquetaValor(M + 12, y, 'Prepared By:', `${txt(d.preparado_por)}        Loaded By: ${txt(d.cargado_por)}`, CW - 24)
  y = doc.y + 14
  doc.font('Helvetica').fontSize(9).fillColor('#333333').text('Sender Final Verification Sign & Printed Name:', M + 12, y + 30)
  const fx = M + 230
  if (firma) { try { doc.image(firma, fx, y, { fit: [150, 40] }) } catch { /* firma ilegible */ } }
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#111111').text(txt(d.firma_envio_nombre), fx + 158, y + 22, { width: CW - 400 })
  if (d.firmado_at) doc.font('Helvetica').fontSize(8).fillColor(SUAVE).text(fmtDT(d.firmado_at), fx + 158, doc.y + 1, { width: CW - 400 })
  doc.save().lineWidth(0.8).strokeColor('#333333').moveTo(fx, y + 42).lineTo(M + CW - 12, y + 42).stroke().restore()
  y += 62
  doc.font('Helvetica').fontSize(9).fillColor('#333333').text('Recipient on Site Sign & Printed Name:', M + 12, y)
  doc.save().lineWidth(0.8).strokeColor('#333333').moveTo(fx, y + 10).lineTo(M + CW - 12, y + 10).stroke().restore()
  y += 24
  doc.save().lineWidth(0.8).strokeColor(GRIS).rect(M, sy, CW, y - sy).stroke().restore()

  // ── Hojas por ítem ────────────────────────────────────────────────────────
  const FILAS = 22, RH = 24
  const cols = [ // ITEM | PACKAGE | DESCRIPTION | QTY | QC | PICTURE | LOADED | DELIVERED
    { w: 44 }, { w: 80 }, { w: 0 }, { w: 34 }, { w: 26 }, { w: 26 }, { w: 26 }, { w: 26 },
  ]
  cols[2].w = CW - cols.reduce((s, c) => s + c.w, 0)
  const xs = cols.reduce<number[]>((a, c, i) => [...a, i === 0 ? M : a[i - 1] + cols[i - 1].w], [])
  for (const it of items) {
    const paqs = it.paquetes as any[]
    const partesItem = Math.max(1, Math.ceil(paqs.length / FILAS))
    for (let k = 0; k < partesItem; k++) {
      const filas = paqs.slice(k * FILAS, (k + 1) * FILAS)
      y = nuevaPagina(` · ITEM ${itemLabel(it.numero_item)}`)
      celda(M, y, main, 22); celda(M + main, y, side, 22)
      etiquetaValor(M + 6, y + 7, 'Project:', txt(d.proyecto_codigo_corto), main - 12)
      etiquetaValor(M + main + 6, y + 7, 'Shipment Date:', fechaEnvio, side - 12)
      y += 34
      // encabezado de la tabla
      const HH = 54
      doc.save().rect(M, y, CW, HH).fill('#F0F0F0').restore()
      const tits = ['ITEM #', 'PACKAGE', 'DESCRIPTION / CONTENTS', 'QTY', 'QC', 'PICTURE', 'LOADED', 'DELIVERED']
      tits.forEach((t, i) => {
        celda(xs[i], y, cols[i].w, HH)
        doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#111111')
        if (i >= 4) {
          doc.save().rotate(-90, { origin: [xs[i] + cols[i].w / 2, y + HH / 2] })
            .text(t, xs[i] + cols[i].w / 2 - HH / 2, y + HH / 2 - 4, { width: HH, align: 'center' }).restore()
        } else doc.text(t, xs[i] + 2, y + HH / 2 - 4, { width: cols[i].w - 4, align: 'center' })
      })
      y += HH
      const n = Math.max(1, filas.length)
      // celda vertical "ITEM nn"
      celda(xs[0], y, cols[0].w, n * RH)
      doc.save().rotate(-90, { origin: [xs[0] + cols[0].w / 2, y + (n * RH) / 2] })
        .font('Helvetica-Bold').fontSize(n > 2 ? 16 : 9).fillColor('#111111')
        .text(`ITEM ${itemLabel(it.numero_item)}`, xs[0] + cols[0].w / 2 - (n * RH) / 2, y + (n * RH) / 2 - (n > 2 ? 8 : 4), { width: n * RH, align: 'center' })
        .restore()
      if (!filas.length) {
        celda(xs[1], y, CW - cols[0].w, RH)
        doc.font('Helvetica').fontSize(9).fillColor(SUAVE).text('No packages', xs[1] + 6, y + 8)
      }
      for (const p of filas) {
        for (let i = 1; i < cols.length; i++) celda(xs[i], y, cols[i].w, RH)
        doc.font('Helvetica').fontSize(9).fillColor('#111111')
          .text(`( ${p.numero} ) of ( ${p.total} )`, xs[1], y + 3, { width: cols[1].w, align: 'center' })
        doc.fontSize(7).fillColor(SUAVE).text(codigoPaquete(p.id), xs[1], y + 13, { width: cols[1].w, align: 'center' })
        doc.fontSize(9).fillColor('#111111')
        doc.text(txt(p.descripcion), xs[2] + 5, y + (p.notas ? 3 : 8), { width: cols[2].w - 10, height: 11, ellipsis: true })
        if (p.notas) doc.fontSize(7.5).fillColor(SUAVE).text(txt(p.notas), xs[2] + 5, y + 13, { width: cols[2].w - 10, height: 9, ellipsis: true })
        doc.fontSize(9).fillColor('#111111').text(txt(p.cantidad), xs[3], y + 8, { width: cols[3].w, align: 'center' })
        const marcas = [p.qc, p.fotos.length > 0, p.cargado, !!p.entregado_at]
        marcas.forEach((on, j) => caja(xs[4 + j] + (cols[4 + j].w - 11) / 2, y + 6.5, !!on, 11))
        y += RH
      }
      if (!filas.length) y += RH
      y += 6
      doc.font('Helvetica').fontSize(8).fillColor(SUAVE)
      if (partesItem > 1) { doc.text(`Item ${itemLabel(it.numero_item)} · sheet ${k + 1} of ${partesItem}`, M, y); y = doc.y + 2 }
      if (it.nombre_item && k === 0) doc.text(`Item ${txt(it.numero_item)}: ${txt(it.nombre_item)}`, M, y)
    }
  }

  // ── Registro de fotos + datos del chofer ─────────────────────────────────
  const ABAJO = H - M - 20
  y = nuevaPagina(' · Photo record')
  doc.font('Helvetica-Bold').fontSize(11).fillColor('#111111').text('PHOTO RECORD', M, y, { width: CW, align: 'center' })
  y = doc.y + 10
  const POR_FILA = 4, GAP = 6, FW = (CW - GAP * (POR_FILA - 1)) / POR_FILA, FH = 100, CAP = 20
  const asegurar = (alto: number) => { if (y + alto > ABAJO) y = nuevaPagina(' · Photo record') }
  for (const b of bloques) {
    asegurar(16 + FH + CAP)
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#111111').text(b.titulo, M, y, { width: CW, height: 12, ellipsis: true })
    y += 15
    if (!b.fotos.length) { doc.font('Helvetica').fontSize(8.5).fillColor(SUAVE).text('No photos', M, y); y += 20; continue }
    for (let k = 0; k < b.fotos.length; k += POR_FILA) {
      asegurar(FH + CAP + 4)
      b.fotos.slice(k, k + POR_FILA).forEach((f, j) => {
        const x = M + j * (FW + GAP)
        celda(x, y, FW, FH + CAP)
        const img = imgDe.get(f)
        let ok = false
        if (img) { try { doc.image(img, x + 1, y + 1, { fit: [FW - 2, FH - 2], align: 'center', valign: 'center' }); ok = true } catch { /* formato raro */ } }
        if (!ok) doc.font('Helvetica').fontSize(8).fillColor(SUAVE).text('Photo unavailable', x, y + FH / 2 - 4, { width: FW, align: 'center' })
        if (f.rotulo) doc.font('Helvetica-Bold').fontSize(6.8).fillColor('#111111').text(f.rotulo, x + 3, y + FH + 1, { width: FW - 6, height: 8, ellipsis: true })
        doc.font('Helvetica').fontSize(6.5).fillColor(GRIS)
          .text(`${fmtDT(f.created_at)}${f.tomada_por ? ' · ' + f.tomada_por : ''}`, x + 3, y + FH + (f.rotulo ? 10 : 2), { width: FW - 6, height: 8, ellipsis: true })
      })
      y += FH + CAP + GAP
    }
    y += 6
  }

  // Datos del chofer y del envío, debajo de las fotos (pedido de Chali 2026-12-14).
  const datos: [string, string][] = [
    ['Driver', txt(d.chofer)], ['Phone #', txt(d.chofer_telefono)], ['Carrier', txt(d.transportista)],
    ['Truck plate', txt(d.patente)], ['Seal #', txt(d.precinto)], ['BOL #', txt(d.bol)],
    ['Destination', d.destino ? (d.destino === 'cliente' ? 'Client' : 'Installers') : ''],
    ['Delivery address', txt(d.direccion_entrega)], ['Shipment date', fechaEnvio],
    ['Prepared by', txt(d.preparado_por)], ['Loaded by', txt(d.cargado_por)], ['Notes', txt(d.notas)],
  ]
  const LW = CW * 0.3
  const altoFila = (v: string) => Math.max(18, doc.font('Helvetica-Bold').fontSize(9).heightOfString(v || '—', { width: CW - LW - 12 }) + 9)
  // La tabla entera en una misma hoja (no dejar una fila suelta en la siguiente).
  asegurar(16 + datos.reduce((t, [, v]) => t + altoFila(v), 0))
  doc.font('Helvetica-Bold').fontSize(9).fillColor('#111111').text('Driver & shipment details', M, y)
  y += 15
  for (const [lbl, val] of datos) {
    const h = altoFila(val)
    asegurar(h)
    doc.save().rect(M, y, LW, h).fill('#F5F5F5').restore()
    celda(M, y, LW, h); celda(M + LW, y, CW - LW, h)
    doc.font('Helvetica').fontSize(9).fillColor('#333333').text(lbl, M + 6, y + 5, { width: LW - 12 })
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#111111').text(val || '—', M + LW + 6, y + 5, { width: CW - LW - 12 })
    y += h
  }

  // ── Pies con "Page n of N" ────────────────────────────────────────────────
  const rango = doc.bufferedPageRange()
  for (let i = 0; i < rango.count; i++) {
    doc.switchToPage(rango.start + i)
    doc.page.margins.bottom = 0   // el pie va dentro del margen: sin esto pdfkit abre otra página
    doc.font('Helvetica').fontSize(7.5).fillColor(SUAVE)
      .text(`Central Millwork · ${txt(d.proyecto_codigo_corto)}${pies[i] ?? ''} · ${txt(d.numero)} · Page ${i + 1} of ${rango.count}`,
        M, H - M + 8, { width: CW, align: 'right', lineBreak: false })
  }
  doc.end()
  const pdf = await fin
  const filename = `${txt(d.proyecto_codigo_corto)}_${txt(d.numero)}_Shipping_Manifest.pdf`.replace(/[^\w.\-]+/g, '_')
  return { pdf, filename }
}
