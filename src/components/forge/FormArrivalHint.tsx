'use client'

// ░▒▓ FORM ARRIVAL HINT — one line for two seconds, then gone (Forms v3, 14 Dec) ▓▒░
// A Google Form world has no onboarding quests. A newcomer lands facing the Welcome sign and needs only one thing: how to
// walk. WASD on a keyboard, the left thumbstick on a phone. It takes no taps and never comes back in the same visit.

import { useEffect, useState } from 'react'
import { useOasisStore } from '@/store/oasisStore'

export const FORM_ARRIVAL_HINT_MS = 2200

export function formArrivalHintText(mobile: boolean): string {
  return mobile ? 'Use the left thumbstick to walk' : 'Press W A S D to walk'
}

export function FormArrivalHint({ active, mobile }: { active: boolean; mobile: boolean }) {
  const worldId = useOasisStore(s => s.viewingWorldId || s.activeWorldId)
  const worldReady = useOasisStore(s => s._worldReady)
  const [shownFor, setShownFor] = useState<string | null>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (!active || !worldReady || !worldId || shownFor === worldId) return
    setShownFor(worldId)
    setVisible(true)
  }, [active, worldReady, worldId, shownFor])

  // The expiry lives in its own effect, keyed on what is shown: setShownFor above re-runs the first effect, and a timer started
  // there was cleaned up by that very re-run (a phone, with no keydown to clear it, kept the hint for good: Merge Kid, 14 Dec).
  useEffect(() => {
    if (!visible) return
    const timer = window.setTimeout(() => setVisible(false), FORM_ARRIVAL_HINT_MS)
    // The first step ends it sooner: a walker has the hint's whole answer.
    const hide = () => setVisible(false)
    window.addEventListener('keydown', hide, { once: true })
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('keydown', hide)
    }
  }, [visible, shownFor])

  if (!active || !visible) return null
  return (
    <div
      data-form-arrival-hint
      role="status"
      className="pointer-events-none fixed inset-x-0 bottom-24 z-[calc(var(--z-hud)_+_2)] flex justify-center px-4 max-[700px]:bottom-40"
    >
      <div
        className="rounded-md border border-amber-200/40 bg-black/65 px-5 py-2 text-[15px] font-black uppercase tracking-[0.18em] text-amber-100 shadow-[0_0_24px_rgba(251,191,36,0.25)]"
        style={{ animation: 'formHintIn 260ms ease-out both' }}
      >
        {formArrivalHintText(mobile)}
      </div>
      <style>{'@keyframes formHintIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}@media (prefers-reduced-motion:reduce){[data-form-arrival-hint] div{animation:none!important}}'}</style>
    </div>
  )
}
