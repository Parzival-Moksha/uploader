// Shapes and pictures for the big screen in the world (BooksScreen3D): turned columns, a bevelled frame, the long receipt
// with its curl, and the pictures drawn onto them. No model files: everything is made here, once, when a screen stands.
import * as THREE from 'three'
import { money, shortDay, type BookBar, type BookEntry, type Totals } from '@/lib/books/books'
import type { MenuStyleId } from '@/lib/ui-kit/menu-look'

export interface ScreenLook { frame: string; metal: number; rough: number; trim: string; glow: string; paper: string; ink: string; dim: string; back: string; face: string; text: string; soft: string; /** The ornaments are brass; here they take this colour. */ ornament: string | null }
export const SCREEN_LOOKS: Record<MenuStyleId, ScreenLook> = {
  forged: { frame: '#5b4c43', metal: 0.5, rough: 0.5, trim: '#e0a93f', glow: '#ffb54a', paper: '#fbf6ea', ink: '#2b241b', dim: '#6d6152', back: '#0e0f14', face: 'Cinzel, Georgia, serif', text: '#f3efe6', soft: '#cfc6b2', ornament: null },
  glass: { frame: '#c9dbea', metal: 0.3, rough: 0.16, trim: '#8fdcff', glow: '#8fe0ff', paper: '#f6fbff', ink: '#14202e', dim: '#4d6075', back: '#0a121e', face: 'system-ui, sans-serif', text: '#f2f8ff', soft: '#c4d6ea', ornament: '#cfeaff' },
  parchment: { frame: '#75451d', metal: 0.06, rough: 0.58, trim: '#d3a044', glow: '#ffd083', paper: '#fffdf6', ink: '#2c1505', dim: '#6a4623', back: '#ecd9b0', face: 'Cinzel, Georgia, serif', text: '#2c1505', soft: '#472809', ornament: null },
  terminal: { frame: '#22332a', metal: 0.4, rough: 0.42, trim: '#27b061', glow: '#35ff92', paper: '#0c2013', ink: '#b8f8c8', dim: '#7fd79a', back: '#050b07', face: 'Consolas, monospace', text: '#c6fbd3', soft: '#86dba0', ornament: '#4fe08a' },
}
export const IN_COLOR = '#338ced', OUT_COLOR = '#e76624'

/** In metres. The screen stands on its columns; below it the months, beside it the receipt. */
export const SCREEN = { w: 5.2, h: 3.05, bottom: 1.62, px: 1300, tower: 1.24, ribbon: 0.72 }

function roundRect(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y)
  return s
}
export function frameGeometry(w: number, h: number, wide: number, deep: number, bevel: number): THREE.ExtrudeGeometry {
  const shape = roundRect(w + wide * 2, h + wide * 2, wide * 0.9)
  shape.holes.push(roundRect(w, h, 0.02))
  const g = new THREE.ExtrudeGeometry(shape, { depth: deep, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 5, curveSegments: 10 })
  g.translate(0, 0, -deep / 2)
  return g
}
export function slabGeometry(w: number, h: number, deep: number, r: number, bevel: number): THREE.ExtrudeGeometry {
  const g = new THREE.ExtrudeGeometry(roundRect(w - bevel * 2, h - bevel * 2, r), { depth: deep, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments: 12 })
  g.translate(0, 0, -deep / 2)
  return g
}
/** A turned column: foot, rings, a belly, a head. */
export function columnGeometry(height: number, r = 0.13): THREE.LatheGeometry {
  const P: Array<[number, number]> = [[0, 0], [1.75, 0], [1.75, 0.05], [1.6, 0.075], [1.25, 0.09], [1.15, 0.12], [1.35, 0.14], [1.35, 0.165], [1, 0.185], [0.86, 0.22], [0.98, 0.34], [1.02, 0.46], [0.9, 0.6], [0.74, 0.76], [0.72, 0.83], [1, 0.85], [1, 0.87], [0.76, 0.885], [1.05, 0.925], [1.5, 0.955], [1.5, 1], [0, 1]]
  return new THREE.LatheGeometry(P.map(([x, y]) => new THREE.Vector2(x * r, y * height)), 36)
}

/** The long receipt from the side: down from the slot, a breath of a wave, then rolled up on the floor. Length along with it. */
export function ribbonPath(top: number, floor: number): Array<{ y: number; z: number; at: number }> {
  const R = 0.2, out: Array<{ y: number; z: number; at: number }> = []
  const low = floor + R
  for (let i = 0; i <= 92; i++) { const t = i / 92; const inside = Math.max(0, 1 - t * 46); out.push({ y: top + (low - top) * t, z: Math.sin(t * Math.PI * 2.1) * 0.035 * (1 - t) + t * t * 0.1 - inside * 0.15, at: 0 }) }
  const z0 = out[out.length - 1].z + R
  for (let i = 1; i <= 70; i++) { const a = Math.PI + i / 70 * Math.PI * 4.3, r = R * (1 - i / 70 * 0.68); out.push({ y: low + Math.sin(a) * r, z: z0 + Math.cos(a) * r, at: 0 }) }
  for (let i = 1; i < out.length; i++) out[i].at = out[i - 1].at + Math.hypot(out[i].y - out[i - 1].y, out[i].z - out[i - 1].z)
  return out
}
export function ribbonGeometry(path: ReturnType<typeof ribbonPath>, width: number): THREE.BufferGeometry {
  const length = path[path.length - 1].at, pos: number[] = [], uv: number[] = [], index: number[] = []
  path.forEach((p, i) => {
    pos.push(-width / 2, p.y, p.z, width / 2, p.y, p.z)
    uv.push(0, 1 - p.at / length, 1, 1 - p.at / length)
    if (i) { const a = (i - 1) * 2; index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3) }
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(index); g.computeVertexNormals()
  return g
}

export function pictureOf(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; texture: THREE.CanvasTexture } {
  const canvas = document.createElement('canvas')
  canvas.width = w; canvas.height = h
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8
  return { canvas, ctx: canvas.getContext('2d')!, texture }
}

/** Fine scratches and dents, so that metal and wood catch the light unevenly. */
export function wornTexture(): THREE.CanvasTexture {
  const { canvas, ctx, texture } = pictureOf(256, 256)
  let n = 17
  const r = () => (n = (n * 16807) % 2147483647) / 2147483647
  ctx.fillStyle = '#b4b4b4'; ctx.fillRect(0, 0, canvas.width, canvas.height)
  for (let i = 0; i < 900; i++) { const v = Math.floor(110 + r() * 140); ctx.fillStyle = `rgba(${v},${v},${v},0.16)`; ctx.fillRect(r() * 256, r() * 256, 1 + r() * 60, 1 + r() * 1.5) }
  for (let i = 0; i < 160; i++) { const v = r() > 0.5 ? 255 : 60; ctx.fillStyle = `rgba(${v},${v},${v},0.09)`; ctx.beginPath(); ctx.arc(r() * 256, r() * 256, 2 + r() * 16, 0, 7); ctx.fill() }
  texture.colorSpace = THREE.NoColorSpace; texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  return texture
}

/** The edge of a coin: gold with a band of its colour, so that a stack reads as blue or orange from afar. */
export function coinEdge(color: string): THREE.CanvasTexture {
  const { ctx, texture } = pictureOf(128, 16)
  ctx.fillStyle = '#d9a33a'; ctx.fillRect(0, 0, 128, 16)
  ctx.fillStyle = color; ctx.fillRect(0, 3, 128, 11)
  for (let x = 0; x < 128; x += 4) { ctx.fillStyle = 'rgba(0,0,0,0.16)'; ctx.fillRect(x, 0, 1.4, 16) }
  texture.wrapS = THREE.RepeatWrapping; texture.repeat.set(2, 1)
  return texture
}

const MONO = "'JetBrains Mono', Consolas, monospace"
/** The long receipt: the newest entry at the slot. `shift` in pixels: how much of it is still inside the machine. */
export function drawRibbon(ctx: CanvasRenderingContext2D, entries: readonly BookEntry[], currency: string, look: ScreenLook, shift = 0): void {
  const { width: W, height: H } = ctx.canvas
  ctx.fillStyle = look.paper; ctx.fillRect(0, 0, W, H)
  let y = 26 - shift
  for (const e of entries) {
    if (y > H) break
    if (y > -ROW) {
      ctx.textBaseline = 'alphabetic'
      ctx.fillStyle = look.ink; ctx.textAlign = 'left'; ctx.font = `700 27px ${MONO}`
      let shop = e.shop
      while (shop.length > 4 && ctx.measureText(shop).width > W - 52) shop = `${shop.slice(0, -2).trimEnd()}…`
      ctx.fillText(shop, 26, y + 30)
      ctx.fillStyle = look.dim; ctx.font = `500 21px ${MONO}`; ctx.fillText(`${shortDay(e.date)}  ${e.category}`, 26, y + 60)
      ctx.fillStyle = e.kind === 'in' ? '#1b5fb8' : look.ink
      if (e.kind === 'in' && look.paper === SCREEN_LOOKS.terminal.paper) ctx.fillStyle = '#6fb4ff'
      ctx.font = `800 31px ${MONO}`; ctx.textAlign = 'right'; ctx.fillText(`${e.kind === 'in' ? '+' : ''}${money(e.cents, currency)}`, W - 26, y + 98)
      ctx.strokeStyle = look.dim; ctx.globalAlpha = 0.55; ctx.lineWidth = 2; ctx.setLineDash([9, 8]); ctx.beginPath(); ctx.moveTo(26, y + 120); ctx.lineTo(W - 26, y + 120); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1
    }
    y += ROW
  }
}
/** One entry on the long receipt, in pixels. */
export const ROW = 134

/** What the screen shows from afar and in VR: the same figures, large. */
export function drawPoster(ctx: CanvasRenderingContext2D, look: ScreenLook, t: Totals, bars: readonly BookBar[], currency: string): void {
  const { width: W, height: H } = ctx.canvas
  ctx.fillStyle = look.back; ctx.fillRect(0, 0, W, H)
  ctx.textAlign = 'left'; ctx.fillStyle = look.text; ctx.font = `700 40px ${look.face}`; ctx.fillText('Receipts & Books', 50, 78)
  ctx.fillStyle = look.soft; ctx.font = '500 27px system-ui, sans-serif'; ctx.fillText(`Last 30 days: ${t.netCents < 0 ? 'more went out than came in' : 'what stayed'}`, 50, 142)
  ctx.fillStyle = look.text; ctx.font = '800 104px "Segoe UI", system-ui, sans-serif'; ctx.fillText(money(t.netCents, currency, 'round'), 46, 246)
  ctx.font = '600 25px system-ui, sans-serif'
  for (const [color, word, x] of [[IN_COLOR, 'In', W - 210], [OUT_COLOR, 'Out', W - 130]] as const) { ctx.fillStyle = color; ctx.fillRect(x, 56, 22, 22); ctx.fillStyle = look.text; ctx.fillText(word, x + 32, 76) }
  const top = Math.max(1, ...bars.map(b => Math.max(b.inCents, b.outCents))), zero = 420, tall = 140, slot = (W - 100) / bars.length
  ctx.strokeStyle = look.soft; ctx.globalAlpha = 0.5; ctx.beginPath(); ctx.moveTo(50, zero); ctx.lineTo(W - 50, zero); ctx.stroke(); ctx.globalAlpha = 1
  bars.forEach((b, i) => {
    const x = 50 + slot * i + slot * 0.14, w = slot * 0.72
    ctx.fillStyle = IN_COLOR; if (b.inCents) ctx.fillRect(x, zero - 2 - b.inCents / top * tall, w, b.inCents / top * tall)
    ctx.fillStyle = OUT_COLOR; if (b.outCents) ctx.fillRect(x, zero + 2, w, b.outCents / top * tall)
  })
}
