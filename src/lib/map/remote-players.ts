'use client'

import { useSyncExternalStore } from 'react'

export interface RemoteMapPlayer {
  id: string
  name: string
  x: number
  z: number
  color: string
}

export const MAP_TOGGLE_EVENT = 'oasis:map-toggle'
export const MAP_CANCEL_WALK_EVENT = 'oasis:map-cancel-walk'

let remotePlayers: readonly RemoteMapPlayer[] = []

export function setRemoteMapPlayers(next: readonly RemoteMapPlayer[]): void {
  remotePlayers = next
}

export function getRemoteMapPlayers(): readonly RemoteMapPlayer[] {
  return remotePlayers
}

let mapOpen = false
const openListeners = new Set<() => void>()

export function setWorldMapOpenState(open: boolean): void {
  if (mapOpen === open) return
  mapOpen = open
  openListeners.forEach(fn => fn())
}

export function getWorldMapOpenState(): boolean {
  return mapOpen
}

export function useWorldMapOpenState(): boolean {
  return useSyncExternalStore(
    fn => {
      openListeners.add(fn)
      return () => { openListeners.delete(fn) }
    },
    getWorldMapOpenState,
    () => false,
  )
}

export function dispatchMapToggle(): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(MAP_TOGGLE_EVENT))
}

export function dispatchMapCancelWalk(): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(MAP_CANCEL_WALK_EVENT))
}
