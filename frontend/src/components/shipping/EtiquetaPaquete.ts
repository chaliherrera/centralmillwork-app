// Etiqueta de un paquete del despacho (Chali 2026-12-21): 4" × 6", solo texto, para la
// impresora de etiquetas por AirPrint (Rollo Wireless) desde el iPad del kiosko.
//
// Por qué así: una página web no puede mandar a imprimir sola (Apple siempre muestra el
// menú de impresión), así que se usa window.print() del navegador. Para que imprima SOLO
// la etiqueta, se agrega un bloque al <body> que en pantalla no se ve y, al imprimir, es
// lo único visible (el resto de la app se oculta con @media print). No pide nada al
// servidor: todo sale del despacho ya cargado → window.print() se llama dentro del mismo
// toque, que es lo que Safari exige.
//
// Es un módulo sin React a propósito: lo puede usar cualquier pantalla (kiosko, web,
// obra) con solo armar un DatosEtiqueta.

export interface DatosEtiqueta {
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

const ID = 'cm-etiqueta-print'
const TZ = 'America/Chicago'

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
const itemLabel = (n: string) => (/^\d$/.test(n) ? `0${n}` : n)

/** Arma los datos de la etiqueta a partir de un despacho, un ítem y un paquete. */
export function datosEtiqueta(
  d: { proyecto_codigo_corto: string; proyecto_nombre: string; cliente?: string | null; numero: string; direccion_entrega?: string | null },
  item: { numero_item: string; nombre_item?: string | null },
  p: { numero: number; total: number; descripcion: string; cantidad: number },
): DatosEtiqueta {
  return {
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

const CSS = `
#${ID} { display: none; }
@media print {
  @page { size: 4in 6in; margin: 0; }
  html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
  body > *:not(#${ID}) { display: none !important; }
  #${ID} { display: block !important; }
}
#${ID} .et { box-sizing: border-box; width: 4in; height: 6in; padding: 0.16in 0.18in; overflow: hidden;
  font-family: -apple-system, 'Helvetica Neue', Arial, sans-serif; color: #000; display: flex; flex-direction: column; }
#${ID} .top { display: flex; justify-content: space-between; align-items: baseline; font-size: 9pt; font-weight: 700;
  letter-spacing: .06em; border-bottom: 2px solid #000; padding-bottom: 3pt; }
#${ID} .k { font-size: 7.5pt; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
#${ID} .proy { margin-top: 6pt; }
#${ID} .cod { font-size: 30pt; font-weight: 800; line-height: 1; }
#${ID} .nom { font-size: 11pt; font-weight: 600; margin-top: 2pt; line-height: 1.15; }
#${ID} .cli { font-size: 9pt; margin-top: 1pt; }
#${ID} .dir { font-size: 9pt; margin-top: 5pt; line-height: 1.2; }
#${ID} .item { margin-top: 8pt; border-top: 3px solid #000; padding-top: 5pt; display: flex; align-items: baseline; gap: 8pt; }
#${ID} .item .n { font-size: 46pt; font-weight: 800; line-height: .95; }
#${ID} .item .nn { font-size: 11pt; font-weight: 600; line-height: 1.15; }
#${ID} .paq { margin-top: 6pt; border: 3px solid #000; border-radius: 6pt; text-align: center; padding: 4pt 0 6pt; }
#${ID} .paq .v { font-size: 40pt; font-weight: 800; line-height: 1; }
#${ID} .cont { margin-top: 7pt; flex: 1; min-height: 0; overflow: hidden; }
#${ID} .cont .t { font-size: 13pt; font-weight: 600; line-height: 1.2; margin-top: 2pt; }
#${ID} .pie { display: flex; justify-content: space-between; align-items: baseline; border-top: 2px solid #000; padding-top: 3pt; font-size: 10pt; font-weight: 700; }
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
    <div><div class="k">Item</div><div class="n">${esc(itemLabel(e.numeroItem))}</div></div>
    ${e.nombreItem ? `<div class="nn">${esc(e.nombreItem)}</div>` : ''}
  </div>
  <div class="paq"><div class="k">Package</div><div class="v">${e.paquete} OF ${e.totalPaquetes}</div></div>
  <div class="cont"><div class="k">Contents</div><div class="t">${esc(e.descripcion)}</div></div>
  <div class="pie"><span>QTY: ${e.cantidad}</span><span>${esc(fecha)}</span></div>
</div>`
}

/** Prepara la etiqueta y abre el menú de impresión del iPad. Llamar DENTRO del toque. */
export function imprimirEtiqueta(e: DatosEtiqueta) {
  document.getElementById(ID)?.remove()
  if (!document.getElementById(`${ID}-css`)) {
    const st = document.createElement('style')
    st.id = `${ID}-css`
    st.textContent = CSS
    document.head.appendChild(st)
  }
  const div = document.createElement('div')
  div.id = ID
  div.innerHTML = html(e)
  document.body.appendChild(div)
  const limpiar = () => { div.remove(); window.removeEventListener('afterprint', limpiar) }
  window.addEventListener('afterprint', limpiar)
  window.print()
}
