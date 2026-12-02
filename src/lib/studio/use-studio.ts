'use client'

// React hooks for the Studio (lib/studio/studio-locks.ts): the drum draws a locked station see-through, with its line.

import { useSyncExternalStore } from 'react'
import { studioStationLocked, studioStationWhy, subscribeStudioLocks } from './studio-locks'

/** True while this Studio station's needs are not met on this machine: draw it see-through (F opens its sheet). */
export function useStudioStationLocked(objectId: string): boolean {
  return useSyncExternalStore(subscribeStudioLocks, () => studioStationLocked(objectId), () => false)
}

/** What a locked station is missing, in plain words ('' when usable). */
export function useStudioStationWhy(objectId: string): string {
  return useSyncExternalStore(subscribeStudioLocks, () => studioStationWhy(objectId), () => '')
}
