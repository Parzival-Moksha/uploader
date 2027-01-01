'use client'

// ░▒▓ LIVE WORK — today's seconds as they run, for every figure that is running ▓▒░
// The owner, 2026-11-23: "it's not updating in real time... That's the whole point of Mindcraft." The book is
// written every 15 s (his time) and at the end of each turn (the agents'); in between, the page adds what it knows:
// his seconds not yet reported, and the running time of every agent turn going on now. Ticks once a second.

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { formatClock, hourKey, localDay, localMidnight, localOffsetMinutes } from '../../lib/village/work-vow'
import { awakeIntervals, awakeMsBetween, mergeSleepSpans, type SleepSpan } from '../../lib/village/sleep-clock'
import { formatLedgerInference, LEDGER_REFRESH, type SiliconNet } from '../../lib/village/ledger-stats'
import { onLedgerPush } from '../../lib/village/ledger-push'
import { villageAgentKey } from '../../lib/village/village-layout'
import { useOasisStore } from '../../store/oasisStore'
import { bookKey, type BookKind, type EndedSplit, type RunMark } from './MindcraftChart'
import { SUBAGENT_STALE_MS } from '../../store/slices/agentEngineSlice'
import { getWorkVowState, refreshWorkVow, subscribeWorkVow } from './work-vow-client'

/** Awake seconds of agent turns running now, since the later of their start and the day's start (04:20), excluding PC sleep. */
export function runningTurnSeconds(working: number[], now: number, dayStart: number, sleeps: ReadonlyArray<SleepSpan> = []): number {
  return working.reduce((sum, since) => sum + awakeMsBetween(Math.max(since, dayStart), now, sleeps) / 1000, 0)
}

/**
 * The same running time, by local clock hour ("2026-12-17T19"): each run gives each hour only the awake part that fell
 * in it (excluding PC sleep / hibernation spans, so a turn open across sleep never paints sleeping hours), as the book's
 * addHourly will when the run ends. `floor`: no time before it (for the 24 h chart, liveHourFloor: clock hours, not 04:20).
 */
export function runningSecondsByHour(working: number[], now: number, floor: number, offsetMinutes = localOffsetMinutes(now), sleeps: ReadonlyArray<SleepSpan> = []): Record<string, number> {
  const out: Record<string, number> = {}
  for (const since of working) {
    const start = Math.max(since, floor)
    if (!(now > start)) continue
    for (const seg of awakeIntervals(start, now, sleeps)) {
      let end = seg.to
      for (let guard = 0; end > seg.from && guard < 48; guard += 1) {
        const local = end + offsetMinutes * 60_000
        const hourStart = Math.floor((local - 1) / 3600_000) * 3600_000 - offsetMinutes * 60_000
        const from = Math.max(seg.from, hourStart)
        const key = hourKey(end - 1, offsetMinutes)
        out[key] = (out[key] || 0) + (end - from) / 1000
        end = from
      }
    }
  }
  return out
}

/**
 * A run going on now: whose (the agent's name, as the book labels its hours), which of the agent's book entries it will
 * land in (a turn: its own seconds; a helper: its helpers' seconds), its split by hour, and `mark`: that entry in the live
 * figure's book when the page first saw it run (on the book day of that read). A running turn is not in the book yet,
 * so the mark can never hold the run itself (Merge Kid, 17 Dec: the booking and the idle status reach the page together).
 */
export interface LiveRun { name: string; kind: BookKind; byHour: Record<string, number>; mark?: RunMark }

/**
 * A run that ended (left the working list): whose, which entry, when, its last split by hour, and its marks. The chart
 * compares those entries in its own book with the marks to tell whether this very run is in it.
 */
export interface EndedRun extends EndedSplit { key: string }

/** How long an ended run's split is kept: well past the chart's next read of the book (it only fills what the book lacks). */
export const ENDED_RUN_KEEP_MS = 30 * 60_000

/** The live figure's book today by entry (bookKey: day, own or helpers, name); several entries of one name add up. */
export function bookedEntries(date: string, agents: Array<{ name: string; ownSeconds: number; helperSeconds: number }>): Record<string, number> {
  const out: Record<string, number> = {}
  for (const a of agents) {
    out[bookKey(date, 'own', a.name)] = (out[bookKey(date, 'own', a.name)] || 0) + a.ownSeconds
    out[bookKey(date, 'helpers', a.name)] = (out[bookKey(date, 'helpers', a.name)] || 0) + a.helperSeconds
  }
  return out
}

/**
 * A running run with its mark: kept from the first sighting, taken again only when the book's day changed under it
 * (a turn across 04:20 books on the day it ends). No book read yet: no mark, taken at the next read.
 */
export function markRun(prev: LiveRun | undefined, run: Omit<LiveRun, 'mark'>, date: string | null, booked: Record<string, number>): LiveRun {
  if (prev?.mark && (!date || prev.mark.date === date)) return { ...run, mark: prev.mark }
  if (!date) return { ...run }
  return { ...run, mark: { date, booked: booked[bookKey(date, run.kind, run.name)] || 0 } }
}

/**
 * The runs that ended since the last tick, put in front of those kept, each with the split it had when last seen and its
 * marks (Merge Kid, 17 Dec: a 17:30-19:15 turn must stay 30/60/15 until the chart's book holds it). `days`: the book days
 * the end may be booked to (the end tick's own day by the clock, and the live figure's book day then). A later one than
 * the run's mark gets a mark of 0: the run was going when that day began at 04:20, its entry empty then (Merge Kid: a
 * turn 03:50-04:20 first read idle on the new day, booked there). A run that ended before any book read has no mark and
 * is not kept: better a gap until the chart reads the book than counting it twice.
 */
export function nextEndedRuns(prev: Record<string, LiveRun>, current: Record<string, LiveRun>, ended: EndedRun[], now: number, days: Array<string | null> = []): EndedRun[] {
  const fresh: EndedRun[] = []
  for (const key of Object.keys(prev)) {
    const run = prev[key]
    if (key in current || !run.mark) continue
    const marks: RunMark[] = [run.mark]
    for (const day of days) if (day && day > run.mark.date && !marks.some(m => m.date === day)) marks.push({ date: day, booked: 0 })
    fresh.push({ key, name: run.name, kind: run.kind, at: now, marks, byHour: run.byHour })
  }
  const kept = ended.filter(run => now - run.at <= ENDED_RUN_KEEP_MS && !(run.key in current))
  return fresh.length || kept.length !== ended.length ? [...fresh, ...kept] : ended
}

/** The 24 h chart's floor: a day back, so a run across 04:20 keeps its hours before it (they are on the chart too). */
export function liveHourFloor(now: number): number {
  return now - 24 * 3600_000
}

/**
 * An agent working right now: since when (its turn), for the multiplier and the highlighted rows. An agent whose own turn
 * is over while a helper of its still runs (a background upload) works too (the owner, 27 Nov: "the helper of Tyler is
 * working, so that should count as one agent working"): `sinces` then holds each running helper's start, since every
 * helper counts in full (the book does the same when it ends). For a working agent, `sinces` is just its turn's start.
 */
export interface WorkingAgent { id: string; name: string; since: number; sessionId: string; workKey?: string; sinces: number[]; helpersOnly?: boolean }

/** Awake seconds one working agent has run today so far, not yet in the book. */
export function runningAgentSeconds(w: Pick<WorkingAgent, 'sinces'>, now: number, dayStart: number, sleeps: ReadonlyArray<SleepSpan> = []): number {
  return runningTurnSeconds(w.sinces, now, dayStart, sleeps)
}

/** Helpers still running, by start (a lost end stops counting after SUBAGENT_STALE_MS). */
export function runningHelperStarts(subagents: Array<{ status: string; startedAt: number }> | undefined, now: number): number[] {
  return (subagents || []).filter(s => s.status === 'running' && s.startedAt > 0 && now - s.startedAt <= SUBAGENT_STALE_MS).map(s => s.startedAt)
}

interface NetReading { date: string; sample: SiliconNet | null; stale: boolean }

/** Match Stats' rounding and sample provenance. Keep the compact H:MM:SS plate. */
export function siliconClock(today: string, reading: NetReading | null) {
  const current = reading?.date === today ? reading : null
  const sample = current?.sample
  const title = "Silicon shows your agents' net work today. Model time updates after each turn."
  if (!sample) return { text: '—', title: title + (current?.stale ? ' Ledger unavailable.' : ' Reading the ledger…') }
  const missing = formatLedgerInference(sample).tag === 'missing'
  return {
    text: missing ? '—' : formatClock(Math.round(sample.inferMs / 1000)),
    title: title + (sample.inferEstimatedLines ? ' Includes estimated time.' : '')
      + (sample.inferMissingLines ? ' Missing samples are excluded.' : '')
      + (current.stale ? ' Showing the last reading.' : ''),
  }
}

/** HUD only. A working turn can be blocked on a tool for hours. Its inference arrives on
 * ledger credit, so never add running seconds here. The HUD's live tick also catches 04:20. */
export function useSiliconNet(enabled: boolean) {
  const date = localDay(Date.now())
  const [reading, setReading] = useState<NetReading | null>(null)
  useEffect(() => {
    if (!enabled) return
    const hiddenPlate = window.matchMedia('(max-width: 700px), (pointer: coarse)')
    let disposed = false
    let request: AbortController | null = null
    let queued = false
    const refresh = async () => {
      if (disposed || hiddenPlate.matches || document.visibilityState !== 'visible') return
      // Combine pushes arriving during a slow read into one follow-up, never racing replies.
      if (request) { queued = true; return }
      const controller = new AbortController()
      request = controller
      const timeout = window.setTimeout(() => controller.abort(), 10_000)
      try {
        const response = await fetch('/api/village/ledger?view=silicon-net', { cache: 'no-store', signal: controller.signal })
        if ([401, 403, 404].includes(response.status)) {
          if (!disposed) setReading({ date, sample: null, stale: true })
          return
        }
        if (!response.ok) throw new Error('Ledger unavailable')
        const sample: SiliconNet = await response.json()
        if (sample.date !== date || ![sample.inferMs, sample.inferMeasuredLines, sample.inferMissingLines, sample.inferEstimatedLines]
          .every(n => Number.isFinite(n) && n >= 0)) throw new Error('No current reading')
        if (!disposed) setReading({ date, sample, stale: false })
      } catch {
        if (!disposed) setReading(prev => ({ date, sample: prev?.date === date ? prev.sample : null, stale: true }))
      } finally {
        window.clearTimeout(timeout)
        request = null
        if (queued) { queued = false; void refresh() }
      }
    }
    void refresh()
    const unsubscribe = onLedgerPush(refresh)
    const poll = window.setInterval(refresh, LEDGER_REFRESH.pagePollSeconds * 1000)
    document.addEventListener('visibilitychange', refresh)
    hiddenPlate.addEventListener('change', refresh)
    return () => {
      disposed = true
      request?.abort()
      unsubscribe()
      window.clearInterval(poll)
      document.removeEventListener('visibilitychange', refresh)
      hiddenPlate.removeEventListener('change', refresh)
    }
  }, [date, enabled])
  return siliconClock(date, reading)
}

/** Gross book time and running spans stay available for Daily, Stats and the hour chart. */
export function useLiveWork(): { mine: number; agents: number; agentsRunning: number; agentsByHour: Record<string, number>; agentsEnded: EndedSplit[]; date: string | null; working: WorkingAgent[]; sleeps: SleepSpan[] } {
  const state = useSyncExternalStore(subscribeWorkVow, getWorkVowState, getWorkVowState)
  const engineSleeps = useOasisStore(s => s.agentEngine.connection.server?.sleeps)
  // When each working agent's running turn began (not its status: a queued message waits as "working" too); for an agent between turns
  // with helpers still running, when each of them began.
  const working = useOasisStore(s => s.agentEngine.order.map(id => s.agentEngine.agents[id]).flatMap(a => {
    if (!a) return []
    if (a.status === 'working' && a.turnSince) return [[a.id, a.name || a.id, a.turnSince, a.sessionId, a.turnSince, '', villageAgentKey(a)].join('\u0001')]
    const helpers = runningHelperStarts(a.subagents, Date.now())
    return helpers.length ? [[a.id, a.name || a.id, Math.min(...helpers), a.sessionId, helpers.join(','), 'h', villageAgentKey(a)].join('\u0001')] : []
  }).join(''))
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  // A turn ended: its time leaves the running part and enters the book (the engine books it at once); read the
  // book again shortly, or the figure would drop until the next report.
  useEffect(() => {
    const timer = window.setTimeout(() => { void refreshWorkVow() }, 3000)
    return () => window.clearTimeout(timer)
  }, [working])
  const snapshot = state.snapshot
  // Use host-confirmed sleep spans (engine + page server) so a throttled browser tab never diverges from host time.
  const sleeps = mergeSleepSpans([...(engineSleeps || []), ...(snapshot?.sleeps || [])])
  const list: WorkingAgent[] = working ? working.split('').map(item => {
    const [id, name, since, sessionId, sinces, helpersOnly, workKey] = item.split('\u0001')
    return { id, name, since: Number(since), sessionId, workKey, sinces: sinces.split(',').map(Number), ...(helpersOnly ? { helpersOnly: true } : {}) }
  }) : []
  // Each run's split by hour, and those that just ended, kept for the chart until its book holds them.
  const runsRef = useRef<Record<string, LiveRun>>({})
  const endedRef = useRef<EndedRun[]>([])
  const bookDate = snapshot?.date || null
  const booked = bookDate ? bookedEntries(bookDate, snapshot?.summary?.agentHours?.agents || []) : {}
  const runs: Record<string, LiveRun> = {}
  for (const w of list) {
    for (const since of w.sinces) {
      const key = `${w.id}|${since}`
      runs[key] = markRun(runsRef.current[key], { name: w.name, kind: w.helpersOnly ? 'helpers' : 'own', byHour: runningSecondsByHour([since], now, liveHourFloor(now), undefined, sleeps) }, bookDate, booked)
    }
  }
  endedRef.current = nextEndedRuns(runsRef.current, runs, endedRef.current, now, [localDay(now), bookDate])
  runsRef.current = runs
  const agentsEnded: EndedSplit[] = endedRef.current.map(({ key: _key, ...run }) => run)
  if (!snapshot) return { mine: 0, agents: 0, agentsRunning: 0, agentsByHour: {}, agentsEnded, date: null, working: list, sleeps }
  const mine = snapshot.today.seconds + state.pendingSeconds
  const dayStart = localMidnight(now)
  // agentsRunning: today's awake part not booked yet (from 04:20); agentsByHour: the same runs by clock hour for the 24 h chart.
  const agentsRunning = list.reduce((sum, w) => sum + runningAgentSeconds(w, now, dayStart, sleeps), 0)
  const agents = (snapshot.agentHours?.today || 0) + agentsRunning
  const agentsByHour: Record<string, number> = {}
  for (const run of Object.values(runs)) for (const [hour, seconds] of Object.entries(run.byHour)) agentsByHour[hour] = (agentsByHour[hour] || 0) + seconds
  return { mine, agents, agentsRunning, agentsByHour, agentsEnded, date: snapshot.date, working: list, sleeps }
}
