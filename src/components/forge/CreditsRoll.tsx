'use client'

// ░▒▓ CREDITS — the rolling kind every game has (the owner, 1 Dec: "not about attribution manifest... every game has a
// real credits thing... rolling") ▓▒░
// The names roll up slowly (about 14 px a second); a tap holds them (they ease down to a stop, no jolt) and the next tap sets
// them going again; a wheel, a finger or the arrow keys move them by hand (the owner, 17 Dec); with reduced motion they stand still and scroll by hand. First the owner's words (the carbon dev, the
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

/**
 * Where the track's top stands after a hand scroll of `delta` px (down = positive, the names move up): from the top
 * of the names (0) to their end at the bottom of the view (room - height), never past either (the owner, 17 Dec:
 * "I wanna be able to scroll it because I don't wanna wait").
 */
export function scrollRoll(y: number, delta: number, room: number, height: number): number {
  const top = 0
  const end = Math.min(0, room - height)
  return Math.max(end, Math.min(top, Math.min(y, top) - delta))
}

/** A press on the roll that may become a drag: the pointer that owns it, where it last was, whether it has moved yet. */
export type RollDrag = { id: number; y: number; moved: boolean } | null

/** A pointer event on the roll, as the press reads it. */
export type RollPointer = { type: 'down' | 'move' | 'up' | 'cancel' | 'leave'; pointerId: number; clientY: number; buttons: number }

/**
 * One pointer event during a press: the press after it, how far to scroll, and whether it ended a drag (the click that
 * follows must not toggle hold). The press belongs to the pointer that pressed: while it lasts, every other pointer's
 * down, move, release or cancel is ignored (Merge Kid, 17 Dec: a second pointerdown mid-drag had taken it over). A move
 * of the owner with no button down means its release landed outside, where the roll never heard it: the press ends,
 * nothing scrolls (a later hover must never move the roll). So does leaving the roll before it became a drag (no
 * capture yet). Under 6 px it is still a tap. A down by the owner's own pointer starts afresh (its last release was lost).
 */
export function rollPointer(drag: RollDrag, ev: RollPointer): { drag: RollDrag; delta: number; dragged: boolean } {
  const same = { drag, delta: 0, dragged: false }
  if (ev.type === 'down') return drag && ev.pointerId !== drag.id ? same : { drag: { id: ev.pointerId, y: ev.clientY, moved: false }, delta: 0, dragged: false }
  if (!drag || ev.pointerId !== drag.id) return same
  if (ev.type === 'up') return { drag: null, delta: 0, dragged: drag.moved }
  if (ev.type === 'cancel') return { drag: null, delta: 0, dragged: false }
  if (ev.type === 'leave') return drag.moved ? same : { drag: null, delta: 0, dragged: false }
  if (ev.buttons === 0) return { drag: null, delta: 0, dragged: false }
  const delta = drag.y - ev.clientY
  if (!drag.moved && Math.abs(delta) < 6) return same
  return { drag: { id: drag.id, y: ev.clientY, moved: true }, delta, dragged: false }
}

/**
 * Whether a press toggles hold. Only the click a pointer makes as a drag ends is swallowed (and that clears the mark).
 * A key (Enter, Space) always toggles: a touch drag gives a pointerup but no click, so its mark stays set, and the next
 * Enter must not be taken for that drag's end (Merge Kid, 17 Dec: the first Enter after a touch drag did nothing).
 */
export function rollPress(kind: 'click' | 'key', dragged: boolean): { toggles: boolean; dragged: boolean } {
  if (kind === 'key') return { toggles: true, dragged }
  return dragged ? { toggles: false, dragged: false } : { toggles: true, dragged: false }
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

  // A wheel or a finger moves the names by hand, rolling or held; the roll goes on from where they were left.
  const drag = useRef<RollDrag>(null)
  const dragged = useRef(false)
  const scrollBy = (delta: number) => {
    const m = motion.current
    const view = viewRef.current
    const track = trackRef.current
    if (!view || !track || !m.started) return
    m.y = scrollRoll(m.y, delta, view.clientHeight, track.offsetHeight)
    track.style.transform = `translate3d(0, ${m.y.toFixed(2)}px, 0)`
  }
  useEffect(() => {
    const view = viewRef.current
    if (!view || licences || reduced) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      scrollBy(event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY)
    }
    view.addEventListener('wheel', onWheel, { passive: false })
    return () => view.removeEventListener('wheel', onWheel)
  }, [licences, reduced])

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
    // The end of a drag is no tap; a key is never a drag's end.
    const press = rollPress(event.type === 'click' ? 'click' : 'key', dragged.current)
    dragged.current = press.dragged
    if (!press.toggles || reduced) return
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
        aria-label={reduced ? 'Credits' : held ? 'Credits, held. Tap to roll on, scroll to move' : 'Credits, rolling. Tap to hold, scroll to move'}
        className="oasis-credits relative overflow-hidden rounded-md"
        data-credits-roll
        data-credits-held={held ? '' : undefined}
        onClick={toggle}
        onPointerDown={event => {
          if (reduced || (event.target as Element).closest('button')) return
          const owner = drag.current
          drag.current = rollPointer(owner, { type: 'down', pointerId: event.pointerId, clientY: event.clientY, buttons: event.buttons }).drag
          if (drag.current !== owner) dragged.current = false
        }}
        onPointerMove={event => {
          const was = drag.current
          const next = rollPointer(was, { type: 'move', pointerId: event.pointerId, clientY: event.clientY, buttons: event.buttons })
          drag.current = next.drag
          if (was && next.drag?.moved && !was.moved) event.currentTarget.setPointerCapture?.(event.pointerId)
          if (next.delta) scrollBy(next.delta)
        }}
        onPointerUp={event => {
          const next = rollPointer(drag.current, { type: 'up', pointerId: event.pointerId, clientY: event.clientY, buttons: event.buttons })
          drag.current = next.drag
          if (next.dragged) dragged.current = true
        }}
        onPointerCancel={event => { drag.current = rollPointer(drag.current, { type: 'cancel', pointerId: event.pointerId, clientY: event.clientY, buttons: event.buttons }).drag }}
        onPointerLeave={event => { drag.current = rollPointer(drag.current, { type: 'leave', pointerId: event.pointerId, clientY: event.clientY, buttons: event.buttons }).drag }}
        onKeyDown={event => {
          // Only the roll's own keys: none in reduced motion (the region scrolls natively), and Enter or Space on the Licences button inside it is that button's press.
          if (reduced || (event.target as Element).closest('button')) return
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggle(event) }
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); scrollBy(event.key === 'ArrowDown' ? 40 : -40) }
        }}
        style={{
          height: 'clamp(150px, calc(100dvh - 230px), 380px)',
          cursor: reduced ? 'default' : 'pointer',
          touchAction: reduced ? 'auto' : 'none',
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
        <span className="text-[10.5px] text-white/45" data-credits-hint>{reduced ? '' : held ? 'Tap to roll on · scroll to move' : 'Tap to hold · scroll to move'}</span>
        <button type="button" onClick={() => setLicences(true)} className="text-[10.5px] text-white/45 underline decoration-dotted underline-offset-2 hover:text-white/80">Licences</button>
      </div>
    </div>
  )
}
