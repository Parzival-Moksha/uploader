'use client'

// Presentation Mode UI (Architect, 14 Dec 2026; powerpoint.04515.xyz). Mounted once by Scene.tsx; draws nothing outside a slide-deck world.
// Arrival: a Forged "Start Presentation" button. Presenting: translucent Prev/Next by the bottom corners, "3 / 12", keys, a small Walk toggle.
// Walking: a small "Present" button brings it back. The slides are the world's own pictures (src/lib/presentation-mode.ts); the camera framing
// is the existing image focus, so Esc leaves it as it always did.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { KitButton } from '@/components/ui-kit'
import { useIsMobileOasis } from '@/components/forge/MobileOasisControls'
import { controlCode, keyShort, matchesControl } from '@/lib/controls/keybindings'
import { getPlayerAvatarPose, getPlayerAvatarPoseCount, getPlayerAvatarPoseSeq } from '@/lib/player-avatar-runtime'
import { layerZ, topmostLayer } from '@/lib/ui-kit/layers'
import {
  isSlideDeckWorld,
  presentationKeyAction,
  worldSettled,
  slideCounterText,
  slideDeckSlides,
  slideToPresentNow,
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

  const present = useCallback((slideId?: string) => {
    const store = useOasisStore.getState()
    if (!worldSettled(store)) return
    const all = slideDeckSlides(store.placedCatalogAssets)
    if (all.length === 0) return
    const wanted = slideId ? all.find(slide => slide.id === slideId) : undefined
    const current = all.find(slide => slide.id === (store.focusedImageId ?? lastSlideId.current))
    store.focusImage((wanted ?? current ?? all[0]).id)
    setPhase('presenting')
  }, [setPhase])

  // Walking up to a slide: the slide in reach (face toward the walker), polled lightly; "E" (or a tap on the chip) presents from THAT slide.
  const [nearSlideId, setNearSlideId] = useState<string | null>(null)
  // What is in reach at this instant, from the live store, the live phase and the walker's live pose: the chip and the polled state can be 200 ms old,
  // or from the world before a switch, so neither a key nor a click trusts them.
  // A pose belongs to a deck only if it was published after that deck settled: when another deck (even an identical one) arrives,
  // the last pose is still the old world's until the avatar publishes its next frame.
  const deckEpoch = useRef<{ world: string | null; settled: boolean; assets: unknown; poseCount: number }>({ world: null, settled: false, assets: null, poseCount: 0 })
  const noteDeck = useCallback((store: ReturnType<typeof useOasisStore.getState>) => {
    const world = store.viewingWorldId ?? store.activeWorldId ?? null
    const settledNow = worldSettled(store)
    const epoch = deckEpoch.current
    if (epoch.world !== world || epoch.settled !== settledNow || epoch.assets !== store.placedCatalogAssets) {
      deckEpoch.current = { world, settled: settledNow, assets: store.placedCatalogAssets, poseCount: getPlayerAvatarPoseCount() }
    }
  }, [])
  useEffect(() => {
    noteDeck(useOasisStore.getState())
    return useOasisStore.subscribe(noteDeck)
  }, [noteDeck])

  const slideNow = useCallback(() => {
    const store = useOasisStore.getState()
    noteDeck(store)
    return slideToPresentNow({
      settled: worldSettled(store),
      phase: usePresentationState.getState().phase,
      slides: slideDeckSlides(store.placedCatalogAssets),
      walker: getPlayerAvatarPose()?.position,
      poseSeq: getPlayerAvatarPoseSeq(),
      deckPoseCount: deckEpoch.current.poseCount,
    })
  }, [noteDeck])

  // A key presents whatever is in reach now; a tap on the chip presents only the slide the chip names (else the chip was stale: drop the tap, show the truth).
  const presentNear = useCallback((expectedId?: string) => {
    const near = slideNow()
    if (!near) { setNearSlideId(null); return false }
    if (expectedId && near.id !== expectedId) { setNearSlideId(near.id); return false }
    present(near.id)
    return true
  }, [slideNow, present])

  useEffect(() => {
    if (!deck || phase === 'presenting') { setNearSlideId(null); return }
    const look = () => {
      const near = slideNow()
      setNearSlideId(near ? near.id : null)
    }
    look()
    const timer = window.setInterval(look, 200)
    return () => window.clearInterval(timer)
  }, [deck, phase, slideNow])

  // One listener for the life of a deck (no stale closure over an old slide): E is taken only when a slide is truly in reach now.
  useEffect(() => {
    if (!deck || phase === 'presenting') return
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (!matchesControl(event.code, 'use') || event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
      if (keyBelongsToOthers(event)) return
      if (!slideNow()) return // nothing in reach: E is somebody else's
      event.preventDefault()
      event.stopImmediatePropagation()
      presentNear()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [deck, phase, slideNow, presentNear])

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

  const nearIndex = nearSlideId ? slides.findIndex(slide => slide.id === nearSlideId) : -1
  const nearChip = nearIndex >= 0 && (
    <KitButton
      variant="primary"
      className="pointer-events-auto !px-5 !py-2 !text-sm shadow-[0_0_24px_rgba(125,211,252,0.35)]"
      onClick={() => { presentNear(nearSlideId ?? undefined) }}
      data-presentation-near=""
      aria-label={`Present from slide ${nearIndex + 1}`}
    >
      {mobile ? `Present slide ${nearIndex + 1}` : `${keyShort(controlCode('use'))}  ·  Present from slide ${nearIndex + 1}`}
    </KitButton>
  )

  if (phase === 'arrival') {
    return (
      <div data-presentation="arrival" className="fixed inset-x-0 bottom-16 flex flex-col items-center gap-2 pointer-events-none" style={{ zIndex: z }}>
        {nearChip}
        <KitButton variant="primary" className="pointer-events-auto !px-8 !py-3 !text-base" onClick={() => present()} data-presentation-start="">
          Start Presentation
        </KitButton>
        {!mobile && (
          <div className="rounded-md bg-black/40 px-3 py-1 text-xs font-semibold tracking-wide text-white/80" data-presentation-hint="">
            Walk up to a slide and press {keyShort(controlCode('use'))} to present from it
          </div>
        )}
      </div>
    )
  }

  if (phase === 'walking') {
    return (
      <>
        <div data-presentation="walking" className="fixed inset-x-0 top-3 flex justify-center pointer-events-none" style={{ zIndex: z }}>
          <KitButton className="pointer-events-auto opacity-80 hover:opacity-100" onClick={() => present()} data-presentation-present="">
            Present
          </KitButton>
        </div>
        {nearChip && <div className="fixed inset-x-0 bottom-16 flex justify-center pointer-events-none" style={{ zIndex: z }}>{nearChip}</div>}
      </>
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
      <div className="absolute bottom-5 left-1/2 flex -translate-x-1/2 flex-col items-center gap-1">
        {!mobile && (
          <div className="rounded-md bg-black/40 px-3 py-1 text-[11px] font-semibold tracking-wide text-white/70" data-presentation-hint="">
            ← → or F / G: previous / next &nbsp;·&nbsp; Space: next &nbsp;·&nbsp; Esc: walk around
          </div>
        )}
        <div className="rounded-md bg-black/40 px-3 py-1 text-xs font-semibold tracking-widest text-white/80" data-presentation-counter="">
          {counter}
        </div>
      </div>
      <div className="absolute bottom-4 right-4 pointer-events-auto opacity-60 hover:opacity-100 transition-opacity">
        <KitButton onClick={() => show(1)} disabled={atLast} aria-label="Next slide" data-presentation-next="">
          {mobile ? 'Next' : 'Next →'}
        </KitButton>
      </div>
    </div>
  )
}
