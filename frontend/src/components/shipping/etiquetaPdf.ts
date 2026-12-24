// Etiquetas a hoja completa (Chali 2026-12-24): Safari del iPad agrega ~1/2" de margen por
// lado a cualquier página web e ignora @page. A un PDF no le agrega nada. Por eso cada
// etiqueta YA DIBUJADA (mismas letras, mismo diseño) se pasa a imagen y va en un PDF de
// 4" × 6". No se vuelve a escribir el texto con las fuentes del PDF.

const ANCHO_PT = 288 // 4"
const ALTO_PT = 432  // 6"
const PX_W = 1624    // 406 dpi = el doble de la Rollo (203 dpi)
const PX_H = 2436

/** Dibuja una etiqueta (nodo .et ya ajustado) y devuelve el JPEG como texto binario. */
async function aJpeg(et: HTMLElement, idBloque: string, css: string, canvas: HTMLCanvasElement): Promise<string> {
  const estilo = `${css}\n#${idBloque} { display: block !important; }`.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${PX_W}" height="${PX_H}" viewBox="0 0 384 576"><foreignObject width="384" height="576"><div xmlns="http://www.w3.org/1999/xhtml"><style>${estilo}</style><div id="${idBloque}">${new XMLSerializer().serializeToString(et)}</div></div></foreignObject></svg>`
  const img = new Image()
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  await img.decode()
  const c = canvas.getContext('2d')
  if (!c) throw new Error('sin canvas')
  c.fillStyle = '#fff'
  c.fillRect(0, 0, PX_W, PX_H)
  c.drawImage(img, 0, 0, PX_W, PX_H)
  // Si salió toda blanca (el navegador no pudo dibujarla), mejor avisar que imprimir en blanco.
  const franja = c.getImageData(0, 0, PX_W, 200).data
  let negro = false
  for (let i = 0; i < franja.length && !negro; i += 4) negro = franja[i] < 100
  if (!negro) throw new Error('etiqueta en blanco')
  return atob(canvas.toDataURL('image/jpeg', 0.95).split(',')[1])
}

/** PDF con una etiqueta por hoja. Tocar la etiqueta en pantalla abre `urlVolver` (no se imprime). */
export async function pdfEtiquetas(ets: HTMLElement[], idBloque: string, css: string, urlVolver: string): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = PX_W
  canvas.height = PX_H
  const dibujo = `q ${ANCHO_PT} 0 0 ${ALTO_PT} 0 0 cm /I Do Q`
  const uri = urlVolver.replace(/[\\()]/g, (c) => `\\${c}`)
  // Objetos: 1 catálogo · 2 páginas · 3 dibujo · 4 enlace · después página + imagen por etiqueta.
  const objetos = [
    '<</Type/Catalog/Pages 2 0 R>>',
    `<</Type/Pages/Kids[${ets.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}]/Count ${ets.length}>>`,
    `<</Length ${dibujo.length}>>stream\n${dibujo}\nendstream`,
    `<</Type/Annot/Subtype/Link/F 0/Border[0 0 0]/Rect[0 0 ${ANCHO_PT} ${ALTO_PT}]/A<</S/URI/URI(${uri})>>>>`,
  ]
  for (const [i, et] of ets.entries()) {
    const jpg = await aJpeg(et, idBloque, css, canvas)
    objetos.push(
      `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${ANCHO_PT} ${ALTO_PT}]/Contents 3 0 R/Annots[4 0 R]/Resources<</XObject<</I ${6 + i * 2} 0 R>>>>>>`,
      `<</Type/XObject/Subtype/Image/Width ${PX_W}/Height ${PX_H}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpg.length}>>stream\n${jpg}\nendstream`,
    )
  }
  const partes = ['%PDF-1.4\n']
  const desde: number[] = []
  let largo = partes[0].length
  objetos.forEach((o, i) => {
    desde.push(largo)
    const t = `${i + 1} 0 obj\n${o}\nendobj\n`
    partes.push(t)
    largo += t.length
  })
  const n = objetos.length + 1
  partes.push(`xref\n0 ${n}\n0000000000 65535 f \n${desde.map((d) => `${String(d).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size ${n}/Root 1 0 R>>\nstartxref\n${largo}\n%%EOF`)
  const bytes = partes.map((p) => {
    const b = new Uint8Array(p.length)
    for (let i = 0; i < p.length; i++) b[i] = p.charCodeAt(i)
    return b
  })
  return new Blob(bytes, { type: 'application/pdf' })
}
