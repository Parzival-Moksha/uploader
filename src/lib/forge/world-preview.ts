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

const NEW_WORLD_PICTURE_EVENT = 'oasis:new-world-picture'
/** A world that is still arriving has this long to get ready; after that the request is off. */
export const NEW_WORLD_PICTURE_WAIT_MS = 8000
export interface PictureAsk { id: number; worldId: string; until: number }
let lastAsk = 0

/** Asks for a new picture of this world, as the player sees it now. The number is how the answer is known: see `savedAsk`. */
export function askForWorldPicture(worldId: string): number {
  const id = ++lastAsk
  window.dispatchEvent(new CustomEvent<PictureAsk>(NEW_WORLD_PICTURE_EVENT, { detail: { id, worldId, until: Date.now() + NEW_WORLD_PICTURE_WAIT_MS } }))
  return id
}
export function onWorldPictureAsked(heard: (ask: PictureAsk) => void): () => void {
  const listen = (event: Event) => heard((event as CustomEvent<PictureAsk>).detail)
  window.addEventListener(NEW_WORLD_PICTURE_EVENT, listen)
  return () => window.removeEventListener(NEW_WORLD_PICTURE_EVENT, listen)
}
/** A request counts for the world it named, never for the one before or after it. */
export const askIsFor = (ask: PictureAsk | null, worldId: string | null, now = Date.now()) => !!ask && ask.worldId === worldId && now < ask.until

const saving = new Map<string, Promise<void>>()
/** Saves of one world's picture go out one after another, in the order they were taken: an older one never lands last. */
export function savePictureInTurn(worldId: string, save: () => Promise<void>): Promise<void> {
  const before = saving.get(worldId)
  const mine = (before ? before.then(save) : save()).catch(() => {})
  saving.set(worldId, mine)
  void mine.then(() => { if (saving.get(worldId) === mine) saving.delete(worldId) })
  return mine
}

/**
 * A world keeps the picture it has; going in and out never replaces it. `file` is the one on this PC's disk:
 * true it is there, false it is not, null there can be none (hosted, online, not the owner's) or nobody could say.
 * 'save': the browser has one and the disk does not, so that same picture goes to the disk.
 */
export function pictureNeed(has: { asked: boolean; file: boolean | null; cover: boolean; capture: boolean }): 'take' | 'save' | 'keep' {
  if (has.asked) return 'take'
  if (has.file || has.cover) return 'keep'
  if (has.capture) return has.file === false ? 'save' : 'keep'
  return 'take'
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
  const fileVersions = new Map<string, number>()
  const savedAsks = new Map<string, number>()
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
    /** How often this page saved a picture file of a local world. */
    fileVersion(worldId: string) { return fileVersions.get(worldId) ?? 0 },
    /** The request whose picture was saved last: the large view waits for its own, not for an automatic or older one. */
    savedAsk(worldId: string) { return savedAsks.get(worldId) ?? 0 },
    fileSaved(worldId: string, askId = 0) {
      if (askId) savedAsks.set(worldId, askId)
      fileVersions.set(worldId, Math.max(Date.now(), (fileVersions.get(worldId) ?? 0) + 1))
      listeners.forEach(listener => listener())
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
