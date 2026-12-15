// Presentation Mode (Architect, 14 Dec 2026; powerpoint.04515.xyz). Pure: which world is a slide deck, and where we are in it.
// A slide deck is a world the /powerpoint door built (slides-gallery: pictures with ids "<deck>-slide-001", "-002", ...).
// The slides keep deck order by that number, so "slide 3 of 12" never depends on where a board happens to stand.

import { create } from 'zustand'

import type { CatalogPlacement } from './conjure/types'
import { questWorldLoaded, type QuestWorldStore } from './first-quests/quiet-worlds'

type SlideLike = Pick<CatalogPlacement, 'id' | 'imageUrl'>

// The ids the /powerpoint door builds (the same shape first-quests/quiet-worlds.ts keys on): a placed picture that merely ends in -slide-001 is not a deck.
const SLIDE_ID = /^(?:deck-\d+-[a-z0-9]+|slides)-slide-(\d{3,})$/

/** True once the world on screen is the one asked for: a public world being opened keeps the previous world's boards until it arrives
 *  (its placeholder meta has no id; the real meta carries the world's id), and a world switch holds _worldReady false until the load ends. */
export function worldSettled(state: QuestWorldStore): boolean {
  return questWorldLoaded(state)
}

/** The slides of a deck world, in deck order (empty for any other world). */
export function slideDeckSlides<T extends SlideLike>(placements: ReadonlyArray<T> | null | undefined): T[] {
  if (!placements) return []
  return placements
    .filter(placement => Boolean(placement.imageUrl) && SLIDE_ID.test(placement.id))
    .sort((a, b) => Number(a.id.match(SLIDE_ID)?.[1]) - Number(b.id.match(SLIDE_ID)?.[1]))
}

export function isSlideDeckWorld(placements: ReadonlyArray<SlideLike> | null | undefined): boolean {
  return slideDeckSlides(placements).length > 0
}

/** "3 / 12" for the slide in view, or the deck size alone when none is in view yet. */
export function slideCounterText(slides: ReadonlyArray<SlideLike>, focusedId: string | null): string {
  const index = focusedId ? slides.findIndex(slide => slide.id === focusedId) : -1
  return index < 0 ? `${slides.length} slides` : `${index + 1} / ${slides.length}`
}

/** The slide a Prev or Next press lands on (wraps nowhere: the first and last stay put). Null when there is no deck. */
export function stepSlide<T extends SlideLike>(slides: ReadonlyArray<T>, focusedId: string | null, direction: 1 | -1): T | null {
  if (slides.length === 0) return null
  const index = focusedId ? slides.findIndex(slide => slide.id === focusedId) : -1
  if (index < 0) return direction === 1 ? slides[0] : slides[slides.length - 1]
  return slides[Math.min(slides.length - 1, Math.max(0, index + direction))]
}

export type PresentationKeyAction = 'next' | 'prev' | null

/** The keys that step a presentation: arrows, PageUp/PageDown, Space (next), F and G (prev and next). */
export function presentationKeyAction(event: { code: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }): PresentationKeyAction {
  if (event.ctrlKey || event.metaKey || event.altKey) return null
  switch (event.code) {
    case 'ArrowRight':
    case 'PageDown':
    case 'Space':
    case 'KeyG':
      return 'next'
    case 'ArrowLeft':
    case 'PageUp':
    case 'KeyF':
      return 'prev'
    default:
      return null
  }
}

/**
 * Where the visitor is: 'arrival' (the Start Presentation button shows), 'presenting' (Prev/Next, counter, keys; no thumbstick)
 * or 'walking' (a small Present button brings the presentation back). Reset to 'arrival' whenever the world changes.
 */
export type PresentationPhase = 'arrival' | 'presenting' | 'walking'

export const usePresentationState = create<{ phase: PresentationPhase; setPhase: (phase: PresentationPhase) => void }>(set => ({
  phase: 'arrival',
  setPhase: phase => set({ phase }),
}))
