/**
 * Online Worlds travel resolution and arrival seams (docs/missions/agents-online.md).
 *
 * Pure, framework-free logic for "Take us into the world I just made":
 * - Sorts Mine strictly by creation time (`createdAt` desc), not last edited (`updatedAt`).
 * - Resolves newest / query / explicit worldId with zero local-gallery fallback.
 * - Sanitizes all world summaries, brought-agent names, and failure outcomes so room chat,
 *   invite codes, stranger identifiers, and raw server errors never reach an agent.
 */

import { cleanOnlineText, type OnlineVisibility, type OnlineWorldMeta } from './collab-online-types'

export type OnlineTravelOutcome =
  | 'entered'
  | 'already-there'
  | 'listed'
  | 'none'
  | 'not-found'
  | 'ambiguous'
  | 'no-tab'
  | 'tab-closed'
  | 'busy'
  | 'cancelled'
  | 'save-blocked'
  | 'not-eligible'
  | 'auth-failed'
  | 'room-full'
  | 'denied'
  | 'offline'
  | 'timeout'
  | 'failed'

export interface SafeOnlineTravelWorld {
  id: string
  name: string
  visibility: OnlineVisibility
  createdAt: number
}

export interface OnlineTravelRequest {
  action: 'enter' | 'list'
  worldId?: string
  query?: string
  newest?: boolean
}

export interface OnlineTravelBrought {
  arrived: string[]
  stayedHome: string[]
}

export interface OnlineTravelReply {
  ok: boolean
  outcome: OnlineTravelOutcome
  world?: SafeOnlineTravelWorld
  candidates?: SafeOnlineTravelWorld[]
  visitEpoch?: number
  brought?: OnlineTravelBrought
}

export type OnlineTravelResolution =
  | { outcome: 'enter'; world: SafeOnlineTravelWorld }
  | { outcome: 'already-there'; world: SafeOnlineTravelWorld }
  | { outcome: 'none' }
  | { outcome: 'not-found' }
  | { outcome: 'ambiguous'; candidates: SafeOnlineTravelWorld[] }

export interface OnlineTravelArrivalInfo {
  worldId: string
  worldName: string
  visitEpoch: number
  agentId: string
}

export type OnlineTravelArrivalHook = (
  info: OnlineTravelArrivalInfo,
) => Promise<OnlineTravelBrought> | OnlineTravelBrought

const WORLD_ID_RE = /^[A-Za-z0-9_-]{1,64}$/
const VISIBILITIES: ReadonlySet<string> = new Set(['private', 'unlisted', 'public'])

function finiteCreatedAt(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : null
}

/** Return only the owner's own worlds, newest creation time first (stable on ties; missing createdAt last). */
export function sortMineByCreatedAt<T extends Pick<OnlineWorldMeta, 'mine' | 'createdAt'>>(worlds: readonly T[]): T[] {
  return worlds
    .map((world, index) => ({ world, index }))
    .filter(({ world }) => world.mine === true)
    .sort((a, b) => {
      const ca = finiteCreatedAt(a.world.createdAt)
      const cb = finiteCreatedAt(b.world.createdAt)
      if (ca !== null && cb !== null && ca !== cb) return cb - ca
      if (ca !== null && cb === null) return -1
      if (ca === null && cb !== null) return 1
      return a.index - b.index
    })
    .map(({ world }) => world)
}

/** Strip every sensitive or room-scoped field before anything can cross back to an agent. */
export function toSafeOnlineTravelWorld(world: OnlineWorldMeta): SafeOnlineTravelWorld | null {
  if (!world || world.mine !== true) return null
  const id = typeof world.id === 'string' ? world.id.trim() : ''
  if (!WORLD_ID_RE.test(id)) return null
  const name = cleanOnlineText(world.name || '', 64) || 'Untitled world'
  const visibility: OnlineVisibility = VISIBILITIES.has(world.visibility) ? world.visibility : 'private'
  const createdAt = finiteCreatedAt(world.createdAt) ?? 0
  return { id, name, visibility, createdAt }
}

/**
 * Pure target resolver for "Take us into the world I just made" (or a named/chosen own online world).
 * Never inspects public/stranger worlds and never falls back to the local gallery.
 */
export function resolveOnlineTravelTarget(
  mine: readonly OnlineWorldMeta[],
  options: {
    worldId?: string
    query?: string
    newest?: boolean
    currentOnlineWorldId?: string | null
  } = {},
): OnlineTravelResolution {
  const ordered = sortMineByCreatedAt(mine)
  const safe = ordered
    .map(toSafeOnlineTravelWorld)
    .filter((w): w is SafeOnlineTravelWorld => w !== null)

  const currentId = typeof options.currentOnlineWorldId === 'string' && options.currentOnlineWorldId.trim()
    ? options.currentOnlineWorldId.trim()
    : null

  const choose = (world: SafeOnlineTravelWorld): OnlineTravelResolution => (
    currentId && currentId === world.id
      ? { outcome: 'already-there', world }
      : { outcome: 'enter', world }
  )

  const requestedId = typeof options.worldId === 'string' ? options.worldId.trim() : ''
  if (requestedId) {
    const match = safe.find(w => w.id === requestedId)
    return match ? choose(match) : { outcome: 'not-found' }
  }

  const rawQuery = typeof options.query === 'string' ? (cleanOnlineText(options.query, 64) || '').trim() : ''
  if (rawQuery) {
    const needle = rawQuery.toLowerCase()
    const exact = safe.filter(w => w.name.toLowerCase() === needle)
    if (exact.length === 1) return choose(exact[0])
    if (exact.length > 1) return { outcome: 'ambiguous', candidates: exact.slice(0, 5) }
    const partial = safe.filter(w => w.name.toLowerCase().includes(needle))
    if (partial.length === 0) return { outcome: 'not-found' }
    if (partial.length === 1) return choose(partial[0])
    return { outcome: 'ambiguous', candidates: partial.slice(0, 5) }
  }

  // Default / newest ("the world I just made")
  if (safe.length === 0) return { outcome: 'none' }
  if (safe.length === 1) return choose(safe[0])

  const topCreated = safe[0].createdAt
  if (topCreated <= 0) {
    return { outcome: 'ambiguous', candidates: safe.slice(0, 5) }
  }
  const tied = safe.filter(w => w.createdAt === topCreated)
  if (tied.length >= 2) {
    return { outcome: 'ambiguous', candidates: tied.slice(0, 5) }
  }
  return choose(safe[0])
}

/** Map a room/session failure line strictly into a closed safe outcome (never forwards raw server text). */
export function classifyOnlineTravelFailure(message: string | null | undefined): OnlineTravelOutcome {
  const lower = String(message || '').toLowerCase()
  if (!lower) return 'failed'
  if (lower.includes('full')) return 'room-full'
  if (lower.includes('not allowed') || lower.includes('denied') || lower.includes('password') || lower.includes('kicked') || lower.includes('removed') || lower.includes('locked')) return 'denied'
  if (lower.includes('offline') || lower.includes('reach') || lower.includes('connect') || lower.includes('dropped') || lower.includes('closed')) return 'offline'
  if (lower.includes('cancel') || lower.includes('left')) return 'cancelled'
  return 'failed'
}

// ─── Followers / come-when-ready / online-home arrival seam (Hipster plugs into this after arrival) ─

let arrivalHook: OnlineTravelArrivalHook | null = null

function cleanAgentNames(list: unknown): string[] {
  if (!Array.isArray(list)) return []
  const out: string[] = []
  for (const item of list) {
    if (typeof item !== 'string') continue
    const clean = cleanOnlineText(item, 40)
    if (clean && !out.includes(clean)) out.push(clean)
    if (out.length >= 12) break
  }
  return out
}

/** Register the page's online arrival handler (followers, come-when-ready, online-world homes). Returns the unregister function. */
export function registerOnlineTravelArrivalHook(hook: OnlineTravelArrivalHook): () => void {
  arrivalHook = hook
  return () => {
    if (arrivalHook === hook) arrivalHook = null
  }
}

/** Run the registered online arrival hook, defaulting cleanly to nobody arriving. */
export async function runOnlineTravelArrivalHook(info: OnlineTravelArrivalInfo): Promise<OnlineTravelBrought> {
  const hook = arrivalHook
  if (!hook) return { arrived: [], stayedHome: [] }
  try {
    const raw = await hook(info)
    return {
      arrived: cleanAgentNames(raw?.arrived),
      stayedHome: cleanAgentNames(raw?.stayedHome),
    }
  } catch {
    return { arrived: [], stayedHome: [] }
  }
}

// ─── Per-tab opaque identifier (kept in module memory only, never persisted) ─────────────────

let tabIdInMemory: string | null = null

export function getOnlineTravelTabId(): string {
  if (tabIdInMemory) return tabIdInMemory
  const bytes = new Uint8Array(12)
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256)
  }
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
  tabIdInMemory = `tab-${hex}`
  return tabIdInMemory
}
