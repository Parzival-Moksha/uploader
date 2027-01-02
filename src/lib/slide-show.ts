'use client'

// Which slide's place is on screen. Not saved: the deck's places and the slider length are what the world keeps.

import { create } from 'zustand'

import { slideDeckSlides, worldSettled } from './presentation-mode'
import { departureMotion, type MotionKind } from './slide-doorway'
import { resolveMotion } from './powerpoint-presets'
import { cancelFlight, finishFlight, stepDeck, DECK_AT_REST, type DeckStep } from './slide-doorway'
import { placeFor, placeMode } from './slide-place'
import { useOasisStore } from '@/store/oasisStore'

let reducedMotion = false
let vrPresenting = false

export function setSlideMotion(next: { reduced?: boolean; vr?: boolean }): void {
  if (next.reduced !== undefined) reducedMotion = next.reduced
  if (next.vr !== undefined) vrPresenting = next.vr
}

export function currentMotionKind(seconds: number, step: 'fly' | 'still' = 'fly', effect: 'fly' | 'fade' | 'cut' = 'fly'): MotionKind {
  return departureMotion(step, seconds, reducedMotion, vrPresenting, effect)
}

interface SlideShow {
  worldKey: string
  deck: DeckStep
  skyId: string | null
  veil: number
  reset: (worldKey: string) => void
  step: (direction: 1 | -1, count: number, seconds: number, now: number) => void
  finish: (gen: number) => void
  cancel: (gen: number) => void
  setSky: (skyId: string | null) => void
  setVeil: (veil: number) => void
}

export const useSlideShow = create<SlideShow>(set => ({
  worldKey: '',
  deck: DECK_AT_REST,
  skyId: null,
  veil: 0,
  reset: worldKey => set({ worldKey, deck: DECK_AT_REST, veil: 0 }),
  step: (direction, count, seconds, now) => set(state => {
    const store = useOasisStore.getState()
    const slides = slideDeckSlides(store.placedCatalogAssets)
    const onScreen = slides[state.deck.index]
    const leaving = onScreen ? placeFor(onScreen.id, store.slidePlaces) : null
    const kind = resolveMotion(store.slideTransition, leaving?.step === 'still' ? 'still' : 'fly', seconds, reducedMotion, vrPresenting)
    return { deck: stepDeck(state.deck, count, direction, seconds, kind, now, store.slideTransition) }
  }),
  finish: gen => set(state => ({ deck: finishFlight(state.deck, gen), veil: 0 })),
  cancel: gen => set(state => ({ deck: cancelFlight(state.deck, gen), veil: 0 })),
  setSky: skyId => set(state => (state.skyId === skyId ? state : { skyId })),
  setVeil: veil => set(state => (state.veil === veil ? state : { veil })),
}))

/** True when this world is a deck and every slide has a place. A gallery deck is false. */
export function usePlaceMode(): boolean {
  const placements = useOasisStore(s => s.placedCatalogAssets)
  const places = useOasisStore(s => s.slidePlaces)
  const ready = useOasisStore(worldSettled)
  if (!ready) return false
  return placeMode(slideDeckSlides(placements).map(slide => slide.id), places)
}
