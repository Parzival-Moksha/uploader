'use client'

// The slides as small pictures (the owner, 1 Jan: "give me a miniature of each slide, and I want to be able to drag them").
// Drag to put them in order, a small bin on the picture to delete, one Undo, and Plus for a file. Files can also be dropped here.

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'

import { KitChip, KitPanel, useKitStyle } from '@/components/ui-kit'
import { isCollabWorldFenced, useCollabSession } from '@/lib/collab/collab-session'
import type { CatalogPlacement, SlideCompanion } from '@/lib/conjure/types'
import { isHostedBuild } from '@/lib/hosted-build'
import { collectFiles, SLIDE_KINDS, type AddProgress, type SlideKind } from '@/lib/slide-add'
import { dropIndex, edgeScroll, stepAside } from '@/lib/slide-drag'
import { deckKeys, indexAfterMove, indexAfterRemove, insertSlides, moveSlide, removeSlide, SLIDE_CAP, type DeckBefore, type FreshSlide } from '@/lib/slide-manage'
import { useSlideThumb } from '@/lib/slide-thumb'
import { useLayer } from '@/lib/ui-kit/layers'
import { useOasisStore } from '@/store/oasisStore'
import { LOCAL_SLIDE_KINDS, type LocalSlideKind } from '@/lib/slide-local'
import { SlideCompanionPicker } from './SlideCompanionPicker'
import { SlideLocalForm } from './SlideLocalForm'
import { KindIcon, TrashIcon } from './pictograms'

const THUMB_W = 104
const THUMB_H = 60
const GAP = 8
const STEP = THUMB_W + GAP
/** A finger scrolls the strip; held still this long it lifts the picture instead. */
const HOLD_MS = 260
const HOSTED = isHostedBuild()

interface Drag { from: number; to: number; x: number }
interface Undo { before: DeckBefore<CatalogPlacement>; after: string[]; index: number }

function Thumb({ slide, index, current, canEdit, canDelete, aside, lifted, onDelete }: {
  slide: CatalogPlacement
  index: number
  current: boolean
  canEdit: boolean
  canDelete: boolean
  aside: number
  lifted: number | null
  onDelete: () => void
}) {
  const src = useSlideThumb(slide.imageUrl)
  return (
    <div
      data-slide-thumb={index + 1}
      data-current={current ? '1' : undefined}
      className="slide-thumb"
      style={{
        width: THUMB_W,
        height: THUMB_H,
        transform: lifted !== null ? `translateX(${lifted}px) scale(1.08)` : aside ? `translateX(${aside * STEP}px)` : undefined,
        transition: lifted !== null ? 'none' : 'transform 160ms ease-out',
        zIndex: lifted !== null ? 5 : undefined,
      }}
    >
      <button type="button" className="slide-thumb-pick" aria-label={`Slide ${index + 1}`} aria-current={current ? 'true' : undefined} data-presentation-slide={index + 1}>
        {src && <img src={src} alt="" draggable={false} className="h-full w-full object-contain" />}
        {slide.videoUrl && <svg viewBox="0 0 24 24" className="slide-thumb-play" aria-hidden><circle cx={12} cy={12} r={11} fill="rgba(0,0,0,0.6)" /><path d="M9.500 7.500l8 4.500-8 4.500z" fill="#fff" /></svg>}
      </button>
      {canEdit && canDelete && lifted === null && (
        <button type="button" className="slide-thumb-bin" aria-label={`Delete slide ${index + 1}`} title="Delete" data-presentation-remove={index + 1} onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); onDelete() }}>
          <TrashIcon />
        </button>
      )}
    </div>
  )
}

export function SlideStrip({ slides, currentIndex, worldId, onGo, onEdited }: {
  slides: CatalogPlacement[]
  currentIndex: number
  worldId: string | null
  /** A press on a picture: show that slide. */
  onGo: (index: number) => void
  /** The deck changed; this slide is the one to stand at now. */
  onEdited: (index: number) => void
}) {
  const kit = useKitStyle()
  const canEdit = useOasisStore(s => s.canWriteCurrentWorld())
  const fenced = useCollabSession(() => isCollabWorldFenced())
  const canAddLocally = canEdit && !HOSTED && !fenced
  const scroller = useRef<HTMLDivElement | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const dragRef = useRef<Drag | null>(null)
  dragRef.current = drag
  const press = useRef<{ id: number; index: number; startX: number; startY: number; clientX: number; grab: number; touch: boolean; timer: number } | null>(null)
  const [undo, setUndo] = useState<Undo | null>(null)
  const [choosing, setChoosing] = useState(false)
  const [localKind, setLocalKind] = useState<LocalSlideKind | null>(null)
  const [companionKey, setCompanionKey] = useState<string | null>(null)
  const [busy, setBusy] = useState<AddProgress | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [dropping, setDropping] = useState(false)
  const input = useRef<HTMLInputElement | null>(null)
  const chosenKind = useRef<SlideKind | null>(null)

  const keys = deckKeys(slides).join('|')
  // The Undo belongs to the deck the delete left behind.
  useEffect(() => { setUndo(prev => (prev && prev.after.join('|') !== keys ? null : prev)) }, [keys])
  useEffect(() => { setUndo(null); setChoosing(false); setLocalKind(null); setCompanionKey(null); setNote(null) }, [worldId])
  useEffect(() => {
    if (canAddLocally) return
    setLocalKind(null)
    setCompanionKey(null)
  }, [canAddLocally])
  useEffect(() => {
    if (!note) return
    const timer = window.setTimeout(() => setNote(null), 7000)
    return () => window.clearTimeout(timer)
  }, [note])

  // The slide on screen stays in view of the strip.
  useLayoutEffect(() => {
    const box = scroller.current
    if (!box || dragRef.current) return
    const left = currentIndex * STEP
    if (left < box.scrollLeft || left + THUMB_W > box.scrollLeft + box.clientWidth) {
      box.scrollTo({ left: Math.max(0, left - (box.clientWidth - THUMB_W) / 2), behavior: 'smooth' })
    }
  }, [currentIndex, slides.length])

  // The wheel turns the strip sideways. Native and not passive: the page and the walking camera must not get it too.
  useEffect(() => {
    const box = scroller.current
    if (!box) return
    const onWheel = (event: WheelEvent) => {
      const unit = event.deltaMode === 1 ? 24 : event.deltaMode === 2 ? box.clientWidth : 1
      box.scrollLeft += (Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY) * unit
      event.preventDefault()
      event.stopPropagation()
    }
    // While a picture is lifted the finger moves it, not the strip.
    const onTouchMove = (event: TouchEvent) => { if (dragRef.current) event.preventDefault() }
    box.addEventListener('wheel', onWheel, { passive: false })
    box.addEventListener('touchmove', onTouchMove, { passive: false })
    return () => {
      box.removeEventListener('wheel', onWheel)
      box.removeEventListener('touchmove', onTouchMove)
    }
  }, [])

  const place = useCallback(() => {
    const box = scroller.current
    const held = press.current
    if (!box || !held) return
    const x = held.clientX - box.getBoundingClientRect().left + box.scrollLeft - held.grab
    setDrag({ from: held.index, to: dropIndex(x + THUMB_W / 2, STEP, slides.length), x: x - held.index * STEP })
  }, [slides.length])

  // Near an edge the strip moves on by itself, also while the pointer stands still.
  const dragging = drag !== null
  useEffect(() => {
    if (!dragging) return
    let frame = 0
    const tick = () => {
      const box = scroller.current
      const held = press.current
      if (box && held) {
        const by = edgeScroll(held.clientX - box.getBoundingClientRect().left, box.clientWidth)
        if (by) {
          const was = box.scrollLeft
          box.scrollLeft += by
          if (box.scrollLeft !== was) place()
        }
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [dragging, place])

  const letGo = useCallback(() => {
    if (press.current) window.clearTimeout(press.current.timer)
    press.current = null
    setDrag(null)
  }, [])

  const down = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || press.current) return
    const thumb = (event.target as HTMLElement).closest<HTMLElement>('[data-slide-thumb]')
    if (!thumb) return
    const index = Number(thumb.dataset.slideThumb) - 1
    const touch = event.pointerType === 'touch'
    const box = event.currentTarget
    const id = event.pointerId
    press.current = {
      id, index, startX: event.clientX, startY: event.clientY, clientX: event.clientX, touch,
      grab: event.clientX - thumb.getBoundingClientRect().left,
      timer: touch && canEdit ? window.setTimeout(() => {
        if (press.current?.id !== id) return
        try { box.setPointerCapture(id) } catch { /* the finger has already left */ }
        navigator.vibrate?.(12)
        place()
      }, HOLD_MS) : 0,
    }
  }
  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    const held = press.current
    if (!held || held.id !== event.pointerId) return
    held.clientX = event.clientX
    if (drag) return place()
    const far = Math.hypot(event.clientX - held.startX, event.clientY - held.startY)
    if (held.touch) {
      if (far > 8) letGo() // it is a scroll
      return
    }
    if (far > 5 && canEdit) {
      event.currentTarget.setPointerCapture(event.pointerId)
      place()
    }
  }
  const up = (event: ReactPointerEvent<HTMLDivElement>) => {
    const held = press.current
    if (!held || held.id !== event.pointerId) return
    const dropped = drag
    letGo()
    if (!dropped) return onGo(held.index)
    if (dropped.to === dropped.from) return
    const store = useOasisStore.getState()
    const next = moveSlide(store.placedCatalogAssets, store.slidePlaces, dropped.from, dropped.to)
    if (!next) return
    store.replaceSlideDeck(next.placements, next.places, next.ids)
    onEdited(indexAfterMove(currentIndex, dropped.from, dropped.to))
  }

  const remove = (index: number) => {
    const store = useOasisStore.getState()
    const next = removeSlide(store.placedCatalogAssets, store.slidePlaces, index)
    if (!next) return
    const before = { placedCatalogAssets: store.placedCatalogAssets, slidePlaces: store.slidePlaces, transforms: store.transforms, slideAuthored: store.slideAuthored }
    store.replaceSlideDeck(next.placements, next.places, next.ids)
    setUndo({ before, after: deckKeys(next.placements), index })
    onEdited(indexAfterRemove(currentIndex, index, slides.length - 1))
  }
  const bringBack = () => {
    if (!undo) return
    const back = useOasisStore.getState().undoSlideDelete(undo.before, undo.after)
    setUndo(null)
    if (back) onEdited(undo.index)
  }

  const pickedSlide = canAddLocally ? slides.find(slide => (slide.slideKey || slide.id) === companionKey) : undefined
  const closePlus = () => { setChoosing(false); setLocalKind(null); setCompanionKey(null) }
  useLayer('presentation-plus', 'panel', canEdit && Boolean(choosing || localKind || pickedSlide), closePlus)
  const saveCompanion = (companion?: SlideCompanion) => {
    const store = useOasisStore.getState()
    if (!HOSTED && !isCollabWorldFenced() && companionKey && (store.viewingWorldId ?? store.activeWorldId) === worldId && store.setSlideCompanion(companionKey, companion)) {
      setCompanionKey(null)
    } else {
      setCompanionKey(null)
      setNote('This slide is no longer open for editing.')
    }
  }

  const addLocal = (fresh: FreshSlide[]) => {
    const store = useOasisStore.getState()
    if (HOSTED || isCollabWorldFenced() || !store.canWriteCurrentWorld() || (store.viewingWorldId ?? store.activeWorldId) !== worldId) {
      throw new Error('This world is no longer open for editing.')
    }
    const next = insertSlides(store.placedCatalogAssets, store.slidePlaces, fresh, currentIndex)
    if (!next || next.added !== fresh.length) throw new Error('There is no room for all those slides.')
    store.replaceSlideDeck(next.placements, next.places, next.ids)
    setLocalKind(null)
    onEdited(next.at)
  }

  const add = async (files: File[], kind: SlideKind | null) => {
    if (files.length === 0 || busy) return
    setChoosing(false)
    setLocalKind(null)
    setCompanionKey(null)
    setNote(null)
    const startedIn = worldId
    const anchor = slides[currentIndex]
    const anchorKey = anchor?.slideKey || anchor?.id
    const room = SLIDE_CAP - slides.length
    if (room <= 0) return setNote('A deck holds 40 slides. Delete one first.')
    setBusy({ done: 0, total: files.length })
    try {
      const got = kind ? await kind.collect(files, room, worldId, setBusy) : await collectFiles(files, room, worldId, setBusy)
      const store = useOasisStore.getState()
      // He may have walked into another world while a long PDF was coming in: nothing is added there.
      if (!store.canWriteCurrentWorld() || (store.viewingWorldId ?? store.activeWorldId) !== startedIn) return
      const currentAnchor = anchorKey ? deckKeys(store.placedCatalogAssets).indexOf(anchorKey) : -1
      const next = insertSlides(store.placedCatalogAssets, store.slidePlaces, got.slides, currentAnchor < 0 ? currentIndex : currentAnchor)
      if (!next) return setNote('Nothing came in from that file.')
      store.replaceSlideDeck(next.placements as CatalogPlacement[], next.places, next.ids)
      onEdited(next.at)
      if (got.note) setNote(got.note)
    } catch (caught) {
      setNote(caught instanceof Error ? caught.message : 'That file could not be added.')
    } finally {
      setBusy(null)
    }
  }
  const choose = (kind: SlideKind) => {
    const field = input.current
    if (!field) return
    chosenKind.current = kind
    field.accept = kind.accept
    field.multiple = kind.id !== 'pdf'
    field.value = ''
    field.click()
  }

  return (
    <div
      className="relative flex items-stretch gap-2"
      data-presentation-strip=""
      data-dropping={dropping ? '1' : undefined}
      onDragOver={event => { if (!canEdit || !event.dataTransfer.types.includes('Files')) return; event.preventDefault(); event.stopPropagation(); setDropping(true) }}
      onDragLeave={() => setDropping(false)}
      onDrop={event => { if (!canEdit || event.dataTransfer.files.length === 0) return; event.preventDefault(); event.stopPropagation(); setDropping(false); void add(Array.from(event.dataTransfer.files), null) }}
    >
      {canEdit && (
        <button type="button" data-kit-style={kit} className="kit-chip slide-plus" aria-label="Add a slide" aria-expanded={choosing || Boolean(localKind || pickedSlide)} data-presentation-add="" disabled={Boolean(busy)} onClick={() => { setLocalKind(null); setCompanionKey(null); setChoosing(!choosing && !localKind && !pickedSlide) }}>
          {busy ? <span className="text-[13px] tabular-nums" data-presentation-add-progress="">{Math.min(busy.done + 1, busy.total)}/{busy.total}</span> : <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={2.400} strokeLinecap="round" aria-hidden><path d={choosing ? 'M6 6l12 12M18 6L6 18' : 'M12 4v16M4 12h16'} /></svg>}
        </button>
      )}
      <input ref={input} type="file" className="hidden" data-presentation-file="" onChange={event => void add(Array.from(event.target.files ?? []), chosenKind.current)} />
      {canEdit && choosing && (
        <div className="absolute bottom-full left-0 z-30 mb-2 w-max max-w-[85vw]" aria-label="Add to presentation">
          <KitPanel>
            <div className="flex flex-wrap gap-2">
              {SLIDE_KINDS.map(kind => (
                <button key={kind.id} type="button" data-kit-style={kit} className="kit-chip slide-kind" title={kind.name} aria-label={`Add: ${kind.name}`} data-presentation-kind={kind.id} onClick={() => choose(kind)}>
                  <span className="block h-9 w-9"><KindIcon id={kind.id} /></span>
                </button>
              ))}
              {canAddLocally && LOCAL_SLIDE_KINDS.map(kind => (
                <KitChip key={kind.id} data-presentation-kind={kind.id} onClick={() => { setChoosing(false); setLocalKind(kind.id) }}>{kind.label}</KitChip>
              ))}
              {canAddLocally && slides[currentIndex] && (
                <KitChip data-presentation-kind="companion" onClick={() => {
                  const slide = slides[currentIndex]
                  setChoosing(false)
                  setCompanionKey(slide.slideKey || slide.id)
                }}>Gallery object</KitChip>
              )}
            </div>
          </KitPanel>
        </div>
      )}
      {canAddLocally && pickedSlide && (
        <SlideCompanionPicker key={companionKey} current={pickedSlide.slideCompanion} onPick={saveCompanion} onClose={() => setCompanionKey(null)} />
      )}
      {canAddLocally && localKind && (
        <SlideLocalForm key={localKind} kind={localKind} room={SLIDE_CAP - slides.length} onAdd={addLocal} onClose={() => setLocalKind(null)} />
      )}
      <div
        ref={scroller}
        className="slide-strip"
        data-slide-scroller=""
        data-dragging={drag ? '1' : undefined}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={letGo}
        onContextMenu={event => event.preventDefault()}
        onKeyDown={event => {
          const thumb = (event.target as HTMLElement).closest<HTMLElement>('[data-slide-thumb]')
          if (!thumb || (event.target as HTMLElement).closest('.slide-thumb-bin') || (event.key !== 'Enter' && event.key !== ' ')) return
          event.preventDefault()
          onGo(Number(thumb.dataset.slideThumb) - 1)
        }}
      >
        <div className="flex" style={{ gap: GAP, width: slides.length * STEP - GAP }}>
          {slides.map((slide, index) => (
            <Thumb
              key={slide.slideKey || slide.id}
              slide={slide}
              index={index}
              current={index === currentIndex}
              canEdit={canEdit}
              canDelete={slides.length > 1}
              aside={drag ? stepAside(index, drag.from, drag.to) : 0}
              lifted={drag?.from === index ? drag.x : null}
              onDelete={() => remove(index)}
            />
          ))}
        </div>
      </div>
      {undo && (
        <KitChip className="absolute -top-1 right-0 z-10 !px-3 !py-1.5 !text-[12px]" data-presentation-undo="" onClick={bringBack}>↶ Undo</KitChip>
      )}
      {note && <div role="status" className="slide-note" data-presentation-note="">{note}</div>}
    </div>
  )
}
