// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// useXp — Client hook for awarding XP
// Fire-and-forget: call awardXp('CONJURE_ASSET') and it handles the rest
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

import { useCallback } from 'react'
import type { XpAction } from '@/lib/xp'
import { useAudioManager } from '@/lib/audio-manager'

interface XpResult {
  xp: number
  totalXp: number
  level: number
  leveledUp: boolean
  oldLevel?: number
}

const API_BASE = typeof window !== 'undefined'
  ? `${window.location.origin}${process.env.NEXT_PUBLIC_BASE_PATH || ''}/api/xp`
  : '/api/xp'

// ═══════════════════════════════════════════════════════════════════════════
// Floating +XP indicator — pure DOM, no React needed
// ═══════════════════════════════════════════════════════════════════════════

let floatOffset = 0 // staggers multiple simultaneous awards

function showXpFloat(amount: number) {
  if (typeof document === 'undefined') return

  // Regular XP float
  const el = document.createElement('div')
  const yStart = 80 + floatOffset * 30
  floatOffset++
  setTimeout(() => { floatOffset = Math.max(0, floatOffset - 1) }, 400)

  el.textContent = `+${amount} XP`
  Object.assign(el.style, {
    position: 'fixed',
    top: `${yStart}px`,
    left: '50%',
    transform: 'translateX(-50%)',
    color: '#A855F7',
    fontSize: '14px',
    fontFamily: "'Courier New', 'Apple Color Emoji', 'Oasis Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', monospace",
    fontWeight: 'bold',
    textShadow: '0 0 12px rgba(168,85,247,0.6)',
    pointerEvents: 'none',
    zIndex: '99999',
    transition: 'all 2.5s ease-out',
    opacity: '1',
  })
  document.body.appendChild(el)
  requestAnimationFrame(() => {
    el.style.top = `${yStart - 60}px`
    el.style.opacity = '0'
  })
  setTimeout(() => el.remove(), 3000)
}

// ═══════════════════════════════════════════════════════════════════════════
// LEVEL-UP VFX — de puta madre celebration
// Screen flash + particle burst + title announcement + badge reveal
// ═══════════════════════════════════════════════════════════════════════════

// Not shown since 26 Nov (the owner: drop the titles for now; a level is "Level 5" and nothing else). Kept for when
// he decides again; getTitleForLevel is not called.
const LEVEL_TITLES: { min: number; max: number; title: string; badge: string }[] = [
  { min: 1,  max: 4,  title: 'Apprentice',   badge: '\u2591' },
  { min: 5,  max: 9,  title: 'Journeyman',   badge: '\u2592' },
  { min: 10, max: 14, title: 'Architect',     badge: '\u2593' },
  { min: 15, max: 19, title: 'Worldsmith',    badge: '\u2588' },
  { min: 20, max: 24, title: 'Dreamweaver',   badge: '\u25C8' },
  { min: 25, max: 29, title: 'Archmage',      badge: '\u2726' },
  { min: 30, max: 39, title: 'Oasis Elder',   badge: '\u2756' },
  { min: 40, max: 49, title: 'Realm Lord',    badge: '\u262F' },
  { min: 50, max: 99, title: 'Enlightened',   badge: '\u0950' },
]

export function getTitleForLevel(level: number) {
  return LEVEL_TITLES.find(t => level >= t.min && level <= t.max) || LEVEL_TITLES[LEVEL_TITLES.length - 1]
}

// The level-up celebration is the LevelUpBanner (src/components/forge/LevelUpBanner.tsx): it watches the level itself and
// plays the cue once, from whichever side the XP came (this hook, a quest, the vitals).

/** Award XP for an action. Fire-and-forget — errors are swallowed. */
export async function awardXp(action: XpAction, worldId?: string): Promise<XpResult | null> {
  try {
    const res = await fetch(API_BASE, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, worldId }),
    })
    if (!res.ok) return null
    const result = await res.json() as XpResult
    if (result.xp > 0) {
      showXpFloat(result.xp)
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('oasis:xp-awarded', { detail: result }))
      }
    }
    return result
  } catch {
    return null
  }
}

/** How long a first-step award may take, headers and body together, before it counts as no answer. */
export const FIRST_STEP_XP_DEADLINE_MS = 15_000

/**
 * A first-quests control step's XP (POST /api/xp/first-step): the server books it once ever per visitor and step, so
 * the page may send it again after any failure (Merge Kid, 13 Dec). `ok: false` (send again later) only when no
 * answer came: offline, a 429, a 5xx, or nothing whole within the deadline (a held body aborts, so the page's
 * retry loop never hangs; Merge Kid). Any other 4xx is an answer (a missing route or session, a step the server
 * does not know): settled with nothing paid, never sent forever (Merge Goat). `claimed` is false when it was
 * already booked (another tab, an earlier try whose answer was lost): no "+25" then.
 */
export async function sendFirstStepXp(step: string, deadlineMs = FIRST_STEP_XP_DEADLINE_MS): Promise<{ ok: true; xp: number; claimed: boolean } | { ok: false }> {
  const abort = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<null>(resolve => { timer = setTimeout(() => { abort.abort(); resolve(null) }, deadlineMs) })
  const attempt = (async () => {
    const res = await fetch(`${API_BASE}/first-step`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ step }), signal: abort.signal })
    if (res.status === 429 || res.status >= 500) return null
    if (res.status >= 400) return { ok: true as const, xp: 0, claimed: false }
    if (!res.ok) return null
    const result = await res.json() as XpResult & { claimed?: boolean }
    const claimed = result.claimed === true && result.xp > 0
    if (claimed) {
      showXpFloat(result.xp)
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('oasis:xp-awarded', { detail: result }))
    }
    return { ok: true as const, xp: claimed ? result.xp : 0, claimed }
  })().catch(() => null)
  try {
    return (await Promise.race([attempt, deadline])) ?? { ok: false }
  } finally {
    clearTimeout(timer)
    abort.abort()
  }
}

/** What the server said about a claim: paid now, booked before, or no usable answer (refused, down, offline, too slow). */
export type StepClaim = { verdict: 'paid'; xp: number } | { verdict: 'already' } | { verdict: 'failed' }

/**
 * A once-ever step's XP (POST /api/xp/first-step) with the three answers told apart, for a page that must SAY what
 * happened (Merge Kid, 15 Dec: a 401 or 403 was told to the visitor as "already paid"). Only a whole 200 with success true,
 * claimed false and xp 0 is "already"; every other answer, and no answer, is "failed". Never throws.
 */
export async function claimStepXp(step: string, deadlineMs = FIRST_STEP_XP_DEADLINE_MS): Promise<StepClaim> {
  const abort = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<null>(resolve => { timer = setTimeout(() => { abort.abort(); resolve(null) }, deadlineMs) })
  const attempt = (async (): Promise<StepClaim | null> => {
    const res = await fetch(`${API_BASE}/first-step`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ step }), signal: abort.signal })
    if (res.status !== 200) return { verdict: 'failed' }
    const result = await res.json() as Partial<XpResult> & { claimed?: unknown; success?: unknown }
    // Only a whole answer counts: an explicit success, a boolean claimed, and XP that agrees with it (0 for "already",
    // a finite positive number for "paid"). Anything missing or contradicting is no answer (Merge Kid, 15 Dec).
    if (result.success !== true || typeof result.claimed !== 'boolean') return { verdict: 'failed' }
    const xp = result.xp
    if (!result.claimed) return xp === 0 ? { verdict: 'already' } : { verdict: 'failed' }
    if (typeof xp !== 'number' || !Number.isFinite(xp) || xp <= 0) return { verdict: 'failed' }
    showXpFloat(xp)
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('oasis:xp-awarded', { detail: result }))
    return { verdict: 'paid', xp }
  })().catch(() => null)
  try {
    return (await Promise.race([attempt, deadline])) ?? { verdict: 'failed' }
  } finally {
    clearTimeout(timer)
    abort.abort()
  }
}

/** React hook wrapper for awardXp */
export function useXp() {
  const award = useCallback(async (action: XpAction, worldId?: string) => {
    return awardXp(action, worldId)
  }, [])

  return { awardXp: award }
}
