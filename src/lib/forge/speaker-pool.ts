// The loudspeakers a placed sound stands in (the owner's pick, 16 Dec 2026: five of six, "rotate them" rather than one
// static speaker). Each GLB is built from code, stands on y = 0, faces +Z and is its real height at scale 1
// (0.8 to 0.95 m), so it reads under the floating E prompt. Side B and Obsidian Monolith were his favourites; Side B goes first.
// A sound placed before this keeps its own model (the Kenney speaker or radio): its saved glbPath is not touched.
//
// The turn moves only when a sound is really placed on a pool speaker (placementSlice's placeCatalogAssetAt), never when
// a placement ghost is shown: a cancelled ghost leaves the next sound on the same speaker (Merge Kid, 16 Dec).

export type PoolSpeaker = { id: string; name: string; path: string }

export const SPEAKER_POOL: readonly PoolSpeaker[] = [
  { id: 'speaker_side_b', name: 'Side B', path: '/models/speakers/speaker-side-b.glb' },
  { id: 'speaker_obsidian_monolith', name: 'Obsidian Monolith', path: '/models/speakers/speaker-obsidian-monolith.glb' },
  { id: 'speaker_eclipse', name: 'Eclipse', path: '/models/speakers/speaker-eclipse.glb' },
  { id: 'speaker_sunbird', name: 'Sunbird', path: '/models/speakers/speaker-sunbird.glb' },
  { id: 'speaker_brass_bloom', name: 'Brass Bloom', path: '/models/speakers/speaker-brass-bloom.glb' },
]

export const SPEAKER_ROTATION_KEY = 'oasis-speaker-rotation'

/** The speaker at turn `n` of the rotation (any integer; wraps). */
export function speakerAt(n: number): PoolSpeaker {
  const len = SPEAKER_POOL.length
  const i = Number.isFinite(n) ? ((Math.trunc(n) % len) + len) % len : 0
  return SPEAKER_POOL[i]
}

export function poolSpeakerIndex(path: string | undefined | null): number {
  return path ? SPEAKER_POOL.findIndex(s => s.path === path) : -1
}

type TurnStore = Pick<Storage, 'getItem' | 'setItem'>

// The page's own count. It is the truth once the browser's storage refused a write (read-only or full storage would
// otherwise hand back the same old turn for ever); until then the saved turn wins, so a reload carries on.
let memoryTurn = 0
let storageRefusedWrite = false

function browserStore(): TurnStore | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null
  } catch {
    return null
  }
}

function readTurn(store: TurnStore | null): number {
  if (!store || storageRefusedWrite) return memoryTurn
  try {
    const saved = Number.parseInt(store.getItem(SPEAKER_ROTATION_KEY) || '', 10)
    if (Number.isFinite(saved) && saved >= 0) return saved % SPEAKER_POOL.length
  } catch { /* storage refused the read: the page's own count */ }
  return memoryTurn
}

/** The speaker the next placed sound stands in. Only looks: the turn does not move. */
export function currentPoolSpeaker(store: TurnStore | null = browserStore()): PoolSpeaker {
  return speakerAt(readTurn(store))
}

/**
 * A sound was placed on `path`. A pool speaker moves the turn to the one after it (so the next sound gets the next
 * speaker whichever this one was); any other model leaves the turn alone.
 */
export function poolSpeakerPlaced(path: string | undefined | null, store: TurnStore | null = browserStore()): void {
  const index = poolSpeakerIndex(path)
  if (index < 0) return
  memoryTurn = (index + 1) % SPEAKER_POOL.length
  if (!store || storageRefusedWrite) return
  try {
    store.setItem(SPEAKER_ROTATION_KEY, String(memoryTurn))
  } catch {
    storageRefusedWrite = true
  }
}

/** Tests only: start the page's own count over. */
export function resetSpeakerRotationForTests(): void {
  memoryTurn = 0
  storageRefusedWrite = false
}
