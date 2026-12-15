// ░▒▓ FILES IN THE VR AGENT PANEL — what an agent sent you, pressable in the headset as on the desktop (Hipster, 14 Dec) ▓▒░
// The owner (14 Dec, going into VR): "when agents post an MP3, video, or .md file in their thread, I can click it inside the
// VR Agent Panel the same way I can on desktop." An agent sends files with SendUserFile; the engine keeps them and the tool's
// log entry lists them (attachments). The desktop shows them as cards (AgentSessionView SentFilesCard); the headset drew only a
// grey tool chip. This file is the pure part: which files a log entry holds, what to call them, and a small markdown reading of
// a sent .md for the reader view. vr-agent-panel-draw.ts draws them, OasisVR.tsx plays/loads them.

import { attachmentKind, type AttachmentKind } from '@/lib/village/attachment-kind'
import type { AgentLogEntry } from '@/store/slices/agentEngineSlice'

export interface VrAttachment {
  id: string
  name: string
  size: number | null
  kind: AttachmentKind
}

type ToolEntry = Extract<AgentLogEntry, { type: 'tool' }>

/** The files a SendUserFile entry carries, in the order the agent sent them; none for any other tool or one still running. */
export function vrAttachmentsOf(entry: ToolEntry): VrAttachment[] {
  if (entry.name !== 'SendUserFile' || entry.status === 'error' || !Array.isArray(entry.attachments)) return []
  return entry.attachments
    .filter(file => file && typeof file.id === 'string' && file.id && typeof file.name === 'string')
    .map(file => ({ id: file.id, name: file.name, size: typeof file.size === 'number' ? file.size : null, kind: attachmentKind(file) }))
}

/** '1.2 MB', '340 KB', '12 B': as the desktop's chips say it. */
export function vrBytes(size: number | null): string {
  if (size === null || !Number.isFinite(size) || size < 0) return ''
  if (size < 1024) return `${Math.round(size)} B`
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`
  return `${(size / 1024 / 1024).toFixed(1)} MB`
}

/** 0:07, 12:03. */
export function vrClock(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** The word on a card: what pressing it does. */
export function vrFileVerb(kind: AttachmentKind, playing: boolean): string {
  switch (kind) {
    case 'audio': return playing ? 'Pause' : 'Play'
    case 'video': return 'Watch'
    case 'image': return 'View'
    case 'text': return 'Read'
    default: return 'Not viewable here'
  }
}

/** Whether a press on this card does anything in the headset (other files only download on the desktop). */
export function vrFileOpens(kind: AttachmentKind): boolean {
  return kind !== 'file'
}

// ── A sent .md / .txt, read: blocks a canvas can lay out ──

export type VrMdBlock =
  | { kind: 'h1' | 'h2' | 'h3' | 'p' | 'quote' | 'code'; text: string }
  | { kind: 'li'; text: string; bullet: string; depth: number }
  | { kind: 'rule' }
  | { kind: 'gap' }

/** What a canvas cannot show of inline marks: bold, italics, code ticks, link targets, picture links, html tags. */
export function vrMdInline(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, (_all, alt: string) => (alt ? `[picture: ${alt}]` : '[picture]'))
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/(^|[^*\w])\*([^*\n]+)\*/g, '$1$2')
    .replace(/(^|[^_\w])_([^_\n]+)_/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/<\/?[a-zA-Z][^>]*>/g, '')
}

/** How much of a file the reader lays out (a canvas, not an editor): a longer one ends with a line saying so. */
export const VR_MD_MAX_CHARS = 120_000

export function vrMarkdownBlocks(source: string): VrMdBlock[] {
  const clipped = source.length > VR_MD_MAX_CHARS
  const lines = (clipped ? source.slice(0, VR_MD_MAX_CHARS) : source).replace(/\r\n?/g, '\n').split('\n')
  const out: VrMdBlock[] = []
  let para: string[] = []
  const flush = () => { if (para.length) { out.push({ kind: 'p', text: vrMdInline(para.join(' ')) }); para = [] } }
  const gap = () => { if (out.length && out[out.length - 1].kind !== 'gap') out.push({ kind: 'gap' }) }
  let fence: string[] | null = null
  for (const raw of lines) {
    if (fence) {
      if (/^\s*```/.test(raw)) { out.push({ kind: 'code', text: fence.join('\n') }); fence = null; gap() } else fence.push(raw)
      continue
    }
    if (/^\s*```/.test(raw)) { flush(); fence = []; continue }
    const line = raw.replace(/\s+$/, '')
    if (!line.trim()) { flush(); gap(); continue }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line)
    if (heading) { flush(); gap(); out.push({ kind: heading[1].length === 1 ? 'h1' : heading[1].length === 2 ? 'h2' : 'h3', text: vrMdInline(heading[2].replace(/\s+#+\s*$/, '')) }); continue }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { flush(); out.push({ kind: 'rule' }); continue }
    const item = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line)
    if (item) {
      flush()
      out.push({ kind: 'li', text: vrMdInline(item[3]), bullet: /\d/.test(item[2]) ? item[2] : '•', depth: Math.min(3, Math.floor(item[1].replace(/\t/g, '  ').length / 2)) })
      continue
    }
    if (/^>\s?/.test(line)) { flush(); out.push({ kind: 'quote', text: vrMdInline(line.replace(/^>\s?/, '')) }); continue }
    // A table row reads best in the fixed face, line by line.
    if (/^\s*\|.*\|\s*$/.test(line)) {
      flush()
      if (/^\s*\|[\s:|-]+\|\s*$/.test(line)) continue
      out.push({ kind: 'code', text: line.trim().replace(/\s*\|\s*/g, '  ').trim() })
      continue
    }
    para.push(vrMdInline(line.trim()))
  }
  if (fence) out.push({ kind: 'code', text: fence.join('\n') })
  flush()
  while (out.length && out[out.length - 1].kind === 'gap') out.pop()
  if (clipped) out.push({ kind: 'gap' }, { kind: 'quote', text: 'The rest of this file is on the desktop.' })
  return out
}
