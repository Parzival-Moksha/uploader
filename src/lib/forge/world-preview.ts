import { canPersistCachedJson } from '../cached-json'

type Visit = {
  _worldReady: boolean
  activeWorldId: string
  isViewMode: boolean
  viewingWorldId: string | null
  viewingWorldMeta: { id?: string } | null
}

/** Read-only visits deliberately keep _worldReady false to block writes. */
export function captureWorldId(visit: Visit): string | null {
  if (visit.isViewMode) {
    return visit.viewingWorldMeta?.id === visit.viewingWorldId ? visit.viewingWorldId : null
  }
  return visit._worldReady && visit.activeWorldId !== 'forge-default' ? visit.activeWorldId : null
}

export type OnlineVisit = {
  role: string | null
  status: string
  onlineWorldIn: boolean
  onlineWorld: { id: string } | null
  restoringLocal?: boolean
  missionsVisible?: boolean
  visitor?: boolean
}

/** Captures an online world only after its first snapshot is in view and not while restoring local or browsing missions. */
export function captureOnlineWorldId(session: OnlineVisit): string | null {
  if (session.role !== 'online' || session.status !== 'live' || !session.onlineWorldIn) return null
  if (session.restoringLocal || session.missionsVisible || session.visitor) return null
  return session.onlineWorld?.id || null
}

export function cropPreview(width: number, height: number): [number, number, number, number] {
  const w = Math.min(width, height * 16 / 9)
  const h = Math.min(height, width * 9 / 16)
  return [(width - w) / 2, (height - h) / 2, w, h]
}

export function previewHasDetail(pixels: Uint8ClampedArray): boolean {
  for (let i = 4; i < pixels.length; i += 4) {
    if (pixels[i + 3] && (Math.abs(pixels[i] - pixels[0]) > 12 ||
      Math.abs(pixels[i + 1] - pixels[1]) > 12 || Math.abs(pixels[i + 2] - pixels[2]) > 12)) return true
  }
  return false
}

const PREFIX = 'oasis:world-preview:1:' + (process.env.NEXT_PUBLIC_BASE_PATH || '') + ':'
const LOCAL = PREFIX + 'local:'
const INDEX = PREFIX + 'index'
export const MAX_PREVIEW_LENGTH = 24_000
const isPreview = (value: string | null): value is string =>
  Boolean(value && value.length < MAX_PREVIEW_LENGTH && /^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/.test(value))

export function worldPreviewKey(hosted: boolean, viewerId: string, worldId: string) {
  return (hosted ? PREFIX + 'hosted:' : LOCAL) + JSON.stringify([viewerId, worldId])
}

/** Dedicated local-only cache key for an Online World (3-tuple under LOCAL so it persists on loopback and never collides with any local world id). */
export function onlineWorldPreviewKey(viewerId: string, onlineWorldId: string) {
  return LOCAL + JSON.stringify(['online', viewerId, onlineWorldId])
}

// Only a single-user loopback install keeps captures across reloads. Hosted, LAN and
// party visitors have a page-local cache. No images are ever added to world JSON.
function storageFor(key: string) {
  if (!key.startsWith(LOCAL) || !canPersistCachedJson()) return null
  try { return window.localStorage } catch { return null }
}

export function createWorldPreviewCache(limit = 128) {
  const previews = new Map<string, string>()
  const listeners = new Set<() => void>()
  function remember(key: string, value: string) {
    previews.delete(key)
    previews.set(key, value)
    if (previews.size > limit) previews.delete(previews.keys().next().value!)
  }
  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    get(key: string) {
      const known = previews.get(key)
      if (known) return known
      try {
        const value = storageFor(key)?.getItem(key) ?? null
        if (isPreview(value)) {
          remember(key, value)
          return value
        }
      } catch { /* blocked storage */ }
      return undefined
    },
    set(key: string, value: string) {
      if (!isPreview(value)) return
      remember(key, value)
      const storage = storageFor(key)
      if (storage) {
        try {
          const saved: unknown = JSON.parse(storage.getItem(INDEX) || '[]')
          const keys: string[] = Array.isArray(saved)
            ? saved.filter(k => typeof k === 'string' && k.startsWith(LOCAL) && k !== key)
            : []
          while (keys.length >= limit) storage.removeItem(keys.shift()!)
          storage.setItem(INDEX, JSON.stringify([...keys, key]))
          storage.setItem(key, value)
        } catch { /* quota or private mode: the page copy still works */ }
      }
      listeners.forEach(listener => listener())
    },
  }
}

export const worldPreviews = createWorldPreviewCache()

/** Seeds a freshly imported online world's cached thumbnail from its local source world's preview, if one exists. */
export function seedOnlineWorldPreview(
  viewerId: string,
  localWorldId: string,
  onlineWorldId: string,
  cache: Pick<typeof worldPreviews, 'get' | 'set'> = worldPreviews,
): boolean {
  if (!localWorldId || !onlineWorldId) return false
  const localCapture = cache.get(worldPreviewKey(false, viewerId, localWorldId))
  if (!localCapture) return false
  cache.set(onlineWorldPreviewKey(viewerId, onlineWorldId), localCapture)
  return true
}
