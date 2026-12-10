import { showColor, showLabel } from './shows'

export interface ShowPlateHit { id: string; x: number; y: number; w: number; h: number }

export const SHOW_PLATE_WIDTH = 560, SHOW_PLATE_PPM = 400, SHOW_PLATE_PX = 3
const WIDTH = SHOW_PLATE_WIDTH, PX = SHOW_PLATE_PX, PAD = 24
const PLAQUE = 'Every station keeps its own settings for each show. Switch the show, and the whole Studio is set for it.'
export interface ShowPlateModel { keys: readonly string[]; current: string; open: boolean; useKey: string; turnKey: string; adding: boolean }

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number) {
  const rows: string[] = []; let row = ''
  for (const word of text.split(/\s+/)) {
    const next = row ? `${row} ${word}` : word
    if (row && ctx.measureText(next).width > width) { rows.push(row); row = word } else row = next
  }
  if (row) rows.push(row)
  return rows
}

/** Values and labels come from the show registry/controller; every painted choice has one raycast hit. */
export function showPlateLayout(ctx: CanvasRenderingContext2D, model: ShowPlateModel) {
  ctx.font = '700 18px Inter, system-ui, sans-serif'
  const plaque = wrap(ctx, PLAQUE, WIDTH - 2 * PAD)
  const currentY = 103 + plaque.length * 25
  const firstY = currentY + 92, gap = 12, w = (WIDTH - 2 * PAD - gap) / 2
  const hits: ShowPlateHit[] = model.keys.map((key, index) => ({ id: `show:${key}`, x: PAD + (index % 2) * (w + gap), y: firstY + Math.floor(index / 2) * 70, w, h: 58 }))
  const addY = firstY + Math.ceil(model.keys.length / 2) * 70
  if (!model.adding) hits.push({ id: 'new', x: PAD, y: addY, w: WIDTH - 2 * PAD, h: 48 })
  const footerY = addY + (model.adding ? 6 : 66)
  return { plaque, currentY, hits, footerY, height: footerY + 60 }
}

/** UVs come from the front-facing plane; canvas coordinates run down from its top. */
export function showPlateHitAt(layout: Pick<ReturnType<typeof showPlateLayout>, 'hits' | 'height'>, uv: { x: number; y: number } | undefined): ShowPlateHit | undefined {
  if (!uv || uv.x < 0 || uv.x > 1 || uv.y < 0 || uv.y > 1) return undefined
  const x = uv.x * WIDTH, y = (1 - uv.y) * layout.height
  return layout.hits.find(hit => x >= hit.x && x <= hit.x + hit.w && y >= hit.y && y <= hit.y + hit.h)
}

export function paintShowPlate(ctx: CanvasRenderingContext2D, model: ShowPlateModel, hover: string | null, px = PX) {
  const layout = showPlateLayout(ctx, model)
  ctx.setTransform(px, 0, 0, px, 0, 0)
  ctx.fillStyle = '#10262a'; ctx.fillRect(0, 0, WIDTH, layout.height)
  ctx.strokeStyle = model.open ? '#ffe8c2' : '#c9a463'; ctx.lineWidth = model.open ? 4 : 3
  ctx.strokeRect(2, 2, WIDTH - 4, layout.height - 4)
  ctx.fillStyle = '#d9c7a6'; ctx.font = '700 16px Inter, system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'top'
  ctx.fillText(`${model.useKey} ${model.open ? 'close' : 'open'}    ${model.turnKey} next show`, PAD, 20)
  ctx.fillStyle = '#e8c88a'; ctx.font = '700 36px Inter, system-ui, sans-serif'; ctx.fillText('THE SHOW', PAD, 55)
  ctx.fillStyle = '#d9c7a6'; ctx.font = '700 18px Inter, system-ui, sans-serif'
  layout.plaque.forEach((row, i) => ctx.fillText(row, PAD, 103 + i * 25))
  const current = showLabel(model.current)
  let titleSize = 60
  ctx.font = `700 ${titleSize}px Inter, system-ui, sans-serif`
  while (ctx.measureText(current).width > WIDTH - 2 * PAD && titleSize > 20) ctx.font = `700 ${--titleSize}px Inter, system-ui, sans-serif`
  ctx.fillStyle = showColor(model.current); ctx.fillText(current, PAD, layout.currentY + 12)
  for (const hit of layout.hits) {
    const key = hit.id.startsWith('show:') ? hit.id.slice(5) : null
    const selected = key === model.current, color = key ? showColor(key) : '#c9a463'
    ctx.fillStyle = selected ? color : '#0b1a1d'; ctx.fillRect(hit.x, hit.y, hit.w, hit.h)
    ctx.lineWidth = hover === hit.id ? 4 : 2; ctx.strokeStyle = hover === hit.id ? '#ffe8c2' : color
    ctx.strokeRect(hit.x + 2, hit.y + 2, hit.w - 4, hit.h - 4)
    const label = key ? showLabel(key) : '+ NEW SHOW'
    let size = 21; ctx.font = `700 ${size}px Inter, system-ui, sans-serif`
    while (ctx.measureText(label).width > hit.w - 20 && size > 10) ctx.font = `700 ${--size}px Inter, system-ui, sans-serif`
    ctx.fillStyle = selected ? '#1b1410' : '#ffe8c2'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    ctx.fillText(label, hit.x + hit.w / 2, hit.y + hit.h / 2)
  }
  ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.font = '700 16px Inter, system-ui, sans-serif'; ctx.fillStyle = '#d9c7a6'
  ctx.fillText('click or tap a show', PAD, layout.footerY)
  ctx.fillText(model.open ? (model.adding ? 'left / right keys too' : 'left / right keys too · + new show') : `${model.useKey} for the mouse`, PAD, layout.footerY + 25)
  return layout
}

