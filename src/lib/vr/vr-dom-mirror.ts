// An opt-in test: does Chrome paint live page DOM while an immersive session runs? (the owner, 14 Dec: "prove it in ten
// seconds inside Quest Link"). Chrome 157+ has HTML-in-canvas: a <canvas layoutsubtree content="drawable"> whose
// <div drawable> child can be painted into the canvas with ctx.drawElementImage(). We keep such a canvas off screen
// (opacity 0, fixed), tick a clock inside the div from plain JS, copy the painted result onto a texture canvas, and
// count how often the picture really changed. If the clock on the VR plane keeps running in the headset, the live DOM
// reaches VR; if it freezes or stays blank, the status line says which step stopped.

export type DomMirrorState = 'unsupported' | 'waiting' | 'painting' | 'frozen' | 'error'

export interface DomMirrorStatus {
  state: DomMirrorState
  paints: number
  changes: number
  /** Changes between two nonblank frames: the first picture proves nothing, only a picture that then moves does. */
  moved: number
  lastMs: number
  error: string
}

export const DOM_MIRROR_SIZE = { width: 768, height: 432 } as const
/** How long the painted picture may stay the same before the test calls it frozen. */
export const DOM_MIRROR_FROZEN_MS = 1500

type DrawElementContext = CanvasRenderingContext2D & { drawElementImage?: (el: Element, x: number, y: number, w?: number, h?: number) => unknown }

export function domMirrorSupported(proto: object | null | undefined = typeof CanvasRenderingContext2D === 'undefined' ? null : CanvasRenderingContext2D.prototype): boolean {
  return Boolean(proto) && typeof (proto as { drawElementImage?: unknown }).drawElementImage === 'function'
}

const CARD_STYLE = [
  `width:${DOM_MIRROR_SIZE.width}px`, `height:${DOM_MIRROR_SIZE.height}px`, 'box-sizing:border-box', 'padding:36px 44px',
  'background:#1b1209', 'border:6px solid #c9a24a', 'border-radius:22px', 'color:#f3e6c4', 'font:600 30px Georgia, serif',
].join(';')

export class DomMirror {
  readonly canvas: HTMLCanvasElement
  readonly status: DomMirrorStatus = { state: 'waiting', paints: 0, changes: 0, moved: 0, lastMs: 0, error: '' }
  private host: HTMLCanvasElement
  private card: HTMLElement
  private clock: HTMLElement
  private count: HTMLElement
  private signature = ''
  private lit = false
  private moves: number[] = []
  private changedAt = 0
  private firstLitAt = 0
  private startedAt = 0
  private timer: ReturnType<typeof setInterval> | null = null
  private ticks = 0

  constructor(private readonly doc: Document, private readonly now: () => number = () => performance.now()) {
    const make = (tag: string) => doc.createElement(tag)
    this.host = make('canvas') as HTMLCanvasElement
    this.host.width = DOM_MIRROR_SIZE.width; this.host.height = DOM_MIRROR_SIZE.height
    this.host.setAttribute('layoutsubtree', ''); this.host.setAttribute('content', 'drawable')
    this.host.setAttribute('aria-hidden', 'true'); this.host.setAttribute('data-oasis-dom-mirror', '')
    this.host.style.cssText = `position:fixed;left:0;top:0;opacity:0;pointer-events:none;width:${DOM_MIRROR_SIZE.width}px;height:${DOM_MIRROR_SIZE.height}px`
    this.card = make('div'); this.card.setAttribute('drawable', ''); this.card.style.cssText = CARD_STYLE
    const title = make('div'); title.textContent = 'Live page DOM'; title.style.cssText = 'color:#e8c766;letter-spacing:.12em;font-size:26px'
    this.clock = make('div'); this.clock.style.cssText = 'font:700 96px monospace;margin-top:18px'
    this.count = make('div'); this.count.style.cssText = 'margin-top:14px;font-size:26px;color:#b9a77d'
    this.card.append(title, this.clock, this.count); this.host.append(this.card)
    this.canvas = make('canvas') as HTMLCanvasElement
    this.canvas.width = DOM_MIRROR_SIZE.width; this.canvas.height = DOM_MIRROR_SIZE.height
    if (!domMirrorSupported(typeof CanvasRenderingContext2D === 'undefined' ? null : CanvasRenderingContext2D.prototype)) this.status.state = 'unsupported'
  }

  get running(): boolean { return this.timer !== null }

  start(intervalMs = 100): void {
    if (this.timer || this.status.state === 'unsupported') return
    this.doc.body.append(this.host)
    this.startedAt = this.changedAt = this.now(); this.ticks = 0; this.signature = ''; this.lit = false; this.firstLitAt = 0; this.moves = []
    this.status.paints = 0; this.status.changes = 0; this.status.moved = 0; this.status.error = ''; this.status.state = 'waiting'
    this.tick()
    this.timer = setInterval(() => this.tick(), intervalMs)
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    this.host.remove()
  }

  /** One step: change the DOM, ask for a paint, copy what the canvas shows, and count a change when the picture differs. */
  tick(): void {
    const t0 = this.now()
    this.ticks++
    const ms = t0 - this.startedAt
    this.clock.textContent = (ms / 1000).toFixed(1) + ' s'
    this.count.textContent = 'tick ' + this.ticks
    try {
      const hostCtx = this.host.getContext('2d') as DrawElementContext | null
      if (!hostCtx?.drawElementImage) { this.status.state = 'unsupported'; return }
      ;(this.host as HTMLCanvasElement & { requestPaint?: () => void }).requestPaint?.()
      hostCtx.clearRect(0, 0, this.host.width, this.host.height)
      hostCtx.drawElementImage(this.card, 0, 0)
      const ctx = this.canvas.getContext('2d')
      if (!ctx) return
      // Clear first: a transparent or black source must not leave the last clock on the copy.
      ctx.clearRect(0, 0, this.canvas.width, this.canvas.height)
      ctx.drawImage(this.host, 0, 0)
      // A strip across the clock: it differs whenever the digits do.
      const data = ctx.getImageData(40, 120, 460, 110).data
      let sum = 0, lit = 0
      for (let i = 0; i < data.length; i += 4) { const v = data[i] + data[i + 1] + data[i + 2]; sum = (sum * 31 + v) % 1_000_003; if (v > 300) lit++ }
      const sig = sum + ':' + lit
      this.status.paints++; this.status.error = ''
      if (lit === 0) {
        // A blank proves nothing and forgets the motion before it: WORKS needs fresh moving pixels again.
        this.moves = []; this.lit = false; this.signature = ''; this.status.moved = 0
        this.status.state = 'waiting'
        return
      }
      if (sig !== this.signature) {
        // Motion counts only between two nonblank frames: a constant first picture is one change and no proof.
        if (this.lit) this.moves.push(t0)
        this.signature = sig; this.changedAt = t0; this.status.changes++
      }
      if (!this.lit) { this.lit = true; this.firstLitAt = t0; this.changedAt = t0 }
      this.moves = this.moves.filter(at => t0 - at <= DOM_MIRROR_FROZEN_MS)
      this.status.moved = this.moves.length
      this.status.state = this.moves.length >= 2 ? 'painting'
        : t0 - Math.max(this.firstLitAt, this.changedAt) > DOM_MIRROR_FROZEN_MS ? 'frozen' : 'waiting'
    } catch (error) {
      this.status.state = 'error'
      this.status.error = (error instanceof Error ? error.message : String(error)).slice(0, 90)
    } finally {
      this.status.lastMs = this.now() - t0
    }
  }
}

export function domMirrorStatusLine(s: DomMirrorStatus): string {
  const lead = s.state === 'painting' ? 'WORKS: the page DOM is live in the headset'
    : s.state === 'frozen' ? 'FROZEN: painted once, then stopped changing'
    : s.state === 'waiting' ? 'WAITING: no moving picture yet'
    : s.state === 'unsupported' ? 'NO: this browser has no drawElementImage'
    : 'ERROR: ' + s.error
  return `${lead} · ${s.moved} moves / ${s.paints} paints · ${s.lastMs.toFixed(1)} ms`
}
