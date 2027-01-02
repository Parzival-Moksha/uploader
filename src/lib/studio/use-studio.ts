'use client'

// React hooks for the Studio (lib/studio/studio-locks.ts): the drum draws a locked station see-through, with its line.

import { useEffect, useSyncExternalStore } from 'react'
import { getFeatureKeyStates } from '../feature-keys-client'
import { setStudioKeyStates, studioStationKeyName, studioStationLocked, studioStationNotice, studioStationWhy, studioVoiceReady, subscribeStudioLocks, type StationKeyState } from './studio-locks'

/** The missing key's name for this station ('ElevenLabs key'), '' when it has its key or needs none (Architect, 6 Dec). */
export function useStudioStationKeyName(objectId: string): string {
  return useSyncExternalStore(subscribeStudioLocks, () => studioStationKeyName(objectId), () => '')
}

/** Keeps the Studio's key answers fresh while a station is on screen: the page's copy of GET /api/keys/status (asked at
 *  most once a minute; a key added in the keychain shows when the page asks again, or on coming back to the window). */
export function useFeedStudioKeys(): void {
  useEffect(() => {
    let live = true
    const feed = () => {
      void getFeatureKeyStates().then(states => {
        if (!live) return
        const keyed: Record<string, StationKeyState> = {}
        for (const [id, state] of Object.entries(states)) if (id.startsWith('studio-')) keyed[id] = { ready: state.ready, keychainKey: state.keychainKey, voiceConfigured: state.voiceConfigured }
        setStudioKeyStates(keyed)
      })
    }
    feed()
    const timer = setInterval(feed, 60_000)
    window.addEventListener('focus', feed)
    return () => { live = false; clearInterval(timer); window.removeEventListener('focus', feed) }
  }, [])
}

/** True while this Studio station's needs are not met on this machine: draw it see-through (F opens its sheet). */
export function useStudioStationLocked(objectId: string): boolean {
  return useSyncExternalStore(subscribeStudioLocks, () => studioStationLocked(objectId), () => false)
}

/** What a locked station is missing, in plain words ('' when usable). */
export function useStudioStationWhy(objectId: string): string {
  return useSyncExternalStore(subscribeStudioLocks, () => studioStationWhy(objectId), () => '')
}

export function useStudioStationNotice(objectId: string): string {
  return useSyncExternalStore(subscribeStudioLocks, () => studioStationNotice(objectId), () => '')
}

export function useStudioVoiceReady(): boolean {
  return useSyncExternalStore(subscribeStudioLocks, studioVoiceReady, () => false)
}
