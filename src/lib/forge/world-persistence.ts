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
import type { NewWorldStart } from './new-world-start'
import type { SpatialWebObject } from '../spatial-web'
import type { PaintStroke } from './paint-stroke'
import type { Text3DObject } from './text-3d-object'
import type { WorldSpawn, ZoneStart } from '../world-spawn'
import type { SlidePlace } from '../slide-place'
import { isCollabWorldFenced } from '../collab/collab-session'
import { cancelDelayedWorldSave, consumeDelayedWorldSave, hasDelayedWorldSave } from './delayed-world-save'
import { holdsDeepLinkUrl } from '../deep-link-url'
import { addressBarCode, normalizeWorldShortCode } from '../world-code-format'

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
  zoneStarts?: ZoneStart[]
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
  /**
   * One place per slide (Architect, 30 Dec). Absent, empty, or short of the deck: the world stays the gallery.
   * Written only when every slide has a place (slideDeckForSave). Not sent through a collab snapshot.
   */
  slidePlaces?: SlidePlace[]
  /** How long the step between places takes, 0 (a cut) to 4. Absent with places: about 1.2 s. */
  slideTransitionSeconds?: number
  /** Fly through, crossfade, or cut. Absent with places: fly. Swoop and rise are stored on slideTransition. */
  slideEffect?: 'fly' | 'fade' | 'cut'
  /** One of the five live worlds. Written only with places. */
  slidePreset?: 'halliday-vault' | 'oasis-courtyard' | 'gallery-hall' | 'cyber-stage' | 'vanilla-procedural'
  /** places keeps each slide's own place. The other line-ups recompute it. */
  slideAlignment?: 'places' | 'alley-45' | 'straight-gallery' | 'amphitheater-arc' | 'orbital-ring' | 'carousel'
  /** How far every stand sits from its board. 1 is today's distance. About 0.7 to 2. Absent: 1. */
  slideStandScale?: number
  /** Old worlds can still arrive with the retired crossfade id. */
  slideTransition?: import('../slide-steps').StepId | 'crossfade'
  /** auto uses the preset sky. A mood covers the whole deck. */
  slideSky?: 'auto' | 'starlight' | 'dawn' | 'oasis-day' | 'twilight' | 'obsidian'
  /** The places and board edits from before a line-up. Absent while the deck is on Places, and on a gallery save. */
  slideAuthored?: { places: SlidePlace[]; rows: Record<string, { position: [number, number, number]; rotation?: [number, number, number] }>; overrides: Record<string, { position?: [number, number, number]; rotation?: [number, number, number]; scale?: [number, number, number] | number }> }
  savedAt: string
}

// ═══════════════════════════════════════════════════════════════════════════════
// WORLD REGISTRY — The library of all worlds ever conjured
// ═══════════════════════════════════════════════════════════════════════════════

export interface WorldMeta {
  id: string
  /** Existing static cover, relative to the Oasis base path. A visit capture never leaves the browser. */
  thumbnailUrl?: string | null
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
  /** When the asker was last in this world (a local Oasis only). Absent: not yet, or unknown. */
  lastVisitedAt?: string
  visibilityRevision?: string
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
  /** The world this deployment lands newcomers in, when it names one. */
  landing?: string
}

// ═══════════════════════════════════════════════════════════════════════════════
// ACTIVE WORLD ID — still localStorage (per-browser preference, not world data)
// ═══════════════════════════════════════════════════════════════════════════════

export function getActiveWorldId(): string {
  if (typeof window === 'undefined') return DEFAULT_WORLD_ID
  return localStorage.getItem('oasis-active-world') || DEFAULT_WORLD_ID
}

export function setActiveWorldId(id: string, options: { publish?: boolean; keepDeepLink?: boolean; allowWhileFenced?: boolean } = {}): void {
  if (typeof window === 'undefined') return
  if (isCollabWorldFenced() && !options.allowWhileFenced) return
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
    // A direct /w/ link must keep working, including when short links are temporarily limited.
    const shortCode = normalizeWorldShortCode(window.__oasisPreferredWorldId === id
      ? window.__oasisPreferredShortCode : window.__oasisWorldShortCodes?.[id])
    const base = process.env.NEXT_PUBLIC_BASE_PATH || ''
    const expectedPath = shortCode ? `${base}/${shortCode}` : `${base}/w/${encodeURIComponent(id)}`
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
      ...(typeof json.landing === 'string' && json.landing ? { landing: json.landing } : {}),
    }
  } catch {
    return null
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// REGISTRY — fetch from server
// ═══════════════════════════════════════════════════════════════════════════════

export async function getWorldRegistry(options?: { failures?: 'throw' }): Promise<WorldMeta[]> {
  try {
    const res = await fetch(API_BASE, { cache: 'no-store' })
    if (res.status === 401 || res.status === 403) return []
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const registry = await res.json()
    if (!Array.isArray(registry)) throw new Error('Invalid world registry')
    return registry as WorldMeta[]
  } catch (err) {
    console.error('[WorldPersistence] Failed to fetch registry:', err)
    if (options?.failures === 'throw') throw err
    return []
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// CREATE / DELETE
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * A world's code or visibility changed while the page is open: what later address changes use, and the address bar itself
 * when it stands on this world. An old number in it would no longer open anything on a reload.
 */
export function noteWorldCode(world: Pick<WorldMeta, 'id' | 'visibility' | 'shortCode'>): void {
  if (typeof window === 'undefined') return
  const isPreferred = window.__oasisPreferredWorldId === world.id
  const before = [window.__oasisWorldShortCodes?.[world.id], isPreferred ? window.__oasisPreferredShortCode : undefined]
  const shown = addressBarCode(world)
  const codes = { ...(window.__oasisWorldShortCodes || {}) }
  if (shown) codes[world.id] = shown
  else delete codes[world.id]
  window.__oasisWorldShortCodes = codes
  if (isPreferred) {
    if (shown) window.__oasisPreferredShortCode = shown
    else delete window.__oasisPreferredShortCode
  }
  const base = process.env.NEXT_PUBLIC_BASE_PATH || ''
  const longPath = `${base}/w/${encodeURIComponent(world.id)}`
  const here = window.location.pathname
  if (here !== longPath && !before.some(code => code && (here === `${base}/${code}` || here === `/${code}`))) return
  const url = new URL(window.location.href)
  url.pathname = shown ? `${base}/${shown}` : longPath
  url.searchParams.delete('short')
  if (url.href === window.location.href) return
  try { window.history.replaceState({}, '', url.pathname + url.search + url.hash) } catch { /* noop */ }
}

/**
 * `shown`: the setting the page showed when the button was pressed. The answer is what the world has now, which may not be
 * what was asked for. Null when no answer came: the change may still have gone through.
 */
export async function setWorldVisibility(id: string, visibility: WorldMeta['visibility'], shown?: WorldMeta['visibility'], shownRevision?: string): Promise<Pick<WorldMeta, 'visibility' | 'shortCode'> | null> {
  try {
    const res = await fetch(`${API_BASE}/${encodeURIComponent(id)}/visibility`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visibility, shown, shownRevision }),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const json = await res.json() as Partial<Pick<WorldMeta, 'visibility' | 'shortCode'>>
    if (!json.visibility) throw new Error('No visibility in the answer')
    return { visibility: json.visibility, shortCode: json.shortCode ?? null }
  } catch (err) {
    console.error('[WorldPersistence] Failed to set visibility:', err)
    return null
  }
}

export async function createWorld(
  name: string,
  icon = '🌍',
  /** ground: a person makes this world to stand in; the public demo then starts it with a ground and a light sky. */
  options: { visibility?: WorldMeta['visibility']; ground?: boolean } = {},
): Promise<WorldMeta & { start?: NewWorldStart }> {
  const res = await fetch(API_BASE, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, icon, visibility: options.visibility, ...(options.ground ? { ground: true } : {}) }),
  })
  if (!res.ok) throw new Error(`Create world failed: HTTP ${res.status}`)
  const meta = await res.json() as WorldMeta & { start?: NewWorldStart }
  if (options.visibility && options.visibility !== meta.visibility) {
    const changed = await setWorldVisibility(meta.id, options.visibility)
    if (changed) return { ...meta, ...changed }
  }
  return meta
}

/** True once the world is gone, by this call or by another tab a moment ago. `onRefused` hears a refusal's own words
 *  (building is paused, too many tries), when the server gave any a person can use. */
export async function deleteWorld(id: string, onRefused?: (why: string) => void): Promise<boolean> {
  if (!id || id === DEFAULT_WORLD_ID) return false
  try {
    const res = await fetch(`${API_BASE}/${encodeURIComponent(id)}`, { method: 'DELETE' })
    if (!res.ok) {
      const said = await res.json().catch(() => null) as { error?: unknown; code?: unknown } | null
      if (res.status === 404 && said?.code === 'world_not_found') return true
      if ((res.status === 403 || res.status === 429) && !said?.code && typeof said?.error === 'string') onRefused?.(said.error)
      return false
    }
    const reply = await res.json()
    return reply?.ok === true && reply.deleted === id
  } catch (err) {
    console.error('[WorldPersistence] Delete failed:', err)
    return false
  }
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
  /** The server would not store this empty state over a world that holds something. */
  refusedEmpty?: boolean
}

export interface SaveWorldOptions {
  clientLoadedAt?: string | null
  /** The empty state being saved is a real clear: the last thing in the world was deleted by hand. */
  clearsWorld?: boolean
  /** This very save was sent and failed (no connection, an error answer). A save dropped on purpose answers null too, without this. */
  onFailed?: () => void
}

export async function saveWorld(state: Omit<WorldState, 'version' | 'savedAt'>, worldId?: string, options: SaveWorldOptions = {}): Promise<SaveWorldResponse | null> {
  // A Collab Room guest or Online World visit holds remote state in this page: never save it to local oasis.db.
  if (isCollabWorldFenced()) return null
  const id = worldId || getActiveWorldId()
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (options.clientLoadedAt) headers['x-oasis-client-loaded-at'] = options.clientLoadedAt
    if (options.clearsWorld) headers['x-oasis-world-cleared'] = '1'
    const res = await fetch(`${API_BASE}/${id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(state),
    })
    if (res.status === 428) {
      // The snapshot has no base revision. Use the same notice and fresh
      // read as a stale save, not network retries of the identical snapshot.
      refusedWorlds.add(id)
      return { saved: false, conflict: true }
    }
    if (!res.ok) {
      failedWorlds.add(id)
      const detail = await res.text().catch(() => '')
      if (res.status === 409 && detail.includes('world_empty_save_blocked')) {
        console.error('[WorldPersistence] The server refused to empty the world:', detail.slice(0, 500))
        return { saved: false, refusedEmpty: true }
      }
      throw new Error(`HTTP ${res.status}${detail ? ` ${detail.slice(0, 500)}` : ''}`)
    }
    const result = typeof res.json === 'function'
      ? await res.json().catch(() => null) as SaveWorldResponse | null
      : null
    if (result?.conflict) refusedWorlds.add(id)
    else if (result?.saved) { refusedWorlds.delete(id); failedWorlds.delete(id) }
    else if (result?.saved === false) failedWorlds.add(id)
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
    failedWorlds.add(id)
    console.error('[WorldPersistence] Failed to save:', err)
    options.onFailed?.()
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

/**
 * Null when the world does not exist (404). `failures: 'throw'`: a failed request (the network, a 5xx, a broken answer)
 * throws instead of reading as a missing world (Merge Kid and Merge Goat, 19 Dec: the store took a blip for an empty
 * world and made it ready to save with no version).
 */
export async function loadWorld(worldId?: string, options?: { failures?: 'throw' }): Promise<WorldState | null> {
  const id = worldId || getActiveWorldId()
  try {
    const res = await fetch(`${API_BASE}/${id}`, { cache: 'no-store' })
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    rememberLoadedRevision(id, res)
    return await res.json() as WorldState
  } catch (err) {
    console.error('[WorldPersistence] Failed to load:', err)
    if (options?.failures === 'throw') throw err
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

/**
 * Whether a world as the server keeps it holds a crafted scene: the carry's check of a set-down or pick-up whose answer
 * never came (components/forge/CarryObject.tsx). His own world, else a public one. True or false only on a clear answer
 * (a world that is gone holds nothing), null when there is none. It reads without noting a loaded revision: no load of
 * that world is under way.
 */
export async function savedWorldHasCraftedScene(worldId: string, sceneId: string): Promise<boolean | null> {
  const holds = (state: { craftedScenes?: Array<{ id?: string } | null> } | null | undefined) =>
    Boolean(state?.craftedScenes?.some(scene => scene?.id === sceneId))
  const gone = (status: number) => status === 404 || status === 410
  try {
    const own = await fetch(`${API_BASE}/${encodeURIComponent(worldId)}`, { cache: 'no-store' })
    if (own.ok) return holds(await own.json() as WorldState)
    const shared = await fetch(`${API_BASE}/${encodeURIComponent(worldId)}/public`, { cache: 'no-store' })
    if (shared.ok) return holds((await shared.json() as PublicWorldResult | null)?.state)
    if (gone(own.status) && gone(shared.status)) return false
  } catch {
    // No answer is no evidence either way.
  }
  return null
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
  if (isCollabWorldFenced()) return null
  let result: SaveWorldResponse | null = null
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (isCollabWorldFenced()) return null
    const state = await loadWorld(worldId)
    if (!state || isCollabWorldFenced()) return null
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
  /** The load (visit or world load) whose content this save holds: its answer lends its time only to saves of the same one. */
  line?: number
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
// Keyed by worldId so a successful save to another world never hides a conflict/failure on home (Hacker read, 22 Dec).
const refusedWorlds = new Set<string>()
const failedWorlds = new Set<string>()
/** The page's last save for this world (default: active world) was refused (a conflict) and none has passed since. */
export function saveWasRefused(worldId?: string): boolean {
  return refusedWorlds.has(worldId || getActiveWorldId())
}
/** True if a local save failed (network/HTTP error) or was refused (conflict) for this world (or any world when omitted). */
export function saveHadFailure(worldId?: string): boolean {
  if (worldId) return failedWorlds.has(worldId) || refusedWorlds.has(worldId)
  return failedWorlds.size > 0 || refusedWorlds.size > 0
}
/** World ids that currently have an in-flight ordered save chain. */
export function inFlightWorldIds(): string[] {
  return Array.from(worldSaveChains.keys())
}
/** True when any local save is currently in flight (globally or for a specific world). */
export function hasInFlightWorldSave(worldId?: string): boolean {
  return Boolean(saveInFlight || (worldId ? worldSaveChains.has(worldId) : worldSaveChains.size > 0))
}
/** Waits for all in-flight local saves (saveInFlight + worldSaveChains) to settle, up to timeoutMs. */
export async function waitForWorldSaves(worldId?: string, timeoutMs = 8000): Promise<'idle' | 'timeout'> {
  const deadline = Date.now() + Math.max(0, timeoutMs)
  while (true) {
    const waiters: Promise<void>[] = []
    if (saveInFlight) waiters.push(saveInFlight)
    if (worldId) {
      const chain = worldSaveChains.get(worldId)
      if (chain) waiters.push(chain)
    } else {
      for (const chain of worldSaveChains.values()) waiters.push(chain)
    }
    if (waiters.length === 0) return 'idle'
    const remaining = deadline - Date.now()
    if (remaining <= 0) return 'timeout'
    let timer: ReturnType<typeof setTimeout> | null = null
    const outcome = await Promise.race([
      Promise.all(waiters).then(() => 'done' as const),
      new Promise<'timeout'>(resolve => { timer = setTimeout(() => resolve('timeout'), remaining) }),
    ])
    if (timer !== null) clearTimeout(timer)
    if (outcome === 'timeout') return 'timeout'
  }
}

// Loads whose screen the server refused as an emptied world (Merge Goat 5313, Hacker 1911). Whatever such a load still has
// waiting was taken from that screen: sent after the refusal it would pass as a world with something in it, and write
// over everything the server had just kept. None of it goes out; the store reads the world again and starts a new load.
const refusedLines = new Set<number>()
const isRefusedLine = (line: number | undefined) => line !== undefined && refusedLines.has(line)
function noteRefusedLine(line: number | undefined, result: SaveWorldResponse | null) {
  if (result?.refusedEmpty && line !== undefined) refusedLines.add(line)
}

function sendInOrder(state: Omit<WorldState, 'version' | 'savedAt'>, worldId: string | undefined, options: DebouncedSaveOptions | null): Promise<SaveWorldResponse | null> {
  // Root fence: never enqueue a local world save while a Collab guest or Online World visit is fenced.
  if (isCollabWorldFenced()) return Promise.resolve(null)
  const generation = saveGeneration
  const send = async (): Promise<SaveWorldResponse | null> => {
    if (generation !== saveGeneration || isCollabWorldFenced() || isRefusedLine(options?.line)) return null
    const clientLoadedAt = options?.getClientLoadedAt ? options.getClientLoadedAt() : options?.clientLoadedAt
    const result = await saveWorld(state, worldId, {
      ...(clientLoadedAt ? { clientLoadedAt } : {}),
      ...(options?.clearsWorld ? { clearsWorld: true } : {}),
      ...(options?.onFailed ? { onFailed: options.onFailed } : {}),
    })
    noteRefusedLine(options?.line, result)
    if (worldId) noteWorldAcknowledged(worldId, result, options?.line)
    options?.onResult?.(result)
    return result
  }
  // Nothing on its way: out now (the same tick, as before). Else behind it, whatever it answered; and behind that
  // world's own save on its way (a visit's, or the save of the world he left), if one is.
  const worldBefore = worldId ? worldSaveChains.get(worldId) : undefined
  const before = saveInFlight && worldBefore ? Promise.all([saveInFlight, worldBefore]) : (saveInFlight || worldBefore)
  const run = before ? before.then(send) : send()
  const tracked: Promise<void> = run.then(() => undefined, () => undefined)
  saveInFlight = tracked
  void tracked.then(() => { if (saveInFlight === tracked) saveInFlight = null })
  if (worldId) trackWorldSave(worldId, tracked)
  return run
}

// ░▒▓ One save at a time for each world, whoever sends it ▓▒░ (Merge Kid and Merge Goat on 840a3d4e, 19 Dec). A visit's
// saves go straight to the visited world, and the save of a world he leaves goes after the switch: both used to leave at
// once with the loaded time of when the change was made. With a save of that world still answering, the server had
// already moved on and refused the newer one (two G presses inside one round trip in an open-build visit: the second
// refused, the world reloaded, the thing just set down gone). Now each waits for that world's save on its way and is
// sent with the time that save's answer gave, unless it already knew a newer one. cancelPendingSave never drops these:
// each names its world.
const worldSaveChains = new Map<string, Promise<void>>()
// Lent only within one load (Merge Kid's hold on 1acc5352, Merge Goat's rule, 19 Dec): a save carries the time of an
// answered save only if both hold the same load's content, the later one taken after the earlier (so it holds that
// save). A save of an earlier visit of the same world answering while the next visit's save waits is not in that
// snapshot: lent its time, the next visit's stale copy passed the server's version guard and wrote over the first.
// Otherwise a save goes with its own load's time, and a refusal stays a refusal.
const worldAcknowledged = new Map<string, { seq: number; savedAt: string; line: number | undefined }>()
let acknowledgedSeq = 0
function noteWorldAcknowledged(worldId: string, result: SaveWorldResponse | null, line: number | undefined) {
  // A save that forked a template answered for the fork: the template's own time did not move.
  if (result?.saved && result.savedAt && !result.forkedFromWorldId) worldAcknowledged.set(worldId, { seq: ++acknowledgedSeq, savedAt: result.savedAt, line })
}
function trackWorldSave(worldId: string, tracked: Promise<void>) {
  worldSaveChains.set(worldId, tracked)
  void tracked.then(() => { if (worldSaveChains.get(worldId) === tracked) worldSaveChains.delete(worldId) })
}
/** Saves to the world it names, after that world's save on its way, with the time that save's answer gave when that
 * save holds the same load's content (line), else the loaded time given. */
export function saveWorldInOrder(state: Omit<WorldState, 'version' | 'savedAt'>, worldId: string, clientLoadedAt: string | null | undefined, line?: number, clearsWorld = false, onFailed?: () => void): Promise<SaveWorldResponse | null> {
  // Root fence: never queue an online/guest snapshot behind an in-flight local save (prevents delayed overwrite after Go Local).
  if (isCollabWorldFenced()) return Promise.resolve(null)
  const known = worldAcknowledged.get(worldId)?.seq ?? 0
  const send = async (): Promise<SaveWorldResponse | null> => {
    if (isCollabWorldFenced() || isRefusedLine(line)) return null
    const answered = worldAcknowledged.get(worldId)
    const loadedAt = answered && answered.seq > known && answered.line === line ? answered.savedAt : clientLoadedAt
    const result = await saveWorld(state, worldId, {
      ...(loadedAt ? { clientLoadedAt: loadedAt } : {}),
      ...(clearsWorld ? { clearsWorld } : {}),
      ...(onFailed ? { onFailed } : {}),
    })
    noteRefusedLine(line, result)
    noteWorldAcknowledged(worldId, result, line)
    return result
  }
  const before = worldSaveChains.get(worldId)
  const run = before ? before.then(send) : send()
  trackWorldSave(worldId, run.then(() => undefined, () => undefined))
  return run
}

/** True when either a short store-level delayed save (100 ms) or a debounced PUT is waiting. */
export function hasPendingWorldSave(): boolean {
  return Boolean(hasDelayedWorldSave() || pendingSaveState)
}

export function debouncedSaveWorld(
  state: Omit<WorldState, 'version' | 'savedAt'>,
  delayMs = 1000,
  options: DebouncedSaveOptions = {},
): void {
  if (isCollabWorldFenced()) return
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
    if (stateToSave && !isCollabWorldFenced()) void sendInOrder(stateToSave, getActiveWorldId(), optionsToUse)
  }, delayMs)
}

export async function flushPendingSaveWorld(worldId?: string): Promise<SaveWorldResponse | null> {
  if (isCollabWorldFenced()) {
    cancelPendingSave()
    return null
  }
  consumeDelayedWorldSave()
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
/** Drops a save still waiting (delayed store timer or debounced PUT); true if one was (its change is in the store and not yet on the server). */
export function cancelPendingSave(): boolean {
  const hadDelayed = cancelDelayedWorldSave()
  const hadPending = Boolean((saveTimer && pendingSaveState) || hadDelayed)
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
