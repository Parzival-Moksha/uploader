import type { CraftedScene } from '../conjure/types'
import type { PlacementPending } from './placement-types'

const OASIS_BASE = process.env.NEXT_PUBLIC_BASE_PATH || ''

// ─── the starter crafts, read from public/crafted-starter/scenes.json the first time the gallery is open ───
let starter: CraftedScene[] = []
let starterLoaded = false
let starterReading: Promise<void> | null = null
const starterListeners = new Set<() => void>()
/** How long one read of the starter crafts may take, body included, before the next opening may ask again. */
export const STARTER_READ_MS = 10_000

function acceptStarter(data: { scenes?: unknown } | null): void {
  if (!Array.isArray(data?.scenes)) throw new Error('starter crafts: no scenes')
  if (starterLoaded) return // an earlier read's late answer: the same file, already shown
  starter = (data!.scenes as CraftedScene[]).filter(scene => typeof scene?.id === 'string' && Array.isArray(scene.objects)).map(scene => ({ ...scene, prompt: scene.prompt ?? '' }))
  starterLoaded = true
  starterListeners.forEach(listener => listener())
}

/**
 * Reads the starter crafts once a page. A read that fails (no answer, an error status such as a 503, a broken file) or
 * has not finished, body included, within STARTER_READ_MS is let go: the next opening asks again (Merge Kid on 1bd448f4
 * and 6b8e6e9b: a 200 whose body never came kept the gallery empty). A let-go read that still answers later fills it.
 */
export function loadStarterCrafts(fetcher: typeof fetch = fetch, timeoutMs = STARTER_READ_MS): Promise<void> {
  if (starterLoaded) return Promise.resolve()
  if (starterReading) return starterReading
  const controller = typeof AbortController === 'function' ? new AbortController() : null
  const read = fetcher(`${OASIS_BASE}/crafted-starter/scenes.json`, controller ? { signal: controller.signal } : undefined)
    .then(res => {
      if (!res.ok) throw new Error(`starter crafts: ${res.status}`)
      return res.json()
    })
    .then(acceptStarter)
  read.catch(() => {}) // a let-go read's late failure is nobody's business
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<void>((_, reject) => {
    timer = setTimeout(() => { controller?.abort(); reject(new Error('starter crafts: too slow')) }, timeoutMs)
  })
  const attempt: Promise<void> = Promise.race([read, timeout])
    .catch(() => {})
    .finally(() => {
      clearTimeout(timer)
      if (starterReading === attempt) starterReading = null
    })
  starterReading = attempt
  return attempt
}

/** The starter crafts read so far (empty until a read has worked). */
export function getStarterCrafts(): CraftedScene[] { return starter }

/** Only for tests: forget the read starter crafts. */
export function resetStarterCraftsForTests(): void {
  starter = []
  starterLoaded = false
  starterReading = null
}


export function subscribeStarterCrafts(listener: () => void) {
  starterListeners.add(listener)
  return () => { starterListeners.delete(listener) }
}

/** The ghost and the click must agree, even before a new craft's library write returns. */
export function placementScene(state: {
  sceneLibrary: CraftedScene[]
  craftedScenes: CraftedScene[]
  placementPending: PlacementPending | null
}, id: string) {
  const pending = state.placementPending
  if (pending?.type === 'crafted' && pending.craftedScene?.id === id) return pending.craftedScene
  return state.sceneLibrary.find(scene => scene.id === id)
    ?? starter.find(scene => scene.id === id)
    ?? state.craftedScenes.find(scene => scene.id === id)
}
