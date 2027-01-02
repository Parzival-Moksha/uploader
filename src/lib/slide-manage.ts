// The presenter's slide list (Architect, 30 Dec 2026). Order is the number in the slide id.
// Adding, removing and reordering rewrite those numbers and the places that name them.
// A deck with no places stays a gallery: only the pictures move.
// Next and Previous follow slideDeckSlides. A picture whose name merely ends in a number is not a slide.

import type { SlideCompanion } from './conjure/types'
import { remapAuthored, type AuthoredDeck } from './powerpoint-presets'
import { slideDeckSlides } from './presentation-mode'
import { placeMode, type SlidePlace } from './slide-place'

/** As many as /powerpoint builds (SLIDE_WEB_MAX): a PDF of that length can be added here too. */
export const SLIDE_CAP = 40

type Row = { id: string; slideKey?: string }

function withSlideId<T extends Row & { name?: string }>(slide: T, id: string): T {
  const slideKey = slide.slideKey || slide.id
  if (typeof slide.name === 'string' && /^Slide \d+$/.test(slide.name)) {
    return { ...slide, id, slideKey, name: `Slide ${Number(id.match(/\d+$/)?.[0])}` }
  }
  return { ...slide, id, slideKey }
}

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
    // A default "Slide 9" follows the row. A title the owner wrote stays.
    return withSlideId(slide, id)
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

/** What a new slide shows. A video brings the picture of its first moment, so every strip and far board has one. */
export interface FreshSlide {
  imageUrl: string
  videoUrl?: string
  step?: SlidePlace['step']
  /** Width over height of the picture. */
  aspect?: number
}

/** The frame to draw around a slide. A gallery draws what its maker wrote; a stage with places draws only a frame somebody picked. */
export function slideFrameOf(slide: { imageFrameStyle?: string; slideFramePicked?: boolean } | undefined, onStage: boolean): string | undefined {
  return slide && (!onStage || slide.slideFramePicked) ? slide.imageFrameStyle : undefined
}

type SlideRow = Row & { slideCompanion?: SlideCompanion; name?: string; imageUrl?: string; videoUrl?: string; imageBoardAspect?: number; position?: [number, number, number]; rotation?: [number, number, number]; scale?: number }

/**
 * New slides after slide `after` (0-based). Each one takes the board of that slide (size, frame, light) and its own picture.
 * Past the cap the rest is left out: `added` says how many came in.
 */
export function insertSlides<T extends SlideRow>(all: readonly T[], places: readonly SlidePlace[], fresh: readonly FreshSlide[], after: number): { placements: T[]; places: SlidePlace[]; ids: Record<string, string>; at: number; added: number } | null {
  const slides = slideDeckSlides(all as ReadonlyArray<T & { imageUrl?: string }>) as T[]
  const room = SLIDE_CAP - slides.length
  if (slides.length === 0 || room <= 0 || fresh.length === 0) return null
  const stamped = slides.map(slide => ({ ...slide, slideKey: slide.slideKey || slide.id }))
  const from = Math.min(stamped.length - 1, Math.max(0, after))
  const source = stamped[from]
  const prefix = prefixOf(source.id)
  const usedKeys = new Set<string>()
  for (const s of stamped) {
    usedKeys.add(s.id)
    usedKeys.add(s.slideKey)
  }
  const placed = placeMode(slides.map(slide => slide.id), places)
  // A gallery has no places: the new boards stand in a row past the last one.
  const last = stamped[stamped.length - 1]
  const added = fresh.slice(0, room).map((item, index) => {
    const id = `${prefix}${900 + index}`
    const slideKey = nextCopyKey(prefix, usedKeys)
    usedKeys.add(slideKey)
    const row: typeof source & SlideRow = { ...source, id, slideKey, name: 'Slide 0', imageUrl: item.imageUrl }
    delete row.slideCompanion
    if (item.videoUrl) row.videoUrl = item.videoUrl
    else delete row.videoUrl
    if (typeof source.imageBoardAspect === 'number' && item.aspect && item.aspect > 0) row.imageBoardAspect = item.aspect
    if (!placed && last.position) {
      const yaw = last.rotation?.[1] ?? 0
      const step = (index + 1) * ((last.scale ?? 3) * 1.78 + 0.8)
      row.position = [last.position[0] + Math.cos(yaw) * step, last.position[1], last.position[2] - Math.sin(yaw) * step]
      if (last.rotation) row.rotation = last.rotation
    }
    return row
  })
  const extra = placed ? added.map((row, index) => {
    const place = clonePlace(places, source.id, row.id, index)
    return fresh[index].step ? { ...place, step: fresh[index].step } : place
  }) : []
  const next = [...stamped.slice(0, from + 1), ...added, ...stamped.slice(from + 1)]
  return { ...edited(all, renumber(next, [...places, ...extra])), at: from + 1, added: added.length }
}

function clonePlace(places: readonly SlidePlace[], slideId: string, tempId: string, serial: number): SlidePlace {
  const source = places.find(place => place.slideId === slideId) ?? places[places.length - 1]
  const mark = `-n${serial.toString(36)}${Date.now().toString(36)}`
  return {
    ...source,
    slideId: tempId,
    lights: source.lights.map(light => ({ ...light, id: `${light.id}${mark}` })),
    craftedScenes: source.craftedScenes.map(scene => ({ ...scene, id: `${scene.id}${mark}` })),
    catalogPlacements: source.catalogPlacements.map(item => ({ ...item, id: `${item.id}${mark}` })),
  }
}

/** The deck as it stood before a delete, for the one Undo the strip offers. */
export interface DeckBefore<T> {
  placedCatalogAssets: readonly T[]
  slidePlaces: SlidePlace[]
  transforms: Record<string, unknown>
  slideAuthored: AuthoredDeck | null
}

/**
 * Put the deleted slide back alongside the current survivor data. The surviving keys must still be in the order left by the delete.
 */
export function undoDelete<T extends Row & { imageUrl?: string; name?: string }>(
  now: DeckBefore<T>,
  before: DeckBefore<T>,
  after: readonly string[],
): (DeckBefore<T> & { placedCatalogAssets: T[] }) | null {
  const rows = slideDeckSlides(now.placedCatalogAssets)
  if (deckMark(rows) !== after.join('|')) return null
  const survivors = new Map(rows.map(row => [row.slideKey || row.id, row]))
  const places = new Map(now.slidePlaces.map(place => [place.slideId, place]))
  const deletedPlaces = new Map(before.slidePlaces.map(place => [place.slideId, place]))
  const ids: Record<string, string> = {}
  const deletedIds: Record<string, string> = {}
  const slidePlaces: SlidePlace[] = []
  const restored = slideDeckSlides(before.placedCatalogAssets).map(old => {
    const current = survivors.get(old.slideKey || old.id)
    const place = current ? places.get(current.id) : deletedPlaces.get(old.id)
    if (place) slidePlaces.push({ ...place, slideId: old.id })
    if (!current) {
      deletedIds[old.id] = old.id
      return old
    }
    ids[current.id] = old.id
    return withSlideId(current, old.id)
  })
  const transforms = remapSlideTransforms(now.transforms, rows, restored, ids)
  for (const id of Object.keys(deletedIds)) if (before.transforms[id] !== undefined) transforms[id] = before.transforms[id]
  const liveAuthored = now.slideAuthored ? remapAuthored(now.slideAuthored, ids) : null
  const deletedAuthored = before.slideAuthored ? remapAuthored(before.slideAuthored, deletedIds) : null
  const slideAuthored = liveAuthored && deletedAuthored ? {
    places: [...liveAuthored.places, ...deletedAuthored.places],
    rows: { ...liveAuthored.rows, ...deletedAuthored.rows },
    overrides: { ...liveAuthored.overrides, ...deletedAuthored.overrides },
  } : liveAuthored
  return { placedCatalogAssets: stitch(now.placedCatalogAssets, restored), slidePlaces, transforms, slideAuthored }
}

/** The slides of a deck in order, by the key that outlives renumbering. */
export function deckKeys(all: readonly (Row & { imageUrl?: string })[]): string[] {
  return slideDeckSlides(all).map(row => row.slideKey || row.id)
}

function deckMark(rows: readonly Row[]): string {
  return rows.map(row => row.slideKey || row.id).join('|')
}
