// ░▒▓ CRAFTS RUNNING — kept outside the craft windows ▓▒░
// The owner's demo walk, 8 Dec: the house was built, but the conjuring effect stayed on and the next spell never came.
// The window that started a craft may be closed while it builds (to watch it), and a closed window can no longer end
// anything it holds in its own state. So the count of running crafts, the effect's on/off and the word to the page
// (oasis:crafts-active { count, made }) live here, and every craft window starts and ends its craft through this.

import { useOasisStore } from '@/store/oasisStore'

/**
 * The longest a craft may take (one through Claude Code stops itself at 5 minutes; every other at lib/craft-limits.ts).
 * One whose window never said it ended by then (a dead connection) is over.
 */
export const CRAFT_OVER_MS = 5 * 60_000 + 20_000

let running = 0
let stoppers: Array<() => void> = []
const listeners = new Set<() => void>()

export function craftsRunning(): number { return running }
export function subscribeCrafts(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}
/** Stop every running craft that said how (a reopened window's Stop button). */
export function stopCrafts(): void { for (const stop of [...stoppers]) stop() }

function announce(made: boolean): void {
  for (const l of listeners) l()
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('oasis:crafts-active', { detail: { count: running, made } }))
}

/**
 * A craft starts: the conjuring effect plays at `position`. Returns its end (safe to call twice); `made` says the craft
 * left something standing. The effect goes when the last running craft ends.
 */
export function beginCraft(prompt: string, position: [number, number, number], stop?: () => void): (made: boolean) => void {
  running += 1
  if (stop) stoppers.push(stop)
  useOasisStore.getState().setCraftingState(true, prompt, position)
  announce(false)
  let ended = false
  const end = (made: boolean) => {
    if (ended) return
    ended = true
    clearTimeout(clock)
    running = Math.max(0, running - 1)
    if (stop) stoppers = stoppers.filter(s => s !== stop)
    if (running === 0) useOasisStore.getState().setCraftingState(false)
    announce(made)
  }
  const clock = setTimeout(() => end(false), CRAFT_OVER_MS)
  return end
}
