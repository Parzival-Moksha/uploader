// The presenter's slide list (Architect, 30 Dec 2026). Order is the number in the slide id.
// Adding, removing and reordering rewrite those numbers and the places that name them.
// A deck with no places stays a gallery: only the pictures move.
// Next and Previous follow slideDeckSlides. A picture whose name merely ends in a number is not a slide.

import { slideDeckSlides } from './presentation-mode'
import { placeMode, type SlidePlace } from './slide-place'

const SLIDE_CAP = 24

type Row = { id: string; slideKey?: string }

function prefixOf(id: string): string {
  return id.replace(/\d+$/, '')
}

function numberId(prefix: string, index: number): string {
  return `${prefix}${String(index + 1).padStart(3, '0')}`
}

function nextCopyKey(prefix: string, used: ReadonlySet<string>): string {
  for (let n = 1; n < 10_000; n += 1) {
    const candidate = `${prefix}copy-${n}`
    if (!used.has(candidate)) return candidate
  }
  return `${prefix}copy-${Date.now().toString(36)}`
}

/** Old slide id → the id renumber just gave it. Rides on the placements array so a two-argument store call still sees it. */
const SLIDE_IDS = Symbol('slideIds')

function renumber<T extends Row>(slides: T[], places: readonly SlidePlace[]): { slides: T[]; places: SlidePlace[]; ids: Record<string, string> } {
  const prefix = slides.length ? prefixOf(slides[0].id) : 'slides-slide-'
  const ids: Record<string, string> = {}
  const nextSlides = slides.map((slide, index) => {
    const id = numberId(prefix, index)
    ids[slide.id] = id
    const slideKey = slide.slideKey || slide.id
    const name = (slide as { name?: unknown }).name
    // A default "Slide 9" follows the row. A title the owner wrote stays.
    const renamed = typeof name === 'string' && /^Slide \d+$/.test(name) ? `Slide ${index + 1}` : null
    return renamed ? { ...slide, id, slideKey, name: renamed } : { ...slide, id, slideKey }
  })
  return {
    slides: nextSlides,
    ids,
    places: places.flatMap(place => {
      const id = ids[place.slideId]
      return id ? [{ ...place, slideId: id }] : []
    }),
  }
}

function tagIds<T>(placements: T[], ids: Record<string, string>): T[] {
  Object.defineProperty(placements, SLIDE_IDS, { value: ids, enumerable: false })
  return placements
}

/** The old-to-new ids from the last renumber, when this array is the one move, remove, or add just returned. */
export function slideIdMapOf(placements: object): Record<string, string> | undefined {
  const ids = (placements as { [SLIDE_IDS]?: unknown })[SLIDE_IDS]
  if (!ids || typeof ids !== 'object') return undefined
  return ids as Record<string, string>
}

function edited<T extends Row>(all: readonly T[], numbered: { slides: T[]; places: SlidePlace[]; ids: Record<string, string> }) {
  return { placements: tagIds(stitch(all, numbered.slides), numbered.ids), places: numbered.places, ids: numbered.ids }
}

function stitch<T extends Row>(all: readonly T[], slides: T[]): T[] {
  const ids = new Set(slideDeckSlides(all).map(slide => slide.id))
  return [...all.filter(item => !ids.has(item.id)), ...slides]
}

function rowMark(row: object): string {
  const { id: _id, ...rest } = row as { id?: string }
  return JSON.stringify(rest)
}

/**
 * A board edit is stored on the slide id. Reordering renumbers those ids, so the edit follows the slide it was made on.
 * Pass the old-to-new ids from renumber: two slides can share every field except the id, and content matching then keeps the wrong board.
 * A slide that left takes its edit with it. Anything that is not a slide (a lamp) stays on its own id.
 */
export function remapSlideTransforms<T>(
  transforms: Record<string, T>,
  before: readonly object[],
  after: readonly object[],
  ids?: Readonly<Record<string, string>>,
): Record<string, T> {
  const prior = before as readonly { id: string }[]
  const next = after as readonly { id: string }[]
  const oldIds = new Set(prior.map(row => row.id))
  const kept: Record<string, T> = {}
  for (const [id, value] of Object.entries(transforms)) {
    if (!oldIds.has(id)) kept[id] = value
  }
  const explicit = ids ?? slideIdMapOf(after)
  if (explicit) {
    for (const [oldId, newId] of Object.entries(explicit)) {
      if (Object.prototype.hasOwnProperty.call(transforms, oldId)) kept[newId] = transforms[oldId]
    }
    return kept
  }
  const taken = new Set<string>()
  for (const slide of next) {
    const mark = rowMark(slide)
    const old = prior.find(row => !taken.has(row.id) && rowMark(row) === mark)
    if (!old) continue
    taken.add(old.id)
    if (Object.prototype.hasOwnProperty.call(transforms, old.id)) kept[slide.id] = transforms[old.id]
  }
  return kept
}

export function indexAfterRemove(current: number, removed: number, nextLength: number): number {
  const shifted = removed < current ? current - 1 : current
  return Math.min(Math.max(0, nextLength - 1), Math.max(0, shifted))
}

export function indexAfterMove(current: number, from: number, to: number): number {
  if (current === from) return to
  if (from < current && current <= to) return current - 1
  if (to <= current && current < from) return current + 1
  return current
}

export function moveSlide<T extends Row>(all: readonly T[], places: readonly SlidePlace[], from: number, to: number): { placements: T[]; places: SlidePlace[]; ids: Record<string, string> } | null {
  const slides = slideDeckSlides(all)
  if (from < 0 || to < 0 || from >= slides.length || to >= slides.length || from === to) return null
  const next = slides.slice()
  const [row] = next.splice(from, 1)
  next.splice(to, 0, row)
  return edited(all, renumber(next, places))
}

export function removeSlide<T extends Row>(all: readonly T[], places: readonly SlidePlace[], index: number): { placements: T[]; places: SlidePlace[]; ids: Record<string, string> } | null {
  const slides = slideDeckSlides(all)
  if (slides.length <= 1 || index < 0 || index >= slides.length) return null
  return edited(all, renumber(slides.filter((_, i) => i !== index), places))
}

export function addSlide<T extends Row & { name?: string }>(all: readonly T[], places: readonly SlidePlace[]): { placements: T[]; places: SlidePlace[]; ids: Record<string, string> } | null {
  const slides = slideDeckSlides(all)
  if (slides.length === 0 || slides.length >= SLIDE_CAP) return null
  const stamped = slides.map(slide => ({ ...slide, slideKey: slide.slideKey || slide.id }))
  const last = stamped[stamped.length - 1]
  const usedKeys = new Set<string>()
  for (const s of stamped) {
    usedKeys.add(s.id)
    if (s.slideKey) usedKeys.add(s.slideKey)
  }
  const prefix = prefixOf(last.id)
  const tempId = `${prefix}999`
  const copy = { ...last, id: tempId, slideKey: nextCopyKey(prefix, usedKeys), name: `Slide ${slides.length + 1}` }
  const extra = placeMode(slides.map(slide => slide.id), places) ? [clonePlace(places, last.id, tempId)] : []
  return edited(all, renumber([...stamped, copy], [...places, ...extra]))
}

function clonePlace(places: readonly SlidePlace[], slideId: string, tempId: string): SlidePlace {
  const source = places.find(place => place.slideId === slideId) ?? places[places.length - 1]
  return {
    ...source,
    slideId: tempId,
    lights: source.lights.map(light => ({ ...light, id: `${light.id}-n` })),
    craftedScenes: source.craftedScenes.map(scene => ({ ...scene, id: `${scene.id}-n` })),
    catalogPlacements: source.catalogPlacements.map(item => ({ ...item, id: `${item.id}-n` })),
  }
}
