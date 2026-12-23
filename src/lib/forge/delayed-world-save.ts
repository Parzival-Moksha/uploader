/**
 * Shared 100 ms delayed-save timer for store actions that batch synchronous state updates before saving.
 * Kept in its own small module so `oasisStore` and `world-persistence` share one timer without altering
 * existing module mocks of `world-persistence`.
 */
import { isCollabWorldFenced } from '@/lib/collab/collab-session'

let timer: ReturnType<typeof setTimeout> | null = null
let callback: (() => void) | null = null

/** Schedules (or replaces) the store's short 100 ms delayed save trigger. */
export function scheduleDelayedWorldSave(fn: () => void, delayMs = 100): void {
  if (isCollabWorldFenced()) return
  if (timer) clearTimeout(timer)
  callback = fn
  timer = setTimeout(() => {
    const run = callback
    timer = null
    callback = null
    run?.()
  }, delayMs)
}

/** Cancels a waiting delayed save trigger; returns true if one was waiting. */
export function cancelDelayedWorldSave(): boolean {
  const had = Boolean(timer && callback)
  if (timer) {
    clearTimeout(timer)
    timer = null
  }
  callback = null
  return had
}

/** True when a 100 ms delayed save trigger is waiting to run. */
export function hasDelayedWorldSave(): boolean {
  return Boolean(timer && callback)
}

/** Runs and clears a waiting delayed save trigger immediately; returns true if one ran. */
export function consumeDelayedWorldSave(): boolean {
  if (!timer || !callback) return false
  clearTimeout(timer)
  const run = callback
  timer = null
  callback = null
  run()
  return true
}
