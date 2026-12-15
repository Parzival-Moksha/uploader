'use client'

// ░▒▓ MISSION START — "count my time on this one until I say stop" ▓▒░
// The owner, 10 Dec 2026: closing Mindcraft paused the mission's timer, so he could not walk a world (the Mindcraft
// gallery) while timed. Merely looking at a mission counts only while it is open (useMissionLook). Start makes it the
// book's active mission: every second he is active lands on it, with Mindcraft closed and across worlds, until Stop.
// The counter on the HUD names it (MindcraftCounter).

import { useState, useSyncExternalStore } from 'react'
import { activeIsMission, type WorkLane } from '../../lib/village/work-vow'
import { getWorkVowState, startMissionWork, stopMissionWork, subscribeWorkVow } from './work-vow-client'

const INLINE: React.CSSProperties = { width: 'auto', padding: '8px 16px 7px', display: 'inline-block' }

export function MissionStartButton({ file, lane }: { file: string; lane: WorkLane }) {
  const state = useSyncExternalStore(subscribeWorkVow, getWorkVowState, getWorkVowState)
  const [busy, setBusy] = useState(false)
  const active = state.snapshot?.active || null
  const mine = activeIsMission(active, file, lane)
  // His own timed mission is run from its strip bottom left: Start here must never end it by accident.
  const ownRun = Boolean(active?.run)
  const press = () => {
    setBusy(true)
    void (mine ? stopMissionWork(file, lane) : startMissionWork(file, lane)).finally(() => setBusy(false))
  }
  return (
    <span data-mindcraft="mission-start" data-on={mine ? '1' : '0'} className="inline-flex min-w-0 flex-wrap items-center gap-2">
      {mine && ownRun ? (
        <span className="text-[14px] text-emerald-200">▶ running: its clock is bottom left</span>
      ) : (
        <button
          type="button"
          onClick={press}
          disabled={busy || !state.snapshot || ownRun}
          data-tone={mine ? 'stop' : 'go'}
          className="mc-btn rounded border border-white/30 px-3 py-1 text-[16px] text-white disabled:opacity-40"
          style={INLINE}
          title={ownRun ? 'Your own mission is running: end it bottom left first' : mine ? 'Stop counting your time on this mission' : 'Count your time on this mission until you press Stop, also with Mindcraft closed and in other worlds'}
        >
          {mine ? '■ Stop' : '▶ Start'}
        </button>
      )}
      {mine && !ownRun && <span className="text-[13px] text-emerald-200">counting, also with Mindcraft closed</span>}
      {!mine && active && <span className="max-w-[220px] truncate text-[13px] text-amber-200">your time is on “{active.title}”</span>}
    </span>
  )
}
