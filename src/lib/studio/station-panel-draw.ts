// ░▒▓ A STUDIO STATION'S PANEL, DRAWN IN THE SCENE — the forged kit on a canvas (Hipster, 6 Dec) ▓▒░
// The owner (6 Dec 14:27, via Anorak): the Studio's panels are "a big no" as HTML: close up they turn into page
// elements burning through the scene, "graphically doomed". They get drawn in the scene with the same kit as the shared
// VR agent window: one panel look for the desktop and the headset. Debugger builds them (a plane with this canvas as
// its texture, his raycast), Architect has the stations and their contents (his mock, docs/missions/
// studio-panel-mock.html: title, the explainer plaque, a show tag, a mode row, then the body), the look is this file:
// the forged frame and page (src/lib/ui-kit/forged-canvas.ts), the explainer on a parchment plaque in ink, chips on
// the kit's plates with the station's accent for the chosen one, the accent on the edge (glowing in reach).
//
// Pure drawing of a view model the caller fills from the station model (src/lib/studio/station-panel.ts: readPanel,
// modesFor, panelLine, msOf, chipWord ...). Returns the canvas size it needs (stationPanelHeight) and the press
// rectangles; nothing here reads the store or the station files.

import {
  FORGED,
  drawForgedPanel,
  drawNineSlice,
  drawPlate,
  fillGoldText,
  fillSpacedText,
  forgedFont,
  forgedImage,
  loadForgedKit,
  wrapCanvasText,
} from '@/lib/ui-kit/forged-canvas'

/** The canvas is 1120 px wide for a 1.4 m panel (800 px a metre); u = 2 canvas px per mock CSS px. */
export const STATION_PANEL_WIDTH = 1120
export const STATION_PANEL_PX_PER_M = 800

const PARCHMENT = '/ui/rail/parchment-gold.png'

export type StationPanelHitId = string // 'mode:<mode>' | 'count:up' | 'count:down' | 'from:up' ... | 'choice:<d>' | 'level:<l>' | 'auto' | 'ms:up' | 'ms:down' | 'hear' | 'show:<id>'
export interface StationPanelHit { id: StationPanelHitId; x: number; y: number; w: number; h: number }

export interface StationPanelView {
  title: string
  /** Tyler's line for the station (stationExplain). */
  explain: string
  accent: string
  /** The show this setting belongs to: its word and colour (a small tag by the title). */
  show?: { label: string; color: string }
  /** 'works' draws the controls; 'soon' the one word big; 'locked' says what it needs. */
  status: 'works' | 'soon' | 'locked' | 'always'
  /** The line under SOON / always ("Turns speech into the words..."); for locked, the key it needs in Tyler's words
   *  ('ElevenLabs key', 'Hugging Face token', 'an image key'). */
  statusLine?: string
  kind: 'count' | 'choice' | 'level'
  /** The mode row (modesFor), and the current mode. */
  modes: Array<'off' | 'auto' | 'on' | 'count' | 'range'>
  mode: 'off' | 'auto' | 'on' | 'count' | 'range'
  count?: number
  from?: number
  to?: number
  /** Chips or level steps: the stored detail and its word (chipWord). */
  details?: Array<{ id: string; word: string }>
  choice?: string | null
  /** A level in milliseconds (Pacing): its number and line replace the bars' height meaning. */
  ms?: { value: number }
  /** The line under the body (panelLine / msLine). */
  line?: string
  /** The HEAR row's words ('▶ HEAR KARAOKE', '■ STOP KARAOKE'), absent when the station has no preview. */
  hear?: { label: string; playing: boolean }
  /** Walked up to it: the accent edge glows. */
  inReach?: boolean
  /** The foot's two hints ('click or tap', '▲ ▼ keys too'). */
  foot?: [string, string]
  hover?: StationPanelHitId | null
  pressed?: StationPanelHitId | null
}

export function loadStationPanelLook(onReady?: () => void): void {
  loadForgedKit([PARCHMENT], onReady)
}

const MODE_WORD = { off: 'OFF', auto: 'AUTO', on: 'ON', count: 'COUNT', range: 'RANGE' } as const

// Heights of the parts, in mock CSS px (×u on the canvas).
const H = { top: 54, title: 58, plaqueLine: 22, plaquePad: 22, gap: 14, modes: 50, chipRow: 50, count: 150, range: 84, level: 140, auto: 46, ms: 96, hear: 46, line: 26, foot: 30, bottom: 40, soon: 96, status: 40 }

/** Lines the explainer plaque wraps to (by length: about 46 characters a line at its size). */
/** A count in count mode shows its line as the number's unit, right under it. */
function countUnit(view: StationPanelView): boolean {
  return view.kind === 'count' && view.mode === 'count'
}

function plaqueLines(explain: string): number {
  return Math.max(1, Math.ceil(explain.length / 46))
}

/** The canvas height (px) a view needs, so the caller sizes its plane: height / STATION_PANEL_PX_PER_M metres. Pure. */
export function stationPanelHeight(view: StationPanelView): number {
  const u = STATION_PANEL_WIDTH / 560
  let h = H.top + H.title + plaqueLines(view.explain) * H.plaqueLine + H.plaquePad + H.gap
  if (view.status === 'soon') h += H.soon + H.status
  else if (view.status === 'locked') h += 176
  else if (view.status !== 'works') h += H.status * 2
  else {
    if (view.modes.length) h += H.modes + H.gap
    if (view.kind === 'count') h += view.mode === 'count' ? H.count : view.mode === 'range' ? H.range : H.line
    else if (view.kind === 'level') h += view.ms ? H.ms : H.level + H.gap + H.auto
    else if (view.mode === 'on' && view.details?.length) h += Math.ceil(view.details.length / 3) * H.chipRow + H.gap
    // A count's line is its unit, drawn under the number inside H.count (Architect: 'shorts per video' came twice).
    if (view.line && !countUnit(view)) h += H.line
    if (view.hear) h += H.hear + H.gap
  }
  // No foot, no room for one (Architect: Captions had ~120 px of empty page under its chips).
  h += (view.foot ? H.foot : 0) + H.bottom
  return Math.round(h * u)
}

/** Paints the panel into ctx (its whole canvas: STATION_PANEL_WIDTH x stationPanelHeight) and returns the press rectangles. */
export function drawStationPanel(ctx: CanvasRenderingContext2D, view: StationPanelView): { hits: StationPanelHit[] } {
  const W = ctx.canvas.width, Hc = ctx.canvas.height
  const u = W / 560
  const hits: StationPanelHit[] = []
  ctx.save()
  ctx.clearRect(0, 0, W, Hc)
  ctx.textBaseline = 'alphabetic'
  // Bronze, not cold iron: the Studio is walnut, brass and a warm sunset (Architect).
  const box = drawForgedPanel(ctx, 0, 0, W, Hc, u, { wash: 0.9, pad: 18, tone: 'bronze' })

  // The station's accent on the edge: the first thing seen from 15 m (Architect), so a thick band, glowing in reach;
  // a locked station's band dims to 0.4 and never glows.
  const locked = view.status === 'locked'
  ctx.save()
  ctx.strokeStyle = view.accent
  ctx.globalAlpha = locked ? 0.4 : view.inReach ? 1 : 0.8
  // Thin at rest, thick and glowing in reach, so stepping into reach is a visible change (Architect).
  ctx.lineWidth = (view.inReach && !locked ? 7 : 3) * u
  if (view.inReach && !locked) { ctx.shadowColor = view.accent; ctx.shadowBlur = 24 * u }
  ctx.strokeRect(box.x - 10 * u, box.y - 8 * u, box.w + 20 * u, box.h + 14 * u)
  ctx.restore()

  const plate = (id: string, label: string, x: number, y: number, w: number, h: number, on: boolean, size = 15 * u) => {
    const hover = view.hover === id, pressed = view.pressed === id
    const dy = pressed ? 2 * u : 0
    if (on) {
      // The chosen one IS the station's colour (Architect: the accent marks the pick, seen across the room): a solid
      // accent face with a brass rim and its glow, dark letters on it.
      ctx.save()
      ctx.shadowColor = view.accent; ctx.shadowBlur = 20 * u
      ctx.fillStyle = view.accent
      roundRect(ctx, x, y + dy, w, h, 7 * u); ctx.fill()
      ctx.shadowBlur = 0
      ctx.strokeStyle = '#f1dca8'; ctx.lineWidth = 2.5 * u; ctx.stroke()
      ctx.restore()
    } else {
      drawPlate(ctx, 'silver', '', x, y, w, h, u, { hover, pressed })
    }
    ctx.save()
    // Chips and values in the heavy plain face: serif caps at chip size turn to mush at 3-4 m (Architect).
    ctx.font = forgedFont('plain', size, 700); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    if (!on) { ctx.shadowColor = 'rgba(0,0,0,0.95)'; ctx.shadowBlur = 4 * u; ctx.shadowOffsetY = 1 * u }
    ctx.fillStyle = on ? '#1b1410' : hover ? '#fff3cf' : '#f3e6c8'
    fillSpacedText(ctx, label, x + w / 2, y + h / 2 + 1.5 * u + dy, 0.06 * size)
    ctx.restore()
    hits.push({ id, x, y, w, h })
  }

  // ── Title, show tag ──
  let y = box.y + 30 * u
  ctx.textAlign = 'center'
  ctx.font = forgedFont('title', 34 * u, 700)
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowBlur = 8 * u; ctx.shadowOffsetY = 2 * u
  ctx.fillStyle = FORGED.gold
  fillSpacedText(ctx, view.title.toUpperCase(), W / 2, y + 8 * u, 0.12 * 34 * u)
  ctx.restore()
  if (view.show) {
    ctx.font = forgedFont('title', 10 * u, 700)
    const tw = ctx.measureText(view.show.label.toUpperCase()).width + 18 * u
    const tx = box.x + box.w - tw, ty = box.y - 4 * u
    ctx.save()
    ctx.fillStyle = 'rgba(8,9,13,0.8)'; ctx.strokeStyle = view.show.color; ctx.lineWidth = 1.5 * u
    roundRect(ctx, tx, ty, tw, 20 * u, 10 * u); ctx.fill(); ctx.stroke()
    ctx.fillStyle = view.show.color; ctx.textAlign = 'center'
    ctx.fillText(view.show.label.toUpperCase(), tx + tw / 2, ty + 14 * u)
    ctx.restore()
  }
  y += H.title * u - 30 * u

  // ── The explainer plaque: parchment, ink ──
  const lines = plaqueLines(view.explain)
  const ph = (lines * H.plaqueLine + H.plaquePad) * u
  const parchment = forgedImage(PARCHMENT)
  if (parchment) drawNineSlice(ctx, parchment, [62, 62, 62, 62], [12 * u, 12 * u, 12 * u, 12 * u], box.x, y, box.w, ph, true)
  else { ctx.fillStyle = '#d6bb82'; ctx.fillRect(box.x, y, box.w, ph) }
  ctx.font = forgedFont('body', 17 * u, 700); ctx.fillStyle = '#3f270c'; ctx.textAlign = 'center'
  const wrapped = wrapCanvasText(ctx, view.explain, box.w - 36 * u)
  const lh = H.plaqueLine * u
  const top = y + ph / 2 - ((wrapped.length - 1) * lh) / 2 + 6 * u
  wrapped.forEach((l, i) => ctx.fillText(l, W / 2, top + i * lh))
  y += ph + H.gap * u

  if (view.status === 'soon') {
    ctx.font = forgedFont('title', 64 * u, 700); ctx.textAlign = 'center'
    ctx.save(); ctx.shadowColor = view.accent; ctx.shadowBlur = 18 * u; ctx.fillStyle = view.accent
    fillSpacedText(ctx, 'SOON', W / 2, y + 70 * u, 0.1 * 64 * u); ctx.restore()
    y += H.soon * u
    statusText(ctx, view.statusLine ?? '', W / 2, y + 22 * u, box.w, u)
  } else if (locked) {
    // A key this person hasn't given (Tyler's per-person keys, Architect): NEEDS / A KEY large, the key's name, press F.
    ctx.font = forgedFont('plain', 48 * u, 700); ctx.textAlign = 'center'
    fillGoldText(ctx, 'NEEDS', W / 2, y + 50 * u, u, '#f3e6c8')
    fillGoldText(ctx, 'A KEY', W / 2, y + 102 * u, u, '#f3e6c8')
    statusText(ctx, view.statusLine ?? '', W / 2, y + 136 * u, box.w, u)
    ctx.font = forgedFont('plain', 14 * u, 700); ctx.fillStyle = FORGED.bodyDim
    ctx.fillText('press F', W / 2, y + 162 * u)
  } else if (view.status === 'always') {
    ctx.font = forgedFont('plain', 30 * u, 700); ctx.textAlign = 'center'
    fillGoldText(ctx, 'ALWAYS ON', W / 2, y + 36 * u, u, '#86efac')
    statusText(ctx, view.statusLine ?? '', W / 2, y + 68 * u, box.w, u)
  } else {
    // ── Mode row ──
    if (view.modes.length) {
      const n = view.modes.length, gap = 10 * u
      const w = (box.w - gap * (n - 1)) / n
      view.modes.forEach((m, i) => plate(`mode:${m}`, MODE_WORD[m], box.x + i * (w + gap), y, w, H.modes * u, view.mode === m))
      y += (H.modes + H.gap) * u
    }
    // ── Body ──
    if (view.kind === 'count') {
      if (view.mode === 'count') {
        const aw = 96 * u, ah = 96 * u
        plate('count:down', '▼', box.x, y + 14 * u, aw, ah, false, 30 * u)
        plate('count:up', '▲', box.x + box.w - aw, y + 14 * u, aw, ah, false, 30 * u)
        ctx.font = forgedFont('plain', 112 * u, 700); ctx.textAlign = 'center'
        ctx.save(); ctx.shadowColor = view.accent; ctx.shadowBlur = 22 * u; ctx.fillStyle = '#fff1d6'
        ctx.fillText(String(view.count ?? 0), W / 2, y + 100 * u); ctx.restore()
        if (view.line) {
          ctx.font = forgedFont('body', 18 * u, 700); ctx.fillStyle = FORGED.body
          ctx.fillText(view.line, W / 2, y + 136 * u)
        }
        y += H.count * u
      } else if (view.mode === 'range') {
        const half = (box.w - 40 * u) / 2
        const stepper = (end: 'from' | 'to', x: number, value: number) => {
          const bw = 54 * u, bh = 54 * u
          plate(`${end}:down`, '▼', x, y + 8 * u, bw, bh, false, 20 * u)
          plate(`${end}:up`, '▲', x + half - bw, y + 8 * u, bw, bh, false, 20 * u)
          ctx.font = forgedFont('plain', 50 * u, 700); ctx.textAlign = 'center'; ctx.fillStyle = '#fff1d6'
          ctx.fillText(String(value), x + half / 2, y + 52 * u)
        }
        stepper('from', box.x, view.from ?? 1)
        ctx.font = forgedFont('body', 20 * u, 700); ctx.textAlign = 'center'; ctx.fillStyle = FORGED.body
        ctx.fillText('to', W / 2, y + 44 * u)
        stepper('to', box.x + half + 40 * u, view.to ?? 1)
        y += H.range * u
      }
    } else if (view.kind === 'level' && view.ms) {
      const aw = 80 * u
      plate('ms:down', '▼', box.x, y + 8 * u, aw, aw, false, 26 * u)
      plate('ms:up', '▲', box.x + box.w - aw, y + 8 * u, aw, aw, false, 26 * u)
      ctx.font = forgedFont('plain', 64 * u, 700); ctx.textAlign = 'center'
      ctx.save(); ctx.shadowColor = view.accent; ctx.shadowBlur = 16 * u; ctx.fillStyle = '#fff1d6'
      ctx.fillText(`${view.ms.value} ms`, W / 2, y + 66 * u); ctx.restore()
      y += H.ms * u
    } else if (view.kind === 'level') {
      // Bars: off, then each level taller than the last; AUTO apart under them, dashed.
      const steps = [{ id: 'off', word: 'OFF' }, ...(view.details ?? [])]
      const n = steps.length, gap = 10 * u
      const w = (box.w - gap * (n - 1)) / n
      const base = y + H.level * u
      steps.forEach((s, i) => {
        const h = H.level * u * (0.34 + (0.66 * i) / Math.max(1, n - 1))
        const on = s.id === 'off' ? view.mode === 'off' : view.mode === 'on' && view.choice === s.id
        plate(s.id === 'off' ? 'level:off' : `level:${s.id}`, s.word.toUpperCase(), box.x + i * (w + gap), base - h, w, h, on, 14 * u)
      })
      y += (H.level + H.gap) * u
      const id = 'auto', on = view.mode === 'auto'
      ctx.save()
      ctx.setLineDash([8 * u, 6 * u]); ctx.lineWidth = 2 * u
      ctx.strokeStyle = on ? view.accent : 'rgba(241,220,168,0.55)'
      if (on) { ctx.shadowColor = view.accent; ctx.shadowBlur = 12 * u }
      ctx.fillStyle = view.hover === id ? 'rgba(241,220,168,0.10)' : 'rgba(8,9,13,0.45)'
      ctx.fillRect(box.x, y, box.w, H.auto * u); ctx.strokeRect(box.x, y, box.w, H.auto * u)
      ctx.restore()
      ctx.font = forgedFont('plain', 16 * u, 700); ctx.textAlign = 'center'
      fillGoldText(ctx, 'AUTO · TYLER DECIDES', W / 2, y + H.auto * u / 2 + 5 * u, u, on ? '#fff6df' : FORGED.gold)
      hits.push({ id, x: box.x, y, w: box.w, h: H.auto * u })
      y += H.auto * u
    } else if (view.mode === 'on' && view.details?.length) {
      const cols = 3, gap = 10 * u
      const w = (box.w - gap * (cols - 1)) / cols
      view.details.forEach((d, i) => {
        const row = Math.floor(i / cols), inRow = Math.min(cols, view.details!.length - row * cols)
        const left = box.x + (box.w - (w * inRow + gap * (inRow - 1))) / 2
        plate(`choice:${d.id}`, d.word.toUpperCase(), left + (i % cols) * (w + gap), y + row * H.chipRow * u, w, (H.chipRow - 8) * u, view.choice === d.id, 14 * u)
      })
      y += (Math.ceil(view.details.length / cols) * H.chipRow + H.gap) * u
    }
    if (view.line && !countUnit(view)) {
      ctx.font = forgedFont('body', 18 * u, 700); ctx.textAlign = 'center'; ctx.fillStyle = FORGED.body
      ctx.fillText(view.line, W / 2, y + 18 * u)
      y += H.line * u
    }
    if (view.hear) {
      plate('hear', view.hear.label, box.x, y, box.w, H.hear * u, view.hear.playing, 15 * u)
      y += (H.hear + H.gap) * u
    }
  }

  // ── Foot ──
  if (view.foot) {
    const fy = box.y + box.h - 6 * u
    ctx.font = forgedFont('body', 14 * u, 700); ctx.fillStyle = FORGED.bodyDim
    ctx.textAlign = 'left'; ctx.fillText(view.foot[0], box.x, fy)
    ctx.textAlign = 'right'; ctx.fillText(view.foot[1], box.x + box.w, fy)
  }
  ctx.restore()
  return { hits }
}

function statusText(ctx: CanvasRenderingContext2D, text: string, cx: number, y: number, w: number, u: number) {
  if (!text) return
  ctx.font = forgedFont('body', 18 * u, 700); ctx.textAlign = 'center'; ctx.fillStyle = FORGED.body
  wrapCanvasText(ctx, text, w).slice(0, 2).forEach((l, i) => ctx.fillText(l, cx, y + i * 22 * u))
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

// ── The show switch: the wide gate over the runner ──

export interface ShowSwitchView {
  shows: Array<{ id: string; label: string; color: string }>
  current: string
  explain: string
  inReach?: boolean
  foot?: [string, string]
  hover?: string | null
  pressed?: string | null
}

export const SHOW_SWITCH_WIDTH = 1800 // 2.25 m at 800 px a metre

export function showSwitchHeight(view: ShowSwitchView): number {
  const u = SHOW_SWITCH_WIDTH / 900
  return Math.round((H.top + H.title + plaqueLines(view.explain) * 0.6 * H.plaqueLine + H.plaquePad + H.gap + 120 + Math.ceil(view.shows.length / 3) * 64 + H.foot + H.bottom) * u)
}

/** The show switch: the current show huge in its colour, every show a chip in its own colour. Hits: 'show:<id>'. */
export function drawShowSwitch(ctx: CanvasRenderingContext2D, view: ShowSwitchView): { hits: StationPanelHit[] } {
  const current = view.shows.find(s => s.id === view.current) ?? view.shows[0]
  const accent = current?.color ?? FORGED.gold
  const W = ctx.canvas.width, Hc = ctx.canvas.height
  const u = W / 900
  const hits: StationPanelHit[] = []
  ctx.save()
  ctx.clearRect(0, 0, W, Hc)
  const box = drawForgedPanel(ctx, 0, 0, W, Hc, u, { wash: 0.9, pad: 18 })
  ctx.save()
  ctx.strokeStyle = accent; ctx.globalAlpha = view.inReach ? 0.95 : 0.5; ctx.lineWidth = (view.inReach ? 3 : 2) * u
  if (view.inReach) { ctx.shadowColor = accent; ctx.shadowBlur = 18 * u }
  ctx.strokeRect(box.x - 10 * u, box.y - 8 * u, box.w + 20 * u, box.h + 14 * u)
  ctx.restore()
  let y = box.y + 38 * u
  ctx.textAlign = 'center'
  ctx.font = forgedFont('title', 34 * u, 700)
  ctx.fillStyle = FORGED.gold
  fillSpacedText(ctx, 'THE SHOW', W / 2, y, 0.12 * 34 * u)
  y += 24 * u
  const parchment = forgedImage(PARCHMENT)
  ctx.font = forgedFont('body', 17 * u, 700)
  const wrapped = wrapCanvasText(ctx, view.explain, box.w - 36 * u)
  const ph = (wrapped.length * H.plaqueLine + H.plaquePad) * u
  if (parchment) drawNineSlice(ctx, parchment, [62, 62, 62, 62], [12 * u, 12 * u, 12 * u, 12 * u], box.x, y, box.w, ph, true)
  ctx.fillStyle = '#3f270c'
  wrapped.forEach((l, i) => ctx.fillText(l, W / 2, y + ph / 2 - ((wrapped.length - 1) * H.plaqueLine * u) / 2 + 6 * u + i * H.plaqueLine * u))
  y += ph + 20 * u
  ctx.font = forgedFont('title', 84 * u, 700)
  ctx.save(); ctx.shadowColor = accent; ctx.shadowBlur = 26 * u; ctx.fillStyle = '#fff1d6'
  fillSpacedText(ctx, (current?.label ?? '').toUpperCase(), W / 2, y + 80 * u, 0.04 * 84 * u)
  ctx.restore()
  y += 110 * u
  const cols = 3, gap = 12 * u
  const w = (box.w - gap * (cols - 1)) / cols
  view.shows.forEach((s, i) => {
    const row = Math.floor(i / cols), inRow = Math.min(cols, view.shows.length - row * cols)
    const left = box.x + (box.w - (w * inRow + gap * (inRow - 1))) / 2
    const x = left + (i % cols) * (w + gap), cy = y + row * 64 * u, h = 52 * u
    const on = s.id === view.current, id = `show:${s.id}`
    if (on) { ctx.save(); ctx.shadowColor = s.color; ctx.shadowBlur = 16 * u; ctx.fillStyle = s.color; ctx.globalAlpha = 0.85; ctx.fillRect(x + 4 * u, cy + 5 * u, w - 8 * u, h - 10 * u); ctx.restore() }
    drawPlate(ctx, on ? 'gold' : 'silver', '', x, cy, w, h, u, { hover: view.hover === id, pressed: view.pressed === id })
    ctx.save(); ctx.font = forgedFont('title', 16 * u, 700); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    ctx.shadowColor = '#000'; ctx.shadowBlur = 4 * u
    ctx.fillStyle = on ? '#fff6df' : s.color
    fillSpacedText(ctx, s.label.toUpperCase(), x + w / 2, cy + h / 2 + 1.5 * u, 0.08 * 16 * u)
    ctx.restore()
    hits.push({ id, x, y: cy, w, h })
  })
  if (view.foot) {
    const fy = box.y + box.h - 6 * u
    ctx.font = forgedFont('body', 14 * u, 700); ctx.fillStyle = FORGED.bodyDim
    ctx.textAlign = 'left'; ctx.fillText(view.foot[0], box.x, fy)
    ctx.textAlign = 'right'; ctx.fillText(view.foot[1], box.x + box.w, fy)
  }
  ctx.restore()
  return { hits }
}
