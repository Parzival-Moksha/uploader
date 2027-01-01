// Where the main menu's tiles go on a screen of any size. Plain maths.
// The tiles live in the middle 60% of the width, under the title; the grid picks the number of
// columns that gives the largest tiles, so a wide monitor, a laptop and a tall window all work.

export interface MenuRect { x: number; y: number; w: number; h: number }

export interface MenuLayout {
  cols: number
  rows: number
  gap: number
  /** The band the tiles may use (the middle 60% of the width). */
  region: MenuRect
  /** The title's band, above the tiles. */
  title: MenuRect
  /** One rect per tile, in order, in CSS pixels from the top-left of the view. */
  tiles: MenuRect[]
  /** A strip under the tiles, as wide as they are together, for one button. Only when asked for. */
  under?: MenuRect
}

const REGION_WIDTH = 0.6
const REGION_TOP = 0.33
const REGION_BOTTOM = 0.91
const TITLE_WIDTH = 0.8
const TITLE_TOP = 0.03
const TITLE_BOTTOM = 0.32
const MAX_ASPECT = 1.7 // widest a tile gets (w / h)
const MIN_ASPECT = 0.85 // tallest
const MAX_TILE_WIDTH = 460

export interface MenuSafeInsets {
  top?: number
  bottom?: number
  left?: number
  right?: number
  /** Explicit override when known (touch phone held sideways); defaults to `w > h && h <= 480 && w <= 1000`. */
  sidewaysPhone?: boolean
}

const SIDEWAYS_MAX_ASPECT = 1.9

/** `below`: the height of a button wanted under the tiles; they give up only what the margin under them cannot hold. */
export function menuLayout(viewW: number, viewH: number, count: number, below = 0, insets?: MenuSafeInsets): MenuLayout {
  const w = Math.max(320, viewW)
  const h = Math.max(240, viewH)
  const gap = Math.round(Math.max(8, Math.min(28, Math.min(w, h) * 0.022)))
  const n = Math.max(1, count)
  const uprightPhone = w <= 700 && h > w
  const sidewaysPhone = !uprightPhone && (insets?.sidewaysPhone ?? (w > h && h <= 480 && w <= 1000))

  if (uprightPhone) {
    // Portrait phone: stay strictly inside safe-area insets (notch & browser bar), keep the emblem
    // compact clear of the top-right ✕, and let the 2-column cards fill the full remaining height
    // with big thumb-sized pictures and titles (no empty bottom void, no scrolling).
    const safeTop = Math.max(0, Math.round(insets?.top ?? 0))
    const safeBottom = Math.max(0, Math.round(insets?.bottom ?? 0))
    const usableH = Math.max(200, h - safeTop - safeBottom)
    const topInset = safeTop + 10
    const titleH = Math.round(Math.max(56, Math.min(82, usableH * 0.10)))
    const titleW = Math.max(160, w - 116)
    const title: MenuRect = { x: Math.round((w - titleW) / 2), y: topInset, w: titleW, h: titleH }
    const padX = w >= 380 ? 12 : 10
    const regionY = title.y + title.h + 10
    const bottomReserve = safeBottom + (below ? below + gap + 12 : 14)
    const regionH = Math.max(120, h - regionY - bottomReserve)
    const region: MenuRect = { x: padX, y: regionY, w: w - padX * 2, h: regionH }

    const cols = n >= 2 ? 2 : 1
    const rows = Math.ceil(n / cols)
    const rawTw = (region.w - gap * (cols - 1)) / cols
    const maxTh = (region.h - gap * (rows - 1)) / rows
    // Fill the tall portrait height cleanly (up to a handsome vertical poster ratio on extra-long screens).
    const th = Math.max(61, Math.min(maxTh, Math.round(rawTw * 1.45)))
    const tw = Math.min(rawTw, th * MAX_ASPECT)
    const gridH = rows * th + gap * (rows - 1)
    const top = region.y + Math.max(0, Math.round((region.h - gridH) / 2))
    const tiles: MenuRect[] = []
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / cols)
      const col = i % cols
      const inRow = row === rows - 1 ? n - cols * (rows - 1) : cols
      const rowW = inRow * tw + gap * (inRow - 1)
      const left = region.x + (region.w - rowW) / 2
      tiles.push({ x: left + col * (tw + gap), y: top + row * (th + gap), w: tw, h: th })
    }
    if (!below) return { cols, rows, gap, region, title, tiles }
    const x = Math.min(...tiles.map(t => t.x))
    const under = { x, y: top + gridH + gap, w: Math.max(...tiles.map(t => t.x + t.w)) - x, h: below }
    return { cols, rows, gap, region, title, tiles, under }
  }

  if (sidewaysPhone) {
    // Sideways phone (e.g. 740x360, 844x390, 915x412): compact header strip holds the emblem
    // and top-right ✕ strictly above the cards, safe-area insets clear left/right notches and
    // the home bar, and the 3x2 cards fill the remaining width and height without scrolling.
    const safeTop = Math.max(0, Math.round(insets?.top ?? 0))
    const safeBottom = Math.max(0, Math.round(insets?.bottom ?? 0))
    const safeLeft = Math.max(0, Math.round(insets?.left ?? 0))
    const safeRight = Math.max(0, Math.round(insets?.right ?? 0))
    const usableH = Math.max(200, h - safeTop - safeBottom)
    const topInset = safeTop + 6
    const titleH = Math.round(Math.max(46, Math.min(54, usableH * 0.13)))
    const leftEdge = safeLeft + 12
    const rightEdge = Math.max(leftEdge + 200, w - safeRight - 12)
    const regionW = rightEdge - leftEdge
    const titleW = Math.max(140, regionW - 128)
    const title: MenuRect = { x: Math.round(leftEdge + (regionW - titleW) / 2), y: topInset, w: titleW, h: titleH }
    const regionY = title.y + title.h + 8
    const bottomReserve = safeBottom + (below ? below + gap + 8 : 10)
    const regionH = Math.max(120, h - regionY - bottomReserve)
    const region: MenuRect = { x: leftEdge, y: regionY, w: regionW, h: regionH }

    const cols = n >= 3 ? 3 : n
    const rows = Math.ceil(n / cols)
    const rawTw = (region.w - gap * (cols - 1)) / cols
    const rawTh = (region.h - gap * (rows - 1)) / rows
    const th = Math.max(61, rawTh)
    const tw = Math.min(rawTw, th * SIDEWAYS_MAX_ASPECT)
    const gridH = rows * th + gap * (rows - 1)
    const top = region.y + Math.max(0, Math.round((region.h - gridH) / 2))
    const tiles: MenuRect[] = []
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / cols)
      const col = i % cols
      const inRow = row === rows - 1 ? n - cols * (rows - 1) : cols
      const rowW = inRow * tw + gap * (inRow - 1)
      const left = region.x + (region.w - rowW) / 2
      tiles.push({ x: left + col * (tw + gap), y: top + row * (th + gap), w: tw, h: th })
    }
    if (!below) return { cols, rows, gap, region, title, tiles }
    const x = Math.min(...tiles.map(t => t.x))
    const under = { x, y: top + gridH + gap, w: Math.max(...tiles.map(t => t.x + t.w)) - x, h: below }
    return { cols, rows, gap, region, title, tiles, under }
  }

  const region: MenuRect = { x: w * (1 - REGION_WIDTH) / 2, y: h * REGION_TOP, w: w * REGION_WIDTH, h: h * (REGION_BOTTOM - REGION_TOP) }
  const title: MenuRect = { x: w * (1 - TITLE_WIDTH) / 2, y: h * TITLE_TOP, w: w * TITLE_WIDTH, h: h * (TITLE_BOTTOM - TITLE_TOP) }
  if (below) region.h -= Math.max(0, below + gap + 8 - h * (1 - REGION_BOTTOM))

  let best = { cols: 1, rows: n, tw: 0, th: 0, area: -1 }
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols)
    let tw = (region.w - gap * (cols - 1)) / cols
    let th = (region.h - gap * (rows - 1)) / rows
    if (tw <= 0 || th <= 0) continue
    if (tw / th > MAX_ASPECT) tw = th * MAX_ASPECT
    if (tw / th < MIN_ASPECT) th = tw / MIN_ASPECT
    if (tw > MAX_TILE_WIDTH) { th *= MAX_TILE_WIDTH / tw; tw = MAX_TILE_WIDTH }
    // A full last row looks better than a ragged one: a small bonus for it.
    const area = tw * th * (n % cols === 0 ? 1.08 : 1)
    if (area > best.area) best = { cols, rows, tw, th, area }
  }

  const { cols, rows, tw, th } = best
  const gridH = rows * th + gap * (rows - 1)
  const top = region.y + (region.h - gridH) / 2
  const tiles: MenuRect[] = []
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / cols)
    const col = i % cols
    const inRow = row === rows - 1 ? n - cols * (rows - 1) : cols
    const rowW = inRow * tw + gap * (inRow - 1)
    const left = region.x + (region.w - rowW) / 2
    tiles.push({ x: left + col * (tw + gap), y: top + row * (th + gap), w: tw, h: th })
  }
  if (!below) return { cols, rows, gap, region, title, tiles }
  const x = Math.min(...tiles.map(t => t.x))
  const under = { x, y: top + gridH + gap, w: Math.max(...tiles.map(t => t.x + t.w)) - x, h: below }
  return { cols, rows, gap, region, title, tiles, under }
}
