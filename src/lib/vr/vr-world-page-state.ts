// The VR World page's state (Debugger, 6 Dec; the drawing is Hipster's vr-world-page-draw.ts): what a press does, and
// when a trip that is on its way has arrived or failed. Pure: OasisVR keeps the model and does the going.
// The owner, out of the headset 6 Dec: "worlds are unavailable... one of those gaps that should not exist".
import { vrWorldScroll, type VrWorldHitId, type VrWorldRow, type VrWorldTab } from './vr-world-page-draw'

export interface VrWorldPageModel {
  tab: VrWorldTab
  offset: number
  /** The world a trip is on its way to (its row says Loading; other rows wait). */
  loading: string | null
  loadingSince: number
  notice: string
}

export const VR_WORLD_PAGE_START: VrWorldPageModel = { tab: 'mine', offset: 0, loading: null, loadingSince: 0, notice: '' }

export interface VrWorldPress {
  model: VrWorldPageModel
  /** Go to this world now (the page set it Loading). */
  go?: string
  nav?: 'back' | 'exit' | 'agent'
}

export function vrWorldPress(model: VrWorldPageModel, id: VrWorldHitId, lists: { mine: VrWorldRow[]; visit: VrWorldRow[] }, now: number): VrWorldPress {
  if (id === 'menu-back') return { model, nav: 'back' }
  if (id === 'exit-vr') return { model, nav: 'exit' }
  if (id === 'agent-panel') return { model, nav: 'agent' }
  if (id === 'tab:mine' || id === 'tab:visit') return { model: { ...model, tab: id === 'tab:mine' ? 'mine' : 'visit', offset: 0, notice: model.loading ? model.notice : '' } }
  const rows = model.tab === 'mine' ? lists.mine : lists.visit
  if (id === 'world-up' || id === 'world-down') return { model: { ...model, offset: vrWorldScroll(model.offset, rows.length, id === 'world-up' ? -1 : 1) } }
  const worldId = id.slice('world:'.length)
  // One trip at a time; the world he is in goes nowhere.
  if (model.loading) return { model }
  const row = rows.find(r => r.id === worldId)
  if (!row) return { model }
  if (row.here) return { model: { ...model, notice: `You are in ${row.name}.` } }
  return { model: { ...model, loading: worldId, loadingSince: now, notice: '' }, go: worldId }
}

/**
 * How a trip ended, by the desktop's own rule (lib/world-travel.ts waitForTravelOutcome: 'arrived' when that world is
 * active and ready, 'failed' when the old one is back, 'elsewhere' when a third one opened, 'timeout' after 30 s), as
 * the page's model: the Loading row clears, and anything but an arrival says so in one line. (Wizard, 6 Dec.)
 */
export function vrWorldArrival(model: VrWorldPageModel, outcome: 'arrived' | 'failed' | 'elsewhere' | 'timeout' | 'skipped', names: { target: string; here: string }): VrWorldPageModel {
  if (outcome === 'arrived') return { ...model, loading: null, notice: '' }
  if (outcome === 'elsewhere') return { ...model, loading: null, notice: `${names.here} opened instead of ${names.target}.` }
  return { ...model, loading: null, notice: `Could not load ${names.target}. You are still in ${names.here}.` }
}
