// ░▒▓ THE WORLD PAGE IN VR: the desktop's world list, point and trigger (Hipster, 6 Dec) ▓▒░
// The owner, out of the headset (6 Dec): "worlds don't work... worlds are unavailable... one of those gaps that should
// not exist between the browser Oasis and its version on the Quest". So the rail's World opens the same worlds as the
// desktop's World menu (WorldMenu.tsx): My worlds and Visit (Portal Zero and the public ones), the one he is in marked
// HERE. A row's press is `world:<id>`; the caller switches there without leaving VR: store.switchWorld(id) directly (the
// desktop's portal walk drives input, the avatar, the camera and a DOM overlay, none XR-safe: Wizard), with
// travelToWorld's checks (not the world he is in, not while a trip is on), done or failed from waitForTravelOutcome.
// Draw only: the lists come from the store's worldRegistry through vrWorldLists (pure, tested); the rows, scroll and
// foot are the shared list page (vr-list-page-draw.ts); state, input and the trip are the caller's.

import { newestWorldsFirst } from '@/lib/forge/world-list-order'
import { loadForgedKit } from '@/lib/ui-kit/forged-canvas'
import { VR_LIST_ROWS, drawVrListPage, vrListScroll } from '@/lib/vr/vr-list-page-draw'

export type VrWorldTab = 'mine' | 'visit'
export type VrWorldHitId = 'menu-back' | 'exit-vr' | 'agent-panel' | 'world-up' | 'world-down' | `tab:${VrWorldTab}` | `world:${string}`
export interface VrWorldHit { id: VrWorldHitId; x: number; y: number; w: number; h: number }

export interface VrWorldRow { id: string; name: string; icon: string; here: boolean; sub?: string }

/** The fields of the store's WorldMeta this page reads. */
export interface VrWorldMeta {
  id: string
  name: string
  icon?: string
  visibility?: string
  userId?: string
  ownedByViewer?: boolean
  creatorName?: string
  ownerName?: string
  createdAt?: string | null
}

/**
 * The desktop's two lists, by the desktop's rules (WorldMenu.tsx): mine = every world but the hub when local, else the
 * ones he owns; visit = the hub (Portal Zero) first, then the public and open ones that are not his.
 * Both lists put the newest createdAt first, the same sort as the desktop menu, so a deck he just made stands first.
 */
export function vrWorldLists(registry: VrWorldMeta[], options: { activeWorldId: string | null; local: boolean; viewerUserId?: string | null; hubId: string }): { mine: VrWorldRow[]; visit: VrWorldRow[] } {
  const row = (w: VrWorldMeta, sub?: string): VrWorldRow => ({ id: w.id, name: w.name || 'Untitled world', icon: w.icon || 'O', here: w.id === options.activeWorldId, ...(sub ? { sub } : {}) })
  const isMine = (w: VrWorldMeta) => w.id !== options.hubId && (options.local || w.ownedByViewer === true || (Boolean(options.viewerUserId) && w.userId === options.viewerUserId))
  const mine = newestWorldsFirst(registry.filter(isMine)).map(w => row(w))
  const open = new Set(['public', 'public_edit', 'ffa'])
  const hub = registry.filter(w => w.id === options.hubId).map(w => row(w, 'the welcome hub'))
  const others = newestWorldsFirst(registry.filter(w => w.id !== options.hubId && !isMine(w) && open.has(w.visibility || '')))
    .map(w => row(w, w.creatorName || w.ownerName ? `by ${w.creatorName || w.ownerName}` : undefined))
  return { mine, visit: [...hub, ...others] }
}

export interface VrWorldPageState {
  tab: VrWorldTab
  mine: VrWorldRow[]
  visit: VrWorldRow[]
  /** The first row shown (scrolled by world-up / world-down, a page at a time). */
  offset?: number
  /** A trip on its way: that row says Loading, the others wait. */
  loading?: string | null
  /** One line under the title ("Could not load Oasis Dusk. You are still in Portal Zero."). */
  notice?: string
  hosted?: boolean
  hover?: VrWorldHitId | null
  pressed?: VrWorldHitId | null
}

/** Rows a page shows (the canvas is VR_MENU_SIZE, 1536 x 1024). */
export const VR_WORLD_ROWS = VR_LIST_ROWS

/** The offset after a scroll press, kept inside the list. Pure. */
export function vrWorldScroll(offset: number, total: number, by: 1 | -1): number {
  return vrListScroll(offset, total, by)
}

export function loadVrWorldPageLook(onReady?: () => void): void {
  loadForgedKit([], onReady)
}

/** Paints the World page into ctx (its whole canvas) and returns the press rectangles. */
export function drawVrWorldPage(ctx: CanvasRenderingContext2D, state: VrWorldPageState): { hits: VrWorldHit[] } {
  const list = state.tab === 'mine' ? state.mine : state.visit
  const rows = list.map(world => {
    const loading = state.loading === world.id
    return {
      hit: `world:${world.id}`,
      name: world.name,
      icon: world.icon,
      ...(world.sub ? { sub: world.sub } : {}),
      tag: loading ? 'LOADING…' : world.here ? 'HERE' : undefined,
      current: world.here && !loading,
      loud: loading,
      // The world he is in, and every row while a trip is on its way, press nothing.
      disabled: world.here || Boolean(state.loading),
    }
  })
  const { hits } = drawVrListPage(ctx, {
    title: 'World',
    tabs: [
      { id: 'tab:mine', label: `My worlds · ${state.mine.length}`, on: state.tab === 'mine' },
      { id: 'tab:visit', label: `Visit · ${state.visit.length}`, on: state.tab === 'visit' },
    ],
    rows,
    offset: state.offset,
    notice: state.notice,
    empty: state.tab === 'mine' ? 'No worlds of yours yet.' : 'No public worlds to visit right now.',
    hosted: state.hosted,
    hover: state.hover,
    pressed: state.pressed,
    up: 'world-up',
    down: 'world-down',
  })
  return { hits: hits as VrWorldHit[] }
}
