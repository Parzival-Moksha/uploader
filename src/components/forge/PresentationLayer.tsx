'use client'

// Presentation Mode UI (Architect, 14 Dec 2026; powerpoint.04515.xyz). Mounted once by Scene.tsx; draws nothing outside a slide-deck world.
// Arrival: a Forged "Start Presentation" button. Presenting: Previous, the count, Next, and one chip. The slides and the looks are in
// slides-panel/, closed until that chip is pressed; the chip and the key strip are there while walking too (the owner, 1 Jan 2027).
// Walking: a small "Present" button brings it back. The slides are the world's own pictures (src/lib/presentation-mode.ts); the camera framing
// is the existing image focus, so Esc leaves it as it always did.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import dynamic from 'next/dynamic'
import { savedWall } from '@/components/slides/pollSession'
import { isHostedBuild } from '@/lib/hosted-build'
import { KitButton, KitChip } from '@/components/ui-kit'
import { KeyStrip } from '@/components/forge/slides-panel/KeyStrip'
import { SlidesPanel, SlidesPanelStyle } from '@/components/forge/slides-panel/SlidesPanel'
import { MagicPill } from '@/components/forge/slides-panel/slots'
import { useIsMobileOasis } from '@/components/forge/MobileOasisControls'
import { controlCode, keyShort } from '@/lib/controls/keybindings'
import { useInputManager } from '@/lib/input-manager'
import { getPlayerAvatarPose, getPlayerAvatarPoseCount, getPlayerAvatarPoseSeq, setPlayerCinematic } from '@/lib/player-avatar-runtime'
import { layerZ, topmostLayer } from '@/lib/ui-kit/layers'
import {
  isSlideDeckWorld,
  presentationKeyAction,
  presentationToggleKey,
  worldSettled,
  slideCounterText,
  slideDeckSlides,
  slideToPresentNow,
  stepSlide,
  usePresentationState,
} from '@/lib/presentation-mode'
import { deckAt } from '@/lib/slide-doorway'
import { placeFor, placeMode } from '@/lib/slide-place'
import { placeOnLineup } from '@/lib/powerpoint-presets'
import { usePlaceMode, useSlideShow } from '@/lib/slide-show'
import { useOasisStore } from '@/store/oasisStore'

const PollStage = process.env.NEXT_PUBLIC_POLL_PORT && !isHostedBuild()
  ? dynamic(() => import('@/components/slides/PollStage'), { ssr: false }) : null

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
  const placesOn = usePlaceMode()
  const deckStep = useSlideShow(s => s.deck)
  const slidePreset = useOasisStore(s => s.slidePreset)
  const slideAlignment = useOasisStore(s => s.slideAlignment)
  const slideSky = useOasisStore(s => s.slideSky)
  const places = useOasisStore(s => s.slidePlaces)
  // The slide list and the effect stay in a drawer. Closed, the screen keeps Previous, the count, Next, and one chip.
  const [toolsOpen, setToolsOpen] = useState(false)
  const [boards, setBoards] = useState<string[] | null>(null)
  const exitPoll = useCallback(() => setBoards(null), [])
  const onSlide = useCallback((step: number) => {
    const targetId = boards?.[step]
    if (!targetId) return
    const store = useOasisStore.getState()
    const all = slideDeckSlides(store.placedCatalogAssets)
    if (placeMode(all.map(slide => slide.id), store.slidePlaces)) {
      const idx = all.findIndex(slide => slide.id === targetId)
      if (idx >= 0) useSlideShow.setState({ deck: deckAt(idx, useSlideShow.getState().deck), veil: 0 })
      return
    }
    store.focusImage(targetId)
  }, [boards])
  useEffect(() => {
    if (phase !== 'presenting' || !settled) setBoards(null)
  }, [phase, settled])

  // The slide last in view, so Walk then Present comes back to it instead of slide 1.
  const lastSlideId = useRef<string | null>(null)
  useEffect(() => {
    if (focusedImageId && slides.some(slide => slide.id === focusedImageId)) lastSlideId.current = focusedImageId
  }, [focusedImageId, slides])

  // A different world starts again at its arrival, with no slide of the old one still framed.
  useEffect(() => {
    setPhase('arrival')
    lastSlideId.current = null
    setToolsOpen(false)
    useSlideShow.getState().reset(shownWorldId ?? '')
    if (useOasisStore.getState().focusedImageId) useOasisStore.getState().focusImage(null)
  }, [shownWorldId, settled, setPhase])

  // A place deck opens already presenting: Next is the doorway, and there is no framed picture to wait for.
  useEffect(() => {
    if (!placesOn || !settled || phase !== 'arrival') return
    setPhase('presenting')
  }, [placesOn, settled, phase, setPhase])

  // Esc (or anything else that lets go of the slide) while presenting is walking.
  // A place deck never frames a picture, so an empty focus is not "walk".
  useEffect(() => {
    if (placesOn || phase !== 'presenting' || !deck) return
    if (!focusedImageId) setPhase('walking')
    else if (!slides.some(slide => slide.id === focusedImageId)) { // the framed slide is gone (another deck arrived, or it was removed)
      useOasisStore.getState().focusImage(null)
      setPhase('walking')
    }
  }, [placesOn, phase, deck, slides, focusedImageId, setPhase])

  const show = useCallback((direction: 1 | -1) => {
    const store = useOasisStore.getState()
    if (!worldSettled(store)) return
    const all = slideDeckSlides(store.placedCatalogAssets)
    if (placeMode(all.map(slide => slide.id), store.slidePlaces)) {
      useSlideShow.getState().step(direction, all.length, store.slideTransitionSeconds, performance.now())
      return
    }
    const target = stepSlide(all, store.focusedImageId, direction)
    if (target) store.focusImage(target.id)
  }, [])

  const present = useCallback((slideId?: string) => {
    const store = useOasisStore.getState()
    if (!worldSettled(store)) return
    const all = slideDeckSlides(store.placedCatalogAssets)
    if (all.length === 0) return
    if (placeMode(all.map(slide => slide.id), store.slidePlaces)) {
      if (slideId) {
        const index = all.findIndex(slide => slide.id === slideId)
        if (index >= 0) useSlideShow.setState({ deck: deckAt(index, useSlideShow.getState().deck) })
      }
      setPhase('presenting')
      return
    }
    const wanted = slideId ? all.find(slide => slide.id === slideId) : undefined
    const current = all.find(slide => slide.id === (store.focusedImageId ?? lastSlideId.current))
    store.focusImage((wanted ?? current ?? all[0]).id)
    setPhase('presenting')
  }, [setPhase])

  // Resume only in the same settled deck, with all original boards still present.
  const restored = useRef(false)
  useEffect(() => {
    if (!PollStage || !deck || !shownWorldId || restored.current) return
    const pair = savedWall(shownWorldId)?.boards
    if (!pair || !pair.every(id => slides.some(slide => slide.id === id))) return
    restored.current = true
    present(pair[0])
    setBoards(pair)
  }, [deck, shownWorldId, slides, present])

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
      slides: slideDeckSlides(store.placedCatalogAssets).map((slide, index, all) => {
        const saved = placeFor(slide.id, store.slidePlaces)
        if (!saved) return slide
        const { board } = placeOnLineup(saved, store.slideAlignment, index, all.length)
        return { ...slide, position: board.position, rotation: board.rotation, scale: board.scale }
      }),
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

  const walk = useCallback(() => {
    setPhase('walking')
    useOasisStore.getState().focusImage(null)
  }, [setPhase])

  // The same key presents and releases. Re-read phase at the key edge so a
  // second press works even before React has rendered the phase change.
  useEffect(() => {
    if (!deck || boards) return
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
      if (!presentationToggleKey(event.code, useInputManager.getState().inputState)) return
      if (keyBelongsToOthers(event)) return
      const leaving = usePresentationState.getState().phase === 'presenting'
      if (!leaving && !worldSettled(useOasisStore.getState())) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (leaving) walk()
      else if (!presentNear()) present()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [deck, boards, presentNear, present, walk])

  // Escape closes the panel first; the next one opens the main menu, as anywhere.
  useEffect(() => {
    if (!deck || !toolsOpen || boards) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.repeat || event.defaultPrevented || topmostLayer()) return
      event.preventDefault()
      event.stopImmediatePropagation()
      setToolsOpen(false)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [deck, toolsOpen, boards])

  const currentIndex = placesOn
    ? (deckStep.flight?.toIndex ?? deckStep.index)
    : Math.max(0, slides.findIndex(slide => slide.id === focusedImageId))

  const landOn = useCallback((index: number) => {
    setPlayerCinematic(null)
    const store = useOasisStore.getState()
    const all = slideDeckSlides(store.placedCatalogAssets)
    if (placeMode(all.map(slide => slide.id), store.slidePlaces)) {
      useSlideShow.setState({ deck: deckAt(index, useSlideShow.getState().deck), veil: 0 })
      return
    }
    const slide = all[index]
    if (slide) store.focusImage(slide.id)
  }, [])

  // The panel's pictures: presenting, a press goes to that slide; walking, it presents from it.
  const goTo = useCallback((index: number) => {
    if (usePresentationState.getState().phase === 'presenting') return landOn(index)
    const slide = slideDeckSlides(useOasisStore.getState().placedCatalogAssets)[index]
    if (slide) present(slide.id)
  }, [landOn, present])
  // After an add, a drag or a delete the deck stands at `index`. A walker is not pulled to it.
  const edited = useCallback((index: number) => {
    if (usePresentationState.getState().phase === 'presenting') return landOn(index)
    useSlideShow.setState({ deck: deckAt(index, useSlideShow.getState().deck), veil: 0 })
  }, [landOn])

  // Keys: capture phase so the picture keys (PageUp/PageDown wrap, F focuses) do not also fire.
  useEffect(() => {
    if (!deck || phase !== 'presenting' || boards) return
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
  }, [deck, phase, show, boards])

  if (!deck) return null
  const z = layerZ('hud', 60)
  const cursor = placesOn ? (deckStep.flight?.toIndex ?? deckStep.index) : -1
  const counter = placesOn ? `${Math.min(slides.length, cursor + 1)} / ${slides.length}` : slideCounterText(slides, focusedImageId)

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

  const panel = toolsOpen && (
    <SlidesPanel slides={slides} currentIndex={currentIndex} worldId={shownWorldId ?? null} placesOn={placesOn} onGo={goTo} onEdited={edited} />
  )
  const panelChip = (
    <>
      <KitChip
        pressed={toolsOpen}
        className="pointer-events-auto !min-h-12 shrink-0 !px-3 !text-[11px] !font-semibold !normal-case !tracking-normal"
        aria-expanded={toolsOpen}
        aria-controls="presentation-drawer"
        data-presentation-tools=""
        onClick={() => setToolsOpen(open => !open)}
      >
        {placesOn ? 'Slides & Effects' : 'Slides'}
      </KitChip>
      {!toolsOpen && MagicPill && <MagicPill worldId={shownWorldId ?? null} slides={slides} places={places} preset={slidePreset} alignment={slideAlignment} sky={slideSky} />}
    </>
  )
  // Phones have buttons, not keys.
  const keys = !mobile && <KeyStrip presenting={phase === 'presenting'} panelOpen={toolsOpen} />
  const foot = 'absolute inset-x-0 bottom-0 flex flex-col gap-2 px-2 pt-2 pointer-events-none sm:px-3'
  const footPad = { paddingBottom: 'max(12px, env(safe-area-inset-bottom))' }

  if (phase === 'arrival') {
    return (
      <div data-presentation="arrival" className="fixed inset-0 pointer-events-none" style={{ zIndex: z }}>
        <SlidesPanelStyle />
        <div className={foot} style={footPad} data-presentation-bar="">
          <div className="flex flex-col items-center gap-2">
            {nearChip}
            <KitButton variant="primary" className="pointer-events-auto !px-8 !py-3 !text-base" onClick={() => present()} data-presentation-start="">
              Start Presentation
            </KitButton>
          </div>
          {panel}
          <div className="flex justify-center gap-2">{panelChip}</div>
        </div>
        {keys}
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
        <div className="fixed inset-0 pointer-events-none" style={{ zIndex: z }}>
          <SlidesPanelStyle />
          <div className={foot} style={footPad} data-presentation-bar="" data-presentation-mobile-walk={mobile ? '' : undefined}>
            {nearChip && <div className="flex justify-center">{nearChip}</div>}
            {panel}
            <div className="flex justify-center gap-2">{panelChip}</div>
          </div>
          {keys}
        </div>
      </>
    )
  }

  if (boards && PollStage) {
    const boardKeys = boards.map(id => {
      const s = slides.find(slide => slide.id === id)
      return s?.slideKey || id
    })
    return <PollStage role="wall" deck={{ world: shownWorldId ?? '', boards }} boardKeys={boardKeys} onSlide={onSlide} exit={exitPoll} />
  }
  const atFirst = placesOn ? cursor <= 0 : focusedImageId === slides[0].id
  const atLast = placesOn ? cursor >= slides.length - 1 : focusedImageId === slides[slides.length - 1].id
  const liveSlideId = placesOn ? slides[currentIndex]?.id ?? null : focusedImageId
  return (
    <div data-presentation="presenting" className="fixed inset-0 pointer-events-none" style={{ zIndex: z }}>
      <div className="absolute inset-x-0 top-3 flex justify-center pointer-events-none [&>*]:pointer-events-auto">
        {PollStage && liveSlideId && (
          <KitButton onClick={() => {
            const saved = savedWall(shownWorldId ?? '')?.boards
            const valid = saved?.every(id => slides.some(slide => slide.id === id))
            setBoards(saved && valid ? saved : slides.slice(Math.max(0, slides.findIndex(s => s.id === liveSlideId))).map(s => s.id))
          }}>Live poll</KitButton>
        )}
        <KitButton className="opacity-80 hover:opacity-100" onClick={walk} data-presentation-walk="">
          {mobile ? 'Walk' : 'Walk / Exit'}
        </KitButton>
      </div>
      <SlidesPanelStyle />
      {keys}
      <div className={foot} style={footPad} data-presentation-bar="">
        {panel}
        <div className="mx-auto flex w-full max-w-3xl flex-nowrap items-center justify-center gap-2" data-presentation-row="">
          <KitButton className="pointer-events-auto !min-h-12 !min-w-16 shrink-0 !px-2 !text-sm !tracking-normal" onClick={() => show(-1)} disabled={atFirst} aria-label="Previous slide" data-presentation-prev="">
            Prev
          </KitButton>
          <div className="flex min-h-12 shrink-0 items-center whitespace-nowrap rounded-md bg-black/40 px-2 text-sm font-semibold tabular-nums text-white/80" data-presentation-counter="">
            {counter}
          </div>
          {panelChip}
          <KitButton className="pointer-events-auto !min-h-12 !min-w-16 shrink-0 !px-2 !text-sm !tracking-normal" onClick={() => show(1)} disabled={atLast} aria-label="Next slide" data-presentation-next="">
            Next
          </KitButton>
        </div>
      </div>
    </div>
  )
}
