'use client'

// ░▒▓ ONE ROW for a mission in Mindcraft, in Now and in the list alike ▓▒░
// The owner, 6 Dec 2026: Now and the list must be one format: the ask in one line, then minutes, urgency, impact, ease, the
// priority score and the day it was asked; the whole mission opens on a click, the same body either way. This file is the
// only place that draws it, so the two cannot drift apart.

import type { ReactNode } from 'react'
import { CompactMissionRow, MissionListHeader } from './MissionList'
import { carbonListItem } from '../../lib/village/mission-list'
import type { CarbonMission } from '../../lib/village/carbon-missions'

export const CARBON_GRID = 'grid grid-cols-[minmax(0,1fr)_76px_68px_40px_40px_40px_92px] items-center gap-x-2'

// The six number columns and their gaps take about 400 px. Below this width the title would get almost nothing: the
// owner, 8 Dec, with a mission open, saw each Now title run down a one-letter column and the headers print on top of each
// other. Narrower than this, a row stacks: the title on full lines, the numbers on one line under it.
export const CARBON_FULL_MIN = 640
export function carbonCompact(width: number | null): boolean {
  return width !== null && width < CARBON_FULL_MIN
}

/** The width a header's columns get inside its outer box: the box less the lead in front and the spacer behind. */
export function headerBodyWidth(outer: number | null, lead = 0, spacer = 0): number | null {
  return outer === null ? null : Math.max(0, outer - lead - spacer)
}

export function priorityColor(p: number | null): string {
  if (p === null) return 'rgba(255,255,255,0.45)'
  return p >= 0.5 ? '#fbbf24' : p >= 0.25 ? '#fde68a' : '#cbd5e1'
}

export function dayShort(date: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return date || '—'
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
}

/** The ask in one line: the first sentence under "What it is", else the first paragraph of the body, plain words. */
export function askLine(body: string, max = 170): string {
  const lines = body.replace(/\r\n?/g, '\n').split('\n')
  const at = lines.findIndex(l => /^#{1,3}\s*what it is\b/i.test(l.trim()))
  const rest = lines.slice(at >= 0 ? at + 1 : 0)
  const out: string[] = []
  for (const raw of rest) {
    const line = raw.trim()
    if (!line) { if (out.length) break; continue }
    if (line.startsWith('#') || line.startsWith('|') || line.startsWith('```') || line.startsWith('<!--')) { if (out.length) break; continue }
    out.push(line.replace(/^([-*]|\d+\.)\s+/, ''))
  }
  const plain = out.join(' ').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]+/g, '').replace(/\s+/g, ' ').trim()
  if (!plain) return ''
  const sentence = plain.match(/^.*?[.?!](?=\s|$)/)?.[0] || plain
  return sentence.length > max ? `${sentence.slice(0, max - 1).trimEnd()}…` : sentence
}

/** The column names over the rows. Too narrow for the columns (see CARBON_FULL_MIN), it shows nothing: each row then
 * names its own numbers. `className` is for the list's sticky header. */
export function CarbonHeader({ className = '' }: { spacer?: number; lead?: number; className?: string }) {
  return <div data-mindcraft="carbon-header" className={className}><MissionListHeader /></div>
}

export function CarbonRow({ m, onOpen, action, lead, border }: { m: CarbonMission; onOpen: () => void; action?: ReactNode; lead?: ReactNode; border?: string }) {
  return <div className="flex min-w-0 items-center" style={border ? { borderLeft: `3px solid ${border}` } : undefined}>
    {lead}<div className="min-w-0 flex-1"><CompactMissionRow item={carbonListItem(m)} onOpen={onOpen} /></div>{action}
  </div>
}
