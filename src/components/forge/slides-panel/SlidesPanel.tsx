'use client'

// Slides & Effects (the owner, 1 Jan 2027, after walking it: it did not scroll, it did not open while walking, and it was all words).
// The slides on top as small pictures, one row of picture tabs, and the pictures of the chosen tab. It never stops the walk:
// no UI layer is opened, so the keys go on moving the body, and the wheel over it scrolls it (data-ui-panel keeps the camera out).

import { Fragment, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'

import { KitSlider, useKitStyle } from '@/components/ui-kit'
import { frameDef, offeredFrames } from '@/lib/frames/frame-registry'
import type { CatalogPlacement } from '@/lib/conjure/types'
import { useInputManager } from '@/lib/input-manager'
import { ALIGNMENTS, SKY_MOODS, skyFor, TRANSITIONS, WORLD_PRESETS } from '@/lib/powerpoint-presets'
import { SLIDE_ZOOM_MAX, SLIDE_ZOOM_MIN, SLIDE_ZOOM_STEP, standScaleOfZoom, zoomOfStandScale } from '@/lib/present-frame'
import { skyThumbPath } from '@/lib/sky-backgrounds'
import { slideFrameOf } from '@/lib/slide-manage'
import { useOasisStore } from '@/store/oasisStore'
import { FRAME_STANDIN, LineupIcon, StepIcon, TabIcon, type PanelTab } from './pictograms'
import { SlideStrip } from './SlideStrip'
import { SLIDES_PANEL_CSS } from './slides-panel-css'
import { MagicTab } from './slots'

const TAB_NAMES: Record<PanelTab, string> = { magic: 'Magic', world: 'World', lineup: 'Line-up', step: 'Step', sky: 'Sky', frame: 'Frame' }

const HOLD_FOR_NAME_MS = 400
const OWN_SKY = "The world's own sky"
const WORLD_PREVIEWS = new Set(['halliday-vault', 'vanilla-procedural'])

/** The tab he had open stays open when the panel is closed and opened again. */
let lastTab: PanelTab = 'lineup'

export function SlidesPanelStyle() {
  return <style dangerouslySetInnerHTML={{ __html: SLIDES_PANEL_CSS }} />
}

function FramePicture({ id }: { id: string }) {
  const [missing, setMissing] = useState(false)
  if (!missing) return <img src={`/ui/frames/${id}.webp`} alt="" draggable={false} className="pick-pic h-full w-full object-contain" onError={() => setMissing(true)} />
  return <span className="pick-frame" style={{ background: FRAME_STANDIN[id] ?? '#8a6a2c' }}><i /></span>
}

export function SlidesPanel({ slides, currentIndex, worldId, placesOn, onGo, onEdited }: {
  slides: CatalogPlacement[]
  currentIndex: number
  worldId: string | null
  placesOn: boolean
  onGo: (index: number) => void
  onEdited: (index: number) => void
}) {
  const kit = useKitStyle()
  const places = useOasisStore(s => s.slidePlaces)
  const preset = useOasisStore(s => s.slidePreset)
  const alignment = useOasisStore(s => s.slideAlignment)
  const transition = useOasisStore(s => s.slideTransition)
  const sky = useOasisStore(s => s.slideSky)
  const standScale = useOasisStore(s => s.slideStandScale)
  const seconds = useOasisStore(s => s.slideTransitionSeconds)
  const canEdit = useOasisStore(s => s.canWriteCurrentWorld())
  const store = useOasisStore.getState
  // Everything but the frames needs a deck whose slides have places; a gallery world keeps its own ground, sky and boards.
  const tabs: PanelTab[] = [...(MagicTab ? ['magic' as const] : []), ...(placesOn ? ['world', 'lineup', 'step', 'sky'] as const : []), 'frame']
  const [chosen, setChosen] = useState<PanelTab>(lastTab)
  const tab = tabs.includes(chosen) ? chosen : tabs[0]
  useEffect(() => { lastTab = tab }, [tab])
  // In mouse-look the cursor is caught; the panel is for a cursor.
  useEffect(() => { useInputManager.getState().releasePointerLock() }, [])

  // One small name beside the tabs: the chosen one, or the one under the mouse or a held finger (Anorakdev, 1 Jan: pictures
  // alone leave a newcomer guessing which shape is Ring). A finger held this long only asks for the name; it chooses nothing.
  const [peek, setPeek] = useState<string | null>(null)
  const heldSince = useRef(0)
  const nameUnder = (event: ReactPointerEvent) => (event.target as HTMLElement).closest<HTMLElement>('[data-name]')?.dataset.name ?? null
  const naming = {
    onPointerOver: (event: ReactPointerEvent) => setPeek(nameUnder(event)),
    onPointerLeave: () => setPeek(null),
    onPointerDown: (event: ReactPointerEvent) => { heldSince.current = event.pointerType === 'touch' ? event.timeStamp : 0 },
    onContextMenu: (event: React.MouseEvent) => event.preventDefault(),
    onClickCapture: (event: React.MouseEvent) => {
      const held = heldSince.current > 0 && event.timeStamp - heldSince.current > HOLD_FOR_NAME_MS
      heldSince.current = 0
      if (!held) return
      event.preventDefault()
      event.stopPropagation()
    },
  }

  const shown = slides[currentIndex] ?? slides[0]
  const frame = frameDef(slideFrameOf(shown, placesOn))?.id ?? 'none'
  const thickness = shown?.imageFrameThickness ?? 1
  const setFrame = (change: { imageFrameStyle?: string; imageFrameThickness?: number }) => {
    const now = store()
    const ids = new Set(slides.map(slide => slide.id))
    const update = change.imageFrameStyle === undefined ? change : { ...change, slideFramePicked: true }
    now.replaceSlideDeck(
      now.placedCatalogAssets.map(row => (ids.has(row.id) ? { ...row, ...update } : row)),
      now.slidePlaces,
      Object.fromEntries([...ids].map(id => [id, id])),
    )
  }

  const chosenName: Record<PanelTab, string | undefined> = {
    magic: undefined,
    world: WORLD_PRESETS.find(row => row.id === preset)?.name,
    lineup: ALIGNMENTS.find(row => row.id === alignment)?.name,
    step: TRANSITIONS.find(row => row.id === transition)?.name,
    sky: sky === 'auto' ? OWN_SKY : SKY_MOODS.find(row => row.id === sky)?.name,
    frame: frame === 'none' ? 'No frame' : frameDef(frame)?.label,
  }

  return (
    <div
      id="presentation-drawer"
      data-presentation-drawer=""
      data-ui-panel=""
      data-kit-style={kit}
      className="slides-panel pointer-events-auto mx-auto w-full max-w-[940px]"
      // A press on a button leaves the keys with the slides: arrows go on stepping, they don't move to the panel.
      onMouseDown={event => { if ((event.target as HTMLElement).closest('button')) event.preventDefault() }}
      onPointerUp={event => { const field = event.target as HTMLElement; if (field instanceof HTMLInputElement && field.type === 'range') field.blur() }}
      onPointerDown={event => event.stopPropagation()}
      onClick={event => event.stopPropagation()}
      onWheel={event => event.stopPropagation()}
    >
      <SlideStrip slides={slides} currentIndex={currentIndex} worldId={worldId} onGo={onGo} onEdited={onEdited} />
      {canEdit && (
        <>
          <div className="slides-body" {...naming}>
            {tab === 'magic' && MagicTab && <div className="slides-grid !block"><MagicTab worldId={worldId} slides={slides} places={places} preset={preset} alignment={alignment} sky={sky} /></div>}
            {tab === 'world' && (
              <div className="slides-grid">
                {WORLD_PRESETS.map(row => (
                  <button key={row.id} type="button" className="pick" aria-pressed={preset === row.id} aria-label={`World: ${row.name}`} data-name={row.name} data-presentation-preset={row.id} onClick={() => store().setSlidePreset(row.id)}>
                    <span className="pick-pic" style={{ backgroundImage: `${WORLD_PREVIEWS.has(row.id) ? `url(/ui/slides/world-${row.id}.webp), ` : ''}url(${skyThumbPath(row.skyId)})` }} />
                  </button>
                ))}
              </div>
            )}
            {tab === 'lineup' && (
              <div className="slides-grid">
                {ALIGNMENTS.map(row => (
                  <button key={row.id} type="button" className="pick" aria-pressed={alignment === row.id} aria-label={`Line-up: ${row.name}`} data-name={row.name} data-presentation-alignment={row.id} onClick={() => store().setSlideAlignment(row.id)}>
                    <span className="pick-icon"><LineupIcon id={row.id} /></span>
                  </button>
                ))}
              </div>
            )}
            {tab === 'step' && (
              <div className="slides-grid">
                {TRANSITIONS.map((row, index) => {
                  const group = (row as { group?: string }).group
                  const before = TRANSITIONS[index - 1] as { group?: string } | undefined
                  return (
                    <Fragment key={row.id}>
                      {index > 0 && group !== before?.group && <div className="slides-grid-group" />}
                      <button type="button" className="pick" aria-pressed={transition === row.id} aria-label={`Step: ${row.name}`} data-name={row.name} data-presentation-effect-choice={row.id} onClick={() => store().setSlideTransition(row.id)}>
                        <span className="pick-icon"><StepIcon id={row.id} /></span>
                      </button>
                    </Fragment>
                  )
                })}
              </div>
            )}
            {tab === 'sky' && (
              <div className="slides-grid">
                {SKY_MOODS.map(row => (
                  <button key={row.id} type="button" className="pick" aria-pressed={sky === row.id} aria-label={`Sky: ${row.name}`} data-name={row.id === 'auto' ? OWN_SKY : row.name} data-presentation-sky={row.id} onClick={() => store().setSlideSky(row.id)}>
                    <span className="pick-pic" style={{ backgroundImage: `url(${skyThumbPath(skyFor(preset, row.id))})` }} />
                    {row.id === 'auto' && <span className="absolute bottom-1 left-1 h-[18px] w-[18px] rounded bg-black/60 p-[2px] text-white"><TabIcon id="world" /></span>}
                  </button>
                ))}
              </div>
            )}
            {tab === 'frame' && (
              <div className="slides-grid">
                <button type="button" className="pick" aria-pressed={frame === 'none'} aria-label="Frame: none" data-name="No frame" data-presentation-frame="none" onClick={() => setFrame({ imageFrameStyle: 'none' })}>
                  <svg viewBox="0 0 64 40" className="pick-icon h-[46px] w-[calc(100%_-_16px)]" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden><rect x={14} y={7} width={36} height={26} strokeDasharray="3 4" opacity={0.6} /><path d="M20 30L44 10" stroke="var(--kit-accent)" /></svg>
                </button>
                {offeredFrames().map(row => (
                  <button key={row.id} type="button" className="pick" aria-pressed={frame === row.id} aria-label={`Frame: ${row.label}`} data-name={row.label} data-presentation-frame={row.id} onClick={() => setFrame({ imageFrameStyle: row.id })}>
                    <FramePicture id={row.id} />
                  </button>
                ))}
              </div>
            )}
            {/* A slider that has nothing to set keeps its room, or the pictures would shift under the pointer. */}
            {tab !== 'sky' && tab !== 'magic' && (
              <div className="slides-side">
                {(tab === 'lineup' || tab === 'world') && placesOn && (
                  <div data-presentation-zoom=""><KitSlider label="Zoom" value={zoomOfStandScale(standScale)} min={SLIDE_ZOOM_MIN} max={SLIDE_ZOOM_MAX} step={SLIDE_ZOOM_STEP} format={value => `${value.toFixed(1)}x`} onChange={value => store().setSlideStandScale(standScaleOfZoom(value))} /></div>
                )}
                {tab === 'step' && (
                  <div data-presentation-step="" className={transition === 'cut' ? 'invisible' : undefined}><KitSlider label="Length" value={seconds} min={0} max={4} step={0.1} format={value => `${value.toFixed(1)} s`} onChange={value => store().setSlideTransitionSeconds(value)} /></div>
                )}
                {tab === 'frame' && (
                  <div data-presentation-frame-thickness="" className={frame === 'none' ? 'invisible' : undefined}><KitSlider label="Thickness" value={thickness} min={0.5} max={5} step={0.1} format={value => `${value.toFixed(1)}x`} onChange={value => setFrame({ imageFrameThickness: value })} /></div>
                )}
              </div>
            )}
          </div>
          {/* Under the pictures: the panel stands on its lower edge, so the tabs keep their place whatever a tab holds. */}
          <div className="slides-tabs" {...naming}>
            <div className="contents" role="tablist" aria-label="Look">
            {tabs.map(id => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} aria-label={TAB_NAMES[id]} data-name={TAB_NAMES[id]} data-kit-style={kit} data-pressed={tab === id ? '1' : undefined} data-presentation-tab={id} className="kit-chip slides-tab" onClick={() => setChosen(id)}>
                <TabIcon id={id} />
              </button>
            ))}
            </div>
            <span className="slides-name" data-presentation-name="" data-peek={peek ? '1' : undefined} aria-hidden>{peek ?? chosenName[tab] ?? TAB_NAMES[tab]}</span>
          </div>
        </>
      )}
    </div>
  )
}
