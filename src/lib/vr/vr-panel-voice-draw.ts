// Paints the headset voice plate onto a canvas. The mesh in the scene shows that canvas.
// No DOM, no HTML overlay. Buttons come back as rectangles in canvas pixels.

import { vrVoicePanelClockLabel } from '@/lib/vr/vr-panel-voice'

export const VR_VOICE_PANEL_SIZE = { width: 1280, height: 720 } as const
/** The group name OasisVR raycasts. The headset has no R3F pointer, so the controller ray is the press. */
export const VR_VOICE_PANEL_NAME = 'Oasis VR voice panel'
/** Button rectangles from the last paint, stored on the plate mesh. */
export const VR_VOICE_PLATE_HITS = 'vrVoiceHits'

export type VrVoicePanelHitId = 'record' | 'send-take' | 'keep-take' | 'stop-typing' | 'send-words' | 'close'

export interface VrVoicePanelHit {
  id: VrVoicePanelHitId
  x: number
  y: number
  w: number
  h: number
}

export interface VrVoicePanelDrawInput {
  agentName: string
  /** Whole seconds while a take records. Null when it does not. */
  recordingSeconds: number | null
  waitingMic: boolean
  /** The draft, including the line still being spoken. */
  words: string
  listening: boolean
  settling: boolean
  canSend: boolean
  notice?: string
}

const INK = '#f1f5f9'
const GOLD = '#f1ce86'
const ROSE = '#fda4af'
const QUIET = '#a5b4cc'
const RED = '#f87171'

export function vrVoicePanelButtons(input: VrVoicePanelDrawInput): Array<VrVoicePanelHit & { label: string }> {
  const buttons: Array<VrVoicePanelHit & { label: string }> = []
  let x = 36
  const add = (id: VrVoicePanelHitId, label: string, w: number) => {
    buttons.push({ id, label, x, y: 620, w, h: 72 })
    x += w + 12
  }
  if (input.recordingSeconds !== null) {
    add('send-take', 'Send voice', 240)
    add('keep-take', 'Keep', 160)
  } else if (!input.waitingMic) {
    add('record', 'Record', 200)
  }
  if (input.listening) add('stop-typing', 'Stop typing', 220)
  if (input.canSend) add('send-words', 'Send words', 220)
  add('close', 'Close', 140)
  return buttons
}

export function vrVoicePanelHitAt(hits: readonly VrVoicePanelHit[], x: number, y: number): VrVoicePanelHitId | null {
  for (const hit of hits) {
    if (x >= hit.x && y >= hit.y && x < hit.x + hit.w && y < hit.y + hit.h) return hit.id
  }
  return null
}

/** Canvas y grows downward. A mesh uv has v growing upward, so the caller flips v before this. */
export function vrVoicePanelHitFromUv(hits: readonly VrVoicePanelHit[], u: number, v: number): VrVoicePanelHitId | null {
  return vrVoicePanelHitAt(hits, u * VR_VOICE_PANEL_SIZE.width, (1 - v) * VR_VOICE_PANEL_SIZE.height)
}

/** True when this object is the voice plate or drawn on it. Teleport skips those hits and keeps going. */
export function vrVoicePlateInChain(object: { name: string; parent: { name: string; parent: unknown } | null } | null): boolean {
  for (let node = object; node; node = node.parent as typeof node) {
    if (node.name === VR_VOICE_PANEL_NAME) return true
  }
  return false
}

function fit(ctx: CanvasRenderingContext2D, word: string, maxWidth: number): string[] {
  const parts: string[] = []
  let chunk = word
  while (ctx.measureText(chunk).width > maxWidth && chunk.length > 1) {
    let cut = chunk.length - 1
    while (cut > 1 && ctx.measureText(chunk.slice(0, cut)).width > maxWidth) cut -= 1
    parts.push(chunk.slice(0, cut))
    chunk = chunk.slice(cut)
  }
  parts.push(chunk)
  return parts
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = []
  for (const paragraph of text.split('\n')) {
    let line = ''
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      for (const piece of fit(ctx, word, maxWidth)) {
        const next = line ? `${line} ${piece}` : piece
        if (line && ctx.measureText(next).width > maxWidth) {
          lines.push(line)
          line = piece
        } else line = next
      }
    }
    if (line) lines.push(line)
  }
  return lines.length ? lines : ['']
}

/** Paints the whole plate. Returns the pressable rectangles. */
export function drawVrVoicePanel(ctx: CanvasRenderingContext2D, input: VrVoicePanelDrawInput): { hits: VrVoicePanelHit[] } {
  const W = ctx.canvas.width || VR_VOICE_PANEL_SIZE.width
  const H = ctx.canvas.height || VR_VOICE_PANEL_SIZE.height
  ctx.clearRect(0, 0, W, H)
  ctx.fillStyle = '#0c1628'
  ctx.fillRect(0, 0, W, H)
  ctx.strokeStyle = '#67e8f9'
  ctx.lineWidth = 8
  ctx.strokeRect(8, 8, W - 16, H - 16)

  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.font = 'bold 42px sans-serif'
  ctx.fillStyle = GOLD
  ctx.fillText((input.agentName || 'Agent').slice(0, 40), 48, 72)

  if (input.recordingSeconds !== null) {
    const label = vrVoicePanelClockLabel(input.recordingSeconds)
    ctx.fillStyle = RED
    ctx.beginPath()
    ctx.arc(64, 148, 14, 0, Math.PI * 2)
    ctx.fill()
    ctx.font = 'bold 72px sans-serif'
    ctx.fillStyle = ROSE
    ctx.fillText(label.count, 96, 172)
    const countW = ctx.measureText(label.count).width
    ctx.font = '32px sans-serif'
    ctx.fillStyle = QUIET
    ctx.fillText(label.clock, 96 + countW + 28, 168)
    ctx.font = '24px sans-serif'
    ctx.fillText('Recording', 96, 210)
  } else if (input.waitingMic) {
    ctx.font = 'bold 36px sans-serif'
    ctx.fillStyle = ROSE
    ctx.fillText('Opening the microphone', 48, 168)
  } else {
    ctx.font = '28px sans-serif'
    ctx.fillStyle = QUIET
    ctx.fillText(input.listening ? 'Voice typing is on' : 'A opens this plate and starts voice typing', 48, 160)
  }

  ctx.font = '22px sans-serif'
  ctx.fillStyle = GOLD
  ctx.fillText(input.settling ? 'Last words' : 'Voice typing', 48, 248)

  const words = input.words.trim()
  const body = words || (input.listening ? 'Listening. The words appear as you speak.' : 'The words he speaks show up here.')
  ctx.font = '32px sans-serif'
  ctx.fillStyle = words ? INK : QUIET
  const lines = wrap(ctx, body, W - 96).slice(-8)
  lines.forEach((line, i) => ctx.fillText(line, 48, 300 + i * 38))

  if (input.notice) {
    ctx.font = '22px sans-serif'
    ctx.fillStyle = '#fbbf24'
    ctx.fillText(input.notice.slice(0, 90), 48, 590)
  }

  const buttons = vrVoicePanelButtons(input)
  for (const button of buttons) {
    ctx.fillStyle = button.id === 'send-take' || button.id === 'record' ? '#3f1d24' : '#183b52'
    ctx.fillRect(button.x, button.y, button.w, button.h)
    ctx.strokeStyle = button.id === 'record' || button.id === 'send-take' ? RED : '#67e8f9'
    ctx.lineWidth = 2
    ctx.strokeRect(button.x, button.y, button.w, button.h)
    ctx.font = 'bold 26px sans-serif'
    ctx.fillStyle = INK
    ctx.fillText(button.label, button.x + 16, button.y + 46)
  }
  return { hits: buttons }
}
