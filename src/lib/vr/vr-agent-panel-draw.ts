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

import { withoutRawData } from '@/lib/village/raw-data'
import { groupThread } from '@/lib/village/village-thread'
import { talkRowLabel, type TalkMode } from '@/lib/village/village-talk'
import type { AgentLogEntry } from '@/store/slices/agentEngineSlice'
import { vrAttachmentsOf, vrBytes, vrClock, vrFileOpens, vrFileVerb, vrMarkdownBlocks, type VrAttachment, type VrMdBlock } from '@/lib/vr/vr-agent-files'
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

export type VrTranscriptRow = { key?: string } & (
  | { kind: 'agent'; who: string; text: string }
  | { kind: 'you'; text: string }
  | { kind: 'other'; who: string; text: string }
  | { kind: 'tool'; text: string; status: 'running' | 'done' | 'error' }
  | { kind: 'decision'; text: string }
  /** Files the agent sent (SendUserFile): cards you press, as on the desktop. */
  | { kind: 'files'; who: string; files: VrAttachment[]; /** The caption the agent wrote ('' for none). */ text: string }
)

export type VrAgentPanelHitId =
  | 'voice' | 'send-voice' | 'stop-voice' | 'close-panel' | 'open-settings' | 'scroll-up' | 'scroll-down'
  | 'viewer-back' | 'viewer-toggle'
  | `file:${string}`
  | `draft:${string}`

export interface VrAgentPanelRect { x: number; y: number; w: number; h: number }
/** A canvas-pixel rectangle as plane uv (u right, v up, 0..1), for a ray's hit.uv. */
export function vrAgentPanelUv(rect: VrAgentPanelRect, size: { width: number; height: number } = VR_AGENT_PANEL_SIZE): { u0: number; v0: number; u1: number; v1: number } {
  return { u0: rect.x / size.width, u1: (rect.x + rect.w) / size.width, v0: 1 - (rect.y + rect.h) / size.height, v1: 1 - rect.y / size.height }
}

export type VrFileViewer =
  | { kind: 'text'; name: string; text: string | null; error?: string }
  | { kind: 'image'; name: string; image: CanvasImageSource | null; width?: number; height?: number; error?: string }
  | { kind: 'video'; name: string; video: HTMLVideoElement | null; picture: boolean; playing: boolean; seconds: number; length: number; error?: string }

export interface VrAgentPanelHit { id: VrAgentPanelHitId; x: number; y: number; w: number; h: number }

export interface VrAgentPanelState {
  /** Show the Settings plate in the header (an agent is shown, no take is live). */
  settings?: boolean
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
    /** Why voice can't start (the desktop has a recording or a draft), shown under the bar. */
    note?: string
  }
  /** A card waits for the owner; VR shows only that it does (decisions are on the desktop). */
  decision?: string | null
  /** VR drafts belonging to this agent. Each action comes back as `draft:<action id>`. */
  drafts?: { id: string; title: string; actions: { id: string; label: string; kind?: PlateKind }[] }[]
  /** The sound that is loaded: its card shows the playing mark and the clock. */
  playing?: { id: string; playing: boolean; seconds: number; length: number } | null
  /** A file open over the thread (a reader, a picture or a video) with a Back plate; the thread stays where it was. */
  viewer?: VrFileViewer | null
  /** Counts up while something animates (the equaliser, a video's frames), so the drawing changes. */
  tick?: number
  notice?: string
  hover?: VrAgentPanelHitId | null
  pressed?: VrAgentPanelHitId | null
  /** The hosted panel's lines ("Button: what it does"). */
  controls?: string[]
}

/** The agent panel is a square (the owner, 14 Dec, in the headset: bigger and square): this canvas, drawn on a plane of VR_AGENT_PANEL_WORLD metres. */
export const VR_AGENT_PANEL_SIZE = { width: 2048, height: 2048 } as const
export const VR_AGENT_PANEL_WORLD = { width: 2.2, height: 2.2 } as const

export function loadVrAgentPanelLook(faces: string[] = [], onReady?: () => void): void {
  loadForgedKit(faces, onReady)
}

/** Strips what a canvas can't show from an agent's words: code fences, emphasis marks, headings, our own tags. */
export function plainAgentText(text: string): string {
  return text
    .replace(/<spoken>([\s\S]*?)<\/spoken>/g, '$1')
    .replace(/<for-owner\s*\/>/gi, '')
    .replace(/<\/?for-owner>/gi, '')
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
 * The rows of an agent's conversation, oldest first, the last `limit` of them: its own words, yours, its tool steps (top level only,
 * not its helpers' inner steps), and a waiting decision. What other agents, scripts and the schedule say to it is filtered exactly as on
 * the desktop (village-thread.ts groupThread, with the owner's Settings > Agents "talk between agents" mode): folded into one grey row
 * per exchange ('Hustler asked · Tyler answered', 'N between agents'), hidden, or open; a reply the agent marked <for-owner/> stays a
 * full bubble. Finished runs of tool calls fold into one summary row, as on the desktop. `talk` defaults to 'open' (every message).
 */
export function vrTranscriptRows(log: readonly AgentLogEntry[], agentName: string, limit = 40, talk: TalkMode = 'open'): VrTranscriptRow[] {
  const rows: VrTranscriptRow[] = []
  const rowOf = (e: AgentLogEntry): VrTranscriptRow | null => {
    if (e.type === 'user') {
      if (e.engineNote || !e.text.trim()) return null
      const kind = e.from?.kind
      if (e.scheduled) return { kind: 'other', who: 'Schedule', text: e.scheduled }
      if (!kind || kind === 'owner') return { kind: 'you', text: e.text.trim() }
      return { kind: 'other', who: e.from?.name || (kind === 'agent' ? 'An agent' : 'Someone'), text: e.text.trim() }
    }
    if (e.type === 'text') {
      if (e.parentToolUseId) return null
      const text = plainAgentText(e.text)
      return text ? { kind: 'agent', who: agentName, text } : null
    }
    if (e.type === 'tool') {
      if (e.parentToolUseId) return null
      const files = vrAttachmentsOf(e)
      if (files.length) {
        const caption = typeof e.input?.caption === 'string' ? e.input.caption.trim() : ''
        return { kind: 'files', who: agentName, files, text: caption }
      }
      return { kind: 'tool', text: e.summary ? `${e.name} · ${e.summary}` : e.name, status: e.status }
    }
    if (e.type === 'subagent') return { kind: 'tool', text: `Helper · ${e.description}`, status: e.status === 'running' ? 'running' : 'done' }
    if (e.type === 'decision') return e.resolved ? null : { kind: 'decision', text: 'A decision waits for you on the desktop.' }
    return null
  }
  // A helper's inner steps and words are its own (the desktop shows them inside the helper's card): left out before grouping.
  const topLevel = log.filter(e => !((e.type === 'tool' || e.type === 'text') && e.parentToolUseId))
  for (const item of groupThread(topLevel, talk)) {
    if (item.kind === 'talk') { rows.push({ key: item.key, kind: 'tool', text: talkRowLabel(item.turns, agentName), status: 'done' }); continue }
    if (item.kind === 'tools') {
      rows.push({ key: item.key, kind: 'tool', text: item.summary, status: item.failed ? 'error' : 'done' })
      continue
    }
    const row = rowOf(item.entry)
    if (row) rows.push({ ...row, key: item.entry.key })
  }
  return rows.slice(-limit)
}

const TOOL_COLOR = { running: '#22c55e', done: 'rgba(239,230,210,0.45)', error: '#ef4444' } as const

/** Paints the agent panel into ctx (its whole canvas). maxScroll: how far `scroll` can go (canvas pixels). */
export function drawVrAgentPanel(ctx: CanvasRenderingContext2D, state: VrAgentPanelState): { hits: VrAgentPanelHit[]; maxScroll: number; scroll: number; thread: VrAgentPanelRect | null; track: VrAgentPanelRect | null; thumb: VrAgentPanelRect | null } {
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
  // The panel is this agent's and nothing global (the owner, 14 Dec): no Menu, Next agent, Exit VR, Walking or Sprint, no text box. Top right a Close X, as on the desktop.
  plate('close-panel', 'silver', '✕', right - 36 * u, box.y + 3 * u, 36 * u, 32 * u, 18 * u)
  // Next to it, this agent's settings (the desktop's Agent Settings; Hipster 14 Dec). Not while a Voice Message take is on: the footer is its.
  if (state.settings && agent && !state.hosted) plate('open-settings', 'silver', 'Settings', right - 36 * u - 8 * u - 116 * u, box.y + 3 * u, 116 * u, 32 * u, 15 * u)
  drawGoldRule(ctx, box.x, box.y + headH, box.w, u)
  if (state.notice) {
    ctx.font = forgedFont('body', 12 * u, 600); ctx.textAlign = 'right'
    fillGoldText(ctx, state.notice, right, box.y + headH - 6 * u, u, FORGED.body)
    ctx.textAlign = 'left'
  }

  // ── The foot: ONE Voice Message plate; while it records it is Send and Keep with the clock ──
  const footH = 46 * u
  const footY = box.y + box.h - footH
  const voice = state.voice ?? { phase: 'idle' }
  if (!state.hosted) {
    const seconds = Math.max(0, Math.floor(voice.seconds ?? 0))
    const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
    if (voice.phase === 'recording') {
      const sw = 330 * u, kw = 150 * u
      plate('send-voice', 'red', `● ${clock}   Send`, box.x, footY, sw, footH, 17 * u)
      plate('stop-voice', 'silver', 'Keep', box.x + sw + 14 * u, footY, kw, footH, 17 * u)
      // A soft red pulse around Send while it records (the drawing's time, so a redraw each second shows it).
      ctx.save()
      ctx.strokeStyle = `rgba(255,90,60,${0.35 + 0.25 * (seconds % 2)})`; ctx.lineWidth = 2 * u
      ctx.strokeRect(box.x - 3 * u, footY - 3 * u, sw + 6 * u, footH + 6 * u)
      ctx.restore()
    } else if (voice.phase === 'waiting-mic') {
      plate('stop-voice', 'silver', 'Waiting for the microphone · Cancel', box.x, footY, 520 * u, footH, 16 * u)
    } else if (voice.phase === 'blocked' || voice.phase === 'sending') {
      drawPlate(ctx, 'silver', voice.phase === 'blocked' ? 'Microphone in use' : 'Sending…', box.x, footY, 380 * u, footH, u, {})
    } else {
      plate('voice', 'gold', 'Voice Message', box.x, footY, 380 * u, footH, 18 * u)
    }
  }

  // ── Above the foot: the voice note, a waiting decision, older drafts ──
  let above = footY - 8 * u
  if (voice.note && !state.hosted) {
    ctx.font = forgedFont('body', 13 * u, 600); ctx.fillStyle = '#fda4af'; ctx.textAlign = 'left'
    const lines = wrapCanvasText(ctx, voice.note, box.w).slice(0, 2)
    for (let i = lines.length - 1; i >= 0; i--) { ctx.fillText(lines[i], box.x, above); above -= 15 * u }
    above -= 4 * u
  }
  for (const draft of [...(state.hosted ? [] : state.drafts ?? [])].reverse()) {
    const h = 48 * u
    const y = above - h
    ctx.fillStyle = 'rgba(241,220,168,0.07)'; ctx.fillRect(box.x, y, box.w, h)
    ctx.strokeStyle = 'rgba(201,162,86,0.55)'; ctx.lineWidth = 1 * u; ctx.strokeRect(box.x, y, box.w, h)
    let ax = right - 6 * u
    for (const action of [...draft.actions].reverse()) {
      const aw = Math.max(84, action.label.length * 9 + 32) * u
      ax -= aw
      plate(`draft:${action.id}`, action.kind ?? 'silver', action.label, ax, y + 4 * u, aw, h - 8 * u, 15 * u)
      ax -= 6 * u
    }
    ctx.font = forgedFont('body', 15 * u, 600); ctx.fillStyle = FORGED.body; ctx.textAlign = 'left'
    ctx.fillText(draft.title, box.x + 10 * u, y + 29 * u, ax - box.x - 16 * u)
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
  let maxScroll = 0, scroll = 0
  let track: VrAgentPanelRect | null = null, thumb: VrAgentPanelRect | null = null
  if (state.hosted) {
    drawHostedHelp(ctx, state.controls ?? [], area, u)
  } else {
    const transcript = state.viewer ? drawViewer(ctx, state, state.viewer, area, u, hits) : drawTranscript(ctx, state, area, u, hits)
    maxScroll = transcript.maxScroll
    scroll = transcript.scroll
    // The scroll track at the right edge: a wide bright thumb to see and to drag, and two subtle arrows (their hit zones stay generous).
    const tx = right - 24 * u
    const gw = 14 * u
    const trackY = area.y + 30 * u, trackH = area.h - 60 * u
    track = { x: tx, y: trackY, w: gw, h: trackH }
    ctx.fillStyle = 'rgba(201,162,86,0.30)'; ctx.fillRect(tx, trackY, gw, trackH)
    ctx.fillStyle = 'rgba(241,220,168,0.55)'; ctx.font = forgedFont('plain', 16 * u); ctx.textAlign = 'center'
    ctx.fillText('▲', tx + gw / 2, area.y + 22 * u)
    ctx.fillText('▼', tx + gw / 2, area.y + area.h - 8 * u)
    ctx.textAlign = 'left'
    hits.push({ id: 'scroll-up', x: tx - 8 * u, y: area.y, w: gw + 16 * u, h: 30 * u })
    hits.push({ id: 'scroll-down', x: tx - 8 * u, y: area.y + area.h - 30 * u, w: gw + 16 * u, h: 30 * u })
    if (maxScroll > 0) {
      const view = area.h, total = area.h + maxScroll
      const thumbH = Math.max(36 * u, trackH * (view / total))
      const thumbY = trackY + (trackH - thumbH) * (1 - scroll / maxScroll)
      // The thumb is bright gold and wide: the owner sees at once that the thread scrolls, and can take hold of it (Anorakdev, 14 Dec).
      ctx.fillStyle = FORGED.gold; ctx.fillRect(tx, thumbY, gw, thumbH)
      ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 1.5 * u; ctx.strokeRect(tx, thumbY, gw, thumbH)
      thumb = { x: tx, y: thumbY, w: gw, h: thumbH }
    }
  }
  ctx.restore()
  // The rectangles a pointer needs for dragging the thread and the thumb (canvas pixels; vrAgentPanelUv turns one into plane uv).
  return { hits, maxScroll, scroll, thread: state.hosted ? null : area, track, thumb }
}

interface Laid { kind: VrTranscriptRow['kind']; who?: string; lines: string[]; h: number; status?: 'running' | 'done' | 'error'; files?: VrAttachment[]; caption?: string[] }

// A file card: its height and the space between cards (design pixels, times u).
const CARD_H = 56, CARD_GAP = 6, FILES_HEAD = 20

// The session keeps immutable transcript rows until a message or the font changes.
// Scrolling a long thread should paint visible lines without measuring the entire history again.
interface ThreadLayout {
  rows: VrTranscriptRow[]; live?: string; name?: string; width: number
  laid: Laid[]; total: number; top: number[]; keys: string[]
}
const layouts = new WeakMap<CanvasRenderingContext2D, ThreadLayout>()

/** Preserve the first visible row and its pixel offset. Content can grow at either end in the same frame. */
function readingOffset(previous: ThreadLayout, next: ThreadLayout, offset: number, height: number) {
  const edge = previous.total - height - offset
  const i = previous.top.findIndex((top, index) => top + previous.laid[index].h > edge)
  if (i < 0) return offset
  const j = next.keys.indexOf(previous.keys[i])
  if (j < 0) return offset
  return offset + (next.total - previous.total) - (next.top[j] - previous.top[i])
}

function drawTranscript(ctx: CanvasRenderingContext2D, state: VrAgentPanelState, area: { x: number; y: number; w: number; h: number }, u: number, hits: VrAgentPanelHit[]) {
  // 17.5 u at weight 600: read at 2 to 3 m in a headset (the owner, 14 Dec: "looks like shit"; it was 15.5 at 500).
  const bodyPx = 19 * u, lh = bodyPx * 1.3
  const youW = area.w * 0.78
  const gap = 10 * u
  let layout = layouts.get(ctx)
  let requested = state.scroll ?? 0
  if (!layout || layout.rows !== state.rows || layout.live !== state.live || layout.name !== state.agent?.name || layout.width !== area.w) {
    const rows = [...state.rows]
    if (state.live?.trim() && state.agent) rows.push({ kind: 'agent', who: state.agent.name, text: plainAgentText(withoutRawData(state.live)) + ' ▍' })
    const previous = layout
    const reuse = previous?.width === area.w && previous.rows === state.rows
    const laid = rows.map((row, i) => reuse && i < state.rows.length ? previous.laid[i] : layOut(row))
    let total = 0
    const top = laid.map(item => { const y = total; total += item.h + gap; return y })
    const keys = rows.map((row, i) => i === state.rows.length ? 'live' : row.key ?? row.kind + ':' + row.text)
    layout = { rows: state.rows, live: state.live, name: state.agent?.name, width: area.w, laid, total: Math.max(0, total - gap), top, keys }
    if (previous && requested > 0) requested = readingOffset(previous, layout, requested, area.h)
    layouts.set(ctx, layout)
  }
  const { laid, total } = layout
  if (!laid.length) {
    ctx.font = forgedFont('body', 16 * u, 500); ctx.fillStyle = FORGED.bodyDim; ctx.textAlign = 'center'
    ctx.fillText(state.agent ? 'No messages yet. Press Record voice to talk.' : 'Point at an agent and press the right trigger.', area.x + area.w / 2, area.y + area.h / 2)
    ctx.textAlign = 'left'
    return { maxScroll: 0, scroll: 0 }
  }
  function layOut(row: VrTranscriptRow): Laid {
    if (row.kind === 'files') {
      ctx.font = forgedFont('body', 17 * u, 600)
      const caption = row.text ? wrapCanvasText(ctx, row.text, area.w - 24 * u) : []
      return { kind: 'files', who: row.who, lines: [], files: row.files, caption, h: FILES_HEAD * u + row.files.length * (CARD_H + CARD_GAP) * u + (caption.length ? caption.length * 17 * u * 1.25 + 4 * u : 0) }
    }
    if (row.kind === 'tool') {
      ctx.font = forgedFont('body', 13 * u, 600)
      const line = wrapCanvasText(ctx, row.text, area.w - 40 * u)[0] ?? ''
      return { kind: 'tool', lines: [line], h: 24 * u, status: row.status }
    }
    if (row.kind === 'decision') return { kind: 'decision', lines: [row.text], h: 24 * u }
    ctx.font = forgedFont('body', bodyPx, 600)
    const width = row.kind === 'you' ? youW - 24 * u : area.w - 8 * u
    const lines = wrapCanvasText(ctx, row.text, width)
    const head = row.kind === 'you' ? 0 : 18 * u
    return { kind: row.kind, who: row.kind === 'you' ? undefined : row.who, lines, h: head + lines.length * lh + (row.kind === 'you' ? 16 * u : 4 * u) }
  }
  const maxScroll = Math.max(0, total - area.h)
  const scroll = Math.min(maxScroll, Math.max(0, requested))
  ctx.save()
  ctx.beginPath(); ctx.rect(area.x - 4 * u, area.y, area.w + 8 * u, area.h); ctx.clip()
  let y = area.y + area.h - total + scroll
  for (const item of laid) {
    if (y + item.h >= area.y && y <= area.y + area.h) drawRow(ctx, item, area, y, u, bodyPx, lh, youW, state, hits)
    y += item.h + gap
  }
  ctx.restore()
  // Fade the top edge so cut lines don't end hard.
  const fade = ctx.createLinearGradient(0, area.y, 0, area.y + 18 * u)
  fade.addColorStop(0, 'rgba(10,11,15,0.95)'); fade.addColorStop(1, 'rgba(10,11,15,0)')
  ctx.fillStyle = fade; ctx.fillRect(area.x - 4 * u, area.y, area.w + 8 * u, 18 * u)
  return { maxScroll, scroll }
}

function drawRow(ctx: CanvasRenderingContext2D, item: Laid, area: { x: number; y: number; w: number; h: number }, y: number, u: number, bodyPx: number, lh: number, youW: number, state: VrAgentPanelState, hits: VrAgentPanelHit[]) {
  ctx.textAlign = 'left'
  if (item.kind === 'files' && item.files) { drawFiles(ctx, item, area, y, u, state, hits); return }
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
    const widest = Math.max(...item.lines.map(l => { ctx.font = forgedFont('body', bodyPx, 600); return ctx.measureText(l).width }))
    const bw = Math.min(youW, widest + 24 * u)
    const bx = area.x + area.w - bw
    ctx.fillStyle = 'rgba(241,220,168,0.10)'; ctx.fillRect(bx, y, bw, item.h)
    ctx.fillStyle = 'rgba(241,220,168,0.55)'; ctx.fillRect(bx + bw - 2 * u, y, 2 * u, item.h)
    ctx.font = forgedFont('body', bodyPx, 600); ctx.fillStyle = '#fff6df'
    item.lines.forEach((l, i) => { if (l) ctx.fillText(l, bx + 12 * u, y + 8 * u + bodyPx * 0.95 + i * lh) })
    return
  }
  ctx.font = forgedFont('title', 11.5 * u, 700)
  ctx.fillStyle = item.kind === 'agent' ? FORGED.goldDeep : '#a5b4fc'
  fillSpacedText(ctx, (item.who || '').toUpperCase(), area.x, y + 12 * u, 0.1 * 11.5 * u)
  ctx.font = forgedFont('body', bodyPx, 600); ctx.fillStyle = item.kind === 'agent' ? FORGED.body : 'rgba(239,230,210,0.78)'
  item.lines.forEach((l, i) => { if (l) ctx.fillText(l, area.x, y + 18 * u + bodyPx * 0.95 + i * lh) })
}

function drawHostedHelp(ctx: CanvasRenderingContext2D, controls: string[], area: { x: number; y: number; w: number; h: number }, u: number) {
  ctx.font = forgedFont('body', 16.5 * u, 600); ctx.fillStyle = FORGED.body; ctx.textAlign = 'left'
  let y = area.y + 24 * u
  ctx.fillText('Explore this world in VR. Talking to agents is in your own Oasis, on your computer.', area.x, y)
  y += 38 * u
  for (const line of controls) {
    const at = line.indexOf(':')
    ctx.font = forgedFont('title', 12.5 * u, 700)
    fillGoldText(ctx, at > 0 ? line.slice(0, at) : line, area.x, y, u)
    ctx.font = forgedFont('body', 17 * u, 600); ctx.fillStyle = FORGED.body
    if (at > 0) ctx.fillText(line.slice(at + 1).trim(), area.x + 190 * u, y)
    y += 32 * u
  }
}

// ── Files an agent sent: cards in the thread, a viewer over it ──

const FILE_BLUE = 'rgba(125,211,252,0.42)'

/** Text cut to fit width with the context's current font (… at the end). */
function fitText(ctx: CanvasRenderingContext2D, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text
  let lo = 0, hi = text.length
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (ctx.measureText(text.slice(0, mid) + '…').width <= width) lo = mid; else hi = mid - 1
  }
  return text.slice(0, lo) + '…'
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.arcTo(x + w, y, x + w, y + r, r)
  ctx.lineTo(x + w, y + h - r); ctx.arcTo(x + w, y + h, x + w - r, y + h, r)
  ctx.lineTo(x + r, y + h); ctx.arcTo(x, y + h, x, y + h - r, r)
  ctx.lineTo(x, y + r); ctx.arcTo(x, y, x + r, y, r)
  ctx.closePath()
}

/** The little picture on a card: drawn shapes (an emoji font is not promised in a headset), one per kind. */
function drawFileIcon(ctx: CanvasRenderingContext2D, kind: VrAttachment['kind'], x: number, y: number, size: number, u: number, playing: boolean, active: boolean) {
  const cx = x + size / 2, cy = y + size / 2
  ctx.save()
  const tint = kind === 'audio' ? FORGED.gold : kind === 'video' ? '#7dd3fc' : kind === 'image' ? '#f9a8d4' : kind === 'text' ? '#fcd34d' : 'rgba(239,230,210,0.5)'
  if (kind === 'audio') {
    ctx.beginPath(); ctx.arc(cx, cy, size / 2 - 1 * u, 0, Math.PI * 2)
    ctx.fillStyle = active ? 'rgba(201,162,86,0.95)' : 'rgba(201,162,86,0.22)'; ctx.fill()
    ctx.lineWidth = 2 * u; ctx.strokeStyle = FORGED.gold; ctx.stroke()
    ctx.fillStyle = active ? '#14100a' : FORGED.gold
    if (playing) { ctx.fillRect(cx - 8 * u, cy - 9 * u, 6 * u, 18 * u); ctx.fillRect(cx + 2 * u, cy - 9 * u, 6 * u, 18 * u) }
    else { ctx.beginPath(); ctx.moveTo(cx - 6 * u, cy - 10 * u); ctx.lineTo(cx + 10 * u, cy); ctx.lineTo(cx - 6 * u, cy + 10 * u); ctx.closePath(); ctx.fill() }
  } else if (kind === 'video') {
    roundRect(ctx, x + 1 * u, y + 5 * u, size - 2 * u, size - 10 * u, 5 * u)
    ctx.fillStyle = 'rgba(14,30,40,0.9)'; ctx.fill(); ctx.lineWidth = 2 * u; ctx.strokeStyle = tint; ctx.stroke()
    ctx.fillStyle = tint
    ctx.beginPath(); ctx.moveTo(cx - 5 * u, cy - 8 * u); ctx.lineTo(cx + 9 * u, cy); ctx.lineTo(cx - 5 * u, cy + 8 * u); ctx.closePath(); ctx.fill()
  } else if (kind === 'image') {
    roundRect(ctx, x + 1 * u, y + 4 * u, size - 2 * u, size - 8 * u, 4 * u)
    ctx.fillStyle = 'rgba(40,20,32,0.9)'; ctx.fill(); ctx.lineWidth = 2 * u; ctx.strokeStyle = tint; ctx.stroke()
    ctx.fillStyle = tint
    ctx.beginPath(); ctx.arc(x + size * 0.68, y + size * 0.36, 3.6 * u, 0, Math.PI * 2); ctx.fill()
    ctx.beginPath(); ctx.moveTo(x + 5 * u, y + size - 9 * u); ctx.lineTo(x + size * 0.42, y + size * 0.42); ctx.lineTo(x + size * 0.6, y + size * 0.62); ctx.lineTo(x + size * 0.74, y + size * 0.5); ctx.lineTo(x + size - 5 * u, y + size - 9 * u); ctx.closePath(); ctx.fill()
  } else {
    const pw = size * 0.66, px = cx - pw / 2
    roundRect(ctx, px, y + 2 * u, pw, size - 4 * u, 3 * u)
    ctx.fillStyle = 'rgba(30,26,16,0.9)'; ctx.fill(); ctx.lineWidth = 2 * u; ctx.strokeStyle = tint; ctx.stroke()
    ctx.fillStyle = tint
    for (let i = 0; i < 4; i++) ctx.fillRect(px + 5 * u, y + 9 * u + i * 6 * u, pw - 10 * u - (i === 3 ? 8 * u : 0), 2 * u)
  }
  ctx.restore()
}

function drawFiles(ctx: CanvasRenderingContext2D, item: Laid, area: { x: number; y: number; w: number; h: number }, top: number, u: number, state: VrAgentPanelState, hits: VrAgentPanelHit[]) {
  const files = item.files ?? []
  ctx.font = forgedFont('title', 11.5 * u, 700)
  ctx.fillStyle = FORGED.goldDeep
  fillSpacedText(ctx, `${(item.who || '').toUpperCase()} SENT YOU ${files.length === 1 ? 'A FILE' : `${files.length} FILES`}`, area.x, top + 12 * u, 0.1 * 11.5 * u)
  let y = top + FILES_HEAD * u
  const w = area.w - 8 * u
  for (const file of files) {
    const id: VrAgentPanelHitId = `file:${file.id}`
    const h = CARD_H * u
    const here = state.playing?.id === file.id ? state.playing : null
    const active = Boolean(here?.playing)
    const opens = vrFileOpens(file.kind)
    const hover = opens && state.hover === id, pressed = opens && state.pressed === id
    roundRect(ctx, area.x, y, w, h, 8 * u)
    ctx.fillStyle = pressed ? 'rgba(125,211,252,0.24)' : hover ? 'rgba(125,211,252,0.16)' : active ? 'rgba(201,162,86,0.14)' : 'rgba(34,211,238,0.07)'
    ctx.fill()
    ctx.lineWidth = (active || hover ? 2.2 : 1.4) * u
    ctx.strokeStyle = active ? FORGED.gold : hover ? 'rgba(186,230,253,0.85)' : FILE_BLUE
    ctx.stroke()
    const iconSize = 40 * u
    drawFileIcon(ctx, file.kind, area.x + 10 * u, y + (h - iconSize) / 2, iconSize, u, active, active)
    const textX = area.x + 62 * u
    const verb = opens ? vrFileVerb(file.kind, active) : 'Desktop only'
    ctx.font = forgedFont('title', 12 * u, 700)
    const verbW = ctx.measureText(verb.toUpperCase()).width + 20 * u
    const nameW = w - 62 * u - verbW - 14 * u
    ctx.textAlign = 'left'
    ctx.font = forgedFont('body', 18 * u, 700); ctx.fillStyle = '#fff6df'
    ctx.fillText(fitText(ctx, file.name, nameW), textX, y + 23 * u)
    ctx.font = forgedFont('body', 13 * u, 600); ctx.fillStyle = FORGED.bodyDim
    const ext = (file.name.split('.').pop() || '').toUpperCase().slice(0, 5)
    const sub = [ext && ext !== file.name.toUpperCase() ? ext : '', vrBytes(file.size)].filter(Boolean).join(' · ')
    if (here) {
      // The playing mark: an equaliser that moves with the tick, the clock, and a bar for how far it is.
      const label = `${here.playing ? 'PLAYING' : 'PAUSED'}  ${vrClock(here.seconds)}${here.length ? ' / ' + vrClock(here.length) : ''}`
      ctx.font = forgedFont('title', 12 * u, 700); ctx.fillStyle = here.playing ? '#fcd34d' : FORGED.bodyDim
      const bars = 4, bw = 3.2 * u
      if (here.playing) {
        ctx.fillStyle = '#fcd34d'
        for (let i = 0; i < bars; i++) {
          const bh = (5 + 8 * Math.abs(Math.sin(((state.tick ?? 0) + i * 1.7) * 0.9))) * u
          ctx.fillRect(textX + i * (bw + 2 * u), y + 40 * u - bh, bw, bh)
        }
      }
      ctx.font = forgedFont('title', 12 * u, 700); ctx.fillStyle = here.playing ? '#fcd34d' : FORGED.bodyDim
      ctx.fillText(label, textX + (here.playing ? bars * (bw + 2 * u) + 6 * u : 0), y + 40 * u)
      const barX = textX, barW = nameW, barY = y + h - 8 * u
      ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(barX, barY, barW, 3 * u)
      const frac = here.length > 0 ? Math.min(1, here.seconds / here.length) : 0
      ctx.fillStyle = FORGED.gold; ctx.fillRect(barX, barY, barW * frac, 3 * u)
    } else {
      ctx.fillText(sub, textX, y + 42 * u)
    }
    ctx.font = forgedFont('title', 12 * u, 700)
    ctx.fillStyle = opens ? (active ? '#fcd34d' : FORGED.gold) : 'rgba(239,230,210,0.4)'
    ctx.textAlign = 'right'
    ctx.fillText(verb.toUpperCase(), area.x + w - 12 * u, y + h / 2 + 4.5 * u)
    ctx.textAlign = 'left'
    if (opens) {
      // Only the part of the card inside the thread is pressable (the top edge fades under the head).
      const y0 = Math.max(y, area.y), y1 = Math.min(y + h, area.y + area.h)
      if (y1 - y0 > 14 * u) hits.push({ id, x: area.x, y: y0, w, h: y1 - y0 })
    }
    y += (CARD_H + CARD_GAP) * u
  }
  if (item.caption?.length) {
    ctx.font = forgedFont('body', 17 * u, 600); ctx.fillStyle = 'rgba(251,207,232,0.9)'
    item.caption.forEach((line, i) => { if (line) ctx.fillText(line, area.x + 12 * u, y + 4 * u + 17 * u * (0.95 + i * 1.25)) })
  }
}

// What the reader needs of a .md: its blocks laid out for one width. Kept for the last one drawn (scrolling must not re-measure it).
interface MdLayout { text: string; width: number; u: number; items: Array<{ block: VrMdBlock; lines: string[]; top: number; h: number; px: number; indent: number }>; total: number }
let mdLayout: MdLayout | null = null
const MD_FONT = { h1: [27, 'title'], h2: [22, 'title'], h3: [19.5, 'title'], p: [19, 'body'], li: [19, 'body'], quote: [18.5, 'body'], code: [15.5, 'mono'] } as const

function layoutMarkdown(ctx: CanvasRenderingContext2D, text: string, width: number, u: number): MdLayout {
  if (mdLayout && mdLayout.text === text && mdLayout.width === width && mdLayout.u === u) return mdLayout
  const items: MdLayout['items'] = []
  let top = 0
  for (const block of vrMarkdownBlocks(text)) {
    if (block.kind === 'gap') { top += 9 * u; continue }
    if (block.kind === 'rule') { items.push({ block, lines: [], top, h: 14 * u, px: 0, indent: 0 }); top += 14 * u; continue }
    const [size, face] = MD_FONT[block.kind]
    const px = size * u
    ctx.font = face === 'mono' ? `600 ${Math.round(px)}px Consolas, 'Courier New', monospace` : forgedFont(face, px, face === 'title' ? 700 : 600)
    const indent = block.kind === 'li' ? (22 + block.depth * 20) * u : block.kind === 'quote' || block.kind === 'code' ? 16 * u : 0
    const lines = wrapCanvasText(ctx, block.text, width - indent)
    const lh = px * (block.kind === 'code' ? 1.2 : block.kind.startsWith('h') ? 1.25 : 1.32)
    const h = lines.length * lh + (block.kind.startsWith('h') ? 6 * u : 3 * u)
    items.push({ block, lines, top, h, px, indent })
    top += h
  }
  mdLayout = { text, width, u, items, total: top }
  return mdLayout
}

/** The viewer: a bar with Back and the file's name, then the file. Same return as the thread's drawing (scroll counts up from the bottom; a reader opens at its top). */
function drawViewer(ctx: CanvasRenderingContext2D, state: VrAgentPanelState, view: VrFileViewer, area: { x: number; y: number; w: number; h: number }, u: number, hits: VrAgentPanelHit[]) {
  ctx.textAlign = 'left'
  const barH = 36 * u
  drawPlate(ctx, 'silver', '‹ Back', area.x, area.y, 124 * u, barH, u, { hover: state.hover === 'viewer-back', pressed: state.pressed === 'viewer-back', size: 16 * u })
  hits.push({ id: 'viewer-back', x: area.x, y: area.y, w: 124 * u, h: barH })
  ctx.font = forgedFont('body', 19 * u, 700); ctx.fillStyle = FORGED.gold
  ctx.fillText(fitText(ctx, view.name, area.w - 150 * u), area.x + 138 * u, area.y + barH / 2 + 6 * u)
  const body = { x: area.x, y: area.y + barH + 10 * u, w: area.w, h: area.h - barH - 10 * u }
  const centered = (line: string, color: string = FORGED.bodyDim) => {
    ctx.font = forgedFont('body', 18 * u, 600); ctx.fillStyle = color; ctx.textAlign = 'center'
    wrapCanvasText(ctx, line, body.w - 60 * u).forEach((l, i, all) => ctx.fillText(l, body.x + body.w / 2, body.y + body.h / 2 + (i - (all.length - 1) / 2) * 24 * u))
    ctx.textAlign = 'left'
  }
  if (view.kind === 'text') {
    ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fillRect(body.x, body.y, body.w, body.h)
    if (view.error) { centered(view.error, '#fda4af'); return { maxScroll: 0, scroll: 0 } }
    if (view.text === null) { centered('Loading…'); return { maxScroll: 0, scroll: 0 } }
    const pad = 14 * u
    const layout = layoutMarkdown(ctx, view.text, body.w - 2 * pad, u)
    const maxScroll = Math.max(0, layout.total + 2 * pad - body.h)
    const scroll = Math.min(maxScroll, Math.max(0, state.scroll ?? 0))
    const offset = maxScroll - scroll // from the top: a reader starts at its first line
    ctx.save()
    ctx.beginPath(); ctx.rect(body.x, body.y, body.w, body.h); ctx.clip()
    if (!layout.items.length) centered('This file is empty.')
    for (const it of layout.items) {
      const y = body.y + pad + it.top - offset
      if (y + it.h < body.y || y > body.y + body.h) continue
      const x = body.x + pad
      const b = it.block
      if (b.kind === 'rule') { ctx.fillStyle = 'rgba(201,162,86,0.5)'; ctx.fillRect(x, y + 6 * u, body.w - 2 * pad, 1.5 * u); continue }
      const [, face] = MD_FONT[b.kind as keyof typeof MD_FONT]
      ctx.font = face === 'mono' ? `600 ${Math.round(it.px)}px Consolas, 'Courier New', monospace` : forgedFont(face as 'title' | 'body', it.px, face === 'title' ? 700 : 600)
      const lh = it.px * (b.kind === 'code' ? 1.2 : b.kind.startsWith('h') ? 1.25 : 1.32)
      if (b.kind === 'code') { ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.fillRect(x, y, body.w - 2 * pad, it.h) }
      if (b.kind === 'quote') { ctx.fillStyle = 'rgba(201,162,86,0.55)'; ctx.fillRect(x, y, 3 * u, it.h) }
      ctx.fillStyle = b.kind === 'h1' || b.kind === 'h2' ? FORGED.gold : b.kind === 'h3' ? FORGED.goldDeep : b.kind === 'code' ? '#bfe3f0' : b.kind === 'quote' ? FORGED.bodyDim : FORGED.body
      if (b.kind === 'li') ctx.fillText(b.bullet, x + 4 * u + b.depth * 20 * u, y + lh * 0.9)
      it.lines.forEach((l, i) => { if (l) ctx.fillText(l, x + it.indent, y + lh * 0.9 + i * lh) })
    }
    ctx.restore()
    return { maxScroll, scroll }
  }
  if (view.kind === 'image') {
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(body.x, body.y, body.w, body.h)
    if (view.error) { centered(view.error, '#fda4af'); return { maxScroll: 0, scroll: 0 } }
    if (!view.image) { centered('Loading…'); return { maxScroll: 0, scroll: 0 } }
    containDraw(ctx, view.image, view.width, view.height, body, 6 * u)
    return { maxScroll: 0, scroll: 0 }
  }
  // Video: the frame, then a plate to play and pause with the clock.
  const dockH = 50 * u
  const screen = { x: body.x, y: body.y, w: body.w, h: body.h - dockH - 8 * u }
  ctx.fillStyle = '#000'; ctx.fillRect(screen.x, screen.y, screen.w, screen.h)
  if (view.error) centered(view.error, '#fda4af')
  else if (view.video && view.picture && view.video.readyState >= 2) containDraw(ctx, view.video, view.video.videoWidth, view.video.videoHeight, screen, 0)
  else if (view.video && !view.picture) {
    ctx.font = forgedFont('body', 18 * u, 600); ctx.fillStyle = FORGED.bodyDim; ctx.textAlign = 'center'
    wrapCanvasText(ctx, 'The sound plays. The picture needs the agent engine restarted once.', screen.w - 60 * u).forEach((l, i) => ctx.fillText(l, screen.x + screen.w / 2, screen.y + screen.h / 2 + i * 24 * u))
    ctx.textAlign = 'left'
  } else {
    ctx.font = forgedFont('body', 18 * u, 600); ctx.fillStyle = FORGED.bodyDim; ctx.textAlign = 'center'
    ctx.fillText('Loading…', screen.x + screen.w / 2, screen.y + screen.h / 2); ctx.textAlign = 'left'
  }
  const dockY = screen.y + screen.h + 8 * u
  drawPlate(ctx, 'gold', view.playing ? 'Pause' : 'Play', body.x, dockY, 150 * u, dockH, u, { hover: state.hover === 'viewer-toggle', pressed: state.pressed === 'viewer-toggle', size: 17 * u })
  hits.push({ id: 'viewer-toggle', x: body.x, y: dockY, w: 150 * u, h: dockH })
  const barX = body.x + 166 * u, barW = body.w - 166 * u - 150 * u
  ctx.fillStyle = 'rgba(255,255,255,0.14)'; ctx.fillRect(barX, dockY + dockH / 2 - 2 * u, barW, 4 * u)
  ctx.fillStyle = FORGED.gold; ctx.fillRect(barX, dockY + dockH / 2 - 2 * u, barW * (view.length > 0 ? Math.min(1, view.seconds / view.length) : 0), 4 * u)
  ctx.font = forgedFont('plain', 15 * u, 700); ctx.fillStyle = FORGED.body; ctx.textAlign = 'right'
  ctx.fillText(`${vrClock(view.seconds)}${view.length ? ' / ' + vrClock(view.length) : ''}`, body.x + body.w, dockY + dockH / 2 + 5 * u)
  ctx.textAlign = 'left'
  return { maxScroll: 0, scroll: 0 }
}

/** A picture or video frame scaled to sit inside box without cropping (object-fit: contain). */
function containDraw(ctx: CanvasRenderingContext2D, source: CanvasImageSource, sw: number | undefined, sh: number | undefined, box: { x: number; y: number; w: number; h: number }, pad: number) {
  const w = sw || (source as { width?: number }).width || 0, h = sh || (source as { height?: number }).height || 0
  if (!w || !h) return
  const scale = Math.min((box.w - 2 * pad) / w, (box.h - 2 * pad) / h)
  const dw = w * scale, dh = h * scale
  try { ctx.drawImage(source, box.x + (box.w - dw) / 2, box.y + (box.h - dh) / 2, dw, dh) } catch { /* a frame not ready yet: the next draw has it */ }
}
