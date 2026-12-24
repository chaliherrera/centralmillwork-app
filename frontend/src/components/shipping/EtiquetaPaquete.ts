// Etiqueta de un paquete del despacho (Chali 2026-12-21): 4" × 6", texto + QR, para la
// impresora de etiquetas por AirPrint (Rollo Wireless) desde el iPad del kiosko.
//
// Por qué así: una página web no puede mandar a imprimir sola (Apple siempre muestra el
// menú de impresión), así que se usa window.print() del navegador. Para que imprima SOLO
// las etiquetas, se agrega un bloque al <body> que en pantalla no se ve y, al imprimir, es
// lo único visible (el resto de la app se oculta con @media print). No pide nada al
// servidor antes de imprimir: todo sale del despacho ya cargado → window.print() se llama
// dentro del mismo toque, que es lo que Safari exige.
//
//   · Código fijo del paquete (P-000123): sale del id, nunca cambia.
//   · QR: abre la ficha del paquete en la web (/p/P-000123, pide login).
//   · Huella: lo que dice la etiqueta. Si cambia después de imprimir → "desactualizada".
//
// Es un módulo sin React a propósito: lo puede usar cualquier pantalla (kiosko, web,
// obra) con solo armar un DatosEtiqueta.

import QRCode from 'qrcode'
import { pdfEtiquetas } from './etiquetaPdf'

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

const ID = 'cm-etiqueta-print'
const TZ = 'America/Chicago'

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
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

/** QR como SVG (sincrónico, para poder imprimir dentro del mismo toque). */
function qrSvg(texto: string): string {
  const { modules } = QRCode.create(texto, { errorCorrectionLevel: 'M' })
  const n = modules.size
  const q = 2 // margen (quiet zone) en módulos
  let d = ''
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (modules.get(y, x)) d += `M${x + q} ${y + q}h1v1h-1z`
  const t = n + q * 2
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${t} ${t}" shape-rendering="crispEdges"><rect width="${t}" height="${t}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`
}

/** El ÍTEM es lo que más se tiene que ver de la etiqueta (Chali 2026-12-24). */
const N_PT = 92
const NOMBRE_MAX_PT = 40
const LARGO_MAX_PT = 72
/** El contenido nunca más grande que el nombre del ítem. */
const CONTENIDO_MAX_PT = 30

const CSS = `
#${ID} { display: none; }
@media print {
  @page { size: 4in 6in; margin: 0; }
  html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
  body > *:not(#${ID}) { display: none !important; }
  #${ID} { display: block !important; }
  #${ID} .et { break-after: page; page-break-after: always; }
  #${ID} .et:last-child { break-after: auto; page-break-after: auto; }
}
#${ID} .et { box-sizing: border-box; width: 4in; height: 6in; padding: 0.125in; overflow: hidden;
  font-family: -apple-system, 'Helvetica Neue', Arial, sans-serif; color: #000; display: flex; flex-direction: column; }
#${ID} .top { display: flex; justify-content: space-between; align-items: baseline; font-size: 9pt; font-weight: 700;
  letter-spacing: .06em; border-bottom: 2px solid #000; padding-bottom: 3pt; }
#${ID} .k { font-size: 7.5pt; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
#${ID} .proy { margin-top: 4pt; }
#${ID} .cod { font-size: 21pt; font-weight: 800; line-height: 1; }
#${ID} .nom { font-size: 10pt; font-weight: 600; margin-top: 1pt; line-height: 1.15; }
#${ID} .cli { font-size: 8.5pt; margin-top: 0; }
#${ID} .dir { font-size: 9pt; margin-top: 3pt; line-height: 1.2; }
#${ID} .item { margin-top: 5pt; border-top: 3px solid #000; padding-top: 6pt; display: flex; align-items: stretch; gap: 10pt; }
#${ID} .item .nbox { flex: none; display: flex; flex-direction: column; align-items: stretch; }
#${ID} .item .lbl { display: block; white-space: nowrap; font-weight: 800; line-height: 1; letter-spacing: 0; }
#${ID} .item .lbl span { display: inline-block; }
#${ID} .item .n { font-size: ${N_PT}pt; font-weight: 800; line-height: .86; white-space: nowrap; text-align: center; }
#${ID} .item .nn { flex: 1; min-width: 0; font-weight: 700; line-height: 1.1; overflow: hidden; display: flex; align-items: center; overflow-wrap: normal; word-break: normal; hyphens: none; }
/* Ítem largo ("REC-101-A"): número a todo el ancho y el nombre abajo. */
#${ID} .item.largo { flex-direction: column; gap: 3pt; }
#${ID} .item.largo .n { text-align: left; }
#${ID} .item.largo .nn { flex: none; }
#${ID} .paq { margin-top: 4pt; border: 3px solid #000; border-radius: 6pt; text-align: center; padding: 2pt 0 3pt; }
#${ID} .paq .v { font-size: 30pt; font-weight: 800; line-height: 1; }
#${ID} .cont { margin-top: 5pt; flex: 1; min-height: 0; display: flex; flex-direction: column; }
#${ID} .cont .t { flex: 1; min-height: 0; overflow: hidden; font-weight: 700; line-height: 1.1; margin-top: 2pt; overflow-wrap: normal; word-break: normal; hyphens: none; }
#${ID} .pie { display: flex; align-items: stretch; border-top: 2px solid #000; padding-top: 4pt; gap: 8pt; height: 1.1in; box-sizing: content-box; }
#${ID} .pie .dat { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: space-between; font-weight: 800; }
#${ID} .pie .dat > div { white-space: nowrap; line-height: 1; overflow: hidden; }
#${ID} .pie .pc { font-family: ui-monospace, Menlo, monospace; height: 40%; }
#${ID} .pie .q, #${ID} .pie .f { height: 26%; }
#${ID} .qr { flex: none; width: 1.1in; height: 1.1in; }
#${ID} .qr svg { width: 1.1in; height: 1.1in; display: block; }
`

function html(e: DatosEtiqueta): string {
  const fecha = e.fecha ?? new Date().toLocaleDateString('en-US', { timeZone: TZ, month: '2-digit', day: '2-digit', year: 'numeric' })
  return `
<div class="et">
  <div class="top"><span>CENTRAL MILLWORK</span><span>${esc(e.numeroEnvio)}</span></div>
  <div class="proy">
    <div class="k">Project</div>
    <div class="cod">${esc(e.proyectoCodigo)}</div>
    <div class="nom">${esc(e.proyectoNombre)}</div>
    ${e.cliente ? `<div class="cli">${esc(e.cliente)}</div>` : ''}
    ${e.direccion ? `<div class="dir"><span class="k">Ship to </span>${esc(e.direccion)}</div>` : ''}
  </div>
  <div class="item">
    <div class="nbox"><div class="lbl"><span>ITEM</span></div><div class="n">${esc(itemLabel(e.numeroItem))}</div></div>
    ${e.nombreItem ? `<div class="nn"><span>${esc(e.nombreItem)}</span></div>` : ''}
  </div>
  <div class="paq"><div class="k">Package</div><div class="v">${e.paquete} OF ${e.totalPaquetes}</div></div>
  <div class="cont"><div class="k">Contents</div><div class="t">${esc(e.descripcion)}</div></div>
  <div class="pie">
    <div class="dat">
      <div class="pc"><span>${codigoPaquete(e.paqueteId)}</span></div>
      <div class="q"><span>QTY: ${e.cantidad}</span></div>
      <div class="f"><span>${esc(fecha)}</span></div>
    </div>
    <div class="qr">${qrSvg(urlFicha(e.paqueteId))}</div>
  </div>
</div>`
}

// ─── Ajuste del texto al espacio (Chali 2026-12-21) ─────────────────────────
// Para que en las fotos del camión se lea todo: cada dato crece hasta llenar su
// recuadro. Se mide con el navegador antes de imprimir (el bloque se muestra fuera
// de pantalla un instante).

/** Mayor tamaño (pt) con el que `el` entra en su caja sin desbordar. */
function ajustar(el: HTMLElement, min: number, max: number) {
  let lo = min, hi = max
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2
    el.style.fontSize = `${mid}pt`
    if (el.scrollWidth <= el.clientWidth + 0.5 && el.scrollHeight <= el.clientHeight + 0.5) lo = mid
    else hi = mid
  }
  el.style.fontSize = `${lo}pt`
}

/** Texto de una línea que llena el ancho de su caja (y no pasa su alto). */
function llenarLinea(caja: HTMLElement, max: number) {
  const span = caja.firstElementChild as HTMLElement | null
  if (!span) return
  caja.style.fontSize = '20pt'
  const w = span.getBoundingClientRect().width
  if (!w) return
  const porAncho = 20 * caja.clientWidth / w
  const porAlto = caja.clientHeight ? caja.clientHeight / 1.0 * 0.75 : max // px → pt aprox (1px = .75pt)
  caja.style.fontSize = `${Math.min(porAncho, porAlto, max)}pt`
}

function ajustarEtiqueta(et: HTMLElement) {
  // "ITEM" exactamente del ancho del número (misma proporción, también con 1 dígito).
  const nbox = et.querySelector<HTMLElement>('.nbox')
  const lbl = et.querySelector<HTMLElement>('.lbl')
  const span = lbl?.firstElementChild as HTMLElement | null
  const n = et.querySelector<HTMLElement>('.item .n')
  if (nbox && lbl && span && n) {
    lbl.style.fontSize = '1pt'                      // que no ensanche la caja al medir
    // Números largos o con letras ("REC-101-A"): si al lado no queda lugar para el
    // nombre, el número va a todo el ancho y el nombre pasa abajo.
    const item = et.querySelector<HTMLElement>('.item')!
    const anchoN = nbox.getBoundingClientRect().width
    if (anchoN > item.clientWidth * 0.6) {
      item.classList.add('largo')
      nbox.style.alignSelf = 'flex-start'
      if (anchoN > item.clientWidth) n.style.fontSize = `${Math.min(LARGO_MAX_PT, N_PT * 0.99 * item.clientWidth / anchoN)}pt`
    }
    const ancho = nbox.getBoundingClientRect().width // = ancho del número
    lbl.style.fontSize = '20pt'
    const w = span.getBoundingClientRect().width
    // ITEM = ancho exacto del número (tope 34 pt para números muy anchos).
    if (w) lbl.style.fontSize = `${Math.min(20 * ancho / w, 34)}pt`
  }
  // Nombre del ítem: todo el espacio a la derecha del número.
  // El alto queda FIJO al del recuadro del número: si no, la caja crece con el texto,
  // "siempre entra" y el nombre se agranda hasta empujar el QR fuera de la etiqueta
  // (pasó en el iPad con "Reception desk", partido en "Recept / ion / desk").
  // Las palabras no se parten: si una no entra a lo ancho, se achica la letra.
  const nn = et.querySelector<HTMLElement>('.nn')
  if (nn) {
    const largo = !!nn.closest('.largo')
    const alto = largo ? 32 * 96 / 72 : nbox ? nbox.getBoundingClientRect().height : 0
    if (alto) { nn.style.height = `${alto}px`; nn.style.maxHeight = `${alto}px` }
    ajustar(nn, 8, NOMBRE_MAX_PT)
  }
  // Contenido: la mayor parte del espacio debajo de PACKAGE.
  const t = et.querySelector<HTMLElement>('.cont .t')
  if (t) ajustar(t, 8, CONTENIDO_MAX_PT)
  // Código, cantidad y fecha: el espacio a la izquierda del QR.
  et.querySelectorAll<HTMLElement>('.pie .dat > div').forEach((c) => llenarLinea(c, 72))
  // Red de seguridad: si algo igual se pasa del alto de la etiqueta, achicar nombre
  // y contenido hasta que el pie (código + QR) quede entero adentro.
  for (let i = 0; i < 20 && et.scrollHeight > et.clientHeight + 0.5; i++) {
    for (const el of [nn, t]) if (el) el.style.fontSize = `${Math.max(6, parseFloat(el.style.fontSize || '12') * 0.9)}pt`
  }
  // Una palabra que ni al mínimo entra a lo ancho: recién ahí se permite partirla.
  for (const el of [nn, t]) if (el && el.scrollWidth > el.clientWidth + 0.5) el.style.overflowWrap = 'anywhere'
}

/** Pantalla de la ventana de impresión: lo que se ve al cerrar el menú del iPad. */
const CSS_VENTANA = `
.volver { font-family: -apple-system, 'Helvetica Neue', Arial, sans-serif; min-height: 100vh; box-sizing: border-box;
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 20px; padding: 24px; text-align: center; }
.volver h1 { font-size: 26px; font-weight: 700; margin: 0; }
.volver button { font: 600 19px -apple-system, 'Helvetica Neue', Arial, sans-serif; width: 100%; max-width: 360px;
  padding: 18px; border: 0; border-radius: 14px; background: #fff; color: #1d1d1f; }
.volver button.si { background: #0a6cdf; color: #fff; }
@media screen { body { margin: 0; background: #f2f2f7; color: #1d1d1f; } }
`

/**
 * Prepara una o varias etiquetas (una por hoja) y abre el menú de impresión del iPad.
 * Llamar DENTRO del toque. `alImprimir` recibe la huella de cada una para registrarla.
 *
 * Se imprime desde una ventana nueva CADA vez: Safari deja imprimir una sola vez por
 * pestaña y después bloquea (probado 2026-12-22, iOS 27).
 *
 * La ventana muestra las etiquetas en un PDF 4×6 (ver etiquetaPdf.ts): así salen a hoja
 * completa. Al cerrar el menú de impresión, tocar la etiqueta cierra la ventana y vuelve al
 * despacho. Si el PDF no se puede armar, se imprime la página como antes (con los
 * márgenes del iPad). El iPad no avisa si se imprimió o se canceló.
 */
export function imprimirEtiquetas(
  lista: DatosEtiqueta[],
  alImprimir?: (registro: { paquete_id: number; datos: HuellaEtiqueta }[]) => void,
): void {
  document.getElementById(ID)?.remove()
  if (!document.getElementById(`${ID}-css`)) {
    const st = document.createElement('style')
    st.id = `${ID}-css`
    st.textContent = CSS
    document.head.appendChild(st)
  }
  const div = document.createElement('div')
  div.id = ID
  div.innerHTML = lista.map(html).join('')
  document.body.appendChild(div)
  // Medir y ajustar con el bloque visible fuera de pantalla; después vuelve a la regla de impresión.
  div.style.cssText = 'display:block;position:fixed;left:-10000px;top:0;'
  div.querySelectorAll<HTMLElement>('.et').forEach(ajustarEtiqueta)
  div.style.cssText = ''
  const registro = lista.map((e) => ({ paquete_id: e.paqueteId, datos: huella(e) }))

  const w = window.open('', '_blank')
  if (!w) {
    // El navegador no dejó abrir la ventana: se imprime desde esta misma página.
    const limpiar = () => { div.remove(); window.removeEventListener('afterprint', limpiar) }
    window.addEventListener('afterprint', limpiar)
    window.print()
    alImprimir?.(registro)
    return
  }
  div.remove()
  w.document.open()
  w.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Etiqueta</title>
<style>${CSS_VENTANA}</style></head><body><div class="volver"><h1>Preparando ${lista.length > 1 ? 'etiquetas' : 'etiqueta'}…</h1></div></body></html>`)
  w.document.close()

  void (async () => {
    try {
      const pdf = await pdfEtiquetas([...div.querySelectorAll<HTMLElement>('.et')], ID, CSS, `${window.location.origin}/cerrar-etiqueta.html`)
      if (w.closed) return
      const url = URL.createObjectURL(pdf)
      w.location.replace(url)
      await pdfListo(w)
      if (!w.closed) w.print()
      alCerrar(w, () => { URL.revokeObjectURL(url); alImprimir?.(registro) })
    } catch (err) {
      console.error('Etiqueta a hoja completa: se imprime como página', err)
      if (!w.closed) imprimirComoPagina(w, div, lista.length > 1, () => alImprimir?.(registro))
    }
  })()
}

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Espera a que la ventana muestre el PDF (Safari no avisa: se mira cada 100 ms, tope 8 s). */
async function pdfListo(w: Window) {
  for (let i = 0; i < 80 && !w.closed; i++) {
    await espera(100)
    try {
      if (w.location.href.startsWith('blob:') && w.document.readyState === 'complete') break
    } catch { break } // el visor del navegador no deja mirar: ya cargó
  }
  await espera(700) // que el visor termine de dibujar
}

/** Avisa una sola vez cuando se cierra la ventana (tocando la etiqueta o con la X). */
function alCerrar(w: Window, fn: () => void) {
  const t = setInterval(() => { if (w.closed) { clearInterval(t); fn() } }, 300)
}

/** Respaldo: la etiqueta como página web (el iPad le agrega sus márgenes). */
function imprimirComoPagina(w: Window, div: HTMLElement, varias: boolean, impresa: () => void) {
  w.document.open()
  // onclick="window.close()" va escrito en la ventana: cierra aunque el kiosko se haya recargado.
  w.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Etiqueta</title>
<style>${CSS}${CSS_VENTANA}</style></head><body>${div.outerHTML}
<div class="volver"><h1>${varias ? 'Etiquetas enviadas' : 'Etiqueta enviada'}</h1>
<button type="button" class="si" onclick="window.close()">Volver al despacho</button></div></body></html>`)
  w.document.close()
  w.focus()
  w.print()
  alCerrar(w, impresa)
}

/** Una sola etiqueta. */
export const imprimirEtiqueta = (e: DatosEtiqueta) => imprimirEtiquetas([e])
