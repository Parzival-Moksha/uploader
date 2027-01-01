'use client'

// ░▒▓ WORK ROWS — his time and the agents' time as plain rows, the same shape in the small panel and in Mindcraft ▓▒░
// The owner, 2026-11-25: the bars with percentages go ("96% of what?"); the minutes and XP stay. His work is grouped and
// expandable, sorted by time; then a separator; then the agents' time. Carbon and Silicon rhyme: one row style for both.
// The agents working right now stand out (bigger, a glow) and their own timers tick every second.

import React, { useContext, useEffect, useState } from 'react'
import { missionMultiplier } from '../../lib/village/mission-xp'
import { formatClock, localMidnight, type WorkDaySummary } from '../../lib/village/work-vow'
import type { SleepSpan } from '../../lib/village/sleep-clock'
import { runningAgentSeconds, type WorkingAgent } from './useLiveWork'
import { MindcraftRoll } from './mindcraft-look'
import { LiveStatsHarness, StatsAgentName, StatsAgentOpened } from './StatsAgentName'

export interface WorkRow {
  key: string
  label: string
  agentId?: string
  bookKey?: string
  seconds: number
  xp?: number
  /** Mission XP multiplier (e.g. 6.4 for priority 0.64), shown between time and XP on "On missions" rows. */
  multiplier?: number
  /** What it was on (an agent's mission), shown small after the name. */
  note?: string
  /** What it did today in a player's words, newest first: the first shows under its name, a click opens up to five. */
  lines?: string[]
  children?: WorkRow[]
  /** Working right now: highlighted, its time ticking. */
  live?: boolean
}

const CARBON = '#f1dca8'
const SILICON = '#d8b4fe'

/** His day as rows: each mission, his time with agents (opens into each agent), in the Oasis, added by hand. */
export function carbonRows(summary: WorkDaySummary | undefined): WorkRow[] {
  if (!summary) return []
  const priorityByTitle = new Map((summary.missions || []).map(m => [m.title, m.priority]))
  const rows: WorkRow[] = summary.topXp.map((t, i) => {
    const isMission = t.kind === 'mission'
    const priority = isMission ? (typeof t.priority === 'number' ? t.priority : (priorityByTitle.get(t.label) ?? 0)) : undefined
    return {
      key: `${t.kind}:${t.label}:${i}`,
      label: t.label,
      seconds: t.seconds,
      xp: t.xp,
      ...(isMission ? { multiplier: missionMultiplier(priority) } : {}),
    }
  })
  const withAgents = rows.find(r => r.label === 'With agents')
  if (withAgents && summary.agents.length) withAgents.children = summary.agents.map(a => ({ key: `a:${a.key}`, label: a.name, seconds: a.seconds }))
  // His hours split in four: free time, with agents, on missions, by hand. "On missions" is one section that opens into each mission (the owner, 9 Dec).
  const missions = rows.filter(r => r.key.startsWith('mission:') && r.seconds >= 1)
  if (missions.length > 0) {
    const group: WorkRow = {
      key: 'group:missions',
      label: 'On missions',
      seconds: missions.reduce((sum, r) => sum + r.seconds, 0),
      xp: missions.reduce((sum, r) => sum + (r.xp || 0), 0),
      children: missions.sort((a, b) => b.seconds - a.seconds),
    }
    return [group, ...rows.filter(r => !missions.includes(r))].filter(r => r.seconds >= 1).sort((a, b) => b.seconds - a.seconds)
  }
  return rows.filter(r => r.seconds >= 1).sort((a, b) => b.seconds - a.seconds)
}

/** The agents' day as rows, the working ones on top of their own time, ticking (re-rendered each second by the caller). */
export function siliconRows(agents: Array<{ key: string; name: string; seconds: number; xp?: number; mission?: string }>, working: WorkingAgent[], now: number, shipped?: Map<string, Array<{ line: string }>>, sleeps: ReadonlyArray<SleepSpan> = []): WorkRow[] {
  const dayStart = localMidnight(now)
  // Under a name: what it did today in a player's words, not its job title (the owner, 6 Dec: "Morrow on Morrow the mission keeper").
  const linesOf = (name: string, id?: string) => { const l = (id ? shipped?.get(`id:${id}`) : undefined) || shipped?.get(name.toLowerCase()); return l && l.length ? l.map(e => e.line) : undefined }
  const rows: WorkRow[] = agents.map(a => ({ key: `s:${a.key}`, bookKey: a.key, label: a.name, seconds: a.seconds, xp: a.xp, lines: linesOf(a.name) }))
  const booked = new Map(rows.map(row => [row.bookKey, row]))
  for (const w of working) {
    const running = runningAgentSeconds(w, now, dayStart, sleeps)
    const row = booked.get(w.workKey || w.sessionId || w.id)
    if (row && !row.live) {
      row.agentId = w.id
      row.label = w.name
      row.seconds += running
      row.live = true
      row.lines = linesOf(w.name, w.id) || row.lines
    } else {
      rows.push({ key: `w:${w.id}`, agentId: w.id, label: w.name, seconds: running, live: true, lines: linesOf(w.name, w.id) })
    }
  }
  return rows.filter(r => r.seconds >= 1 || r.live).sort((a, b) => Number(Boolean(b.live)) - Number(Boolean(a.live)) || b.seconds - a.seconds)
}

/** One second's tick for the live rows. */
export function useSecond(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  return now
}

function Row({ row, tone, depth = 0, shade = false }: { row: WorkRow; tone: 'carbon' | 'silicon'; depth?: number; shade?: boolean }) {
  const [open, setOpen] = useState(false)
  const color = tone === 'carbon' ? CARBON : SILICON
  const canOpen = Boolean(row.children?.length) || Boolean(row.lines && row.lines.length > 1)
  const inStats = useContext(StatsAgentOpened) !== null
  const statsAgent = inStats && tone === 'silicon' && !canOpen
  return (
    <>
      <div
        data-work-row={row.live ? 'live' : 'row'}
        className={`flex items-baseline justify-between gap-x-2 rounded-sm px-1.5 py-0.5 ${statsAgent ? 'flex-wrap' : ''} ${canOpen ? 'cursor-pointer hover:bg-white/10' : ''}`}
        style={{ paddingLeft: 6 + depth * 14, background: shade ? 'rgba(255,255,255,0.05)' : undefined }}
        onClick={canOpen ? () => setOpen(v => !v) : undefined}
        {...(canOpen ? { role: 'button', tabIndex: 0, 'aria-expanded': open, onKeyDown: (event: React.KeyboardEvent) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setOpen(v => !v) } } } : {})}
      >
        <span className={`min-w-0 break-words ${row.live ? 'text-[17px] font-bold' : 'text-white/85'}`} style={row.live ? { color, textShadow: `0 0 10px ${color}aa` } : undefined}>
          {canOpen ? (open ? '▾ ' : '▸ ') : ''}
          {row.live && <span className="mr-1.5 inline-block h-2 w-2 animate-pulse rounded-full align-middle" style={{ background: color, boxShadow: `0 0 8px ${color}` }} />}
          {statsAgent
            ? <StatsAgentName name={row.label} id={row.agentId} bookKey={row.bookKey} />
            : row.label}
          {statsAgent && row.live && row.agentId && <LiveStatsHarness id={row.agentId} />}
          {row.note && <span className="text-[11px] font-normal text-white/45"> · {row.note}</span>}
          {row.lines?.length ? <span className="block text-[13px] font-normal leading-snug text-white/70">{row.lines[0]}</span> : null}
        </span>
        {typeof row.multiplier === 'number' ? (
          <span
            data-work-mission-cols="1"
            className="inline-grid shrink-0 grid-cols-[auto_3.1rem_4.25rem] items-baseline gap-x-2 tabular-nums text-white/80"
          >
            <span className="text-right">{formatClock(row.seconds)}</span>
            <span
              data-work-mult="1"
              className="text-right font-semibold text-amber-200/80"
              title={`Mission XP multiplier: ${row.multiplier.toFixed(1)}×`}
            >
              {row.multiplier.toFixed(1)}×
            </span>
            <span className="text-right text-white/55">
              {typeof row.xp === 'number' ? `${Math.round(row.xp)} XP` : ''}
            </span>
          </span>
        ) : (
          <span className={`shrink-0 tabular-nums ${statsAgent ? 'ml-auto' : ''} ${row.live ? 'text-[17px] font-bold' : 'text-white/80'}`} style={row.live ? { color } : undefined}>
            {formatClock(row.seconds)}{typeof row.xp === 'number' ? <span className="text-white/45"> · {Math.round(row.xp)} XP</span> : null}
          </span>
        )}
      </div>
      {row.lines && row.lines.length > 1 && (
        <MindcraftRoll open={open}>
          <div style={{ paddingLeft: 6 + depth * 14 + 6 }}>{row.lines.slice(1, 5).map((line, i) => <span key={i} className="block px-1.5 text-[13px] font-normal leading-snug text-white/55">{line}</span>)}</div>
        </MindcraftRoll>
      )}
      {row.children?.length ? (
        <MindcraftRoll open={open}>
          {row.children.map(child => <Row key={child.key} row={child} tone={tone} depth={depth + 1} />)}
        </MindcraftRoll>
      ) : null}
    </>
  )
}

/** A list of rows; empty: a quiet line. */
export function WorkRowList({ rows, tone, empty }: { rows: WorkRow[]; tone: 'carbon' | 'silicon'; empty: string }) {
  if (!rows.length) return <div className="py-1 text-white/45">{empty}</div>
  return <div data-work-rows={tone} className="flex flex-col">{rows.map((row, index) => <Row key={row.key} row={row} tone={tone} shade={index % 2 === 1} />)}</div>
}

/** A small "how it counts" mark: the explainer as a tooltip, for newcomers (the owner, 2026-11-25). */
export function HowItCounts({ text, label = 'how it counts' }: { text: string; label?: string }) {
  return <span className="cursor-help text-[11px] text-white/45 underline decoration-dotted" title={text}>ⓘ {label}</span>
}
