'use client'
// The Studio station that is his now (station-focus.ts), for a plate: true while this one is.
import { useSyncExternalStore } from 'react'
import { stationInFocus, subscribeStationFocus } from './station-focus'

export function useStationFocused(id: string): boolean {
  return useSyncExternalStore(subscribeStationFocus, () => stationInFocus() === id, () => false)
}

export function useStationInFocus(): string | null {
  return useSyncExternalStore(subscribeStationFocus, stationInFocus, () => null)
}
