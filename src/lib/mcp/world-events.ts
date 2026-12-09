// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// WORLD EVENTS — In-process pub/sub for world mutations
// ─═̷─═̷─ॐ─═̷─═̷─ MCP tools publish, SSE subscribers receive ─═̷─═̷─ॐ─═̷─═̷─
//
// Replaces Supabase Realtime. Agent modifies world → event published →
// browser receives via SSE → Zustand updates → React re-renders.
// ~10-50ms end-to-end, zero page reload.
//
// IMPORTANT: Listeners live on globalThis so they survive Next.js HMR.
// Without this, hot-reloads orphan old SSE connections' listeners and
// new events never reach the browser until a full page refresh.
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

export type WorldEventType =
  | 'object_added'
  | 'object_removed'
  | 'object_modified'
  | 'conjured_asset_added'
  | 'conjured_asset_removed'
  | 'scene_crafted'
  | 'scene_craft_progress'
  | 'sky_changed'
  | 'ground_changed'
  | 'tiles_painted'
  | 'light_added'
  | 'light_modified'
  | 'behavior_set'
  | 'agent_window_added'
  | 'agent_avatar_set'
  | 'agent_avatar_walk'
  | 'agent_avatar_animation'
  | 'world_cleared'
  | 'world_switch'
  | 'world_saved'
  | 'generated_image_added'

export interface WorldEvent {
  type: WorldEventType
  worldId: string
  timestamp: number
  data?: Record<string, unknown>
}

type Listener = (event: WorldEvent) => void

// Pin listeners to globalThis so they survive Next.js HMR reloads.
// Without this, each hot-reload creates a new empty Set while existing
// SSE subscriber references point at the orphaned old Set.
const globalState = globalThis as typeof globalThis & {
  __oasisWorldEventListeners?: Set<Listener>
}
if (!globalState.__oasisWorldEventListeners) {
  globalState.__oasisWorldEventListeners = new Set()
}
const listeners = globalState.__oasisWorldEventListeners

/** Subscribe to world events. Returns unsubscribe function. */
export function subscribe(listener: Listener): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Publish a world event to all subscribers. */
export function publish(event: WorldEvent): void {
  for (const listener of listeners) {
    try { listener(event) } catch { /* swallow per-listener errors */ }
  }
}

// ░▒▓ The last tool save of each world ▓▒░ (Debugger, 6 Dec: the Studio's run of save CONFLICTs). A tool saves the whole
// world on the server and sends an event; the page applied the event but kept its own loaded time, so every later save
// of the page (a hand move, the Make Video line) was refused until a reload. Each event now says which save it belongs
// to: from (the world's time before the tool saved) and to (after). A page that held exactly `from` has, with the event
// applied, exactly the server's world at `to`, and takes `to` as its loaded time (hooks/useWorldEvents.ts).
export interface ServerSave { from: string; to: string }
const savesState = globalThis as typeof globalThis & { __oasisToolSaves?: Map<string, ServerSave> }
if (!savesState.__oasisToolSaves) savesState.__oasisToolSaves = new Map()
const toolSaves = savesState.__oasisToolSaves

/** A tool saved this world from `from` to `to` (ISO times, the row's updatedAt before and after). */
export function noteToolSave(worldId: string, from: string, to: string): void {
  toolSaves.set(worldId, { from, to })
}

/** Saved another way (a page, a route): events no longer belong to the last tool save. */
export function forgetToolSave(worldId: string): void {
  toolSaves.delete(worldId)
}

/** Convenience: publish from an MCP tool result. */
export function emitWorldEvent(type: WorldEventType, worldId: string, data?: Record<string, unknown>): void {
  const serverSave = toolSaves.get(worldId)
  publish({ type, worldId, timestamp: Date.now(), data: serverSave && !(data && 'serverSave' in data) ? { ...(data || {}), serverSave } : data })
}

/** Current subscriber count (for diagnostics). */
export function subscriberCount(): number {
  return listeners.size
}
