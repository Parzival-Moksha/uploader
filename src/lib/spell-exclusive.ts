// ░▒▓ ONE ACTIVE SPELL: what a spell leaves open, and what must close when another is picked ▓▒░
// The owner (16 Dec, the demo): the Brush Wand kept drawing after he switched to Select / Interact, and a spell's window stayed up under
// the next. Strict rule, local and hosted: exactly one spell is active; picking another spell, or the hand (no spell), puts the old one
// away: its tool is off and its window is shut. The planner is pure; Scene runs the plan when selectedSpellId changes.

import type { SpellId } from './spellbook'

export type SpellSurface =
  | 'paint-brush-panel'
  | 'paint-mode'
  | 'terrain-panel'
  | 'sky-panel'
  | 'lights-panel'
  | 'text3d-panel'
  /** Every premium spell window (oasis:close-spelltabs), including one still waiting to open. */
  | 'spelltabs'
  /** A ghost waiting for its tap. */
  | 'placement'

const SURFACES: Partial<Record<SpellId, readonly SpellSurface[]>> = {
  'brush-wand': ['paint-brush-panel', 'paint-mode'],
  'ground-texture': ['terrain-panel', 'paint-mode'],
  'ground-elevation': ['terrain-panel'],
  'sky-background': ['sky-panel'],
  'lights': ['lights-panel'],
  'text-3d': ['text3d-panel'],
  'text-to-3d': ['spelltabs', 'placement'],
  'text-to-pic': ['spelltabs', 'placement'],
  'text-to-music': ['spelltabs', 'placement'],
  'text-to-video': ['spelltabs', 'placement'],
  'meshy-object': ['spelltabs', 'placement'],
  'pic-to-3d': ['spelltabs', 'placement'],
  'portal-create': ['spelltabs', 'placement'],
  'own-audio-upload': ['spelltabs', 'placement'],
  'own-video-upload': ['spelltabs', 'placement'],
  'own-image-upload': ['spelltabs', 'placement'],
  'catalog-place': ['placement'],
  'browser': ['placement'],
}

/** What this spell leaves open while it is the active one. */
export function surfacesOf(id: SpellId | null | undefined): readonly SpellSurface[] {
  return (id && SURFACES[id]) || []
}

/**
 * What to put away when the active spell changes from `prev` to `next`: everything the old spell had open. Nothing when the spell
 * did not change. (Surfaces the new spell shares, like the ground panel between Texture and Elevation, are shut here and opened
 * again by the cast that follows in the same tick.)
 */
export function surfacesToClose(prev: SpellId | null | undefined, next: SpellId | null | undefined): SpellSurface[] {
  if (!prev || prev === next) return []
  return [...surfacesOf(prev)]
}

/** The spells whose windows are edit tools: Scene keeps them unmounted while the world is not known to be writable. */
export const EDIT_TOOL_SPELLS: ReadonlySet<SpellId> = new Set<SpellId>([
  'brush-wand', 'ground-texture', 'ground-elevation', 'sky-background', 'lights', 'text-3d', 'catalog-place',
])

/** The window a spell opens, by its id in the window order (lib/ui-kit/layers.ts), or null for a spell without one. */
export function spellWindowId(id: SpellId): string | null {
  switch (id) {
    case 'lights': return 'lights-panel'
    case 'sky-background': return 'sky-panel'
    case 'brush-wand': return 'paint-brush-panel'
    case 'text-3d': return 'text3d-panel'
    case 'ground-texture': case 'ground-elevation': return `spelltab-${id}`
    default: return surfacesOf(id).includes('spelltabs') ? `spelltab-${id}` : null
  }
}

/** Picking a spell (dock or book) whose window is up already puts it away (the owner, 22 Dec: its own tile closes it, like the X and Esc). */
export function pickPutsAway(id: SpellId, isWindowOpen: (windowId: string) => boolean): boolean {
  const windowId = spellWindowId(id)
  return windowId !== null && isWindowOpen(windowId)
}

/** The slice of the world store a spell's windows live in. */
export interface SpellStoreLike {
  paintMode: boolean
  paintBrushPanelOpen: boolean
  terrainBrushPanelOpen: boolean
  text3dPanelOpen: boolean
  placementPending: unknown
  exitPaintMode: () => void
  setPaintBrushPanelOpen: (open: boolean) => void
  setTerrainBrushPanelOpen: (open: boolean) => void
  setText3dPanelOpen: (open: boolean) => void
  cancelPlacement: () => void
}

/** Put one surface away. The sky and lights windows are Scene's own state: it passes their closers. */
export function putAwaySurface(surface: SpellSurface, store: SpellStoreLike, local: { closeSky: () => void; closeLights: () => void; closeSpelltabs: () => void }): void {
  switch (surface) {
    case 'paint-brush-panel': if (store.paintBrushPanelOpen) store.setPaintBrushPanelOpen(false); break
    case 'paint-mode': if (store.paintMode) store.exitPaintMode(); break
    case 'terrain-panel': if (store.terrainBrushPanelOpen) store.setTerrainBrushPanelOpen(false); break
    case 'sky-panel': local.closeSky(); break
    case 'lights-panel': local.closeLights(); break
    case 'text3d-panel': if (store.text3dPanelOpen) store.setText3dPanelOpen(false); break
    case 'spelltabs': local.closeSpelltabs(); break
    case 'placement': if (store.placementPending) store.cancelPlacement(); break
  }
}

/** Watches the armed spell in the store: whenever it changes, everything the old one had open is put away. Returns the unsubscribe. */
export function watchActiveSpell(
  store: { subscribe: (listener: (state: { selectedSpellId: SpellId | null }, prev: { selectedSpellId: SpellId | null }) => void) => () => void; getState: () => SpellStoreLike },
  local: { closeSky: () => void; closeLights: () => void; closeSpelltabs: () => void },
): () => void {
  return store.subscribe((state, prev) => {
    if (state.selectedSpellId === prev.selectedSpellId) return
    for (const surface of surfacesToClose(prev.selectedSpellId, state.selectedSpellId)) putAwaySurface(surface, store.getState(), local)
  })
}

// ░▒▓ A SPELL WAITING FOR THE WORLD'S ANSWER ▓▒░
// An edit-tool spell picked before the page knows whether the world is writable waits for the world list. It goes ahead only for the
// visit it was picked in and only while it is still the armed spell; otherwise it is dropped (Merge Kid, 16 Dec: a preview of another
// world entered meanwhile borrowed the first world's permission, and a request outlived the Select that cancelled it).

export interface WaitingEditSpell { spellId: SpellId; visitKey: string }

/** One key for 'which world, as what': the home world, or another world seen in a preview (a read-only visit has its own permission). */
export function editVisitKey(world: { activeWorldId: string | null; isViewMode: boolean; viewingWorldId: string | null }): string {
  return world.isViewMode ? `view:${world.viewingWorldId || world.activeWorldId || ''}` : `home:${world.activeWorldId || ''}`
}

export function editSpellRetry(waiting: WaitingEditSpell, now: { selectedSpellId: SpellId | null; visitKey: string; writeKnown: boolean }): 'resume' | 'wait' | 'drop' {
  if (now.selectedSpellId !== waiting.spellId || now.visitKey !== waiting.visitKey) return 'drop'
  return now.writeKnown ? 'resume' : 'wait'
}

/**
 * Whether this person can edit the world they are IN. In a preview of another world (view mode) it is that preview's own
 * editability, never the home world's (Merge Kid, 16 Dec: a Ground Texture cast while visiting a read-only public world opened Terrain
 * because the home world was writable); admins edit anywhere.
 */
export function visitCanWrite(v: { isAdmin: boolean; homeMetaCanWrite: boolean; isViewMode: boolean; isViewModeEditable: boolean }): boolean {
  return Boolean(v.isAdmin || (v.isViewMode ? v.isViewModeEditable : v.homeMetaCanWrite))
}

/**
 * Fences a waiting spell from the moment it was picked: the instant the armed spell or the visit changes in the store (synchronously,
 * so a trip from home A to a preview B and back to A is seen on its way even if the page never renders B), it is dropped.
 */
export function watchEditSpellWait(
  store: {
    subscribe: (listener: (state: VisitState) => void) => () => void
  },
  getWaiting: () => WaitingEditSpell | null,
  drop: () => void,
): () => void {
  return store.subscribe(state => {
    const waiting = getWaiting()
    if (!waiting) return
    if (editSpellRetry(waiting, { selectedSpellId: state.selectedSpellId, visitKey: editVisitKey(state), writeKnown: true }) === 'drop') drop()
  })
}

export interface VisitState { selectedSpellId: SpellId | null; activeWorldId: string | null; isViewMode: boolean; viewingWorldId: string | null }
