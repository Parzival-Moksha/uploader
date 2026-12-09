// ░▒▓ THE VR AGENT PANEL, DRAWN — an agent's window in the desktop's forged look, on a canvas for the headset (Hipster, 6 Dec) ▓▒░
// The owner (6 Dec): "yesterday's agent panel that completely got redesigned to this flat, boring, non-interactive,
// super limited agent panel was a big shock for me... the same experience in desktop as on VR." The desktop's agent
// window is a page element (drei Html), which a headset never shows, so it is redrawn here with the forged kit
// (src/lib/ui-kit/forged-canvas.ts): the agent's face and name, its status in the village's colours, the
// conversation (its words, yours, other agents', tool steps as chips), the voice bar, and VR's own buttons
// (VR visionary's control inventory, docs/missions/quest-vr.md).
//
// Split with VR visionary, as for the menu (vr-menu-draw.ts): this file only DRAWS a view model and returns where each
// pressable thing is; OasisVR owns the input, the state and what a press does. vrTranscriptRows turns an agent's log
// into the rows drawn here (pure, tested).

import type { AgentLogEntry } from '@/store/slices/agentEngineSlice'
import {
  FORGED,
  drawForgedPanel,
  drawGoldRule,
  drawPlate,
  fillGoldText,
  fillSpacedText,
  forgedFont,
  forgedImage,
  loadForgedKit,
  wrapCanvasText,
  type PlateKind,
} from '@/lib/ui-kit/forged-canvas'

export type VrTranscriptRow =
  | { kind: 'agent'; who: string; text: string }
  | { kind: 'you'; text: string }
  | { kind: 'other'; who: string; text: string }
  | { kind: 'tool'; text: string; status: 'running' | 'done' | 'error' }
  | { kind: 'decision'; text: string }

export type VrAgentPanelHitId =
  | 'menu' | 'next-agent' | 'voice' | 'vr-walking' | 'close-panel' | 'exit-vr' | 'scroll-up' | 'scroll-down'
  | `draft:${string}`

export interface VrAgentPanelHit { id: VrAgentPanelHitId; x: number; y: number; w: number; h: number }

export interface VrAgentPanelState {
  /** Hosted Oasis: no agent, no voice; the panel shows how to move and the way out. */
  hosted?: boolean
  agent: {
    name: string
    /** The village's word and colour (village-status.ts statusLabel / statusColor). */
    status: string
    statusColor: string
    /** A line under the name: the model, the folder, whatever fits ("Opus 5.5 · af_oasis"). */
    detail?: string
    /** A face picture (same origin), drawn round; the initial stands in without one. */
    face?: string
  } | null
  rows: VrTranscriptRow[]
  /** What the agent is writing right now (its live text), drawn as its last words. */
  live?: string
  /** Canvas pixels scrolled up from the newest line (0 = the newest at the bottom). */
  scroll?: number
  voice?: {
    phase: 'idle' | 'waiting-mic' | 'recording' | 'sending' | 'blocked'
    seconds?: number
    /** Recording from the grip (release sends) or from the panel's button (press Send). */
    origin?: 'grip' | 'panel'
    /** Why voice can't start (the desktop has a recording or a draft), shown under the bar. */
    note?: string
  }
  /** A card waits for the owner; VR shows only that it does (decisions are on the desktop). */
  decision?: string | null
  /** Older desktop takes / drafts, each with its explicit actions (ids come back as `draft:<action id>`). */
  drafts?: { id: string; title: string; actions: { id: string; label: string; kind?: PlateKind }[] }[]
  walking?: boolean
  notice?: string
  hover?: VrAgentPanelHitId | null
  pressed?: VrAgentPanelHitId | null
  /** The hosted panel's lines ("Button: what it does"). */
  controls?: string[]
}

export const VR_AGENT_PANEL_SIZE = { width: 1536, height: 1024 } as const

export function loadVrAgentPanelLook(faces: string[] = [], onReady?: () => void): void {
  loadForgedKit(faces, onReady)
}

/** Strips what a canvas can't show from an agent's words: code fences, emphasis marks, headings, our own tags. */
export function plainAgentText(text: string): string {
  return text
    .replace(/<spoken>([\s\S]*?)<\/spoken>/g, '$1')
    .replace(/<for-owner\s*\/>/g, '')
    .replace(/```[^\n]*\n?/g, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/**
 * The rows of an agent's conversation, oldest first, the last `limit` of them: its own words, yours, other agents'
 * (named), its tool steps (top level only, not its helpers' inner steps), and a waiting decision.
 */
export function vrTranscriptRows(log: readonly AgentLogEntry[], agentName: string, limit = 40): VrTranscriptRow[] {
  const rows: VrTranscriptRow[] = []
  for (const e of log) {
    if (e.type === 'user') {
      if (e.engineNote || !e.text.trim()) continue
      const kind = e.from?.kind
      if (e.scheduled) rows.push({ kind: 'other', who: 'Schedule', text: e.scheduled })
      else if (!kind || kind === 'owner') rows.push({ kind: 'you', text: e.text.trim() })
      else rows.push({ kind: 'other', who: e.from?.name || (kind === 'agent' ? 'An agent' : 'Someone'), text: e.text.trim() })
    } else if (e.type === 'text') {
      if (e.parentToolUseId) continue
      const text = plainAgentText(e.text)
      if (text) rows.push({ kind: 'agent', who: agentName, text })
    } else if (e.type === 'tool') {
      if (e.parentToolUseId) continue
      rows.push({ kind: 'tool', text: e.summary ? `${e.name} · ${e.summary}` : e.name, status: e.status })
    } else if (e.type === 'subagent') {
      rows.push({ kind: 'tool', text: `Helper · ${e.description}`, status: e.status === 'running' ? 'running' : 'done' })
    } else if (e.type === 'decision') {
      if (!e.resolved) rows.push({ kind: 'decision', text: 'A decision waits for you on the desktop.' })
    }
  }
  return rows.slice(-limit)
}

const TOOL_COLOR = { running: '#22c55e', done: 'rgba(239,230,210,0.45)', error: '#ef4444' } as const

/** Paints the agent panel into ctx (its whole canvas). maxScroll: how far `scroll` can go (canvas pixels). */
export function drawVrAgentPanel(ctx: CanvasRenderingContext2D, state: VrAgentPanelState): { hits: VrAgentPanelHit[]; maxScroll: number } {
  const W = ctx.canvas.width, H = ctx.canvas.height
  const u = W / 768
  const hits: VrAgentPanelHit[] = []
  ctx.save()
  ctx.clearRect(0, 0, W, H)
  ctx.textBaseline = 'alphabetic'
  const box = drawForgedPanel(ctx, 0, 0, W, H, u, { wash: 0.92 })
  const plate = (id: VrAgentPanelHitId, kind: PlateKind, label: string, x: number, y: number, w: number, h: number, size = 12 * u) => {
    drawPlate(ctx, kind, label, x, y, w, h, u, { hover: state.hover === id, pressed: state.pressed === id, size })
    hits.push({ id, x, y, w, h })
  }

  // ── The head: face, name, status; Menu and Next agent at the right ──
  const headH = 50 * u
  const agent = state.agent
  const faceR = 21 * u
  const fx = box.x + faceR, fy = box.y + 4 * u + faceR
  ctx.save()
  ctx.beginPath(); ctx.arc(fx, fy, faceR + 2.5 * u, 0, Math.PI * 2)
  ctx.fillStyle = agent?.statusColor ?? FORGED.goldDim
  ctx.shadowColor = agent?.statusColor ?? 'transparent'; ctx.shadowBlur = 10 * u
  ctx.fill()
  ctx.restore()
  ctx.save()
  ctx.beginPath(); ctx.arc(fx, fy, faceR, 0, Math.PI * 2); ctx.clip()
  ctx.fillStyle = '#14161c'; ctx.fillRect(fx - faceR, fy - faceR, faceR * 2, faceR * 2)
  const face = agent?.face ? forgedImage(agent.face) : null
  if (face) {
    const s = Math.min(face.naturalWidth, face.naturalHeight)
    ctx.drawImage(face, (face.naturalWidth - s) / 2, (face.naturalHeight - s) / 2 * 0.6, s, s, fx - faceR, fy - faceR, faceR * 2, faceR * 2)
  } else {
    ctx.font = forgedFont('title', 20 * u); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    ctx.fillStyle = FORGED.gold; ctx.fillText((agent?.name || 'O').slice(0, 1).toUpperCase(), fx, fy + 1 * u)
  }
  ctx.restore()
  ctx.textBaseline = 'alphabetic'
  const nameX = fx + faceR + 14 * u
  ctx.textAlign = 'left'
  ctx.font = forgedFont('title', 19 * u)
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowBlur = 5 * u; ctx.shadowOffsetY = 1.5 * u
  ctx.fillStyle = FORGED.gold
  fillSpacedText(ctx, (agent?.name || 'Oasis · VR').slice(0, 32), nameX, box.y + 20 * u, 0.06 * 19 * u)
  ctx.restore()
  if (agent) {
    ctx.beginPath(); ctx.arc(nameX + 4 * u, box.y + 33 * u, 4 * u, 0, Math.PI * 2); ctx.fillStyle = agent.statusColor; ctx.fill()
    ctx.font = forgedFont('body', 14 * u, 600); ctx.fillStyle = FORGED.body
    const statusText = agent.status
    ctx.fillText(statusText, nameX + 13 * u, box.y + 37 * u)
    if (agent.detail) {
      const sw = ctx.measureText(statusText).width
      ctx.font = forgedFont('body', 13 * u, 500); ctx.fillStyle = FORGED.bodyDim
      ctx.fillText(`· ${agent.detail}`.slice(0, 60), nameX + 13 * u + sw + 8 * u, box.y + 37 * u)
    }
  }
  const right = box.x + box.w
  plate('menu', 'silver', 'Menu', right - 90 * u, box.y + 6 * u, 90 * u, 28 * u)
  if (!state.hosted) plate('next-agent', 'silver', 'Next agent', right - 90 * u - 10 * u - 124 * u, box.y + 6 * u, 124 * u, 28 * u)
  drawGoldRule(ctx, box.x, box.y + headH, box.w, u)
  if (state.notice) {
    ctx.font = forgedFont('body', 12 * u, 600); ctx.textAlign = 'right'
    fillGoldText(ctx, state.notice, right, box.y + headH - 6 * u, u, FORGED.body)
    ctx.textAlign = 'left'
  }

  // ── The foot: voice, walking, close, exit ──
  const footH = 36 * u
  const footY = box.y + box.h - footH
  const voice = state.voice ?? { phase: 'idle' }
  let x = box.x
  if (!state.hosted) {
    const vw = 280 * u
    const seconds = Math.max(0, Math.floor(voice.seconds ?? 0))
    const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
    const label = voice.phase === 'recording' ? `● ${clock}  ${voice.origin === 'panel' ? 'Press to send' : 'Release grip to send'}`
      : voice.phase === 'waiting-mic' ? 'Waiting for the microphone'
      : voice.phase === 'sending' ? 'Sending…'
      : voice.phase === 'blocked' ? 'Voice: see below'
      : 'Hold left grip to talk'
    plate('voice', voice.phase === 'recording' ? 'red' : 'gold', label, x, footY, vw, footH, 13 * u)
    if (voice.phase === 'recording') {
      // A soft red pulse around the bar while it records (the drawing's time, so a redraw each second shows it).
      ctx.save()
      ctx.strokeStyle = `rgba(255,90,60,${0.35 + 0.25 * (seconds % 2)})`; ctx.lineWidth = 2 * u
      ctx.strokeRect(x - 3 * u, footY - 3 * u, vw + 6 * u, footH + 6 * u)
      ctx.restore()
    }
    x += vw + 12 * u
  }
  const small = 112 * u
  plate('vr-walking', 'silver', state.walking === false ? 'Walking: off' : 'Walking: on', x, footY, small + 12 * u, footH)
  x += small + 24 * u
  plate('close-panel', 'silver', 'Close', x, footY, 84 * u, footH)
  plate('exit-vr', 'red', 'Exit VR', right - 104 * u, footY, 104 * u, footH)

  // ── Above the foot: the voice note, a waiting decision, older drafts ──
  let above = footY - 8 * u
  if (voice.note && !state.hosted) {
    ctx.font = forgedFont('body', 13 * u, 600); ctx.fillStyle = '#fda4af'; ctx.textAlign = 'left'
    const lines = wrapCanvasText(ctx, voice.note, box.w).slice(0, 2)
    for (let i = lines.length - 1; i >= 0; i--) { ctx.fillText(lines[i], box.x, above); above -= 15 * u }
    above -= 4 * u
  }
  for (const draft of [...(state.drafts ?? [])].reverse()) {
    const h = 34 * u
    const y = above - h
    ctx.fillStyle = 'rgba(241,220,168,0.07)'; ctx.fillRect(box.x, y, box.w, h)
    ctx.strokeStyle = 'rgba(201,162,86,0.55)'; ctx.lineWidth = 1 * u; ctx.strokeRect(box.x, y, box.w, h)
    ctx.font = forgedFont('body', 14 * u, 600); ctx.fillStyle = FORGED.body; ctx.textAlign = 'left'
    ctx.fillText(draft.title.slice(0, 60), box.x + 10 * u, y + 21 * u)
    let ax = right - 6 * u
    for (const action of [...draft.actions].reverse()) {
      const aw = Math.max(80, action.label.length * 7.5 + 30) * u
      ax -= aw
      plate(`draft:${action.id}`, action.kind ?? 'silver', action.label, ax, y + 4 * u, aw, h - 8 * u, 11 * u)
      ax -= 6 * u
    }
    above = y - 6 * u
  }
  if (state.decision && !state.hosted) {
    const h = 26 * u
    const y = above - h
    const g = ctx.createLinearGradient(box.x, 0, right, 0)
    g.addColorStop(0, 'rgba(245,158,11,0.32)'); g.addColorStop(1, 'rgba(245,158,11,0.06)')
    ctx.fillStyle = g; ctx.fillRect(box.x, y, box.w, h)
    ctx.fillStyle = '#f59e0b'; ctx.fillRect(box.x, y, 3 * u, h)
    ctx.font = forgedFont('body', 14 * u, 700); ctx.fillStyle = '#fcd34d'; ctx.textAlign = 'left'
    ctx.fillText(state.decision.slice(0, 90), box.x + 10 * u, y + 17.5 * u)
    above = y - 6 * u
  }

  // ── The conversation, newest at the bottom, scrolled by `scroll` ──
  const area = { x: box.x, y: box.y + headH + 10 * u, w: box.w - 26 * u, h: above - (box.y + headH + 10 * u) }
  let maxScroll = 0
  if (state.hosted) {
    drawHostedHelp(ctx, state.controls ?? [], area, u)
  } else {
    maxScroll = drawTranscript(ctx, state, area, u)
    // The scroll track and its two arrows at the right edge.
    const tx = right - 18 * u
    const bw = 20 * u
    plate('scroll-up', 'silver', '▲', tx - 1 * u, area.y, bw, 22 * u, 10 * u)
    plate('scroll-down', 'silver', '▼', tx - 1 * u, area.y + area.h - 22 * u, bw, 22 * u, 10 * u)
    const trackY = area.y + 28 * u, trackH = area.h - 56 * u
    ctx.fillStyle = 'rgba(201,162,86,0.18)'; ctx.fillRect(tx + 8 * u, trackY, 2 * u, trackH)
    if (maxScroll > 0) {
      const view = area.h, total = area.h + maxScroll
      const thumbH = Math.max(18 * u, trackH * (view / total))
      const at = Math.min(maxScroll, Math.max(0, state.scroll ?? 0))
      const thumbY = trackY + (trackH - thumbH) * (1 - at / maxScroll)
      ctx.fillStyle = FORGED.goldDim; ctx.fillRect(tx + 6.5 * u, thumbY, 5 * u, thumbH)
    }
  }
  ctx.restore()
  return { hits, maxScroll }
}

interface Laid { kind: VrTranscriptRow['kind']; who?: string; lines: string[]; h: number; status?: 'running' | 'done' | 'error' }

function drawTranscript(ctx: CanvasRenderingContext2D, state: VrAgentPanelState, area: { x: number; y: number; w: number; h: number }, u: number): number {
  const rows: VrTranscriptRow[] = [...state.rows]
  if (state.live?.trim() && state.agent) rows.push({ kind: 'agent', who: state.agent.name, text: plainAgentText(state.live) + ' ▍' })
  if (!rows.length) {
    ctx.font = forgedFont('body', 16 * u, 500); ctx.fillStyle = FORGED.bodyDim; ctx.textAlign = 'center'
    ctx.fillText(state.agent ? 'No messages yet. Hold the left grip and talk.' : 'Point at an agent and press the right trigger.', area.x + area.w / 2, area.y + area.h / 2)
    ctx.textAlign = 'left'
    return 0
  }
  const bodyPx = 15.5 * u, lh = bodyPx * 1.3
  const youW = area.w * 0.78
  const laid: Laid[] = rows.map(row => {
    if (row.kind === 'tool') {
      ctx.font = forgedFont('body', 13 * u, 600)
      const line = wrapCanvasText(ctx, row.text, area.w - 40 * u)[0] ?? ''
      return { kind: 'tool', lines: [line], h: 24 * u, status: row.status }
    }
    if (row.kind === 'decision') return { kind: 'decision', lines: [row.text], h: 24 * u }
    ctx.font = forgedFont('body', bodyPx, 500)
    const width = row.kind === 'you' ? youW - 24 * u : area.w - 8 * u
    const lines = wrapCanvasText(ctx, row.text, width)
    const head = row.kind === 'you' ? 0 : 16 * u
    return { kind: row.kind, who: row.kind === 'you' ? undefined : row.who, lines, h: head + lines.length * lh + (row.kind === 'you' ? 16 * u : 4 * u) }
  })
  const gap = 10 * u
  const total = laid.reduce((s, l) => s + l.h + gap, 0) - gap
  const maxScroll = Math.max(0, total - area.h)
  const scroll = Math.min(maxScroll, Math.max(0, state.scroll ?? 0))
  ctx.save()
  ctx.beginPath(); ctx.rect(area.x - 4 * u, area.y, area.w + 8 * u, area.h); ctx.clip()
  let y = area.y + area.h - total + scroll
  for (const item of laid) {
    if (y + item.h >= area.y && y <= area.y + area.h) drawRow(ctx, item, area, y, u, bodyPx, lh, youW)
    y += item.h + gap
  }
  ctx.restore()
  // Fade the top edge so cut lines don't end hard.
  const fade = ctx.createLinearGradient(0, area.y, 0, area.y + 18 * u)
  fade.addColorStop(0, 'rgba(10,11,15,0.95)'); fade.addColorStop(1, 'rgba(10,11,15,0)')
  ctx.fillStyle = fade; ctx.fillRect(area.x - 4 * u, area.y, area.w + 8 * u, 18 * u)
  return maxScroll
}

function drawRow(ctx: CanvasRenderingContext2D, item: Laid, area: { x: number; w: number }, y: number, u: number, bodyPx: number, lh: number, youW: number) {
  ctx.textAlign = 'left'
  if (item.kind === 'tool') {
    const color = TOOL_COLOR[item.status ?? 'done']
    ctx.fillStyle = 'rgba(255,255,255,0.04)'; ctx.fillRect(area.x + 14 * u, y, area.w - 14 * u, item.h)
    ctx.fillStyle = 'rgba(201,162,86,0.35)'; ctx.fillRect(area.x + 14 * u, y, 2 * u, item.h)
    ctx.beginPath(); ctx.arc(area.x + 26 * u, y + item.h / 2, 3.5 * u, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill()
    ctx.font = forgedFont('body', 13 * u, 600); ctx.fillStyle = 'rgba(239,230,210,0.66)'
    ctx.fillText(item.lines[0], area.x + 36 * u, y + item.h / 2 + 4.5 * u)
    return
  }
  if (item.kind === 'decision') {
    ctx.fillStyle = 'rgba(245,158,11,0.14)'; ctx.fillRect(area.x, y, area.w, item.h)
    ctx.font = forgedFont('body', 14 * u, 700); ctx.fillStyle = '#fcd34d'
    ctx.fillText(item.lines[0], area.x + 10 * u, y + item.h / 2 + 5 * u)
    return
  }
  if (item.kind === 'you') {
    // Yours: a warm inset block at the right, as the desktop sets the owner's words apart.
    const widest = Math.max(...item.lines.map(l => { ctx.font = forgedFont('body', bodyPx, 500); return ctx.measureText(l).width }))
    const bw = Math.min(youW, widest + 24 * u)
    const bx = area.x + area.w - bw
    ctx.fillStyle = 'rgba(241,220,168,0.10)'; ctx.fillRect(bx, y, bw, item.h)
    ctx.fillStyle = 'rgba(241,220,168,0.55)'; ctx.fillRect(bx + bw - 2 * u, y, 2 * u, item.h)
    ctx.font = forgedFont('body', bodyPx, 500); ctx.fillStyle = '#fff6df'
    item.lines.forEach((l, i) => { if (l) ctx.fillText(l, bx + 12 * u, y + 8 * u + bodyPx * 0.95 + i * lh) })
    return
  }
  ctx.font = forgedFont('title', 10 * u, 700)
  ctx.fillStyle = item.kind === 'agent' ? FORGED.goldDeep : '#a5b4fc'
  fillSpacedText(ctx, (item.who || '').toUpperCase(), area.x, y + 11 * u, 0.1 * 10 * u)
  ctx.font = forgedFont('body', bodyPx, 500); ctx.fillStyle = item.kind === 'agent' ? FORGED.body : 'rgba(239,230,210,0.78)'
  item.lines.forEach((l, i) => { if (l) ctx.fillText(l, area.x, y + 16 * u + bodyPx * 0.95 + i * lh) })
}

function drawHostedHelp(ctx: CanvasRenderingContext2D, controls: string[], area: { x: number; y: number; w: number; h: number }, u: number) {
  ctx.font = forgedFont('body', 16 * u, 500); ctx.fillStyle = FORGED.body; ctx.textAlign = 'left'
  let y = area.y + 22 * u
  ctx.fillText('Explore this world in VR. Talking to agents is in your own Oasis, on your computer.', area.x, y)
  y += 30 * u
  for (const line of controls) {
    const at = line.indexOf(':')
    ctx.font = forgedFont('title', 10.5 * u, 700)
    fillGoldText(ctx, at > 0 ? line.slice(0, at) : line, area.x, y, u)
    ctx.font = forgedFont('body', 14 * u, 500); ctx.fillStyle = FORGED.body
    if (at > 0) ctx.fillText(line.slice(at + 1).trim(), area.x + 170 * u, y)
    y += 24 * u
  }
}
