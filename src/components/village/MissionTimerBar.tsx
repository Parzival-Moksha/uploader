'use client'

// ░▒▓ MISSION TIMER BAR — the big timer, the pause button and the XP counter of the mission he is looking at ▓▒░
// The owner, 7 Dec 2026: "the timer should be relatively big", "a pause button", "an XP counter beside the timer".
// XP = minutes × the mission's multiplier × valor (src/lib/village/mission-xp.ts), live on the page; the book keeps the
// real number. Hipster places and styles it (className); it mounts useMissionLook, so the timer starts when it shows.

import type { CarbonMission } from '../../lib/village/carbon-missions'
import { missionMultiplier, xpForMinutes } from '../../lib/village/mission-xp'
import { missionFinished } from '../../lib/village/mission-completion'
import { MissionStartButton } from './MissionStartButton'
import { useMissionLook } from './useMissionLook'
import { runClock } from '../../lib/village/own-mission'
import { activeIsMission, creditedElsewhere, formatClock, type WorkLane } from '../../lib/village/work-vow'
import { getWorkVowState, missionSpentSeconds, pauseOwnRun, subscribeWorkVow } from './work-vow-client'
import { useMemo, useSyncExternalStore } from 'react'

export function MissionTimerBar({ mission, lane, valor = 1, onChange, className, start = true }: { mission: Pick<CarbonMission, 'file' | 'priority'> & { markdown?: string }; lane: WorkLane; valor?: number; onChange?: (seconds: number) => void; className?: string; /** False where the mission has its own Start (his own, with its minutes). */ start?: boolean }) {
  const finished = useMemo(() => missionFinished(lane, mission.markdown || ''), [lane, mission.markdown])
  const look = useMissionLook(finished ? null : mission.file, lane)
  const work = useSyncExternalStore(subscribeWorkVow, getWorkVowState, getWorkVowState)
  // The one number every screen shows: all his time on this mission, going on from where it was.
  const active = work.snapshot?.active
  const spent = missionSpentSeconds(work, mission.file, lane)
  const elsewhere = creditedElsewhere(active, mission.file, lane)
  // His own timed mission: its clock and its pause are the ones bottom left.
  const run = active?.run && activeIsMission(active, mission.file, lane) ? active.run : null
  const left = run && active ? runClock(active.startedAt, run, Date.now(), work.snapshot?.sleeps || []) : null
  const paused = run ? run.pausedAt !== null : look.paused
  const pause = () => { if (run) void pauseOwnRun(run.pausedAt === null); else look.togglePause() }
  const xp = Math.round(xpForMinutes(spent / 60, mission.priority, valor) * 10) / 10
  void onChange
  return (
    <div data-mindcraft="timer-bar" data-paused={paused ? 'true' : 'false'} className={className ?? 'flex flex-wrap items-center gap-3'} style={{ display: 'flex', flexWrap: 'wrap', flexShrink: 0 }}>
      <span data-mindcraft="multiplier" className="text-[38px] font-bold leading-none tabular-nums text-amber-100">{missionMultiplier(mission.priority).toFixed(1)}x</span>
      <span data-mindcraft="timer" className="text-[24px] font-bold leading-none tabular-nums text-white" title="Your time on this mission so far">{formatClock(spent)}</span>
      {left && <span data-mindcraft="run-clock" className="text-[14px] leading-none tabular-nums text-emerald-200">this run {formatClock(left.seconds)}{run?.plannedSeconds === null ? '' : left.over ? ' over' : ' left'}</span>}
      {!finished && (run || !elsewhere) && <button type="button" data-mindcraft="pause" onClick={pause} className="rounded border border-white/30 px-3 py-1 text-[16px] text-white hover:bg-white/10">{paused ? '▶ go on' : '⏸ pause'}</button>}
      {start && (!finished || activeIsMission(active, mission.file, lane)) && <MissionStartButton file={mission.file} lane={lane} />}
      {elsewhere && !start && <span className="text-[13px] text-amber-200">your time is on “{active?.title}”</span>}
      <span data-mindcraft="xp-counter" className="text-[14px] leading-none text-amber-200">{xp.toFixed(1)} XP</span>
    </div>
  )
}
