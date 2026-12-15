'use client'

// ░▒▓ CREDITS — the rolling kind every game has (the owner, 1 Dec: "not about attribution manifest... every game has a
// real credits thing... rolling") ▓▒░
// The names roll up slowly (about 14 px a second); a tap holds them (they ease down to a stop, no jolt) and the next tap sets
// them going again; with reduced motion they stand still and scroll by hand. First the owner's words (the carbon dev, the
// inspiration, who we thank), then each maker once with what they made (src/lib/credits-groups.ts, read from
// data/credits.json), and at the very end "Licences": the full attribution list (CreditsTab), which several shipped packs
// require to stay reachable.

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import creditsData from '../../../data/credits.json'
import { groupCredits, type CreditSource } from '@/lib/credits-groups'
import { CreditsTab } from './CreditsTab'

/** The opening, in the owner's words (1 Dec: 'We credit Moksha'; the name spelled by him on 4 Dec, docs/questions/2026-12-02_credits-mocha.md). */
const OPENING: Array<{ heading: string; lines: string[] }> = [
  { heading: 'Carbon dev', lines: ['Parzival'] },
  { heading: 'Inspiration', lines: ['Ready Player One, by Ernest Cline'] },
  { heading: 'We credit', lines: ['Moksha'] },
  { heading: 'We thank', lines: ['Alan Turing', 'The frontier labs', 'The hardworking people of Taiwan'] },
]

/** Pixels a second at full roll (it was about four times this: 60 s for the whole roll, Hipster 14 Dec: "4x slower"). */
export const CREDITS_SPEED = 14
/** How long the roll takes to ease from full speed to a stop, and back (the time constant of the ease, seconds). */
export const CREDITS_EASE = 0.45

/** The next speed of the roll: it eases toward `target` (full speed, or 0 when held) without ever overshooting, and lands exactly on it. */
export function easeSpeed(speed: number, target: number, seconds: number): number {
  const next = speed + (target - speed) * (1 - Math.exp(-seconds / CREDITS_EASE))
  return Math.abs(target - next) < 0.05 ? target : next
}

function makers() {
  const categories = (creditsData as { categories?: Record<string, CreditSource[]> }).categories ?? {}
  return groupCredits(categories, ['user-generated'])
}

export function CreditsRoll() {
  const [licences, setLicences] = useState(false)
  const [held, setHeld] = useState(false)
  const [reduced, setReduced] = useState(false)
  const sections = useMemo(() => [...OPENING, ...makers()], [])
  const viewRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const motion = useRef({ y: 0, speed: CREDITS_SPEED, target: CREDITS_SPEED, last: 0, started: false })

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const read = () => setReduced(query.matches)
    read()
    query.addEventListener('change', read)
    return () => query.removeEventListener('change', read)
  }, [])

  useEffect(() => { motion.current.target = held ? 0 : CREDITS_SPEED }, [held])

  useEffect(() => {
    if (licences || reduced) {
      // Held still (reduced motion came on mid-roll, or Licences is up): no leftover transform, so hand-scrolling starts at the top with names in view.
      if (trackRef.current) trackRef.current.style.transform = ''
      motion.current.started = false
      return
    }
    let frame = 0
    const step = (now: number) => {
      const m = motion.current
      const view = viewRef.current
      const track = trackRef.current
      if (view && track) {
        const seconds = m.last ? Math.min(0.05, (now - m.last) / 1000) : 0
        m.last = now
        const height = track.offsetHeight
        const room = view.clientHeight
        if (!m.started) { m.y = room; m.started = true }
        m.speed = easeSpeed(m.speed, m.target, seconds)
        m.y -= m.speed * seconds
        if (m.y < -height) m.y = room
        track.style.transform = `translate3d(0, ${m.y.toFixed(2)}px, 0)`
      } else {
        m.last = 0
      }
      frame = window.requestAnimationFrame(step)
    }
    frame = window.requestAnimationFrame(step)
    return () => { window.cancelAnimationFrame(frame); motion.current.last = 0 }
  }, [licences, reduced])

  if (licences) {
    return (
      <div data-credits-licences>
        <button type="button" onClick={() => { motion.current.started = false; setLicences(false) }} className="mb-2 text-[11px] font-bold text-white/70 hover:text-white">← Credits</button>
        <CreditsTab />
      </div>
    )
  }

  const toggle = (event: MouseEvent | KeyboardEvent) => {
    if ((event.target as Element).closest('button')) return
    if (reduced) return
    setHeld(value => !value)
  }

  return (
    <div>
      <div
        ref={viewRef}
        // Rolling: one toggle (tap, Enter, Space). Reduced motion: no toggle exists, just a region to scroll with the arrow keys and Space.
        role={reduced ? 'region' : 'button'}
        tabIndex={0}
        aria-pressed={reduced ? undefined : held}
        aria-label={reduced ? 'Credits' : held ? 'Credits, held. Tap to roll on' : 'Credits, rolling. Tap to hold'}
        className="oasis-credits relative overflow-hidden rounded-md"
        data-credits-roll
        data-credits-held={held ? '' : undefined}
        onClick={toggle}
        onKeyDown={event => {
          // Only the roll's own keys: none in reduced motion (the region scrolls natively), and Enter or Space on the Licences button inside it is that button's press.
          if (reduced || (event.target as Element).closest('button')) return
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggle(event) }
        }}
        style={{
          height: 'clamp(150px, calc(100dvh - 230px), 380px)',
          cursor: reduced ? 'default' : 'pointer',
          touchAction: reduced ? 'auto' : 'manipulation',
          overflowY: reduced ? 'auto' : 'hidden',
          maskImage: 'linear-gradient(transparent, #000 14%, #000 86%, transparent)',
          WebkitMaskImage: 'linear-gradient(transparent, #000 14%, #000 86%, transparent)',
        }}
      >
        <div ref={trackRef} className="oasis-credits-track flex flex-col items-center gap-5 px-2 pb-8 text-center will-change-transform">
          <div className="text-[22px] font-black uppercase tracking-[0.3em]" style={{ color: '#f5c96a', textShadow: '0 0 18px rgba(245,201,106,0.45)' }}>The Oasis</div>
          {sections.map(section => (
            <div key={section.heading} className="flex flex-col items-center gap-1">
              <div className="text-[10px] font-black uppercase tracking-[0.26em]" style={{ color: '#3ef3e0' }}>{section.heading}</div>
              {section.lines.map(line => <div key={line} className="text-[13.5px] leading-snug text-white/90">{line}</div>)}
            </div>
          ))}
          <button type="button" onClick={() => setLicences(true)} className="mt-2 text-[11px] text-white/55 underline decoration-dotted underline-offset-2 hover:text-white" data-credits-licences-link>
            Licences
          </button>
        </div>
      </div>
      {/* Always reachable, not only when the roll reaches it. */}
      <div className="mt-1.5 flex items-center justify-between gap-2">
        <span className="text-[10.5px] text-white/45" data-credits-hint>{reduced ? '' : held ? 'Tap to roll on' : 'Tap to hold'}</span>
        <button type="button" onClick={() => setLicences(true)} className="text-[10.5px] text-white/45 underline decoration-dotted underline-offset-2 hover:text-white/80">Licences</button>
      </div>
    </div>
  )
}
