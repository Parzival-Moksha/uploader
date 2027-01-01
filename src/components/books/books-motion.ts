import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { useSmoothUi } from '@/lib/use-graphics-prefs'

/** Motion is on: Smooth UI in Settings, and the system does not ask for less. */
export function useMoves(): boolean {
  const smooth = useSmoothUi()
  const [calm, setCalm] = useState(false)
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const read = () => setCalm(query.matches)
    read()
    query.addEventListener('change', read)
    return () => query.removeEventListener('change', read)
  }, [])
  return smooth && !calm
}

/** A number that runs to its new value. */
export function useCount(value: number, moves: boolean): number {
  const [now, setNow] = useState(value)
  const shown = useRef(value)
  useEffect(() => {
    const from = shown.current
    if (!moves || from === value) { shown.current = value; setNow(value); return }
    const start = performance.now()
    let frame = requestAnimationFrame(function step(at) {
      const k = Math.min(1, (at - start) / 420), eased = 1 - (1 - k) ** 3
      shown.current = k === 1 ? value : Math.round(from + (value - from) * eased)
      setNow(shown.current)
      if (k < 1) frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [value, moves])
  return now
}

const EASE = 'cubic-bezier(0.2, 0.9, 0.25, 1)'

/** Slips glide to their new places when the list changes, new ones come up. Only what is in view moves. `order` is the list in short. */
export function useGlide(box: RefObject<HTMLElement | null>, order: string, moves: boolean) {
  const places = useRef(new Map<string, { x: number; y: number }>())
  const first = useRef(true)
  useLayoutEffect(() => {
    const root = box.current
    if (!root) return
    const base = root.getBoundingClientRect()
    // In the world the whole view is scaled by the 3D transform: measure in its own pixels.
    const scale = root.offsetWidth ? base.width / root.offsetWidth : 1
    const before = places.current, after = new Map<string, { x: number; y: number }>()
    let moved = 0
    for (const el of root.querySelectorAll<HTMLElement>('[data-entry]')) {
      const id = el.dataset.entry!, at = { x: el.offsetLeft, y: el.offsetTop }
      after.set(id, at)
      if (!moves || first.current || moved > 60 || typeof el.animate !== 'function') continue
      const top = base.top / (scale || 1) + at.y
      if (top > window.innerHeight / (scale || 1) + 200) continue
      const old = before.get(id)
      if (!old) {
        el.animate([{ opacity: 0, transform: 'translateY(18px) scale(0.94)' }, { opacity: 1, transform: 'none' }], { duration: 320, delay: Math.min(moved, 14) * 16, easing: EASE, fill: 'backwards' }); moved++
      } else if (old.x !== at.x || old.y !== at.y) {
        el.animate([{ transform: `translate(${old.x - at.x}px, ${old.y - at.y}px)` }, { transform: 'none' }], { duration: 380, easing: EASE }); moved++
      }
    }
    places.current = after
    first.current = false
  }, [box, order, moves])
}

/** The width this element has, in its own pixels. */
export function useWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const read = () => setWidth(el.clientWidth)
    read()
    const watch = new ResizeObserver(read)
    watch.observe(el)
    return () => watch.disconnect()
  }, [ref])
  return width
}
