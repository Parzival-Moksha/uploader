// Joining a world's room again after a refusal or a lost connection, and the one line a person reads while they wait
// (Anorakdev, 28 Dec: a visitor who hopped through five worlds in a minute stood in the last one alone, and nothing
// on the screen said why).

import { create } from 'zustand'

export const ROOM_WAIT_TEXT = 'Joining the others. This takes a few seconds.'
/** A join under this never shows the line. */
export const ROOM_WAIT_AFTER_MS = 2000
/** Once shown it stays at least this long, so a join right after it is no flash. */
export const ROOM_WAIT_LEAST_MS = 1200

/** One retry per failed connection. A refused join is told twice (the room client's 'error', then its rejected promise),
 *  and a dropped socket can say 'error' and 'closed': each used to start its own timer, the 1 s one won, and the 15 s
 *  pause after 'too often' was never kept. The first word starts the timer; only 'too often' may lengthen it. */
export function createRoomRetry(args: {
  /** Failed attempts in a row; lives longer than one connection. */
  attempts: { current: number }
  retry: () => void
  random?: () => number
}) {
  let timer: ReturnType<typeof setTimeout> | null = null
  let limited = false
  let over = false
  return {
    lost(rateLimited = false): void {
      if (over || (timer !== null && (limited || !rateLimited))) return
      if (timer !== null) clearTimeout(timer)
      else args.attempts.current += 1
      limited = rateLimited
      // Exponential backoff capped at 15s: 1s, 2s, 4s, 8s, 15s, 15s... Told 'too often' (the doorman's join cap): wait
      // the cap's whole window share at once, 15 s, plus a little spread so a hall's phones don't retry in step.
      const delay = rateLimited
        ? 15000 + Math.floor((args.random ?? Math.random)() * 5000)
        : Math.min(15000, 1000 * Math.pow(2, args.attempts.current - 1))
      timer = setTimeout(() => { if (!over) args.retry() }, delay)
    },
    end(): void {
      over = true
      if (timer !== null) clearTimeout(timer)
      timer = null
    },
  }
}

interface RoomWaitState {
  /** The world whose room this page is trying to enter; null once it is in, or where there is no room. */
  worldId: string | null
  /** This world's wait already has words of its own (every copy is full): the line stays away until it ends. */
  quiet: boolean
  begin: (worldId: string) => void
  hush: (worldId: string) => void
  end: () => void
}

export const useRoomWait = create<RoomWaitState>(set => ({
  worldId: null,
  quiet: false,
  // Every retry begins again: the same world keeps its wait, and its silence.
  begin: worldId => set(s => s.worldId === worldId ? s : { worldId, quiet: false }),
  hush: worldId => set({ worldId, quiet: true }),
  end: () => set(s => s.worldId === null && !s.quiet ? s : { worldId: null, quiet: false }),
}))

/** Whether the line stands now. `inViewSince`: since when the person waits AND sees the world (a loading picture has its
 *  own words); `shownAt`: when the line came up, null while it is not. */
export function roomWaitLineShown(now: number, waiting: boolean, inViewSince: number | null, shownAt: number | null): boolean {
  if (shownAt !== null && now - shownAt < ROOM_WAIT_LEAST_MS) return true
  return waiting && inViewSince !== null && now - inViewSince >= ROOM_WAIT_AFTER_MS
}
