// ─────────────────────────────────────────────────────────────────────────────
// Documento del despacho — "Shipping Report / Packing List" (HTML imprimible)
// ─────────────────────────────────────────────────────────────────────────────
// Se genera SIEMPRE desde los datos guardados: como el despacho cerrado es
// inmutable, el documento es el mismo cada vez que se abre. Se imprime o se guarda
// como PDF desde el navegador (Carta, con fotos). Va en inglés porque lo puede
// recibir el cliente o los instaladores (mismo criterio que el portal).
// Las fotos se embeben con URLs firmadas que duran 12 h (alcanza para imprimir).
// ─────────────────────────────────────────────────────────────────────────────

import { getDespacho, TZ_TALLER } from './despachos'

const esc = (v: unknown): string => String(v ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;')

const fmtDT = (s: string | Date | null | undefined) => {
  if (!s) return '—'
  const d = new Date(s)
  return isNaN(d.getTime()) ? String(s) : d.toLocaleString('en-US', {
    month: 'short', day: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
    timeZone: TZ_TALLER,
  })
}

const DESTINO_EN: Record<string, string> = { cliente: 'Client', instaladores: 'Installers' }

type Foto = { url: string | null; created_at: string; tomada_por: string | null }

function fotosHtml(fotos: Foto[], alt: string) {
  if (fotos.length === 0) return '<div class="empty">No photos</div>'
  return `<div class="fotos">${fotos.map((f, i) => `
    <figure>${f.url ? `<img src="${esc(f.url)}" alt="${esc(alt)} ${i + 1}">` : '<div class="noimg">Photo unavailable</div>'}
      <figcaption>${esc(fmtDT(f.created_at))}${f.tomada_por ? ' · ' + esc(f.tomada_por) : ''}</figcaption>
    </figure>`).join('')}</div>`
}

export async function renderReporteDespacho(id: number): Promise<string> {
  const d = await getDespacho(id, 12 * 3600)
  const cerrado = d.estado === 'cerrado'

  const filas = (d.items as any[]).map((it) => `
    <section class="item">
      <h2>Item ${esc(it.numero_item)}${it.nombre_item ? ` · <span class="soft">${esc(it.nombre_item)}</span>` : ''}
        <span class="badge ${it.completo ? 'ok' : 'warn'}">${it.completo ? 'Checked' : 'In progress'}</span></h2>
      <table>
        <thead><tr><th style="width:34px">#</th><th>Furniture / Unit</th><th>Part</th><th style="width:60px">Qty</th><th style="width:70px">Photos</th></tr></thead>
        <tbody>${(it.piezas as any[]).map((p, i) => `
          <tr><td>${i + 1}</td><td>${esc(p.mueble)}</td><td>${esc(p.pieza)}${p.notas ? `<div class="soft small">${esc(p.notas)}</div>` : ''}</td>
            <td class="num">${esc(p.cantidad)}</td><td class="num">${p.fotos.length}</td></tr>`).join('')
            || '<tr><td colspan="5" class="empty">No parts</td></tr>'}
        </tbody>
      </table>
      ${(it.piezas as any[]).filter((p) => p.fotos.length).map((p, i) => `
        <div class="pieza-fotos"><div class="lbl">${i + 1}. ${esc(p.mueble)} — ${esc(p.pieza)}</div>${fotosHtml(p.fotos, p.pieza)}</div>`).join('')}
    </section>`).join('')

  const dato = (k: string, v: unknown) => `<div class="kv"><div class="k">${k}</div><div class="v">${v ? esc(v) : '—'}</div></div>`

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(d.numero)} · Shipping Report · Central Millwork</title>
<style>
:root { --cream:#faf7f0; --cream-2:#f0ebe0; --forest:#2c3126; --forest-2:#4A5240; --gold:#9B7200; --text:#1f1b14; --soft:#6b6356; --border:#dcd4c0; }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: var(--cream); color: var(--text); margin: 0 auto; padding: 24px; max-width: 1000px; line-height: 1.45; }
header { border-bottom: 3px solid var(--gold); padding-bottom: 16px; margin-bottom: 20px; display: flex; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
h1 { margin: 0; color: var(--forest); font-size: 26px; letter-spacing: -0.3px; }
.num-doc { font-family: 'SF Mono', Menlo, monospace; color: var(--gold); font-weight: 700; font-size: 18px; }
.soft { color: var(--soft); font-weight: 400; } .small { font-size: 11px; }
.estado { align-self: flex-start; padding: 6px 14px; border-radius: 20px; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .5px; }
.estado.cerrado { background: #D1FAE5; color: #065F46; } .estado.abierto { background: #FEF3C7; color: #92400E; }
section { background: #fff; border: 1px solid var(--border); border-radius: 10px; padding: 16px 20px; margin-bottom: 16px; }
h2 { margin: 0 0 12px; color: var(--forest); font-size: 16px; border-left: 4px solid var(--gold); padding-left: 10px; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px 20px; }
.kv .k { font-size: 10px; text-transform: uppercase; letter-spacing: .8px; color: var(--soft); font-weight: 600; }
.kv .v { font-size: 14px; font-weight: 600; }
.kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-top: 14px; }
.kpi { background: var(--cream-2); border: 1px solid var(--border); border-radius: 8px; padding: 8px 12px; }
.kpi b { display: block; font-size: 22px; color: var(--forest); font-variant-numeric: tabular-nums; }
.kpi span { font-size: 10px; text-transform: uppercase; letter-spacing: .8px; color: var(--soft); font-weight: 600; }
table { width: 100%; border-collapse: collapse; font-size: 13px; }
th { background: var(--forest-2); color: #fff; text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: .5px; padding: 6px 8px; }
td { padding: 6px 8px; border-bottom: 1px solid var(--cream-2); vertical-align: top; }
td.num { text-align: center; font-variant-numeric: tabular-nums; }
.badge { font-size: 10px; font-weight: 700; padding: 2px 8px; border-radius: 10px; text-transform: uppercase; letter-spacing: .5px; }
.badge.ok { background: #D1FAE5; color: #065F46; } .badge.warn { background: #FEF3C7; color: #92400E; }
.pieza-fotos { margin-top: 12px; } .lbl { font-size: 12px; font-weight: 600; color: var(--forest-2); margin-bottom: 6px; }
.fotos { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 8px; }
figure { margin: 0; border: 1px solid var(--border); border-radius: 8px; overflow: hidden; background: var(--cream-2); break-inside: avoid; }
figure img { width: 100%; height: 170px; object-fit: cover; display: block; }
figcaption { font-size: 10px; color: var(--soft); padding: 4px 8px; background: #fff; border-top: 1px solid var(--border); }
.noimg { height: 170px; display: flex; align-items: center; justify-content: center; color: var(--soft); font-size: 12px; }
.empty { text-align: center; color: var(--soft); font-style: italic; padding: 10px; font-size: 12px; }
.firma { display: grid; grid-template-columns: 1fr 1fr; gap: 40px; margin-top: 30px; }
.firma div { border-top: 1px solid var(--text); padding-top: 6px; font-size: 11px; color: var(--soft); }
footer { text-align: center; color: var(--soft); font-size: 10px; margin-top: 24px; padding-top: 10px; border-top: 1px solid var(--border); }
@media print {
  @page { size: letter; margin: 12mm; }
  body { background: #fff; padding: 0; max-width: none; }
  section { break-inside: auto; } h2, tr, .pieza-fotos .lbl { break-after: avoid; }
  figure img { height: 130px; }
  /* WebKit corta mal las grillas entre páginas: en papel, fotos como bloques en línea */
  .fotos { display: block; font-size: 0; }
  .fotos figure { display: inline-block; width: calc(25% - 6px); margin: 0 6px 6px 0; vertical-align: top; font-size: 10px; }
}
</style></head><body>
<header>
  <div>
    <div class="soft small" style="text-transform:uppercase;letter-spacing:1px;font-weight:600">Central Millwork · Shipping Report / Packing List</div>
    <h1>${esc(d.proyecto_codigo_corto)} · ${esc(d.proyecto_nombre)}</h1>
    <div class="num-doc">${esc(d.numero)}</div>
  </div>
  <span class="estado ${cerrado ? 'cerrado' : 'abierto'}">${cerrado ? 'Closed · Shipped' : 'Draft · Loading in progress'}</span>
</header>

<section>
  <h2>Shipment</h2>
  <div class="grid">
    ${dato('Project', d.proyecto_codigo)}
    ${dato('Client', d.cliente)}
    ${dato('Destination', d.destino ? DESTINO_EN[d.destino] : null)}
    ${dato('Carrier', d.transportista)}
    ${dato('Driver', d.chofer)}
    ${dato('Truck plate', d.patente)}
    ${dato('Seal #', d.precinto)}
    ${dato('BOL #', d.bol)}
    ${dato('Started', fmtDT(d.created_at))}
    ${dato('Loaded by', d.creado_por)}
    ${dato('Closed', cerrado ? fmtDT(d.cerrado_at) : null)}
    ${dato('Closed by', d.cerrado_por_nombre)}
  </div>
  ${d.notas ? `<p style="margin:12px 0 0;font-size:13px"><b>Notes:</b> ${esc(d.notas)}</p>` : ''}
  <div class="kpis">
    <div class="kpi"><b>${d.resumen.items}</b><span>Items</span></div>
    <div class="kpi"><b>${d.resumen.piezas}</b><span>Rows (parts)</span></div>
    <div class="kpi"><b>${d.resumen.unidades}</b><span>Units</span></div>
    <div class="kpi"><b>${d.resumen.fotos}</b><span>Photos</span></div>
  </div>
</section>

${filas || '<section><div class="empty">No items loaded</div></section>'}

<section>
  <h2>Truck</h2>
  ${fotosHtml(d.fotos_camion, 'Truck')}
</section>
<section>
  <h2>Load inside the truck</h2>
  ${fotosHtml(d.fotos_carga, 'Load')}
</section>

<div class="firma"><div>Shipped by (Central Millwork)</div><div>Received by (Driver / Carrier)</div></div>
<footer>Generated ${esc(fmtDT(new Date()))} · ${esc(d.numero)} · Central Millwork</footer>
</body></html>`
}
