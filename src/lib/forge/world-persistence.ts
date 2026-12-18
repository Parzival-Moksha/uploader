// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// WORLD PERSISTENCE — Memory that outlasts the session AND the origin
// ─═̷─═̷─ॐ─═̷─═̷─ What the world remembers, forever ─═̷─═̷─ॐ─═̷─═̷─
//
// Current model: browser calls API routes and the server reads/writes SQLite rows.
// Full WorldState lives in prisma/data/oasis.db (World.data), while export/import
// still uses portable JSON files.
//
// Types are shared between client + server (world-server.ts re-exports).
// All functions are async (network boundary between browser & API).
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

import type { CraftedScene, CatalogPlacement, ObjectBehavior, WorldLight } from '../conjure/types'
import type { GroundPreset } from './ground-textures'
import type { TerrainParams } from './terrain-generator'
import type { PortalGate } from '../portal-gates'
import type { AgentAvatar, AgentWindow } from '../agent-window-types'
import type { WorldWriteDecision } from './world-access'
import type { SpatialWebObject } from '../spatial-web'
import type { PaintStroke } from './paint-stroke'
import type { Text3DObject } from './text-3d-object'
import type { WorldSpawn } from '../world-spawn'
import { isCollabGuest } from '../collab/collab-session'
import { holdsDeepLinkUrl } from '../deep-link-url'

// ═══════════════════════════════════════════════════════════════════════════════
// WORLD STATE — the serializable snapshot of everything in a single Forge world
// ═══════════════════════════════════════════════════════════════════════════════

export interface WorldState {
  version: 1
  terrain: TerrainParams | null
  /** Ground texture preset ID ('none', 'grass', 'sand', etc.) — the base/default ground */
  groundPresetId?: string
  /** Sparse tile map: "x,z" → presetId. Painted tiles override the base ground. */
  groundTiles?: Record<string, string>
  /** Editable 101x101 ground heightmap for terrain brush relief. */
  terrainHeights?: number[]
  craftedScenes: CraftedScene[]
  /** IDs of conjured assets placed in this world (GLBs live server-side, but placement is per-world) */
  conjuredAssetIds: string[]
  /** Pre-made catalog assets placed in this world */
  catalogPlacements?: CatalogPlacement[]
  /** Persistent teleport gates placed in this world */
  portalGates?: PortalGate[]
  /** Spatial website primitives: buttons, sliders, selectors, text, and output panels */
  spatialWebObjects?: SpatialWebObject[]
  /** Transform overrides: objectId -> { position, rotation, scale } — all fields optional for partial overrides */
  transforms: Record<string, {
    position?: [number, number, number]
    rotation?: [number, number, number]
    scale?: [number, number, number] | number
  }>
  /** Object behaviors: movement presets, animations, visibility, custom names */
  behaviors?: Record<string, ObjectBehavior>
  /** Placeable light sources — per-world, fully user-controlled */
  lights?: WorldLight[]
  /** Sky background preset ID — per-world (not global) */
  skyBackgroundId?: string
  /** The world's own ambience ('off' | 'wind' | 'birds' | 'drone', src/lib/ambience.ts); plays when Settings > Sound > Ambience is "The world's own". */
  ambience?: string
  /** Where a newcomer lands when nothing else places him (lib/world-spawn.ts): { position, yaw }. None: (0, 0, 3) as before. */
  spawn?: WorldSpawn
  /** User-generated ground presets (custom textures from Imagine) */
  customGroundPresets?: GroundPreset[]
  /** 3D agent windows placed in the world (Claude Code / Merlin / DevCraft panels) */
  agentWindows?: AgentWindow[]
  /** Embodied agent avatars placed in the world */
  agentAvatars?: AgentAvatar[]
  /** Paint strokes — wizardry tubes/ribbons drawn in 3-space */
  paintStrokes?: PaintStroke[]
  /** 3D text objects — extruded shiny words placed in 3-space */
  text3dObjects?: Text3DObject[]
  savedAt: string
}

// ═══════════════════════════════════════════════════════════════════════════════
// WORLD REGISTRY — The library of all worlds ever conjured
// ═══════════════════════════════════════════════════════════════════════════════

export interface WorldMeta {
  id: string
  shortCode?: string | null
  userId?: string
  name: string
  icon: string          // emoji icon for the world
  visibility: 'private' | 'public' | 'unlisted' | 'unlisted_edit' | 'public_edit' | 'only-with-link' | 'ffa' | 'core' | 'template'
  canWrite?: boolean
  canEditSettings?: boolean
  writeDecision?: WorldWriteDecision
  creatorName?: string
  creatorAvatar?: string
  creator_name?: string
  creator_avatar?: string
  ownerName?: string
  ownerAvatar?: string
  ownerLevel?: number
  ownerAura?: number
  objectCount?: number
  visitCount?: number
  likeCount?: number
  likedByViewer?: boolean
  /** The asker owns this world (the server's identity for the request: the signed session on the hosted Oasis). */
  ownedByViewer?: boolean
  createdAt: string
  lastSavedAt: string
  /** PvP enabled in this world (room reads this on join). */
  pvpEnabled?: boolean
}

// ═══════════════════════════════════════════════════════════════════════════════
// API BASE — respects Next.js basePath (/oasis in prod)
// ═══════════════════════════════════════════════════════════════════════════════

const API_BASE = typeof window !== 'undefined'
  ? `${window.location.origin}${process.env.NEXT_PUBLIC_BASE_PATH || ''}/api/worlds`
  : '/api/worlds'

// Legacy placeholder ID until the real world registry loads.
// initWorlds() replaces it with the first actual SQLite-backed world if needed.
const DEFAULT_WORLD_ID = 'forge-default'
/** The active world last told to the server (setActiveWorldId publishes only a change). */
let lastPublishedWorldId: string | null = null

interface ActiveWorldServerState {
  worldId: string
  mode: 'local' | 'hosted'
  source: 'stored' | 'welcome' | 'registry'
  authoritative: boolean
}

// ═══════════════════════════════════════════════════════════════════════════════
// ACTIVE WORLD ID — still localStorage (per-browser preference, not world data)
// ═══════════════════════════════════════════════════════════════════════════════

export function getActiveWorldId(): string {
  if (typeof window === 'undefined') return DEFAULT_WORLD_ID
  return localStorage.getItem('oasis-active-world') || DEFAULT_WORLD_ID
}

export function setActiveWorldId(id: string, options: { publish?: boolean; keepDeepLink?: boolean } = {}): void {
  if (typeof window === 'undefined') return
  const holdUrl = holdsDeepLinkUrl({ keepDeepLink: options.keepDeepLink, preferredWorldId: window.__oasisPreferredWorldId, id })
  if (!holdUrl && window.__oasisPreferredWorldId && window.__oasisPreferredWorldId !== id) {
    delete window.__oasisPreferredWorldId
    delete window.__oasisPreferredShortCode
  }
  localStorage.setItem('oasis-active-world', id)
  // ─═̷─ Reflect the active world in the URL so refresh + share-link land
  // in the same place. history.replaceState avoids a Next router re-render
  // (which would re-mount Scene); pure URL-bar update. Only does this for
  // a real world id, not the empty/default sentinel. ─═̷─
  if (!holdUrl && id && id !== DEFAULT_WORLD_ID && typeof window.history?.replaceState === 'function') {
    const knownShortCode = window.__oasisWorldShortCodes?.[id]
    const preferredShortCode = window.__oasisPreferredWorldId === id ? window.__oasisPreferredShortCode : undefined
    const shortCode = knownShortCode || preferredShortCode
    const expectedPath = shortCode && /^\d{4,6}$/.test(shortCode)
      ? `/${encodeURIComponent(shortCode)}`
      : `/w/${encodeURIComponent(id)}`
    if (window.location.pathname !== expectedPath) {
      try { window.history.replaceState({}, '', expectedPath + window.location.search + window.location.hash) } catch { /* noop */ }
    }
  }
  if (!options.publish || !id || id === DEFAULT_WORLD_ID || typeof fetch !== 'function') return
  // Only a change goes to the server (Perf, 28 Nov: four POSTs on one demo visit while a deep link resolved).
  if (lastPublishedWorldId === id) return
  lastPublishedWorldId = id
  try {
    const request = fetch(`${window.location.origin}${process.env.NEXT_PUBLIC_BASE_PATH || ''}/api/world-active`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ worldId: id }),
    })
    if (request && typeof request.catch === 'function') {
      void request.catch(() => {})
    }
  } catch {
    // Active-world publication is best-effort; localStorage remains the local source.
  }
}

export async function getServerActiveWorld(): Promise<ActiveWorldServerState | null> {
  if (typeof window === 'undefined') return null
  try {
    const res = await fetch(`${window.location.origin}${process.env.NEXT_PUBLIC_BASE_PATH || ''}/api/world-active`, {
      cache: 'no-store',
      credentials: 'same-origin',
    })
    if (!res.ok) return null
    const json = await res.json() as Partial<ActiveWorldServerState> & { ok?: boolean }
    if (!json.ok || typeof json.worldId !== 'string') return null
    return {
      worldId: json.worldId,
      mode: json.mode === 'hosted' ? 'hosted' : 'local',
      source: json.source === 'welcome' || json.source === 'registry' ? json.source : 'stored',
      authoritative: Boolean(json.authoritative),
    }
  } catch {
    return null
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// REGISTRY — fetch from server
// ═══════════════════════════════════════════════════════════════════════════════

export async function getWorldRegistry(): Promise<WorldMeta[]> {
  try {
    const res = await fetch(API_BASE, { cache: 'no-store' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.json() as WorldMeta[]
  } catch (err) {
    console.error('[WorldPersistence] Failed to fetch registry:', err)
    return []
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// CREATE / DELETE
// ═══════════════════════════════════════════════════════════════════════════════

export async function setWorldVisibility(id: string, visibility: WorldMeta['visibility']): Promise<WorldMeta['visibility'] | null> {
  try {
    const res = await fetch(`${API_BASE}/${id}/visibility`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visibility }),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const json = await res.json() as { visibility?: WorldMeta['visibility'] }
    return json.visibility || visibility
  } catch (err) {
    console.error('[WorldPersistence] Failed to set visibility:', err)
    return null
  }
}

export async function createWorld(
  name: string,
  icon = '🌍',
  options: { visibility?: WorldMeta['visibility'] } = {},
): Promise<WorldMeta> {
  const res = await fetch(API_BASE, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, icon, visibility: options.visibility }),
  })
  if (!res.ok) throw new Error(`Create world failed: HTTP ${res.status}`)
  const meta = await res.json() as WorldMeta
  if (options.visibility && options.visibility !== meta.visibility) {
    const visibility = await setWorldVisibility(meta.id, options.visibility)
    if (visibility) return { ...meta, visibility }
  }
  return meta
}

export async function deleteWorld(id: string): Promise<void> {
  if (id === DEFAULT_WORLD_ID) return
  const res = await fetch(`${API_BASE}/${id}`, { method: 'DELETE' })
  if (!res.ok) console.error(`[WorldPersistence] Delete failed: HTTP ${res.status}`)
}

// ═══════════════════════════════════════════════════════════════════════════════
// SAVE / LOAD — the heartbeat of world persistence
// ═══════════════════════════════════════════════════════════════════════════════

export interface SaveWorldResponse {
  ok?: boolean
  saved?: boolean
  worldId?: string
  forkedFromWorldId?: string
  conflict?: boolean
  serverUpdatedAt?: string
  savedAt?: string
}

export interface SaveWorldOptions {
  clientLoadedAt?: string | null
}

export async function saveWorld(state: Omit<WorldState, 'version' | 'savedAt'>, worldId?: string, options: SaveWorldOptions = {}): Promise<SaveWorldResponse | null> {
  // A Collab Room guest holds the host's world in this page: nothing it shows is ever saved anywhere.
  if (isCollabGuest()) return null
  const id = worldId || getActiveWorldId()
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (options.clientLoadedAt) headers['x-oasis-client-loaded-at'] = options.clientLoadedAt
    const res = await fetch(`${API_BASE}/${id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(state),
    })
    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      throw new Error(`HTTP ${res.status}${detail ? ` ${detail.slice(0, 500)}` : ''}`)
    }
    const result = typeof res.json === 'function'
      ? await res.json().catch(() => null) as SaveWorldResponse | null
      : null
    if (result?.forkedFromWorldId && result.worldId) {
      setActiveWorldId(result.worldId, { publish: true })
      // ─═̷─ Fork welcome — dedicated modal event picked up by
      // ForkWelcomeModal in Scene.tsx. The lobby was a read-only template;
      // first mutation forked it into the player's private oasis. The modal
      // is more prominent than the regular notice toast because visitors
      // need to UNDERSTAND why they suddenly left the lobby (and why other
      // visitors aren't there anymore). ─═̷─
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('oasis:fork-welcome', {
          detail: {
            forkedFromWorldId: result.forkedFromWorldId,
            newWorldId: result.worldId,
          },
        }))
      }
    }
    return result
  } catch (err) {
    console.error('[WorldPersistence] Failed to save:', err)
    return null
  }
}

/** The world revision each world was last loaded at (the room skips sending a world the page already has). */
const loadedRevisions = new Map<string, number>()
export function loadedWorldRevision(worldId: string): number | undefined {
  return loadedRevisions.get(worldId)
}

function rememberLoadedRevision(worldId: string, res: Response): void {
  const header = res.headers?.get?.('x-oasis-world-revision') ?? null
  const revision = header === null ? Number.NaN : Number(header)
  if (Number.isFinite(revision)) loadedRevisions.set(worldId, revision)
  else loadedRevisions.delete(worldId)
}

// The public registry leaves out link-only worlds, while a portal with the id can still enter them.
async function isWorldUnavailable(id: string, signal: AbortSignal): Promise<boolean | null> {
  try {
    const res = await fetch(`${API_BASE}/${encodeURIComponent(id)}`, { method: 'HEAD', cache: 'no-store', signal })
    if (res.ok) return false
    if (res.status === 404 || res.status === 403 || res.status === 410) return true
  } catch {
    // A transient connection failure is no evidence that the world is missing.
  }
  return null
}

export function watchPortalWorldAvailability(
  ids: readonly string[],
  onStatus: (id: string, unavailable: boolean) => void,
): () => void {
  if (!ids.length) return () => {}
  let stopped = false
  const pending = new Map<string, { controller: AbortController; timeout: ReturnType<typeof setTimeout> }>()
  const check = () => {
    for (const id of ids) {
      if (pending.has(id)) continue
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), 8_000)
      pending.set(id, { controller, timeout })
      void isWorldUnavailable(id, controller.signal).then(unavailable => {
        clearTimeout(timeout)
        pending.delete(id)
        if (!stopped && !controller.signal.aborted && unavailable !== null) onStatus(id, unavailable)
      })
    }
  }
  check()
  const timer = setInterval(check, 15_000)
  return () => {
    stopped = true
    clearInterval(timer)
    for (const { controller, timeout } of pending.values()) {
      clearTimeout(timeout)
      controller.abort()
    }
    pending.clear()
  }
}

export async function loadWorld(worldId?: string): Promise<WorldState | null> {
  const id = worldId || getActiveWorldId()
  try {
    const res = await fetch(`${API_BASE}/${id}`, { cache: 'no-store' })
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    rememberLoadedRevision(id, res)
    return await res.json() as WorldState
  } catch (err) {
    console.error('[WorldPersistence] Failed to load:', err)
    return null
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// LOAD PUBLIC — view someone else's public world (read-only, no auth required)
// ═══════════════════════════════════════════════════════════════════════════════

export interface PublicWorldResult {
  state: WorldState
  meta: WorldMeta & { creator_name?: string; creator_avatar?: string }
}

export async function loadPublicWorld(worldId: string): Promise<PublicWorldResult | null> {
  try {
    const res = await fetch(`${API_BASE}/${worldId}/public`, { cache: 'no-store' })
    if (!res.ok) return null
    rememberLoadedRevision(worldId, res)
    return await res.json() as PublicWorldResult
  } catch (err) {
    console.error('[WorldPersistence] Failed to load public world:', err)
    return null
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// EXPORT / IMPORT — world sharing (Minecraft save style)
// ═══════════════════════════════════════════════════════════════════════════════

export async function exportWorld(id: string): Promise<string | null> {
  const [state, registry] = await Promise.all([
    loadWorld(id),
    getWorldRegistry(),
  ])
  if (!state) return null
  const meta = registry.find(w => w.id === id)
  return JSON.stringify({ meta, state }, null, 2)
}

export async function importWorld(json: string): Promise<WorldMeta | null> {
  try {
    const data = JSON.parse(json) as { meta?: WorldMeta; state: WorldState }
    if (!data.state || data.state.version !== 1) return null

    const res = await fetch(API_BASE, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        import: true,
        meta: data.meta,
        state: data.state,
      }),
    })
    if (!res.ok) throw new Error(`Import failed: HTTP ${res.status}`)
    return await res.json() as WorldMeta
  } catch (err) {
    console.error('[WorldPersistence] Import failed:', err)
    return null
  }
}

/**
 * Change a world that is not the one on screen: load it, apply the change, save it only if it is still as loaded, and
 * on a conflict (someone saved it meanwhile) load and apply again, up to three times. A save without the loaded time
 * could overwrite a newer one (the Codex villager, 29 Nov). Returns the last save's answer, or null if the world is gone.
 */
export async function updateWorldWithRetry(
  worldId: string,
  change: (state: WorldState) => Omit<WorldState, 'version' | 'savedAt'>,
  attempts = 3,
): Promise<SaveWorldResponse | null> {
  let result: SaveWorldResponse | null = null
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const state = await loadWorld(worldId)
    if (!state) return null
    result = await saveWorld(change(state), worldId, state.savedAt ? { clientLoadedAt: state.savedAt } : {})
    if (!result?.conflict) return result
  }
  return result
}

// ═══════════════════════════════════════════════════════════════════════════════
// DEBOUNCED SAVE — same pattern, now fires async PUT
// ═══════════════════════════════════════════════════════════════════════════════

let saveTimer: ReturnType<typeof setTimeout> | null = null
type DebouncedSaveOptions = SaveWorldOptions & {
  onResult?: (result: SaveWorldResponse | null) => void
  /** The loaded time, read when the save is sent (after the save before it has answered), not when the change was made. */
  getClientLoadedAt?: () => string | null | undefined
}
let pendingSaveState: Omit<WorldState, 'version' | 'savedAt'> | null = null
let pendingSaveOptions: DebouncedSaveOptions | null = null

// ░▒▓ One save at a time ▓▒░ (Debugger's save probe, 29 Nov). A change made while the last save was on its way carried
// the loaded time from before that save (read when the change was made): the server refused it as a conflict and the
// change was lost (E pause / play / pause on a video: the third save refused, the video back to playing after a
// reload). Now a save waits for the one on its way, then reads its loaded time (getClientLoadedAt), which that save's
// answer has just moved on. A world switch (cancelPendingSave) drops a save still waiting.
let saveInFlight: Promise<void> | null = null
let saveGeneration = 0
// The last save that answered was refused as a conflict, and none has passed since (hooks/useWorldEvents.ts saves again
// once the page has caught up with the server's save).
let lastSaveRefused = false
/** The page's last save was refused (a conflict) and nothing has saved since. */
export function saveWasRefused(): boolean { return lastSaveRefused }

function sendInOrder(state: Omit<WorldState, 'version' | 'savedAt'>, worldId: string | undefined, options: DebouncedSaveOptions | null): Promise<SaveWorldResponse | null> {
  const generation = saveGeneration
  const send = async (): Promise<SaveWorldResponse | null> => {
    if (generation !== saveGeneration) return null
    const clientLoadedAt = options?.getClientLoadedAt ? options.getClientLoadedAt() : options?.clientLoadedAt
    const result = await saveWorld(state, worldId, clientLoadedAt ? { clientLoadedAt } : {})
    if (result?.conflict) lastSaveRefused = true
    else if (result?.saved) lastSaveRefused = false
    options?.onResult?.(result)
    return result
  }
  // Nothing on its way: out now (the same tick, as before). Else behind it, whatever it answered.
  const run = saveInFlight ? saveInFlight.then(send) : send()
  const tracked: Promise<void> = run.then(() => undefined, () => undefined)
  saveInFlight = tracked
  void tracked.then(() => { if (saveInFlight === tracked) saveInFlight = null })
  return run
}

export function debouncedSaveWorld(
  state: Omit<WorldState, 'version' | 'savedAt'>,
  delayMs = 1000,
  options: DebouncedSaveOptions = {},
): void {
  if (saveTimer) clearTimeout(saveTimer)
  pendingSaveState = state
  pendingSaveOptions = options
  saveTimer = setTimeout(() => {
    const stateToSave = pendingSaveState
    const optionsToUse = pendingSaveOptions
    pendingSaveState = null
    pendingSaveOptions = null
    saveTimer = null
    // The world it belongs to is the one active now (a later switch must not send it to the next world).
    if (stateToSave) void sendInOrder(stateToSave, getActiveWorldId(), optionsToUse)
  }, delayMs)
}

export async function flushPendingSaveWorld(worldId?: string): Promise<SaveWorldResponse | null> {
  if (!pendingSaveState) return null
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  const stateToSave = pendingSaveState
  const optionsToUse = pendingSaveOptions
  pendingSaveState = null
  pendingSaveOptions = null
  return sendInOrder(stateToSave, worldId ?? getActiveWorldId(), optionsToUse)
}

/** ░▒▓ Cancel any pending debounced save — MUST be called before world switch ▓▒░
 * Prevents stale saves from overwriting the new world's state (especially lights). A save waiting behind the one on
 * its way is dropped too; the next world's saves do not wait for the old world's. */
/** Drops a save still waiting; true if one was (its change is in the store and not yet on the server). */
export function cancelPendingSave(): boolean {
  const hadPending = Boolean(saveTimer && pendingSaveState)
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  pendingSaveState = null
  pendingSaveOptions = null
  saveGeneration += 1
  saveInFlight = null
  return hadPending
}

// ═══════════════════════════════════════════════════════════════════════════════
// MIGRATION — no-op now. Old file/localStorage world formats are legacy.
// Dev imports old worlds via console dump → importWorld().
// ═══════════════════════════════════════════════════════════════════════════════

export function migrateIfNeeded(): void {
  // v2: File-based persistence — no localStorage migration needed.
  // Active world ID still uses localStorage (browser preference).
}

// ▓▓▓▓【W̸O̸R̸L̸D̸】▓▓▓▓ॐ▓▓▓▓【P̸E̸R̸S̸I̸S̸T̸】▓▓▓▓
