// ░▒▓ WORLD WALKABLE — one gate for the first load: big downloads wait until the world is walkable ▓▒░
// Open at the page's first 'oasis:world-playable' (Scene.tsx ScenePlayableSignal), or after WALKABLE_WAIT_MS without one
// (a page without a world still gets its things), then open for the rest of the page (later worlds load at once).
// Users: the kit's pictures kept for later (ui-kit/image-pool.ts, Perf 4 Dec), and since 6 Dec the world's bodies, the
// animation packs and the full sky (the Innkeeper's cold load: walkable 3.5 -> 4.3 s with 3.6 MB of bodies, 0.8 MB of
// clips and the 0.9 MB sky downloading beside the ground). No React here: server code reaches animation-library, which
// waits on it (Citizens, 6 Dec: the page build refused image-pool's hooks on that path). The hook is in image-pool.

const WALKABLE_WAIT_MS = 15_000
let walkable = false
const afterWalkable: Array<() => void> = []
const listeners = new Set<() => void>()

function goWalkable(): void {
  if (walkable) return
  walkable = true
  afterWalkable.splice(0).forEach(f => f())
  listeners.forEach(f => f())
}

// Listening from the moment this module loads (Hipster, 4 Dec): something mounted after the world was already walkable
// goes at once instead of waiting WALKABLE_WAIT_MS for an event that has passed.
if (typeof window !== 'undefined') window.addEventListener('oasis:world-playable', goWalkable, { once: true })

/** Runs fn once the world is walkable (or after WALKABLE_WAIT_MS); at once on the server. */
export function afterWorldWalkable(fn: () => void): void {
  if (walkable || typeof window === 'undefined') { fn(); return }
  afterWalkable.push(fn)
  if (afterWalkable.length === 1) window.setTimeout(goWalkable, WALKABLE_WAIT_MS)
}

/** Resolves once the world is walkable (see afterWorldWalkable). */
export function worldWalkable(): Promise<void> {
  return walkable || typeof window === 'undefined' ? Promise.resolve() : new Promise(resolve => afterWorldWalkable(resolve))
}

export function isWorldWalkable(): boolean {
  return walkable
}

/** For useSyncExternalStore: called once when the gate opens. */
export function subscribeWorldWalkable(listener: () => void): () => void {
  listeners.add(listener)
  if (!walkable) afterWorldWalkable(() => {})
  return () => { listeners.delete(listener) }
}
