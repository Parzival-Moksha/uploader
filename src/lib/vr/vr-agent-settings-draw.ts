// ░▒▓ THE VR AGENT SETTINGS, DRAWN — the desktop's Agent Settings on the agent panel's own square canvas (Hipster, 14 Dec) ▓▒░
// The owner asked for the gear in the agent's header to open this agent's settings, as on the desktop: who it is (role, who you are,
// model and folder), its voice and speed, its avatar. Big step plates (at least 7 cm on the 2.2 m plane) instead of a dropdown, a slider and
// a gallery. Pure drawing: it returns where each plate is (canvas px); OasisVR owns the stores and what a press changes.

import {
  FORGED,
  drawForgedPanel,
  drawGoldRule,
  drawPlate,
  fillSpacedText,
  forgedFont,
  forgedImage,
  wrapCanvasText,
  type PlateKind,
} from '@/lib/ui-kit/forged-canvas'

export type VrAgentSettingsHitId =
  | 'settings-back' | 'settings-close'
  | 'voice-prev' | 'voice-next' | 'speed-down' | 'speed-up' | 'voice-hear'
  | 'avatar-prev' | 'avatar-next' | 'avatar-auto'

export interface VrAgentSettingsHit { id: VrAgentSettingsHitId; x: number; y: number; w: number; h: number }

export interface VrAgentSettingsState {
  agent: { name: string; detail?: string }
  /** The engine's card: 'loading' | 'none' (no card yet) | 'ready'. */
  character: { state: 'loading' | 'none' | 'ready'; role: string; who: string }
  /** Null: this agent's voice is not the Oasis's to set (a session in another window): the section says so. */
  voice: { name: string; sound: string; speed: string; by: 'owner' | 'agent' | 'nobody'; hearing: boolean } | null
  avatar: { name: string; thumb: string | null; picked: boolean }
  notice?: string
  hover?: VrAgentSettingsHitId | null
  pressed?: VrAgentSettingsHitId | null
}

export function drawVrAgentSettings(ctx: CanvasRenderingContext2D, state: VrAgentSettingsState): VrAgentSettingsHit[] {
  const W = ctx.canvas.width, H = ctx.canvas.height
  const u = W / 768
  const hits: VrAgentSettingsHit[] = []
  ctx.save()
  ctx.clearRect(0, 0, W, H)
  ctx.textBaseline = 'alphabetic'
  const box = drawForgedPanel(ctx, 0, 0, W, H, u, { wash: 0.92 })
  const plate = (id: VrAgentSettingsHitId, kind: PlateKind, label: string, x: number, y: number, w: number, h: number, size = 16 * u) => {
    drawPlate(ctx, kind, label, x, y, w, h, u, { hover: state.hover === id, pressed: state.pressed === id, size })
    hits.push({ id, x, y, w, h })
  }
  const heading = (text: string, y: number) => {
    ctx.textAlign = 'left'; ctx.font = forgedFont('title', 18 * u); ctx.fillStyle = FORGED.goldDim
    fillSpacedText(ctx, text.toUpperCase(), box.x, y, 0.1 * 18 * u)
    drawGoldRule(ctx, box.x, y + 7 * u, box.w, u)
  }

  // ── The head: a big Back arrow, the title, the Close X ──
  const headH = 50 * u
  plate('settings-back', 'gold', '← Back', box.x, box.y + 2 * u, 130 * u, 40 * u, 20 * u)
  ctx.textAlign = 'left'; ctx.font = forgedFont('title', 19 * u); ctx.fillStyle = FORGED.gold
  fillSpacedText(ctx, `Settings · ${state.agent.name}`.slice(0, 34), box.x + 148 * u, box.y + 29 * u, 0.06 * 19 * u)
  const right = box.x + box.w
  plate('settings-close', 'silver', '✕', right - 36 * u, box.y + 3 * u, 36 * u, 32 * u, 18 * u)
  let y = box.y + headH + 6 * u

  // ── Character: its role and who it is, and its model and folder ──
  heading('Character', y + 14 * u)
  y += 34 * u
  ctx.textAlign = 'left'
  const body = (text: string, color: string, size: number, maxLines: number) => {
    ctx.font = forgedFont('body', size * u, 600); ctx.fillStyle = color
    for (const line of wrapCanvasText(ctx, text, box.w).slice(0, maxLines)) { ctx.fillText(line, box.x, y + size * u); y += (size + 6) * u }
  }
  if (state.character.state === 'loading') body('Character…', FORGED.bodyDim, 19, 1)
  else if (state.character.state === 'none') body('No card yet: the agent has no session.', FORGED.bodyDim, 19, 1)
  else {
    body(state.character.role ? `Role: ${state.character.role}` : 'Role: not set', state.character.role ? FORGED.body : FORGED.bodyDim, 21, 2)
    body(state.character.who ? `Who: ${state.character.who}` : 'Who you are: not set', state.character.who ? FORGED.body : FORGED.bodyDim, 18, 3)
  }
  if (state.agent.detail) body(state.agent.detail, FORGED.bodyDim, 16, 1)
  y += 20 * u

  // ── Voice: the voice and speed, and a line to hear it ──
  heading('Voice', y + 14 * u)
  y += 36 * u
  if (!state.voice) {
    body('This session runs in another window: its voice is set there.', FORGED.bodyDim, 19, 2)
  } else {
    const rowH = 66 * u, sq = 76 * u
    plate('voice-prev', 'silver', '◀', box.x, y, sq, rowH, 26 * u)
    plate('voice-next', 'silver', '▶', right - sq, y, sq, rowH, 26 * u)
    ctx.textAlign = 'center'
    ctx.font = forgedFont('title', 25 * u); ctx.fillStyle = FORGED.gold
    ctx.fillText(state.voice.name.slice(0, 22), box.x + box.w / 2, y + 29 * u)
    ctx.font = forgedFont('body', 17 * u, 600); ctx.fillStyle = FORGED.bodyDim
    ctx.fillText(state.voice.sound.slice(0, 40), box.x + box.w / 2, y + 54 * u)
    y += rowH + 14 * u
    plate('speed-down', 'silver', '−', box.x, y, sq, rowH, 32 * u)
    plate('speed-up', 'silver', '+', box.x + sq + 170 * u, y, sq, rowH, 32 * u)
    ctx.textAlign = 'center'; ctx.font = forgedFont('plain', 30 * u, 800); ctx.fillStyle = FORGED.body
    ctx.fillText(state.voice.speed, box.x + sq + 85 * u, y + 43 * u)
    plate('voice-hear', 'gold', state.voice.hearing ? 'Playing…' : 'Hear it', box.x + sq * 2 + 220 * u, y, 250 * u, rowH, 24 * u)
    y += rowH + 8 * u
    ctx.textAlign = 'left'; ctx.font = forgedFont('body', 16 * u, 500); ctx.fillStyle = FORGED.bodyDim
    ctx.fillText(state.voice.by === 'owner' ? 'your pick' : state.voice.by === 'agent' ? 'it chose this voice itself; pick another and yours counts' : 'dealt at random until it picks its own, or you do', box.x, y + 16 * u)
    y += 26 * u
  }
  y += 18 * u

  // ── Avatar: the body it wears in the village ──
  heading('Avatar', y + 14 * u)
  y += 38 * u
  const thumb = 132 * u
  ctx.save()
  ctx.fillStyle = '#14161c'; ctx.fillRect(box.x, y, thumb, thumb)
  const image = state.avatar.thumb ? forgedImage(state.avatar.thumb) : null
  if (image && image.naturalWidth) ctx.drawImage(image, box.x, y, thumb, thumb)
  ctx.lineWidth = 2 * u; ctx.strokeStyle = FORGED.goldDim; ctx.strokeRect(box.x, y, thumb, thumb)
  ctx.restore()
  const tx = box.x + thumb + 20 * u
  ctx.textAlign = 'left'; ctx.font = forgedFont('title', 24 * u); ctx.fillStyle = FORGED.gold
  ctx.fillText(state.avatar.name.slice(0, 24), tx, y + 32 * u)
  ctx.font = forgedFont('body', 17 * u, 600); ctx.fillStyle = FORGED.bodyDim
  ctx.fillText(state.avatar.picked ? 'your pick' : 'chosen by the Oasis', tx, y + 56 * u)
  plate('avatar-prev', 'silver', '◀', tx, y + 70 * u, 72 * u, 54 * u, 24 * u)
  plate('avatar-next', 'silver', '▶', tx + 86 * u, y + 70 * u, 72 * u, 54 * u, 24 * u)
  plate('avatar-auto', 'silver', 'Automatic', tx + 176 * u, y + 70 * u, 190 * u, 54 * u, 19 * u)
  y += thumb + 12 * u

  if (state.notice) {
    ctx.textAlign = 'left'; ctx.font = forgedFont('body', 17 * u, 600); ctx.fillStyle = '#fda4af'
    ctx.fillText(state.notice.slice(0, 80), box.x, Math.min(y + 14 * u, box.y + box.h - 4 * u))
  }
  ctx.restore()
  return hits
}
