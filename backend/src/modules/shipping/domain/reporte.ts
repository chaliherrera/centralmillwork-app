// ─────────────────────────────────────────────────────────────────────────────
// Documento del despacho — "Packing List & Shipping Manifest"
// ─────────────────────────────────────────────────────────────────────────────
// Reproduce el formulario del taller (PDF de muestra de Chali, 2026-12-10):
//   · Hoja 1: proyecto, dirección, fecha, chofer, total de paquetes, FINAL SHIPPING
//     CHECK (bilingüe) y SHIPMENT SUMMARY con la firma de quien despacha.
//   · Una hoja por ítem: Package n of N · Description · QTY · QC · PICTURE · LOADED ·
//     DELIVERED (DELIVERED y la firma de quien recibe quedan en blanco: obra, E2E).
//   · Anexo de fotos: por paquete, del camión y de la carga.
// Se genera SIEMPRE desde los datos guardados (cerrado = inmutable → mismo documento).
// Carta; se imprime o se guarda como PDF desde el navegador.
// ─────────────────────────────────────────────────────────────────────────────

import fs from 'fs'
import path from 'path'
import { getDespacho, TZ_TALLER, CHECKLIST } from './despachos'
import { codigoPaquete } from './etiquetas'

// Logo embebido (17 KB): el documento se ve igual impreso, en otra pestaña o descargado.
let logoDataUri: string | null = null
function logo(): string {
  if (logoDataUri === null) {
    try {
      const buf = fs.readFileSync(path.join(__dirname, '../../../../templates/logo_cm_reporte.jpg'))
      logoDataUri = `data:image/jpeg;base64,${buf.toString('base64')}`
    } catch { logoDataUri = '' }
  }
  return logoDataUri
}

const esc = (v: unknown): string => String(v ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;')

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
/** "1" → "01" (como el formulario); "A3" queda igual. */
const itemLabel = (n: string) => (/^\d$/.test(n) ? `0${n}` : n)
const box = (on: boolean) => `<span class="box${on ? ' on' : ''}">${on ? '✓' : ''}</span>`

type Foto = { url: string | null; created_at: string; tomada_por: string | null }
function fotosHtml(fotos: Foto[], alt: string) {
  return `<div class="fotos">${fotos.map((f, i) => `
    <figure>${f.url ? `<img src="${esc(f.url)}" alt="${esc(alt)} ${i + 1}">` : '<div class="noimg">Photo unavailable</div>'}
      <figcaption>${esc(fmtDT(f.created_at))}${f.tomada_por ? ' · ' + esc(f.tomada_por) : ''}</figcaption>
    </figure>`).join('')}</div>`
}

export async function renderReporteDespacho(id: number): Promise<string> {
  const d = await getDespacho(id, 12 * 3600)
  const cerrado = d.estado === 'cerrado'
  const items = d.items as any[]
  // Un ítem con muchos paquetes sigue en hojas siguientes (como el formulario en papel):
  // cada hoja repite el encabezado y la celda "ITEM nn". Así la numeración cuadra.
  const FILAS_POR_HOJA = 22
  const hojas: { it: any; paqs: any[]; parte: number; partes: number }[] = []
  for (const it of items) {
    const paqs = it.paquetes as any[]
    const partes = Math.max(1, Math.ceil(paqs.length / FILAS_POR_HOJA))
    for (let k = 0; k < partes; k++) hojas.push({ it, paqs: paqs.slice(k * FILAS_POR_HOJA, (k + 1) * FILAS_POR_HOJA), parte: k + 1, partes })
  }
  const totalPaginas = 1 + hojas.length
  const fechaEnvio = cerrado ? fmtFecha(d.cerrado_at) : ''
  const borrador = cerrado ? '' : '<div class="draft">DRAFT — loading in progress (not closed)</div>'

  const encabezado = `
    <div class="head">
      <div class="head-txt">
        <div class="proj-name">${esc(d.proyecto_nombre)}</div>
        <div class="sub">Packing List &amp; Shipping Manifest</div>
      </div>
      ${logo() ? `<img class="logo" src="${logo()}" alt="Central Millwork">` : '<div class="logo-txt">central millwork</div>'}
    </div>`
  const pie = (pag: number, extra = '') =>
    `<div class="foot">Central Millwork · ${esc(d.proyecto_codigo_corto)}${extra} · ${esc(d.numero)} · Page ${pag} of ${totalPaginas}</div>`

  // ── Hoja 1 ────────────────────────────────────────────────────────────────
  const extras = [
    d.destino ? `Destination: <b>${d.destino === 'cliente' ? 'Client' : 'Installers'}</b>` : '',
    d.transportista ? `Carrier: <b>${esc(d.transportista)}</b>` : '',
    d.patente ? `Truck plate: <b>${esc(d.patente)}</b>` : '',
    d.precinto ? `Seal #: <b>${esc(d.precinto)}</b>` : '',
    d.bol ? `BOL #: <b>${esc(d.bol)}</b>` : '',
  ].filter(Boolean)
  const hoja1 = `
  <section class="page">
    ${encabezado}${borrador}
    <table class="info">
      <tr>
        <td><span class="lbl">Project Reference:</span><span class="ref">${esc(d.proyecto_codigo_corto)}</span></td>
        <td rowspan="2" class="side"><span class="lbl">Shipment Date:</span><div class="val">${esc(fechaEnvio)}</div></td>
      </tr>
      <tr><td class="addr">${esc(d.direccion_entrega ?? '')}</td></tr>
      <tr>
        <td><span class="lbl">Driver:</span> <b>${esc(d.chofer ?? '')}</b> &nbsp;&nbsp; <span class="lbl">Phone #:</span> <b>${esc(d.chofer_telefono ?? '')}</b></td>
        <td class="side"><span class="lbl">Total Packages:</span> <b class="big">${d.resumen.paquetes}</b></td>
      </tr>
    </table>
    ${extras.length ? `<div class="extras">${extras.join(' &nbsp;·&nbsp; ')}</div>` : ''}

    <h3>FINAL SHIPPING CHECK</h3>
    <div class="checks">
      ${CHECKLIST.map((c) => `
        <div class="check">
          <div class="check-txt"><div class="en">${esc(c.en)}</div><div class="es">${esc(c.es)}</div></div>
          ${box(d.checklist?.[c.clave] === true)}
        </div>`).join('')}
    </div>

    <div class="summary">
      <h3>SHIPMENT SUMMARY</h3>
      <div class="line"><span class="lbl">Prepared By:</span> <b>${esc(d.preparado_por ?? '')}</b> &nbsp;&nbsp;&nbsp; <span class="lbl">Loaded By:</span> <b>${esc(d.cargado_por ?? '')}</b></div>
      <div class="line"><span class="lbl">Sender Final Verification Sign &amp; Printed Name:</span>
        <span class="firma">
          ${d.firma_envio_url ? `<img src="${esc(d.firma_envio_url)}" alt="Signature">` : ''}
          <b>${esc(d.firma_envio_nombre ?? '')}</b>${d.firmado_at ? ` <span class="small">${esc(fmtDT(d.firmado_at))}</span>` : ''}
        </span>
      </div>
      <div class="line"><span class="lbl">Recipient on Site Sign &amp; Printed Name:</span> <span class="blank"></span></div>
    </div>
    ${pie(1)}
  </section>`

  // ── Una hoja por ítem (o varias si tiene muchos paquetes) ────────────────
  const hojasItems = hojas.map(({ it, paqs, parte, partes }, k) => `
  <section class="page">
    ${encabezado}${borrador}
    <table class="info"><tr>
      <td><span class="lbl">Project:</span> <b class="big">${esc(d.proyecto_codigo_corto)}</b></td>
      <td class="side"><span class="lbl">Shipment Date:</span> <b>${esc(fechaEnvio)}</b></td>
    </tr></table>
    <table class="manifest">
      <thead><tr>
        <th class="c-item">ITEM #</th><th class="c-pkg">PACKAGE</th><th>DESCRIPTION / CONTENTS</th><th class="c-qty">QTY</th>
        <th class="c-v"><span>QC</span></th><th class="c-v"><span>PICTURE</span></th><th class="c-v"><span>LOADED</span></th><th class="c-v"><span>DELIVERED</span></th>
      </tr></thead>
      <tbody>
        ${paqs.map((p, i) => `
        <tr>
          ${i === 0 ? `<td class="c-item" rowspan="${paqs.length}"><div class="vert">ITEM ${esc(itemLabel(it.numero_item))}</div></td>` : ''}
          <td class="c-pkg">( ${p.numero} ) of ( ${p.total} )<div class="small soft">${codigoPaquete(p.id)}</div></td>
          <td>${esc(p.descripcion)}${p.notas ? `<div class="small soft">${esc(p.notas)}</div>` : ''}</td>
          <td class="c-qty">${esc(p.cantidad)}</td>
          <td class="c-v">${box(p.qc)}</td><td class="c-v">${box(p.fotos.length > 0)}</td>
          <td class="c-v">${box(p.cargado)}</td><td class="c-v">${box(!!p.entregado_at)}</td>
        </tr>`).join('') || `<tr><td class="c-item"><div class="vert">ITEM ${esc(itemLabel(it.numero_item))}</div></td><td colspan="7" class="soft">No packages</td></tr>`}
      </tbody>
    </table>
    ${partes > 1 ? `<div class="small soft" style="margin-top:6px">Item ${esc(itemLabel(it.numero_item))} · sheet ${parte} of ${partes}</div>` : ''}
    ${it.nombre_item && parte === 1 ? `<div class="small soft" style="margin-top:6px">Item ${esc(it.numero_item)}: ${esc(it.nombre_item)}</div>` : ''}
    ${pie(k + 2, ` · ITEM ${esc(itemLabel(it.numero_item))}`)}
  </section>`).join('')

  // ── Anexo de fotos ────────────────────────────────────────────────────────
  const anexoItems = items.map((it) => (it.paquetes as any[]).filter((p) => p.fotos.length).map((p) => `
      <div class="annex-block"><div class="annex-lbl">ITEM ${esc(itemLabel(it.numero_item))} · Package ${p.numero} of ${p.total} — ${esc(p.descripcion)}</div>${fotosHtml(p.fotos, p.descripcion)}</div>`).join('')).join('')
  // Datos del chofer y del envío, debajo de las fotos del camión y de la carga (pedido de Chali 2026-12-14):
  // todo lo capturado en el cierre, también los opcionales; lo vacío se muestra como "—".
  const dato = (lbl: string, v: string | null | undefined) =>
    `<tr><td class="lbl">${lbl}</td><td><b>${v ? esc(v) : '—'}</b></td></tr>`
  const datosChofer = `
    <div class="annex-block">
      <div class="annex-lbl">Driver &amp; shipment details</div>
      <table class="driver">
        ${dato('Driver', d.chofer)}
        ${dato('Phone #', d.chofer_telefono)}
        ${dato('Carrier', d.transportista)}
        ${dato('Truck plate', d.patente)}
        ${dato('Seal #', d.precinto)}
        ${dato('BOL #', d.bol)}
        ${dato('Destination', d.destino ? (d.destino === 'cliente' ? 'Client' : 'Installers') : null)}
        ${dato('Delivery address', d.direccion_entrega)}
        ${dato('Shipment date', fechaEnvio)}
        ${dato('Prepared by', d.preparado_por)}
        ${dato('Loaded by', d.cargado_por)}
        ${dato('Notes', d.notas)}
      </table>
    </div>`
  const anexo = `
  <section class="page annex">
    ${encabezado}
    <h3>PHOTO RECORD</h3>
    ${anexoItems || '<div class="soft">No package photos</div>'}
    <div class="annex-block"><div class="annex-lbl">Truck</div>${d.fotos_camion.length ? fotosHtml(d.fotos_camion, 'Truck') : '<div class="soft">No photos</div>'}</div>
    <div class="annex-block"><div class="annex-lbl">Load inside the truck</div>${d.fotos_carga.length ? fotosHtml(d.fotos_carga, 'Load') : '<div class="soft">No photos</div>'}</div>
    ${datosChofer}
    <div class="foot">Central Millwork · ${esc(d.proyecto_codigo_corto)} · ${esc(d.numero)} · Photo record · Generated ${esc(fmtDT(new Date()))}</div>
  </section>`

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(d.proyecto_codigo_corto)} · Packing List &amp; Shipping Manifest · ${esc(d.numero)}</title>
<style>
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; background: #e7e5e0; font-family: Helvetica, Arial, sans-serif; color: #111; font-size: 12px; }
.page { background: #fff; width: 100%; max-width: 8.5in; min-height: 11in; margin: 16px auto; padding: 0.55in 0.55in 0.6in; position: relative; box-shadow: 0 1px 4px rgba(0,0,0,.15); }
.head { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 18px; }
.head-txt { flex: 1; text-align: center; }
.proj-name { font-size: 17px; font-weight: 700; text-transform: uppercase; }
.sub { text-decoration: underline; margin-top: 2px; }
.logo { height: 44px; width: auto; }
.logo-txt { font-weight: 700; color: #4f5848; }
.draft { text-align: center; color: #92400E; background: #FEF3C7; border: 1px solid #F59E0B; padding: 4px; font-weight: 700; margin-bottom: 10px; font-size: 11px; }
table { border-collapse: collapse; width: 100%; }
.info td { border: 1px solid #555; padding: 7px 8px; vertical-align: top; }
.info .side { width: 30%; }
.lbl { color: #333; }
.ref { float: right; font-size: 17px; font-weight: 700; }
.addr { text-align: center; font-weight: 700; }
.val { font-weight: 700; margin-top: 6px; }
.big { font-size: 15px; }
.extras { margin-top: 6px; font-size: 11px; color: #333; }
h3 { text-align: center; font-size: 13px; margin: 18px 0 12px; }
.checks { padding-right: 30px; }
.check { display: flex; justify-content: flex-end; align-items: center; gap: 12px; margin-bottom: 11px; }
.check-txt { text-align: right; }
.en { font-weight: 700; font-size: 11.5px; }
.es { font-style: italic; color: #555; font-size: 10.5px; }
.box { display: inline-flex; width: 17px; height: 17px; border: 1.3px solid #333; align-items: center; justify-content: center; font-size: 13px; font-weight: 700; color: #065F46; flex-shrink: 0; }
.box.on { background: #ECFDF5; }
.summary { border: 1px solid #555; padding: 4px 14px 14px; margin-top: 20px; }
.summary h3 { margin: 10px 0 14px; }
.line { margin: 14px 0 0; display: flex; align-items: flex-end; gap: 8px; flex-wrap: wrap; }
.firma { display: inline-flex; align-items: flex-end; gap: 10px; border-bottom: 1px solid #333; flex: 1; min-height: 26px; padding-bottom: 2px; }
.firma img { height: 48px; width: auto; }
.blank { flex: 1; border-bottom: 1px solid #333; min-width: 200px; height: 18px; }
.small { font-size: 10px; } .soft { color: #666; }
.manifest { margin-top: 18px; }
.manifest th { background: #f0f0f0; border: 1px solid #555; font-size: 10px; padding: 8px 4px; }
.manifest td { border: 1px solid #555; padding: 5px 6px; height: 24px; }
.c-item { width: 50px; text-align: center; vertical-align: middle !important; }
.vert { writing-mode: vertical-rl; transform: rotate(180deg); font-size: 22px; font-weight: 900; letter-spacing: 2px; margin: 0 auto; white-space: nowrap; }
.c-pkg { width: 92px; text-align: center; white-space: nowrap; }
.c-qty { width: 40px; text-align: center; }
.c-v { width: 28px; text-align: center; }
th.c-v span { writing-mode: vertical-rl; transform: rotate(180deg); display: inline-block; }
.foot { position: absolute; right: 0.55in; bottom: 0.3in; font-size: 9px; color: #666; }
.annex-block { margin-bottom: 14px; break-inside: avoid; }
.annex-lbl { font-weight: 700; margin-bottom: 6px; font-size: 11px; }
.fotos { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
figure { margin: 0; border: 1px solid #ccc; break-inside: avoid; }
figure img { width: 100%; height: 120px; object-fit: cover; display: block; }
figcaption { font-size: 8.5px; color: #555; padding: 2px 4px; }
.driver td { border: 1px solid #999; padding: 5px 8px; font-size: 11px; vertical-align: top; }
.driver td.lbl { width: 30%; background: #f5f5f5; }
.noimg { height: 120px; display: flex; align-items: center; justify-content: center; color: #777; }
@media (max-width: 700px) {
  .page { padding: 18px 12px 40px; min-height: 0; margin: 0 0 10px; } .checks { padding-right: 0; } .fotos { grid-template-columns: repeat(2, 1fr); }
  .page { padding: 14px 8px 36px; } .logo { height: 28px; } .proj-name { font-size: 14px; }
  .c-item { width: 24px; } .vert { font-size: 12px; letter-spacing: 1px; } .c-pkg { width: auto; white-space: normal; font-size: 9.5px; }
  .c-qty { width: 26px; } .c-v { width: 20px; } .manifest th { font-size: 8.5px; padding: 6px 2px; }
  .manifest td { padding: 4px 2px; font-size: 11px; } .box { width: 14px; height: 14px; font-size: 10px; }
  .ref { float: none; display: block; }
}
@media print {
  /* Márgenes reales en @page: AirPrint (iPad/Mac) suma los suyos y una hoja de 11in exactas se pasaba a una página en blanco. */
  @page { size: letter; margin: 0.45in 0.5in; }
  body { background: #fff; }
  .page { margin: 0; padding: 0 0 0.35in; box-shadow: none; max-width: none; width: auto; min-height: 0; page-break-after: always; break-after: page; }
  .foot { right: 0; bottom: 0; }
  .page:last-child { page-break-after: auto; break-after: auto; }
  /* WebKit corta mal las grillas entre páginas: en papel, fotos como bloques en línea */
  .fotos { display: block; font-size: 0; }
  .fotos figure { display: inline-block; width: calc(25% - 6px); margin: 0 6px 6px 0; vertical-align: top; font-size: 9px; }
  .annex .foot { position: static; text-align: right; margin-top: 10px; }
}
</style></head><body>
${hoja1}
${hojasItems}
${anexo}
</body></html>`
}
