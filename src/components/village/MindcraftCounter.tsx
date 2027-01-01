'use client'

// The HUD mission button. The count and the XP come from mission-xp. This file only draws them.

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { useKitStyle } from '@/components/ui-kit'
import { playMenuSound } from '@/lib/game-menu/menu-sounds'
import { useGameMenu } from '@/lib/game-menu/menu-store'
import type { CarbonMission } from '@/lib/village/carbon-missions'
import { openMissionCount } from '@/lib/village/mission-xp'
import { activeLane, formatClock } from '@/lib/village/work-vow'
import { getWorkVowState, missionSpentSeconds, subscribeWorkVow } from './work-vow-client'
import { openMindcraft } from './MindcraftView'
import { counterCopy, useMindcraftLook } from './mindcraft-look'
import { NOW_CHANGED } from './NowMissions'

export function MindcraftCounter() {
  useMindcraftLook()
  const kit = useKitStyle()
  const [missions, setMissions] = useState<CarbonMission[] | null>(null)

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/village/questions', { cache: 'no-store' })
      const data = await response.json() as { missions?: CarbonMission[] }
      if (!response.ok) return
      setMissions(data.missions || [])
    } catch {
      // The list reads the same book. The button keeps the last numbers it had.
    }
  }, [])

  useEffect(() => {
    void load()
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load() }, 30_000)
    const reload = () => { void load() }
    window.addEventListener(NOW_CHANGED, reload)
    window.addEventListener('oasis:profile-updated', reload)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener(NOW_CHANGED, reload)
      window.removeEventListener('oasis:profile-updated', reload)
    }
  }, [load])

  const work = useSyncExternalStore(subscribeWorkVow, getWorkVowState, getWorkVowState)
  // The mission being counted (Start): named here, with all his time on it so far.
  const active = work.snapshot?.active || null
  const lane = activeLane(active)
  // The same number as the mission's own page. A record with no list is from before lists: an agents' mission.
  const spent = active ? missionSpentSeconds(work, active.file, lane ?? 'silicon') : 0
  const held = Boolean(active?.run?.pausedAt || work.paused)
  const ready = missions !== null
  const earnedXp = work.snapshot?.ownerTotalXp ?? 0
  const copy = counterCopy(ready ? openMissionCount(missions) : 0, earnedXp)
  const open = () => {
    playMenuSound(useGameMenu.getState().prefs.sound, 'click')
    // While a mission is counted the button goes straight to it (the owner, 10 Dec).
    if (active) openMindcraft(active.file, lane ?? 'silicon')
    else openMindcraft()
  }

  return (
    <button
      type="button"
      data-mindcraft="counter"
      data-kit-style={kit}
      className="mc-counter"
      data-active={active ? '1' : '0'}
      onClick={open}
      title={active ? `Counting on: ${active.title}. Click to open it.` : 'Open missions, and your Mindcraft XP. Click to open the list.'}
    >
      <span className="mc-counter-icon" aria-hidden="true">
        <svg className="mc-icon mc-icon-glass" viewBox="0 0 48 48">
          <path d="M24 3 42 17 24 45 6 17Z" fill="currentColor" opacity="0.9" />
          <path d="M6 17 24 3l18 14-18 5L6 17Z" fill="#fff" opacity="0.38" />
        </svg>
        <svg className="mc-icon mc-icon-forged" viewBox="0 0 48 48">
          <path fill="currentColor" d="M8 14h26c3 0 7 2 8 6v3H8v-3c0-3 0-6 0-6z" />
          <path fill="currentColor" d="M4 20h8v5H4z" />
          <path fill="currentColor" d="M16 23h16v8H16z" />
          <path fill="currentColor" d="M10 33h28v6H10z" />
        </svg>
        <svg className="mc-icon mc-icon-parchment" viewBox="0 0 48 48">
          <path d="M16 8h16c4 0 7 3 7 7v18c0 4-3 7-7 7H16c-4 0-7-3-7-7V15c0-4 3-7 7-7z" fill="none" stroke="currentColor" strokeWidth="2.2" />
          <path d="M12 12c-3 1-4 4-4 7v12c0 3 1 5 4 6" fill="none" stroke="currentColor" strokeWidth="2.2" />
          <path d="M18 18h14M18 24h14M18 30h9" fill="none" stroke="currentColor" strokeWidth="1.6" />
        </svg>
        <svg className="mc-icon mc-icon-terminal" viewBox="0 0 48 48">
          <rect x="7" y="10" width="34" height="28" fill="none" stroke="currentColor" strokeWidth="2.4" />
          <path d="M14 20l6 4-6 4M23 28h10" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="square" strokeLinejoin="miter" />
        </svg>
      </span>
      <span className="mc-counter-copy">
        <span className="mc-counter-open">{ready ? copy.openLabel : 'reading'}</span>
        <span className="mc-counter-xp">{ready ? copy.xpLabel : '…'}</span>
        {active && <span className="mc-counter-active" data-mindcraft="counter-active">{held ? '❙❙' : '▶'} {formatClock(spent)} · {active.title}</span>}
      </span>
    </button>
  )
}
