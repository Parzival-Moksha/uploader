'use client'

// Presentation Mode UI (Architect, 14 Dec 2026; powerpoint.04515.xyz). Mounted once by Scene.tsx; draws nothing outside a slide-deck world.
// Arrival: a Forged "Start Presentation" button. Presenting: translucent Prev/Next by the bottom corners, "3 / 12", keys, a small Walk toggle.
// Walking: a small "Present" button brings it back. The slides are the world's own pictures (src/lib/presentation-mode.ts); the camera framing
// is the existing image focus, so Esc leaves it as it always did.

import { useCallback, useEffect, useMemo, useRef } from 'react'

import { KitButton } from '@/components/ui-kit'
import { useIsMobileOasis } from '@/components/forge/MobileOasisControls'
import { layerZ, topmostLayer } from '@/lib/ui-kit/layers'
import {
  isSlideDeckWorld,
  presentationKeyAction,
  worldSettled,
  slideCounterText,
  slideDeckSlides,
  stepSlide,
  usePresentationState,
} from '@/lib/presentation-mode'
import { useOasisStore } from '@/store/oasisStore'

function typingInto(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null
  if (!element || !element.tagName) return false
  return element.tagName === 'INPUT' || element.tagName === 'TEXTAREA' || element.tagName === 'SELECT' || element.isContentEditable
}

/** True once the world on screen has arrived and is a slide deck: the other panels (World, Spells, Character, Agents, vitals) stay away. */
export function useIsSlideDeckWorld(): boolean {
  return useOasisStore(s => worldSettled(s) && isSlideDeckWorld(s.placedCatalogAssets))
}

/** A key that belongs to something else on screen: a native button's Space, or any key while a menu, panel or dialog is open. */
function keyBelongsToOthers(event: KeyboardEvent): boolean {
  if (typingInto(event.target)) return true
  const element = event.target as HTMLElement | null
  if (topmostLayer()) return true
  if (element?.closest?.('[role="dialog"],[role="menu"],[role="listbox"],[role="menuitem"],[aria-modal="true"],dialog,[data-ui-panel]')) return true
  // Enter and Space press a focused button or link natively; arrows and page keys still step the slides.
  if ((event.code === 'Space' || event.code === 'Enter') && element?.closest?.('button,a[href],[role="button"],summary')) return true
  return false
}

export function usePresenting(): boolean {
  const deck = useIsSlideDeckWorld()
  return usePresentationState(s => s.phase === 'presenting') && deck
}

export function PresentationLayer() {
  const placements = useOasisStore(s => s.placedCatalogAssets)
  const focusedImageId = useOasisStore(s => s.focusedImageId)
  // The world on screen: a stranger's deck link opens in view mode, where viewingWorldId changes and activeWorldId stays the visitor's own.
  const shownWorldId = useOasisStore(s => s.viewingWorldId ?? s.activeWorldId)
  const phase = usePresentationState(s => s.phase)
  const setPhase = usePresentationState(s => s.setPhase)
  const mobile = useIsMobileOasis()
  const settled = useOasisStore(s => worldSettled(s))
  const slides = useMemo(() => (settled ? slideDeckSlides(placements) : []), [placements, settled])
  const deck = slides.length > 0

  // The slide last in view, so Walk then Present comes back to it instead of slide 1.
  const lastSlideId = useRef<string | null>(null)
  useEffect(() => {
    if (focusedImageId && slides.some(slide => slide.id === focusedImageId)) lastSlideId.current = focusedImageId
  }, [focusedImageId, slides])

  // A different world starts again at its arrival, with no slide of the old one still framed.
  useEffect(() => {
    setPhase('arrival')
    lastSlideId.current = null
    if (useOasisStore.getState().focusedImageId) useOasisStore.getState().focusImage(null)
  }, [shownWorldId, settled, setPhase])

  // Esc (or anything else that lets go of the slide) while presenting is walking.
  useEffect(() => {
    if (phase !== 'presenting' || !deck) return
    if (!focusedImageId) setPhase('walking')
    else if (!slides.some(slide => slide.id === focusedImageId)) { // the framed slide is gone (another deck arrived, or it was removed)
      useOasisStore.getState().focusImage(null)
      setPhase('walking')
    }
  }, [phase, deck, slides, focusedImageId, setPhase])

  const show = useCallback((direction: 1 | -1) => {
    const store = useOasisStore.getState()
    if (!worldSettled(store)) return
    const target = stepSlide(slideDeckSlides(store.placedCatalogAssets), store.focusedImageId, direction)
    if (target) store.focusImage(target.id)
  }, [])

  const present = useCallback(() => {
    const store = useOasisStore.getState()
    if (!worldSettled(store)) return
    const all = slideDeckSlides(store.placedCatalogAssets)
    if (all.length === 0) return
    const current = all.find(slide => slide.id === (store.focusedImageId ?? lastSlideId.current))
    store.focusImage((current ?? all[0]).id)
    setPhase('presenting')
  }, [setPhase])

  const walk = useCallback(() => {
    setPhase('walking')
    useOasisStore.getState().focusImage(null)
  }, [setPhase])

  // Keys: capture phase so the picture keys (PageUp/PageDown wrap, F focuses) do not also fire.
  useEffect(() => {
    if (!deck || phase !== 'presenting') return
    const onKey = (event: KeyboardEvent) => {
      if (keyBelongsToOthers(event)) return
      const action = presentationKeyAction(event)
      if (!action) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (event.repeat) return
      show(action === 'next' ? 1 : -1)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [deck, phase, show])

  if (!deck) return null
  const z = layerZ('hud', 60)
  const counter = slideCounterText(slides, focusedImageId)

  if (phase === 'arrival') {
    return (
      <div data-presentation="arrival" className="fixed inset-x-0 bottom-16 flex justify-center pointer-events-none" style={{ zIndex: z }}>
        <KitButton variant="primary" className="pointer-events-auto !px-8 !py-3 !text-base" onClick={present} data-presentation-start="">
          Start Presentation
        </KitButton>
      </div>
    )
  }

  if (phase === 'walking') {
    return (
      <div data-presentation="walking" className="fixed inset-x-0 top-3 flex justify-center pointer-events-none" style={{ zIndex: z }}>
        <KitButton className="pointer-events-auto opacity-80 hover:opacity-100" onClick={present} data-presentation-present="">
          Present
        </KitButton>
      </div>
    )
  }

  const atFirst = focusedImageId === slides[0].id
  const atLast = focusedImageId === slides[slides.length - 1].id
  return (
    <div data-presentation="presenting" className="fixed inset-0 pointer-events-none" style={{ zIndex: z }}>
      <div className="absolute inset-x-0 top-3 flex justify-center pointer-events-none [&>*]:pointer-events-auto">
        <KitButton className="opacity-80 hover:opacity-100" onClick={walk} data-presentation-walk="">
          {mobile ? 'Walk' : 'Walk / Exit'}
        </KitButton>
      </div>
      <div className="absolute bottom-4 left-4 pointer-events-auto opacity-60 hover:opacity-100 transition-opacity">
        <KitButton onClick={() => show(-1)} disabled={atFirst} aria-label="Previous slide" data-presentation-prev="">
          {mobile ? 'Prev' : '← Prev'}
        </KitButton>
      </div>
      <div className="absolute bottom-5 left-1/2 -translate-x-1/2 rounded-md bg-black/40 px-3 py-1 text-xs font-semibold tracking-widest text-white/80" data-presentation-counter="">
        {counter}
      </div>
      <div className="absolute bottom-4 right-4 pointer-events-auto opacity-60 hover:opacity-100 transition-opacity">
        <KitButton onClick={() => show(1)} disabled={atLast} aria-label="Next slide" data-presentation-next="">
          {mobile ? 'Next' : 'Next →'}
        </KitButton>
      </div>
    </div>
  )
}
