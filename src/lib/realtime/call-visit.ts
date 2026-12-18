/**
 * A realtime call belongs to one visit of one world. The visit ends the first time the store shows any other
 * world, even when the screen comes back to the start world within the same batch (switchWorld(B) then
 * switchWorld(A), or enterViewMode(B) then exitViewMode()): React only renders the last state, so the watch runs
 * in a synchronous store subscription and stays ended once it has ended.
 */

export interface ShownWorldIds {
  viewingWorldId?: string | null
  activeWorldId?: string | null
}

export function shownWorldOf(state: ShownWorldIds): string {
  return state.viewingWorldId || state.activeWorldId || ''
}

export interface ShownWorldStore<S extends ShownWorldIds> {
  getState: () => S
  subscribe: (listener: (state: S, previous: S) => void) => () => void
}

export interface CallVisit {
  /** The visit's world ('' until a world shows when the call began with none on screen). */
  readonly world: string
  /** True while the call's visit lasts: not left, not stopped, and the screen still shows its world. */
  here: () => boolean
  /** The world tool calls act on, or null when the visit is over (refuse the tool). */
  toolWorld: () => string | null
  /** Unsubscribe; onLeave never runs after this. */
  stop: () => void
}

export function watchCallVisit<S extends ShownWorldIds>(store: ShownWorldStore<S>, onLeave: () => void): CallVisit {
  let world = shownWorldOf(store.getState())
  let left = false
  let stopped = false
  let unsubscribe: (() => void) | null = null
  const off = () => {
    const fn = unsubscribe
    unsubscribe = null
    fn?.()
  }
  unsubscribe = store.subscribe(state => {
    if (left || stopped) return
    const shown = shownWorldOf(state)
    if (!world) {
      // The call began with no world on screen: the first world that shows is its world.
      world = shown
      return
    }
    if (shown === world) return
    left = true
    off()
    onLeave()
  })
  const here = () => !left && !stopped && (!world || shownWorldOf(store.getState()) === world)
  return {
    get world() { return world },
    here,
    toolWorld: () => {
      if (!here()) return null
      return shownWorldOf(store.getState()) || world
    },
    stop: () => {
      stopped = true
      off()
    },
  }
}
