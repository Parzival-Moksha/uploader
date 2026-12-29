// ░▒▓ MISSION STATUS — the page's twin of the engine's rules (packages/oasis-agent-engine/src/mission-wake.js) ▓▒░
// Done, active, waits or other, from a mission's free-text state line, and the stems on its needs: / blocked by: line.
// The engine wakes agents by these rules; the Silicon tab shows the same verdicts. mission-status.test.ts runs both
// on the same inputs, so the two cannot drift apart.

export type MissionStatusKind = 'done' | 'active' | 'waits' | 'other'
export interface MissionStatus { kind: MissionStatusKind; why?: string }

const DONE = new Set(['shipped', 'verified', 'done', 'closed', 'built', 'answered', 'merged', 'dropped'])
const ACTIVE = new Set(['open', 'agreed', 'doing', 'building', 'in', 'recruiting'])
const STEM = /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}$/

/**
 * Agents write the title above the fields, because it reads naturally. For the page that is the same mission: this
 * gives the text back with the fields first (only when the block under the title starts with `state:`). The engine
 * still reads the top of the file only, so a title on top wakes nobody.
 */
export function fieldsFirst(markdown: string): string {
  const lines = String(markdown || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')
  if (!lines[0].startsWith('# ')) return markdown
  let start = 1
  while (start < lines.length && !lines[start].trim()) start += 1
  if (!/^state\s*:/i.test(lines[start] || '')) return markdown
  let end = start
  while (end < lines.length && lines[end].trim() && lines[end].includes(':') && !lines[end].startsWith('#')) end += 1
  return [...lines.slice(start, end), '', lines[0], ...lines.slice(end)].join('\n')
}

/** A file's header lines (up to the first blank line or heading), keys lower-cased, first one wins. */
export function headOf(text: string): Record<string, string> {
  const head: Record<string, string> = {}
  for (const line of fieldsFirst(String(text || '')).replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n')) {
    if (!line.trim() || line.startsWith('#')) break
    const colon = line.indexOf(':')
    if (colon < 0) break
    const key = line.slice(0, colon).trim().toLowerCase()
    if (!(key in head)) head[key] = line.slice(colon + 1).trim()
  }
  return head
}

export function missionStatus(head: Record<string, string>): MissionStatus {
  if (head['merged into'] || head['duplicate of']) return { kind: 'done' }
  const state = String(head.state || '').toLowerCase().trim()
  const word = (/^[a-z]+/.exec(state) || [''])[0]
  if (DONE.has(word)) return { kind: 'done' }
  if (!ACTIVE.has(word)) return { kind: 'other', why: state || 'no state' }
  const after = /\bafter ([^;,]+)/.exec(state.replace(/\([^)]*\)?/g, ''))
  if (after) return { kind: 'waits', why: `after ${after[1].trim()}` }
  return { kind: 'active' }
}

const stemOf = (s: string) => (s.trim().split(/[\\/]/).pop() || '').replace(/\.md$/i, '')

export function needsOf(head: Record<string, string>, exists: (stem: string) => boolean): string[] {
  const raw = [head.needs || '', head['blocked by'] || ''].join(',')
  const out: string[] = []
  // Commas, semicolons and a spaced "and" only: "ship-and-land" is one stem.
  for (const part of raw.split(/[,;]|\s+and\s+/)) {
    const stem = stemOf(part.replace(/[`*]/g, '').replace(/\(.*$/, '').trim())
    if (STEM.test(stem) && exists(stem) && !out.includes(stem)) out.push(stem)
  }
  return out
}
