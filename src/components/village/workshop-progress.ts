'use client'

import { useSyncExternalStore } from 'react'

/** IDs and booleans only. This is a personal checklist, never a capability/Prof claim. */
export function browserChecklist(storageKey: string) {
  const empty: ReadonlySet<string> = new Set<string>()
  let state = empty, loaded = false
  const listeners = new Set<() => void>()
  const valid = (id: string) => /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,100}$/.test(id)
  const load = () => {
    if (typeof window === 'undefined') return empty
    if (!loaded) {
      loaded = true
      try {
        const value: unknown = JSON.parse(window.localStorage.getItem(storageKey) || '[]')
        if (Array.isArray(value)) state = new Set(value.slice(0, 512).filter((id): id is string => typeof id === 'string' && valid(id)))
      } catch { /* use the session's checklist when browser storage is unavailable */ }
    }
    return state
  }
  const changed = () => { loaded = false; load(); listeners.forEach(listener => listener()) }
  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    const storage = (event: StorageEvent) => { if (event.key === storageKey || event.key === null) changed() }
    window.addEventListener('storage', storage)
    return () => { listeners.delete(listener); window.removeEventListener('storage', storage) }
  }
  return {
    useFlags: function useFlags() { return useSyncExternalStore(subscribe, load, () => empty) },
    snapshot: load,
    set(id: string, checked: boolean) {
      if (!valid(id)) return
      load()
      const next = new Set(state)
      if (checked) next.add(id); else next.delete(id)
      state = next
      try { window.localStorage.setItem(storageKey, JSON.stringify([...next])) } catch { /* keep the in-memory choice */ }
      listeners.forEach(listener => listener())
    },
  }
}

export const workshopKeys = browserChecklist('oasis:workshop:keys:v1')
export const workshopSkills = browserChecklist('oasis:workshop:skills:v1')
/** Browser-only completion flags for local AcademyPlay lessons; never written to real agents. */
export const localAcademyPlaySkills = browserChecklist('oasis:local:academy-play:v1')
