'use client'

// How much of the bottom of the screen the phone's on-screen keyboard covers, from window.visualViewport (Hipster, 14 Dec, real phone: Chat and the
// Feedback box sat under the keyboard, so a player could not see what they typed). A fixed element's `bottom` is measured from the layout viewport, which
// iOS keeps full-height under the keyboard; the visual viewport is what is really on screen. Nothing is covered where the API is missing (a desktop).

import { useEffect, useState } from 'react'

/** The visual viewport must be this much shorter than the layout viewport before it counts as a keyboard (less is browser chrome: the address bar). */
export const KEYBOARD_MIN_SHRINK = 100

export interface ViewportLike { height: number; offsetTop: number }

/** A keyboard is up when the visual viewport shrank by at least KEYBOARD_MIN_SHRINK. Decided by the shrink alone, not by what is left at the bottom. */
export function keyboardOpenOf(layoutHeight: number, viewport: ViewportLike | null | undefined): boolean {
  return Boolean(viewport) && layoutHeight - viewport!.height >= KEYBOARD_MIN_SHRINK
}

/** The pixels at the bottom of the layout viewport that the visual viewport leaves out, while a keyboard is up (0 otherwise). With the page scrolled inside a short
 *  viewport (iOS) that can be less than the keyboard's own height (layout 390, visible 190 from y 120: 80 px) and is still what a fixed bottom needs. */
export function keyboardInsetOf(layoutHeight: number, viewport: ViewportLike | null | undefined): number {
  if (!keyboardOpenOf(layoutHeight, viewport)) return 0
  return Math.max(0, Math.round(layoutHeight - viewport!.height - viewport!.offsetTop))
}

export interface KeyboardState { inset: number; open: boolean; /** The visible height above the keyboard. */ visibleHeight: number; /** Where the visible part starts, from the layout viewport's top (iOS pans the page under a keyboard). */ offsetTop: number }

function read(): KeyboardState {
  if (typeof window === 'undefined') return { inset: 0, open: false, visibleHeight: 0, offsetTop: 0 }
  const viewport = window.visualViewport
  const inset = keyboardInsetOf(window.innerHeight, viewport)
  return { inset, open: keyboardOpenOf(window.innerHeight, viewport), visibleHeight: viewport ? Math.round(viewport.height) : window.innerHeight, offsetTop: viewport ? Math.max(0, Math.round(viewport.offsetTop)) : 0 }
}

/** Follows the on-screen keyboard while `active` (listens only then). */
export function useKeyboardInset(active = true): KeyboardState {
  const [state, setState] = useState<KeyboardState>({ inset: 0, open: false, visibleHeight: 0, offsetTop: 0 })
  useEffect(() => {
    if (!active) { setState(prev => prev.open ? { inset: 0, open: false, visibleHeight: prev.visibleHeight, offsetTop: 0 } : prev); return }
    const viewport = window.visualViewport
    const update = () => setState(prev => {
      const next = read()
      return prev.inset === next.inset && prev.open === next.open && prev.visibleHeight === next.visibleHeight && prev.offsetTop === next.offsetTop ? prev : next
    })
    update()
    viewport?.addEventListener('resize', update)
    viewport?.addEventListener('scroll', update)
    window.addEventListener('resize', update)
    return () => {
      viewport?.removeEventListener('resize', update)
      viewport?.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
    }
  }, [active])
  return state
}
