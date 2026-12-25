// The G key lives with the carry (components/forge/CarryObject.tsx: a video in reach, a loading world, a thing already
// in his hands all come first). What is left of it takes hold of a thing with the beam (components/forge/Ultrahand.tsx).
let toggle: (() => void) | null = null

export function setUltrahandToggle(fn: (() => void) | null): void { toggle = fn }
export function toggleUltrahand(): void { toggle?.() }
