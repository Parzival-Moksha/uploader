'use client'

// Live video streams shown as surfaces in the world (a realtime agent's video avatar). The panel that owns
// the call publishes its stream here; LiveVideoSurfaces (inside the Canvas) draws each one as a video
// texture beside the avatar that speaks for it. A module store, so the panel (outside the Canvas) and the
// surface (inside it) need no shared React tree.

import { useSyncExternalStore } from 'react'

export interface LiveVideoEntry {
  id: string
  stream: MediaStream
  /** Placed agent avatar the surface floats beside; null = in front of where the player stood when it opened. */
  avatarId: string | null
  label: string
  accent: string
  /** Fallback place when there is no avatar. */
  anchor: [number, number, number] | null
  /** Shown in the world at all (the panel can hide it and keep only its own screen). */
  inWorld: boolean
}

let entries: LiveVideoEntry[] = []
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

export function publishLiveVideo(entry: LiveVideoEntry): void {
  entries = [...entries.filter(existing => existing.id !== entry.id), entry]
  emit()
}

export function updateLiveVideo(id: string, patch: Partial<Omit<LiveVideoEntry, 'id'>>): void {
  let changed = false
  entries = entries.map(entry => {
    if (entry.id !== id) return entry
    changed = true
    return { ...entry, ...patch }
  })
  if (changed) emit()
}

export function removeLiveVideo(id: string): void {
  const next = entries.filter(entry => entry.id !== id)
  if (next.length === entries.length) return
  entries = next
  emit()
}

export function getLiveVideos(): LiveVideoEntry[] {
  return entries
}

export function subscribeLiveVideos(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

const EMPTY: LiveVideoEntry[] = []

export function useLiveVideos(): LiveVideoEntry[] {
  return useSyncExternalStore(subscribeLiveVideos, getLiveVideos, () => EMPTY)
}
