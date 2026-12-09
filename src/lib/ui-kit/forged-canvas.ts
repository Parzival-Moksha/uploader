// ░▒▓ THE FORGED LOOK ON A CANVAS — the desktop's forged kit, drawn with 2D canvas calls (Hipster, 6 Dec) ▓▒░
// For surfaces the DOM can't reach: a headset never shows page elements (drei Html, CSS panels), only what is drawn
// into the WebGL frame. So the VR menu and the VR agent panel draw onto a CanvasTexture with the SAME pictures and
// numbers as the desktop's forged panels (src/components/ui-kit/kit-css.ts): the 9-slice iron frame
// (/ui/rail/frame-9.png, slices 165 125 115 125, borders 40 30 28 30 px), the dark page over page-bg-agent.jpg,
// silver / gold / red rail plates for buttons, Cinzel for titles and Cormorant Garamond for text, gold #f1dca8 on
// iron, body #efe6d2. Every size here takes a `u`: the canvas pixels per desktop CSS pixel (2 at 1536 px wide).
//
// Pictures and fonts load once and stay cached (the same Image objects for every canvas). Drawing before they are
// in leaves them out; loadForgedKit(onReady) calls back once everything is in, so the owner redraws then.

export const FORGED = {
  gold: '#f1dca8',
  goldDeep: '#e3c27a',
  goldDim: '#c9a256',
  body: '#efe6d2',
  bodyDim: 'rgba(239,230,210,0.72)',
  ink: '#08090d',
  danger: '#ffc9b4',
  titleFont: "'Cinzel', 'Palatino Linotype', Palatino, Georgia, serif",
  bodyFont: "'Cormorant Garamond', 'Palatino Linotype', Palatino, Georgia, serif",
  /** A heavy plain face for values and chips read from metres away (Inter 700, the village tags' file): serif caps at
   *  chip size turn to mush at 3-4 m in a headset (Architect, 6 Dec). */
  plainFont: "'Oasis Inter', 'Inter', 'Segoe UI', Arial, sans-serif",
} as const

const PLAIN_FONT_URL = '/fonts/inter-latin-700.woff'

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || ''

export const FORGED_PICTURES = {
  frame: '/ui/rail/frame-9.png',
  page: '/ui/spellbook/frame/page-bg-agent.jpg',
  silver: '/ui/rail/plate-silver.png',
  gold: '/ui/rail/plate-gold.png',
  red: '/ui/rail/plate-red.png',
  divider: '/ui/rail/divider-2.png',
} as const

export type PlateKind = 'silver' | 'gold' | 'red'

const images = new Map<string, HTMLImageElement>()
const waiting = new Set<() => void>()
let fontsIn = false
let fontsAsked = false

function allIn(urls: string[]): boolean {
  return fontsIn && urls.every(url => { const img = images.get(url); return Boolean(img && img.complete && img.naturalWidth) })
}

function settle(urls: string[]) {
  if (!allIn(urls)) return
  const calls = [...waiting]
  waiting.clear()
  for (const call of calls) call()
}

/** The picture at url if it has loaded (starting its load otherwise); null until then. */
export function forgedImage(url: string): HTMLImageElement | null {
  if (typeof Image === 'undefined') return null
  let img = images.get(url)
  if (!img) {
    img = new Image()
    img.decoding = 'async'
    img.src = BASE + url
    images.set(url, img)
  }
  return img.complete && img.naturalWidth ? img : null
}

/**
 * Starts loading the kit's pictures (plus any extra ones, such as the menu paintings) and its two fonts.
 * onReady runs once when all of them are in (at once if they already are), so a canvas drawn early can redraw.
 */
export function loadForgedKit(extra: string[] = [], onReady?: () => void): void {
  const urls = [...Object.values(FORGED_PICTURES), ...extra]
  for (const url of urls) {
    forgedImage(url)
    const img = images.get(url)
    if (img && !(img.complete && img.naturalWidth)) img.addEventListener('load', () => settle(urls), { once: true })
  }
  if (!fontsAsked && typeof document !== 'undefined' && document.fonts) {
    fontsAsked = true
    const fonts = ['700 40px Cinzel', '400 40px Cinzel', '500 40px "Cormorant Garamond"', '700 40px "Cormorant Garamond"']
    const plain = typeof FontFace !== 'undefined'
      ? new FontFace('Oasis Inter', `url(${BASE}${PLAIN_FONT_URL})`, { weight: '700' }).load().then(face => { document.fonts.add(face) }).catch(() => undefined)
      : Promise.resolve()
    Promise.all([...fonts.map(f => document.fonts.load(f)), plain]).catch(() => undefined).then(() => { fontsIn = true; settle(urls) })
  } else if (!fontsAsked) {
    fontsIn = true
  }
  if (onReady) {
    if (allIn(urls)) onReady()
    else waiting.add(onReady)
  }
}

/** A font string: kind 'title' is Cinzel, 'body' Cormorant Garamond, 'plain' the heavy plain face (Inter 700). */
export function forgedFont(kind: 'title' | 'body' | 'plain', px: number, weight = kind === 'body' ? 500 : 700): string {
  const family = kind === 'title' ? FORGED.titleFont : kind === 'plain' ? FORGED.plainFont : FORGED.bodyFont
  return `${weight} ${Math.round(px)}px ${family}`
}

type Edges = readonly [top: number, right: number, bottom: number, left: number]

/** CSS border-image on a canvas: the corners kept, the edges stretched, the centre drawn only when fill is set. */
export function drawNineSlice(ctx: CanvasRenderingContext2D, img: HTMLImageElement, slice: Edges, border: Edges,
  x: number, y: number, w: number, h: number, fill = false): void {
  const [st, sr, sb, sl] = slice
  const [bt, br, bb, bl] = border
  const iw = img.naturalWidth, ih = img.naturalHeight
  const sx = [0, sl, iw - sr, iw], sy = [0, st, ih - sb, ih]
  const dx = [x, x + bl, x + w - br, x + w], dy = [y, y + bt, y + h - bb, y + h]
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      if (row === 1 && col === 1 && !fill) continue
      const sw = sx[col + 1] - sx[col], sh = sy[row + 1] - sy[row]
      const dw = dx[col + 1] - dx[col], dh = dy[row + 1] - dy[row]
      if (sw <= 0 || sh <= 0 || dw <= 0 || dh <= 0) continue
      ctx.drawImage(img, sx[col], sy[row], sw, sh, dx[col], dy[row], dw, dh)
    }
  }
}

/** The forged frame's drawn border widths at u canvas pixels per CSS pixel (top, right, bottom, left). */
export const forgedBorder = (u: number): Edges => [40 * u, 30 * u, 28 * u, 30 * u]

/**
 * A forged panel filling x, y, w, h: the page picture under a dark wash, inside the iron frame.
 * Returns the content box (inside the frame's border, with the desktop's padding).
 */
export function drawForgedPanel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, u: number,
  options: { wash?: number; pad?: number; tone?: 'iron' | 'bronze' } = {}): { x: number; y: number; w: number; h: number } {
  const bronze = options.tone === 'bronze'
  const [bt, br, bb, bl] = forgedBorder(u)
  // The desktop puts the page 6 px in from the left and 15 px down, under the frame's border.
  const px = x + 6 * u, py = y + 15 * u, pw = w - 12.5 * u, ph = h - 22 * u
  const page = forgedImage(FORGED_PICTURES.page)
  ctx.save()
  if (page) {
    // background-size: 100% 100% (the desktop stretches it too).
    ctx.drawImage(page, px, py, pw, ph)
  } else {
    ctx.fillStyle = '#14120f'; ctx.fillRect(px, py, pw, ph)
  }
  const wash = options.wash ?? 0.94
  const g = ctx.createLinearGradient(0, py, 0, py + ph)
  // Bronze (the Studio's walnut, brass and sunset, Architect): a warm brown-black page instead of the cool iron one.
  g.addColorStop(0, bronze ? `rgba(30,20,13,${wash})` : `rgba(14,15,20,${wash})`)
  g.addColorStop(1, bronze ? `rgba(16,10,6,${Math.min(1, wash + 0.03)})` : `rgba(8,9,13,${Math.min(1, wash + 0.03)})`)
  ctx.fillStyle = g
  ctx.fillRect(px, py, pw, ph)
  ctx.restore()
  const frame = forgedImage(FORGED_PICTURES.frame)
  if (frame) {
    if (bronze) {
      // The iron warmed to bronze: the frame drawn on its own layer, multiplied by a warm brass, its highlights kept.
      const layer = frameLayer(frame, w, h, [bt, br, bb, bl])
      if (layer) ctx.drawImage(layer, x, y)
    } else {
      drawNineSlice(ctx, frame, [165, 125, 115, 125], [bt, br, bb, bl], x, y, w, h)
    }
  } else { ctx.strokeStyle = FORGED.goldDim; ctx.lineWidth = 4 * u; ctx.strokeRect(x + 2 * u, y + 2 * u, w - 4 * u, h - 4 * u) }
  const pad = (options.pad ?? 14) * u
  return { x: x + bl + pad, y: y + bt + pad * 0.6, w: w - bl - br - pad * 2, h: h - bt - bb - pad * 1.2 }
}

const bronzeLayers = new Map<string, HTMLCanvasElement>()
/** The forged frame tinted bronze, drawn once per size and kept (multiply a warm brass, keep the frame's own alpha). */
function frameLayer(frame: HTMLImageElement, w: number, h: number, border: Edges): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null
  const key = `${Math.round(w)}x${Math.round(h)}:${border.join(',')}`
  const have = bronzeLayers.get(key)
  if (have) return have
  const c = document.createElement('canvas')
  c.width = Math.ceil(w); c.height = Math.ceil(h)
  const g = c.getContext('2d')
  if (!g) return null
  drawNineSlice(g, frame, [165, 125, 115, 125], border, 0, 0, w, h)
  g.globalCompositeOperation = 'multiply'
  g.fillStyle = '#d9a36a'
  g.fillRect(0, 0, w, h)
  g.globalCompositeOperation = 'destination-in'
  drawNineSlice(g, frame, [165, 125, 115, 125], border, 0, 0, w, h)
  if (bronzeLayers.size > 16) bronzeLayers.clear()
  bronzeLayers.set(key, c)
  return c
}

/** Gold text with the desktop's dark under-shadow (kit-css GOLD_TEXT). */
export function fillGoldText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, u: number, color: string = FORGED.gold): void {
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,0.9)'
  ctx.shadowOffsetY = 1.5 * u
  ctx.shadowBlur = 3 * u
  ctx.fillStyle = color
  ctx.fillText(text, x, y)
  ctx.restore()
}

/**
 * Text with letter spacing, drawn character by character. Not canvas letterSpacing: Chrome keeps the spaced font
 * after letterSpacing goes back to 0 while the font string stays the same, so every later line came out spaced.
 */
export function fillSpacedText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, spacing: number): void {
  const align = ctx.textAlign
  const total = [...text].reduce((sum, ch) => sum + ctx.measureText(ch).width, 0) + spacing * Math.max(0, text.length - 1)
  let at = align === 'center' ? x - total / 2 : align === 'right' || align === 'end' ? x - total : x
  ctx.textAlign = 'left'
  for (const ch of text) { ctx.fillText(ch, at, y); at += ctx.measureText(ch).width + spacing }
  ctx.textAlign = align
}

/** A rail plate (silver, gold or red) stretched to x, y, w, h, with its label centred; hover brightens it. */
export function drawPlate(ctx: CanvasRenderingContext2D, kind: PlateKind, label: string, x: number, y: number, w: number, h: number, u: number,
  state: { hover?: boolean; pressed?: boolean; disabled?: boolean; size?: number } = {}): void {
  const silver = forgedImage(FORGED_PICTURES.silver)
  const plate = kind === 'silver' ? silver : forgedImage(FORGED_PICTURES[kind])
  const dy = state.pressed ? 2 * u : 0
  ctx.save()
  if (state.disabled) ctx.globalAlpha = 0.45
  ctx.shadowColor = state.hover && !state.disabled ? (kind === 'red' ? 'rgba(255,90,60,0.6)' : 'rgba(245,201,106,0.65)') : 'rgba(0,0,0,0.55)'
  ctx.shadowBlur = (state.hover ? 14 : 6) * u
  ctx.shadowOffsetY = (state.hover ? 0 : 4) * u
  if (kind === 'red' && silver) ctx.drawImage(silver, x, y + dy, w, h)
  if (plate) ctx.drawImage(plate, x, y + dy, w, h)
  else { ctx.fillStyle = kind === 'gold' ? '#6b4a1e' : kind === 'red' ? '#5a1a12' : '#2b2a2e'; ctx.fillRect(x, y + dy, w, h) }
  ctx.restore()
  if (state.hover && !state.disabled) {
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.fillStyle = 'rgba(255,230,170,0.10)'
    ctx.fillRect(x + w * 0.04, y + dy + h * 0.12, w * 0.92, h * 0.76)
    ctx.restore()
  }
  ctx.save()
  if (state.disabled) ctx.globalAlpha = 0.5
  ctx.font = forgedFont('title', state.size ?? 15 * u)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  fillGoldText(ctx, label, x + w / 2, y + dy + h / 2 + 1 * u, u, kind === 'red' ? FORGED.danger : state.hover ? '#fff3cf' : FORGED.gold)
  ctx.restore()
}

/** A gold rule with a soft fade at both ends (the desktop's dividers, drawn rather than pictured). */
export function drawGoldRule(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, u: number): void {
  const g = ctx.createLinearGradient(x, 0, x + w, 0)
  g.addColorStop(0, 'rgba(201,162,86,0)')
  g.addColorStop(0.2, 'rgba(201,162,86,0.85)')
  g.addColorStop(0.5, 'rgba(241,220,168,1)')
  g.addColorStop(0.8, 'rgba(201,162,86,0.85)')
  g.addColorStop(1, 'rgba(201,162,86,0)')
  ctx.save()
  ctx.fillStyle = g
  ctx.fillRect(x, y, w, Math.max(1, 1.5 * u))
  ctx.translate(x + w / 2, y + 0.75 * u)
  ctx.rotate(Math.PI / 4)
  const s = 5 * u
  ctx.fillStyle = FORGED.gold
  ctx.fillRect(-s / 2, -s / 2, s, s)
  ctx.restore()
}

/** Words wrapped to maxWidth with the context's current font; blank lines kept, long words broken. */
export function wrapCanvasText(ctx: Pick<CanvasRenderingContext2D, 'measureText'>, text: string, maxWidth: number): string[] {
  const out: string[] = []
  for (const para of text.split('\n')) {
    if (!para.trim()) { out.push(''); continue }
    let line = ''
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word
      if (ctx.measureText(next).width <= maxWidth) { line = next; continue }
      if (line) out.push(line)
      if (ctx.measureText(word).width <= maxWidth) { line = word; continue }
      // A word wider than the line: break it.
      let part = ''
      for (const ch of word) {
        if (ctx.measureText(part + ch).width > maxWidth && part) { out.push(part); part = '' }
        part += ch
      }
      line = part
    }
    out.push(line)
  }
  return out
}

/** Draws img to cover x, y, w, h (cropped, centred), as CSS object-fit: cover. */
export function drawCover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number, zoom = 1): void {
  const iw = img.naturalWidth, ih = img.naturalHeight
  const scale = Math.max(w / iw, h / ih) * zoom
  const sw = w / scale, sh = h / scale
  ctx.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x, y, w, h)
}
