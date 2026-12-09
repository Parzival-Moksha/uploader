'use client'

// ░▒▓ ONE ROW for a mission in Mindcraft, in Now and in the list alike ▓▒░
// The owner, 6 Dec 2026: Now and the list must be one format: the ask in one line, then minutes, urgency, impact, ease, the
// priority score and the day it was asked; the whole mission opens on a click, the same body either way. This file is the
// only place that draws it, so the two cannot drift apart.

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { playMenuSound } from '../../lib/game-menu/menu-sounds'
import { useGameMenu } from '../../lib/game-menu/menu-store'
import type { CarbonMission } from '../../lib/village/carbon-missions'
import { CARBON_GROUPS } from '../../lib/village/carbon-missions'
import { showMissionClick } from './mindcraft-look'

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

const useBeforePaint = typeof window === 'undefined' ? useEffect : useLayoutEffect
/** The width the element is given (not its content's), kept current as the panel or the window resizes. The same
 * border-box measure on the first read and on every resize. Measure a box whose width does not change with the mode it
 * picks, or the mode flips back and forth (Merge Kid, 8 Dec: a header that measured its inner grid swung at 720 px). */
function useGivenWidth<T extends HTMLElement>(): [RefObject<T>, number | null] {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState<number | null>(null)
  useBeforePaint(() => {
    const el = ref.current
    if (!el) return
    setWidth(Math.round(el.getBoundingClientRect().width))
    if (typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(() => setWidth(Math.round(el.getBoundingClientRect().width)))
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  return [ref, width]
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
export function CarbonHeader({ spacer = 0, lead = 0, className = '' }: { spacer?: number; lead?: number; className?: string }) {
  // The outer box: its width is the parent's, whatever the mode. The columns get it less the lead and the spacer,
  // counted the same in both modes.
  const [ref, outer] = useGivenWidth<HTMLDivElement>()
  const compact = carbonCompact(headerBodyWidth(outer, lead, spacer))
  return (
    <div ref={ref} className={`flex items-center ${compact ? '' : className}`} data-mindcraft="carbon-header" data-compact={compact ? '1' : undefined}>
      {lead && !compact ? <span style={{ width: lead }} className="shrink-0" /> : null}
      <div className={`${compact ? '' : CARBON_GRID} min-w-0 flex-1 ${compact ? '' : 'px-2 py-1'} text-[17px] uppercase tracking-[0.12em] text-white/50`}>
        {compact ? null : <><span>mission</span><span className="text-right">priority</span><span className="text-right">min</span><span className="text-center" title="urgency">U</span><span className="text-center" title="impact">I</span><span className="text-center" title="ease">E</span><span className="text-right">asked</span></>}
      </div>
      {spacer && !compact ? <span style={{ width: spacer }} className="shrink-0" /> : null}
    </div>
  )
}

/** The row. `action` (Now: Answer or Start) sits at its right, or under the row when there is no room; `lead` is the
 * number in front of a Now row. */
export function CarbonRow({ m, onOpen, action, lead, border }: { m: CarbonMission; onOpen: () => void; action?: ReactNode; lead?: ReactNode; border?: string }) {
  const ask = askLine(m.body)
  const group = m.group ? CARBON_GROUPS.find(g => g.id === m.group) : null
  const [ref, width] = useGivenWidth<HTMLButtonElement>()
  const compact = carbonCompact(width)
  const numbers = (
    <>
      <span className="text-right font-bold tabular-nums" style={{ color: priorityColor(m.priority) }}>{m.priority === null ? '—' : m.priority.toFixed(2)}</span>
      <span className="text-right tabular-nums text-white/80">{m.minutes === null ? '—' : `~${m.minutes}`}</span>
      <span className="text-center tabular-nums text-white/80">{m.urgency ?? '—'}</span>
      <span className="text-center tabular-nums text-white/80">{m.impact ?? '—'}</span>
      <span className="text-center tabular-nums text-white/80">{m.ease ?? '—'}</span>
      <span className="text-right text-[20px] text-white/60">{dayShort(m.asked)}</span>
    </>
  )
  return (
    // flex-wrap with a minimum for the row: in a narrow column the Answer/Start button goes under it, not beside it.
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-white/5 hover:bg-white/5" style={border ? { borderLeft: `3px solid ${border}` } : undefined}>
      {lead}
      <button
        ref={ref}
        type="button"
        data-mindcraft="carbon-row"
        data-compact={compact ? '1' : undefined}
        onClick={event => {
          playMenuSound(useGameMenu.getState().prefs.sound, 'click')
          if (event.clientX !== 0 || event.clientY !== 0) showMissionClick(event.clientX, event.clientY)
          onOpen()
        }}
        className={`${compact ? 'flex flex-col' : CARBON_GRID} min-w-[14rem] flex-1 px-2 py-1 text-left`}
        style={{ opacity: m.state === 'open' ? 1 : 0.6 }}
      >
        <span className="min-w-0">
          <span className="block break-words leading-tight text-white">
            {m.kind === 'task' ? <span className="mr-1.5 rounded border border-white/25 px-1 align-[1px] text-[15px] uppercase tracking-[0.1em] text-white/60">task</span> : null}
            {group ? <span className="mr-1.5 rounded border border-white/25 px-1 align-[1px] text-[15px] uppercase tracking-[0.1em] text-white/60">{group.label}</span> : null}
            <span className="text-[22px]">{m.title}</span>
          </span>
          {ask ? <span className="block break-words text-[20px] leading-tight text-white/75">{ask}</span> : null}
          <span className="block break-words text-[19px] leading-tight text-white/50">{m.by || 'someone'}{m.blocks ? ` · waits: ${m.blocks}` : ''}{m.state === 'parked' ? ` · later${m.backOn ? `, back ${m.backOn}` : ''}` : m.state !== 'open' ? ` · ${m.state}` : ''}{m.sinking ? ' · waiting for more detail' : ''}</span>
        </span>
        {compact ? (
          // The same facts on one line that wraps, each named, since the column header is hidden.
          <span data-mindcraft="carbon-row-facts" className="mt-0.5 flex flex-wrap items-baseline gap-x-3 text-[18px] tabular-nums text-white/70">
            <span>priority <b style={{ color: priorityColor(m.priority) }}>{m.priority === null ? '—' : m.priority.toFixed(2)}</b></span>
            <span>{m.minutes === null ? 'time not set' : `~${m.minutes} min`}</span>
            <span title="urgency · impact · ease">U {m.urgency ?? '—'} · I {m.impact ?? '—'} · E {m.ease ?? '—'}</span>
            <span className="text-white/55">{dayShort(m.asked)}</span>
          </span>
        ) : numbers}
      </button>
      {action}
    </div>
  )
}
