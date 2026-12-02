// Whether the village's Agents list stands open right now (VillageAgentsMenu publishes it), so a hint can say what the
// person actually sees (Anorak, 1 Dec: in an empty village the list is already open, so "press the Agents button"
// would close it). Tiny store, no React.

export interface AgentsListState { open: boolean; empty: boolean }

let state: AgentsListState = { open: false, empty: false }
const listeners = new Set<() => void>()

export function getAgentsListState(): AgentsListState { return state }

export function setAgentsListState(next: AgentsListState): void {
  if (next.open === state.open && next.empty === state.empty) return
  state = { open: next.open, empty: next.empty }
  listeners.forEach(fn => fn())
}

export function subscribeAgentsListState(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}
