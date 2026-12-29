// The G key lives with the carry (components/forge/CarryObject.tsx: a video in reach, a loading world, a thing already
// in his hands all come first). What is left of it takes hold of a thing with the beam (components/forge/Ultrahand.tsx).
let toggle: (() => void) | null = null

// True while the beam holds something: its key plates hang beside the thing, so what only points at a menu waits
// (components/forge/SpellsNudge.tsx).
let holding = false
const listeners = new Set<() => void>()
export function setBeamHolding(next: boolean): void {
  if (holding === next) return
  holding = next
  for (const fn of [...listeners]) fn()
}
export const beamHolding = (): boolean => holding
export function subscribeBeam(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn) } }

export function setUltrahandToggle(fn: (() => void) | null): void { toggle = fn }
export function toggleUltrahand(): void { toggle?.() }
