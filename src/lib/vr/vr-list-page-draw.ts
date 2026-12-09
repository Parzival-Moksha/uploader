// ░▒▓ A LIST PAGE IN VR: rows to point at and press (Hipster, 6 Dec) ▓▒░
// One drawing for the VR pages that are a list: World (vr-world-page-draw.ts), Agents (vr-agents-page-draw.ts). The
// forged frame, a title, Back, optional tabs, six rows a page (an icon, a name, a line, a tag on the right), a page
// up / down with "n-m of N", and the foot: Agent panel (local) and Exit VR. Draw only; the caller owns state and input.

import { FORGED, drawForgedPanel, drawGoldRule, drawPlate, fillSpacedText, forgedFont } from '@/lib/ui-kit/forged-canvas'

export interface VrListRow {
  /** The press id this row returns ('world:<id>', 'agent:<id>'). */
  hit: string
  name: string
  icon: string
  sub?: string
  /** A small word on the right ('HERE', 'NEEDS YOU', 'WORKING'), in tagColor. */
  tag?: string
  tagColor?: string
  /** Marked as the current one (cyan): the world he is in, the agent chosen. */
  current?: boolean
  /** Presses nothing (and is dimmed unless current). */
  disabled?: boolean
  /** Drawn louder: a gold edge (an agent needing him). */
  loud?: boolean
}

export interface VrListHit<Id extends string = string> { id: Id; x: number; y: number; w: number; h: number }

export interface VrListPageState {
  title: string
  tabs?: Array<{ id: string; label: string; on: boolean }>
  rows: VrListRow[]
  offset?: number
  notice?: string
  empty?: string
  hosted?: boolean
  hover?: string | null
  pressed?: string | null
  /** Press ids for the page arrows. */
  up: string
  down: string
}

/** Rows a page shows (the canvas is VR_MENU_SIZE, 1536 x 1024). */
export const VR_LIST_ROWS = 6

/** The offset after a page press, kept inside the list. Pure. */
export function vrListScroll(offset: number, total: number, by: 1 | -1): number {
  const last = Math.max(0, total - VR_LIST_ROWS)
  return Math.min(last, Math.max(0, offset + by * VR_LIST_ROWS))
}

/** Paints the page into ctx (its whole canvas) and returns the press rectangles. */
export function drawVrListPage(ctx: CanvasRenderingContext2D, state: VrListPageState): { hits: VrListHit[] } {
  const W = ctx.canvas.width, H = ctx.canvas.height
  const u = W / 768
  const hits: VrListHit[] = []
  ctx.save()
  ctx.clearRect(0, 0, W, H)
  ctx.textBaseline = 'alphabetic'
  const box = drawForgedPanel(ctx, 0, 0, W, H, u, { wash: 0.93 })
  const plate = (id: string, kind: 'silver' | 'gold' | 'red', label: string, x: number, y: number, w: number, h: number, size = 13 * u, disabled = false) => {
    drawPlate(ctx, kind, label, x, y, w, h, u, { hover: state.hover === id, pressed: state.pressed === id, disabled, size })
    if (!disabled) hits.push({ id, x, y, w, h })
  }

  // Title, as the menu's pages.
  ctx.textAlign = 'center'
  ctx.font = forgedFont('title', 24 * u)
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowOffsetY = 2 * u; ctx.shadowBlur = 6 * u
  ctx.fillStyle = FORGED.gold
  fillSpacedText(ctx, state.title.toUpperCase(), W / 2, box.y + 30 * u, 0.18 * 30 * u)
  ctx.restore()
  drawGoldRule(ctx, W / 2 - 150 * u, box.y + 42 * u, 300 * u, u)
  plate('menu-back', 'silver', '‹ Back', box.x, box.y + 8 * u, 100 * u, 26 * u)
  if (state.notice) {
    ctx.font = forgedFont('body', 13 * u, 600); ctx.fillStyle = FORGED.danger; ctx.textAlign = 'center'
    ctx.fillText(state.notice, W / 2, box.y + 60 * u)
  }

  // Tabs, the chosen one gold.
  const tabY = box.y + 70 * u, tabH = 32 * u, tabW = 170 * u
  const tabs = state.tabs ?? []
  tabs.forEach((t, i) => plate(t.id, t.on ? 'gold' : 'silver', t.label, box.x + i * (tabW + 12 * u), tabY, tabW, tabH, 13 * u))

  // Rows.
  const rows = state.rows
  const offset = Math.min(Math.max(0, state.offset ?? 0), Math.max(0, rows.length - VR_LIST_ROWS))
  const shown = rows.slice(offset, offset + VR_LIST_ROWS)
  const footH = 30 * u
  const listY = tabs.length ? tabY + tabH + 14 * u : tabY
  const listH = box.y + box.h - footH - 14 * u - listY
  const gap = 6 * u
  const rowH = Math.min(62 * u, (listH - gap * (VR_LIST_ROWS - 1)) / VR_LIST_ROWS)
  const arrowW = 56 * u
  const rowW = box.w - arrowW - 14 * u
  if (!rows.length && state.empty) {
    ctx.font = forgedFont('body', 17 * u, 500); ctx.fillStyle = FORGED.bodyDim; ctx.textAlign = 'center'
    ctx.fillText(state.empty, box.x + rowW / 2, listY + 40 * u)
  }
  shown.forEach((row, i) => {
    const x = box.x, y = listY + i * (rowH + gap), w = rowW, h = rowH
    const live = !row.disabled
    const hover = live && state.hover === row.hit
    const dy = live && state.pressed === row.hit ? 2 * u : 0
    ctx.save()
    ctx.globalAlpha = row.disabled && !row.current ? 0.45 : 1
    roundRect(ctx, x, y + dy, w, h, 6 * u)
    ctx.fillStyle = row.current ? 'rgba(34,211,238,0.14)' : hover ? 'rgba(241,220,168,0.13)' : 'rgba(8,9,13,0.55)'
    ctx.fill()
    ctx.lineWidth = (hover || row.current || row.loud ? 2 : 1.2) * u
    ctx.strokeStyle = row.current ? 'rgba(103,232,249,0.6)' : row.loud ? FORGED.gold : hover ? 'rgba(241,220,168,0.75)' : 'rgba(201,162,86,0.35)'
    ctx.stroke()
    // The icon in its square.
    const s = h - 14 * u, ix = x + 8 * u, iy = y + 7 * u + dy
    roundRect(ctx, ix, iy, s, s, 4 * u)
    ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fill()
    ctx.font = `${Math.round(s * 0.55)}px ${FORGED.plainFont}`; ctx.textAlign = 'center'; ctx.fillStyle = FORGED.body
    ctx.fillText([...row.icon].slice(0, 2).join(''), ix + s / 2, iy + s * 0.7)
    // Name, line, tag.
    const tx = ix + s + 14 * u, ty = y + h / 2 + dy
    const right = x + w - 14 * u
    ctx.font = forgedFont('plain', 12 * u, 700)
    const tagW = row.tag ? ctx.measureText(row.tag).width + 1.2 * u * row.tag.length + 18 * u : 0
    const nameW = right - tx - tagW
    ctx.textAlign = 'left'
    ctx.font = forgedFont('plain', 19 * u, 700)
    ctx.fillStyle = row.current ? '#cffafe' : hover ? '#fff3cf' : FORGED.body
    ctx.fillText(fit(ctx, row.name, nameW), tx, row.sub ? ty - 2 * u : ty + 7 * u)
    if (row.sub) {
      ctx.font = forgedFont('body', 14 * u, 600); ctx.fillStyle = FORGED.bodyDim
      ctx.fillText(fit(ctx, row.sub, nameW), tx, ty + 17 * u)
    }
    if (row.tag) {
      ctx.font = forgedFont('plain', 12 * u, 700); ctx.textAlign = 'right'
      ctx.fillStyle = row.tagColor || (row.current ? 'rgba(207,250,254,0.8)' : FORGED.gold)
      fillSpacedText(ctx, row.tag, right, ty + 5 * u, 1.2 * u)
    }
    ctx.restore()
    if (live) hits.push({ id: row.hit, x, y, w, h })
  })

  // A page up / down, only when there is more that way.
  if (rows.length > VR_LIST_ROWS) {
    const ax = box.x + box.w - arrowW
    plate(state.up, 'silver', '▲', ax, listY, arrowW, arrowW, 20 * u, offset <= 0)
    plate(state.down, 'silver', '▼', ax, listY + listH - arrowW, arrowW, arrowW, 20 * u, offset + VR_LIST_ROWS >= rows.length)
    ctx.font = forgedFont('plain', 12 * u, 700); ctx.textAlign = 'center'; ctx.fillStyle = FORGED.bodyDim
    ctx.fillText(`${offset + 1}–${Math.min(rows.length, offset + VR_LIST_ROWS)}`, ax + arrowW / 2, listY + listH / 2 - 2 * u)
    ctx.fillText(`of ${rows.length}`, ax + arrowW / 2, listY + listH / 2 + 14 * u)
  }

  // The foot: the agent panel (local only) and the way out.
  const footY = box.y + box.h - footH
  if (!state.hosted) plate('agent-panel', 'gold', 'Agent panel', box.x, footY, 150 * u, footH)
  plate('exit-vr', 'red', 'Exit VR', box.x + box.w - 130 * u, footY, 130 * u, footH)
  ctx.restore()
  return { hits }
}

function fit(ctx: CanvasRenderingContext2D, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text
  let t = text
  while (t.length > 1 && ctx.measureText(`${t}…`).width > width) t = t.slice(0, -1)
  return `${t.trimEnd()}…`
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r)
  ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r)
  ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
}
