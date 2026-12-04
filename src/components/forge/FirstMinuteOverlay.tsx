'use client'
// ░▒▓ FIRST MINUTE — "tap to cast" from the first second, a tap on the world casts, the book opens after three ▓▒░
// The page side of src/lib/first-minute.ts (prototype, behind a switch that is off): one line on screen until the
// third cast, a short tap or click on the 3D view casts the bolt in hand (a drag still turns the camera), and the
// third cast opens the spell book on Combat (oasis:open-spellbook).

import { useEffect, useState, useSyncExternalStore } from 'react'

import {
  FIRST_MINUTE_CASTS,
  finishFirstMinute,
  firstMinuteEnabled,
  getFirstMinuteState,
  noteFirstMinuteCast,
  subscribeFirstMinute,
} from '@/lib/first-minute'
import { isProbablyMobileDevice } from '@/lib/mobile-controls'
import { freeMouseCasting } from '@/lib/cursor-aim'

const TAP_MAX_MS = 350
const TAP_MAX_MOVE_PX = 12

export function FirstMinuteOverlay() {
  const [enabled, setEnabled] = useState(false)
  const state = useSyncExternalStore(subscribeFirstMinute, getFirstMinuteState, getFirstMinuteState)
  const [touch, setTouch] = useState(false)

  useEffect(() => {
    setEnabled(firstMinuteEnabled())
    setTouch(isProbablyMobileDevice())
  }, [])

  // Count the casts; the third opens the book on Combat.
  useEffect(() => {
    if (!enabled) return
    const onCast = () => {
      if (!getFirstMinuteState().dummy) return
      if (noteFirstMinuteCast()) {
        // A breath to see the third bolt land, then the book.
        window.setTimeout(() => window.dispatchEvent(new CustomEvent('oasis:open-spellbook', { detail: { page: 'combat' } })), 900)
      }
    }
    window.addEventListener('oasis:spell-cast', onCast)
    return () => window.removeEventListener('oasis:spell-cast', onCast)
  }, [enabled])

  // A short tap or click on the 3D view casts (until the guided part is over). Under pointer lock the left button
  // casts already; a drag turns the camera as before.
  useEffect(() => {
    if (!enabled) return
    let down: { x: number; y: number; at: number; id: number } | null = null
    // The 3D view, or the phone's look surface lying over it (MobileOasisControls).
    const onCanvas = (target: EventTarget | null) => target instanceof HTMLCanvasElement || (target instanceof HTMLElement && target.hasAttribute('data-look-surface'))
    const onDown = (e: PointerEvent) => {
      if (!onCanvas(e.target) || (e.pointerType === 'mouse' && e.button !== 0)) return
      down = { x: e.clientX, y: e.clientY, at: performance.now(), id: e.pointerId }
    }
    const onUp = (e: PointerEvent) => {
      const d = down
      down = null
      if (!d || d.id !== e.pointerId) return
      const st = getFirstMinuteState()
      // Third person, free mouse: the bolt layer casts on the click itself, at the cursor (lib/cursor-aim.ts): not twice.
      if (st.done || !st.dummy || document.pointerLockElement || freeMouseCasting()) return
      if (performance.now() - d.at > TAP_MAX_MS || Math.hypot(e.clientX - d.x, e.clientY - d.y) > TAP_MAX_MOVE_PX) return
      window.dispatchEvent(new CustomEvent('oasis:cast-firebolt'))
    }
    window.addEventListener('pointerdown', onDown, { capture: true })
    window.addEventListener('pointerup', onUp, { capture: true })
    return () => {
      window.removeEventListener('pointerdown', onDown, { capture: true })
      window.removeEventListener('pointerup', onUp, { capture: true })
    }
  }, [enabled])

  // The book opened by hand ends the guided part too.
  useEffect(() => {
    if (!enabled) return
    const onOpen = () => finishFirstMinute()
    window.addEventListener('oasis:spellbook-opened', onOpen)
    return () => window.removeEventListener('oasis:spellbook-opened', onOpen)
  }, [enabled])

  if (!enabled || !state.dummy || state.done) return null
  const left = FIRST_MINUTE_CASTS - state.casts
  return (
    <div data-first-minute="" className="pointer-events-none fixed inset-x-0 top-[24%] z-[calc(var(--z-hud)_+_6)] flex justify-center select-none">
      <style>{`@keyframes oasisFirstMinutePulse { 0%, 100% { opacity: 0.75; transform: scale(1); } 50% { opacity: 1; transform: scale(1.06); } }`}</style>
      <div className="rounded-full bg-black/55 px-5 py-2 text-center backdrop-blur-sm" style={{ animation: 'oasisFirstMinutePulse 1.3s ease-in-out infinite' }}>
        <div className="text-[18px] font-black uppercase tracking-[0.16em] text-amber-100 [text-shadow:0_0_12px_rgba(251,146,60,0.8)]">
          {touch ? 'Tap to cast' : 'Click to cast'}
        </div>
        <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-white/70">
          {state.casts === 0 ? 'hit the dummy' : `${left} more`}
        </div>
      </div>
    </div>
  )
}
