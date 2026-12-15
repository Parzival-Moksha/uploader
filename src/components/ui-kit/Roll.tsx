'use client'

// ░▒▓ ROLL — a folding section rolls down and up instead of snapping (the owner, 10 Dec 2026: "everywhere") ▓▒░
// One CSS grid row from 0fr to 1fr, nothing measured per frame. Closed, its content is not rendered at all.
// A native <details> needs none of this: globals.css rolls those.

import { useEffect, useState, type ReactNode } from 'react'
import { useSmoothUi } from '@/lib/use-graphics-prefs'

const ROLL_MS = 280

/**
 * `children` may be a function: it is called only while the fold is open or rolling shut, never while it stays closed.
 * A fold whose body reads or serializes something should use it: JSX props are evaluated where the JSX is written, so a
 * body passed as plain children is computed on every render of the parent even while the fold is shut.
 */
export function Roll({ open, children, className }: { open: boolean; children: ReactNode | (() => ReactNode); className?: string }) {
  // Smooth UI off (Settings > Graphics, or the flop saver from tier 3): it opens and shuts at once, with no timers.
  const smooth = useSmoothUi()
  // Open on first paint stands open: only a press animates.
  const [kept, setKept] = useState(open)
  const [down, setDown] = useState(open)
  useEffect(() => {
    // Not smooth: the state still follows `open`, so turning Smooth UI on later starts from where the fold stands (no collapse and reopen).
    if (!smooth) { setKept(open); setDown(open); return }
    if (!open) {
      setDown(false)
      const gone = window.setTimeout(() => setKept(false), ROLL_MS)
      return () => window.clearTimeout(gone)
    }
    setKept(true)
    // Two frames: the closed row must be painted once for the transition to have somewhere to start.
    let frame = window.requestAnimationFrame(() => { frame = window.requestAnimationFrame(() => setDown(true)) })
    return () => window.cancelAnimationFrame(frame)
  }, [open, smooth])
  // The same two wrapper levels in both modes, so turning Smooth UI on or off while a fold is open keeps what is inside it
  // mounted (its focus, a half-typed prompt). Off: no transition and no timers, it simply stands open or is gone.
  if (!open && (!smooth || !kept)) return null
  return (
    <div data-roll={smooth ? (down ? '1' : '0') : '1'}
      className={`grid shrink-0${className ? ' ' + className : ''}${smooth ? ' transition-[grid-template-rows] duration-[280ms] ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none' : ''}`}
      style={{ gridTemplateRows: smooth && !down ? '0fr' : '1fr' }}>
      <div className="min-h-0 overflow-hidden" {...(open ? {} : ({ inert: '' } as object))}>{typeof children === 'function' ? children() : children}</div>
    </div>
  )
}
