// ░▒▓ RELIEF BRUSH, SENT TO THE OTHERS — the sculptor raises the ground every frame (60-144 a second); the room takes
// one player's changes at 30 a second at most. Each stamp sent used to carry one frame's time, so the others (and the
// room's saved world) got about a quarter of the height (the owner and Yuri on the demo, 16 Dec). Adding the frames up
// into the newest place piled a moving sweep onto its end (Merge Kid on f650bf8f). Now every frame's time goes out at
// the place it was raised: frames within MERGE_DISTANCE of the stamp before join it, every other frame is a stamp of
// its own, and the stamps wait in order and go out at the room's pace. The others get the same relief, a moment later.
// The room server is unchanged. ▓▒░

import type { TerrainBrushDirection } from './terrain-brush'

export interface TerrainBrushStamp {
  x: number
  z: number
  radius: number
  intensity: number
  direction: TerrainBrushDirection
  deltaSeconds: number
}

/** The most time one stamp may carry (applyTerrainBrush clamps a stamp at 0.25 s). */
export const TERRAIN_STAMP_MAX_SECONDS = 0.25
/** Frames this close (metres) to the waiting stamp join it: the most a frame's ground moves. A grid cell is 1 m. */
export const TERRAIN_STAMP_MERGE_DISTANCE = 0.25
/** One stamp at most this often: 20 a second, under the room's 30 for one player with room for the rest. */
export const TERRAIN_STAMP_INTERVAL_MS = 50
/** Past this many waiting stamps (a sweep of seconds faster than the room's pace) frames join the last one anyway. */
export const TERRAIN_STAMP_MAX_QUEUE = 240

export interface TerrainBrushBroadcaster {
  /** One local frame of the brush, in the world `scope` (the world on screen). */
  add(stamp: TerrainBrushStamp, scope: string | null): void
  /** Sends what is due now (the stroke ended); the rest keeps going out at the room's pace. */
  flush(): void
  /** Drops everything waiting (the world changed). */
  reset(): void
  /** Stamps waiting (tests). */
  pending(): number
}

export interface TerrainBrushBroadcasterOptions {
  /** The world on screen now: waiting stamps of another world are dropped, never sent into this one. */
  currentScope: () => string | null
  now?: () => number
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
  intervalMs?: number
  mergeDistance?: number
  maxQueue?: number
}

function sameBrush(a: TerrainBrushStamp, b: TerrainBrushStamp): boolean {
  return a.radius === b.radius && a.intensity === b.intensity && a.direction === b.direction
}

export function createTerrainBrushBroadcaster(
  send: (stamp: TerrainBrushStamp) => void,
  options: TerrainBrushBroadcasterOptions,
): TerrainBrushBroadcaster {
  const now = options.now ?? (() => Date.now())
  const setTimer = options.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms))
  const clearTimer = options.clearTimer ?? ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>))
  const intervalMs = options.intervalMs ?? TERRAIN_STAMP_INTERVAL_MS
  const mergeDistance = options.mergeDistance ?? TERRAIN_STAMP_MERGE_DISTANCE
  const maxQueue = options.maxQueue ?? TERRAIN_STAMP_MAX_QUEUE

  let queue: TerrainBrushStamp[] = []
  let queueScope: string | null = null
  let lastSentAt = Number.NEGATIVE_INFINITY
  let timer: unknown = null

  const reset = () => {
    queue = []
    queueScope = null
    if (timer !== null) clearTimer(timer)
    timer = null
  }

  const pump = () => {
    if (queue.length === 0) return
    if (queueScope !== options.currentScope()) { reset(); return }
    const at = now()
    if (at - lastSentAt >= intervalMs) {
      lastSentAt = at
      send(queue.shift()!)
    }
    if (queue.length > 0 && timer === null) {
      timer = setTimer(() => { timer = null; pump() }, Math.max(1, intervalMs - (now() - lastSentAt)))
    }
  }

  return {
    add(stamp, scope) {
      const delta = Math.max(0, Number.isFinite(stamp.deltaSeconds) ? stamp.deltaSeconds : 0)
      if (!(delta > 0) || !Number.isFinite(stamp.x) || !Number.isFinite(stamp.z)) return
      if (scope !== queueScope) { reset(); queueScope = scope }
      const tail = queue[queue.length - 1]
      const fits = !!tail && sameBrush(tail, stamp) && tail.deltaSeconds + delta <= TERRAIN_STAMP_MAX_SECONDS
      const near = !!tail && Math.hypot(tail.x - stamp.x, tail.z - stamp.z) <= mergeDistance
      if (tail && fits && (near || queue.length >= maxQueue)) {
        tail.deltaSeconds += delta
      } else {
        queue.push({ ...stamp, deltaSeconds: delta })
      }
      pump()
    },
    flush: pump,
    reset,
    pending: () => queue.length,
  }
}
