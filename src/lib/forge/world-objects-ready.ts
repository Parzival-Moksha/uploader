// ░▒▓ THE WORLD'S OBJECTS, ONCE THEY ARE REALLY THERE — Debugger, 1 Dec (Anorak 22:20, a release blocker). On a cold
// arrival the Studio was never drawn: the Suspense boundary round all the world's objects stayed on its fallback until
// any re-render from above (one unrelated store change brought all 562 draws at once; a mouse move did nothing). Its
// boundary is now one per world and every scene and spatial object has its own; and, whatever leaves a boundary
// waiting on a load that never settles, ForgeRealm re-renders the world's objects every KICK_MS until they have
// committed for this world, and a few times after (the per-object boundaries), so nobody stands in an empty world. ▓▒░

export const WORLD_OBJECTS_KICK_MS = 2000
/** After the objects committed: this many more kicks, for a scene or plate whose own boundary waits the same way. */
export const WORLD_OBJECTS_KICKS_AFTER = 5
/** Never more than this many per world (60 s): a world that never becomes ready (a failed load) stops being kicked
 *  (Merge Goat on cf8986da). */
export const WORLD_OBJECTS_KICKS_MAX = 30

let committedFor: string | null = null

/** WorldObjectsRenderer's effect: its content committed for this world. */
export function markWorldObjectsCommitted(worldId: string | null): void {
  committedFor = worldId
}

export function worldObjectsCommittedFor(): string | null {
  return committedFor
}

/** Whether to kick once more: under the cap, and not yet committed for this world or fewer than the kicks-after. */
export function shouldKickWorldObjects(worldId: string | null, committed: string | null, kicksSinceCommit: number, kicks = 0): boolean {
  if (kicks >= WORLD_OBJECTS_KICKS_MAX) return false
  if (committed !== worldId) return true
  return kicksSinceCommit < WORLD_OBJECTS_KICKS_AFTER
}
