// ░▒▓ OPENING VIEW — is anything big still missing from the first view? ▓▒░
// At home the loading picture waited only for the agents near you. In the homes world a whole glass house then popped up
// in front of the player up to 1.6 s after the picture had gone, in four of seven starts (Perf, 27 Dec): its file was
// still being read, or its shaders were not ready. The picture now asks here. No React and no three at run time: the
// picture is in the page's first load.

import type { Object3D } from 'three'

/** This big on the screen, a thing is missed: its radius over its distance. At a 50° view that is a third of the height. */
export const BIG_ON_SCREEN = 0.15
/** A thing still loading has no size yet: where you look it counts up to this many metres away... */
export const LOADING_WITHIN_M = 60
/** ...and all round you up to this many: you may stand on it. */
export const LOADING_ROUND_YOU_M = 12

/** The name of the group with all agents and what belongs to them (VillageWorld.tsx): the picture waits for them by itself. */
export const VILLAGE_GROUP = 'oasis-village'

const loading = new Set<Object3D>()

/** A placed model whose file is not in yet, as the place where it will stand. Returns the undo. */
export function thingLoading(place: Object3D): () => void {
  loading.add(place)
  return () => { loading.delete(place) }
}
export function thingsLoading(): ReadonlySet<Object3D> { return loading }

/** The world on screen has its own things in the store. One opened only to look at never says `_worldReady` (that would let
 * it be saved): there it is the world's own card that comes with its things. */
export function worldIsThere(s: { _worldReady: boolean; isViewMode: boolean; isViewModeEditable: boolean; viewingWorldMeta: { id?: string } | null }): boolean {
  return s.isViewMode ? Boolean(s.viewingWorldMeta?.id || (s.isViewModeEditable && s._worldReady)) : s._worldReady
}

let mounted = 0
/** The world's own things are in the scene, loading or loaded. Until then an empty list means nothing. Returns the undo. */
export function worldThingsMounted(): () => void {
  mounted++
  return () => { mounted-- }
}

/** `coming`: something big in view is loading or held back. `frame`: frames drawn so far. */
export interface OpeningView { coming: boolean; frame: number }
let look: (() => OpeningView | null) | null = null
/** The scene answers (scene-warmup.ts). */
export function setOpeningView(answer: typeof look): void { look = answer }
export function openingView(): OpeningView | null {
  const view = look?.() ?? null
  return view && !mounted ? { ...view, coming: true } : view
}

/** Frames without anything big missing before it counts: a model that just came in is held from the next frame on. */
export const CLEAR_FRAMES = 1

/** Watches for the moment the first view is complete. True from then on. A scene that does not answer (yet) is waited for. */
export class ViewComplete {
  private clearFrom: number | null = null
  private done = false
  look(view: OpeningView | null = openingView()): boolean {
    if (this.done) return true
    if (!view || view.coming) { this.clearFrom = null; return false }
    this.clearFrom ??= view.frame
    return this.done = view.frame - this.clearFrom >= CLEAR_FRAMES
  }
}
