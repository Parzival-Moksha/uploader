// The floating "REC -> <Agent> 0:14 [Send] [Keep]" pill (Hipster, 14 Dec): a Voice Message take stays alive while the agent panel is closed
// (X or B hide the panel; Wizard's round 4), and this small plate rides in the lower view so the take can still be sent or kept while walking.
// Pure drawing: it returns where the two plates are (canvas px); OasisVR owns the input and gives them the panel's own send-voice and
// stop-voice keys and handlers, so a press means exactly what it means on the panel.

import { FORGED, drawPlate, fillSpacedText, forgedFont, type PlateKind } from '@/lib/ui-kit/forged-canvas'

export const VR_REC_PILL_SIZE = { width: 1024, height: 256 } as const
/** Metres: 0.9 x 0.225 at about 1.25 m in front of the eyes, so a 2 cm letter reads at arm's length. */
export const VR_REC_PILL_WORLD = { width: 0.9, height: 0.225 } as const

export type VrRecPillHitId = 'open-recording' | 'send-voice' | 'stop-voice'
export interface VrRecPillHit { id: VrRecPillHitId; x: number; y: number; w: number; h: number }
export interface VrRecPillState {
  agentName: string
  /** 'recording' = a live take (Send, Keep); 'waiting-mic' = the microphone is not ready yet (Cancel only). */
  phase: 'recording' | 'waiting-mic'
  seconds: number
  hover?: VrRecPillHitId | null
  pressed?: VrRecPillHitId | null
}

export function vrRecClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds || 0))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function drawVrRecPill(ctx: CanvasRenderingContext2D, state: VrRecPillState): VrRecPillHit[] {
  const W = ctx.canvas.width, H = ctx.canvas.height
  const u = W / 768
  const hits: VrRecPillHit[] = []
  ctx.save()
  ctx.clearRect(0, 0, W, H)
  const r = H / 2 - 3 * u
  // the body: a dark rounded bar with a gold edge
  ctx.beginPath()
  ctx.roundRect(3 * u, 3 * u, W - 6 * u, H - 6 * u, r)
  ctx.fillStyle = 'rgba(8,9,13,0.94)'; ctx.fill()
  ctx.lineWidth = 3 * u; ctx.strokeStyle = state.hover === 'open-recording' ? FORGED.gold : FORGED.goldDim; ctx.stroke()
  const live = state.phase === 'recording'
  // the red dot, pulsing with the clock's second
  const dotX = 54 * u, dotY = H / 2
  ctx.beginPath(); ctx.arc(dotX, dotY, 15 * u, 0, Math.PI * 2)
  ctx.fillStyle = live ? (Math.floor(state.seconds) % 2 ? '#ff6a4d' : '#e23b2b') : '#8a8f98'
  ctx.shadowColor = live ? 'rgba(255,90,60,0.8)' : 'transparent'; ctx.shadowBlur = 12 * u
  ctx.fill()
  ctx.shadowBlur = 0
  // the label: REC -> name, then the clock (or the wait)
  const textX = 86 * u
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'
  ctx.font = forgedFont('plain', 20 * u, 800); ctx.fillStyle = FORGED.gold
  const name = (state.agentName || 'agent').slice(0, 14)
  fillSpacedText(ctx, `REC → ${name}`, textX, 78 * u, 1 * u)
  ctx.font = forgedFont('plain', 34 * u, 800); ctx.fillStyle = FORGED.body
  ctx.fillText(live ? vrRecClock(state.seconds) : 'Mic…', textX, 136 * u)
  ctx.font = forgedFont('plain', 20 * u, 800)
  ctx.fillStyle = state.pressed === 'open-recording' ? FORGED.body : FORGED.gold
  ctx.fillText('Open', 254 * u, 132 * u)
  hits.push({ id: 'open-recording', x: 24 * u, y: 34 * u, w: 310 * u, h: 124 * u })
  const plate = (id: VrRecPillHitId, kind: PlateKind, label: string, x: number, w: number, size: number) => {
    const y = H / 2 - 40 * u, h = 80 * u
    drawPlate(ctx, kind, label, x, y, w, h, u, { hover: state.hover === id, pressed: state.pressed === id, size })
    hits.push({ id, x, y, w, h })
  }
  if (live) {
    plate('send-voice', 'red', 'Send', 360 * u, 210 * u, 26 * u)
    plate('stop-voice', 'silver', 'Keep', 586 * u, 150 * u, 24 * u)
  } else {
    plate('stop-voice', 'silver', 'Cancel', 500 * u, 236 * u, 24 * u)
  }
  ctx.restore()
  return hits
}
