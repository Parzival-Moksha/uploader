'use client'

// ░▒▓ MISSION TIMER BAR — the big timer, the pause button and the XP counter of the mission he is looking at ▓▒░
// The owner, 7 Dec 2026: "the timer should be relatively big", "a pause button", "an XP counter beside the timer".
// XP = minutes × the mission's multiplier × valor (src/lib/village/mission-xp.ts), live on the page; the book keeps the
// real number. Hipster places and styles it (className); it mounts useMissionLook, so the timer starts when it shows.

import type { CarbonMission } from '../../lib/village/carbon-missions'
import { missionMultiplier, xpForMinutes } from '../../lib/village/mission-xp'
import { useMissionLook } from './useMissionLook'

const clock = (total: number) => `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`

export function MissionTimerBar({ mission, valor = 1, onChange, className }: { mission: Pick<CarbonMission, 'file' | 'priority'>; valor?: number; onChange?: (seconds: number) => void; className?: string }) {
  const look = useMissionLook(mission.file)
  const xp = Math.round(xpForMinutes(look.seconds / 60, mission.priority, valor) * 10) / 10
  void onChange
  return (
    <div data-mindcraft="timer-bar" data-paused={look.paused ? 'true' : 'false'} className={className ?? 'flex flex-wrap items-center gap-3'} style={{ display: 'flex', flexWrap: 'wrap', flexShrink: 0 }}>
      <span data-mindcraft="multiplier" className="text-[38px] font-bold leading-none tabular-nums text-amber-100">{missionMultiplier(mission.priority).toFixed(1)}x</span>
      <span data-mindcraft="timer" className="text-[24px] font-bold leading-none tabular-nums text-white">{clock(look.seconds)}</span>
      <button type="button" data-mindcraft="pause" onClick={look.togglePause} className="rounded border border-white/30 px-3 py-1 text-[16px] text-white hover:bg-white/10">{look.paused ? '▶ go on' : '⏸ pause'}</button>
      <span data-mindcraft="xp-counter" className="text-[14px] leading-none text-amber-200">+{xp.toFixed(1)} XP</span>
    </div>
  )
}
