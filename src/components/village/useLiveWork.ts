'use client'

// ░▒▓ LIVE WORK — today's seconds as they run, for every figure that is running ▓▒░
// The owner, 2026-11-23: "it's not updating in real time... That's the whole point of Mindcraft." The book is
// written every 15 s (his time) and at the end of each turn (the agents'); in between, the page adds what it knows:
// his seconds not yet reported, and the running time of every agent turn going on now. Ticks once a second.

import { useEffect, useState, useSyncExternalStore } from 'react'
import { localMidnight } from '../../lib/village/work-vow'
import { useOasisStore } from '../../store/oasisStore'
import { SUBAGENT_STALE_MS } from '../../store/slices/agentEngineSlice'
import { getWorkVowState, refreshWorkVow, subscribeWorkVow } from './work-vow-client'

/** Seconds of agent turns running now, since the later of their start and the day's start (04:20). */
export function runningTurnSeconds(working: number[], now: number, dayStart: number): number {
  return working.reduce((sum, since) => sum + Math.max(0, now - Math.max(since, dayStart)) / 1000, 0)
}

/**
 * An agent working right now: since when (its turn), for the multiplier and the highlighted rows. An agent whose own turn
 * is over while a helper of its still runs (a background upload) works too (the owner, 27 Nov: "the helper of Tyler is
 * working, so that should count as one agent working"): `sinces` then holds each running helper's start, since every
 * helper counts in full (the book does the same when it ends). For a working agent, `sinces` is just its turn's start.
 */
export interface WorkingAgent { id: string; name: string; since: number; sessionId: string; sinces: number[]; helpersOnly?: boolean }

/** Seconds one working agent has run today so far, not yet in the book. */
export function runningAgentSeconds(w: Pick<WorkingAgent, 'sinces'>, now: number, dayStart: number): number {
  return runningTurnSeconds(w.sinces, now, dayStart)
}

/** Helpers still running, by start (a lost end stops counting after SUBAGENT_STALE_MS). */
export function runningHelperStarts(subagents: Array<{ status: string; startedAt: number }> | undefined, now: number): number[] {
  return (subagents || []).filter(s => s.status === 'running' && s.startedAt > 0 && now - s.startedAt <= SUBAGENT_STALE_MS).map(s => s.startedAt)
}

export function useLiveWork(): { mine: number; agents: number; date: string | null; working: WorkingAgent[] } {
  const state = useSyncExternalStore(subscribeWorkVow, getWorkVowState, getWorkVowState)
  // When each working agent's running turn began (not its status: a queued message waits as "working" too); for an agent between turns
  // with helpers still running, when each of them began.
  const working = useOasisStore(s => s.agentEngine.order.map(id => s.agentEngine.agents[id]).flatMap(a => {
    if (!a) return []
    if (a.status === 'working' && a.turnSince) return [`${a.id}${a.name || a.id}${a.turnSince}${a.sessionId || ''}${a.turnSince}`]
    const helpers = runningHelperStarts(a.subagents, Date.now())
    return helpers.length ? [`${a.id}${a.name || a.id}${Math.min(...helpers)}${a.sessionId || ''}${helpers.join(',')}h`] : []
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
  const list: WorkingAgent[] = working ? working.split('').map(item => {
    const [id, name, since, sessionId, sinces, helpersOnly] = item.split('')
    return { id, name, since: Number(since), sessionId, sinces: sinces.split(',').map(Number), ...(helpersOnly ? { helpersOnly: true } : {}) }
  }) : []
  if (!snapshot) return { mine: 0, agents: 0, date: null, working: list }
  const mine = snapshot.today.seconds + state.pendingSeconds
  const dayStart = localMidnight(now)
  const agents = (snapshot.agentHours?.today || 0) + list.reduce((sum, w) => sum + runningAgentSeconds(w, now, dayStart), 0)
  return { mine, agents, date: snapshot.date, working: list }
}
