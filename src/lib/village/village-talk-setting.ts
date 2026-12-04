// ░▒▓ 'Talk between agents in a thread' — Settings > Agents (Anorak, 3 Dec 11:28; the owner: "there should be an option
// in settings where I don't see messages that you get from another agent") ▓▒░
// Folded (the default): one grey row per run of village talk, a click unfolds it. Open: as before, every message
// shown. Hidden: none shown; a reply the agent marked for him still is. Kept on this PC (the identity store's
// settings, the same in every window), with this browser's copy until the store loads (as tag-style.ts).

import { useSyncExternalStore } from 'react'
import { getVillageIdentity, isVillageIdentityOffline, isVillageIdentityReady, queueVillageIdentity, subscribeVillageIdentity } from './village-identity-client'
import type { TalkMode } from './village-talk'

const KEY = 'oasis.village.threadTalk.v1'
export const TALK_MODES: Array<{ id: TalkMode; label: string; hint: string }> = [
  { id: 'folded', label: 'Folded', hint: 'One grey row for what agents say to each other; click it to read.' },
  { id: 'open', label: 'Open', hint: 'Every message between agents in full, as before.' },
  { id: 'hidden', label: 'Hidden', hint: 'Not shown at all; a reply an agent marks for you still is.' },
]

const isMode = (value: unknown): value is TalkMode => value === 'folded' || value === 'open' || value === 'hidden'

let cache: TalkMode | null = null
let version = 0
const listeners = new Set<() => void>()

function stored(): TalkMode | null {
  const file = isVillageIdentityReady() && !isVillageIdentityOffline() ? getVillageIdentity() : null
  const value = (file?.settings.threads as { talk?: unknown } | undefined)?.talk
  return isMode(value) ? value : null
}

subscribeVillageIdentity(() => {
  const next = stored()
  if (!next || next === cache) return
  cache = next
  version += 1
  listeners.forEach(listener => listener())
})

export function getTalkMode(): TalkMode {
  if (!cache) cache = stored()
  if (!cache) {
    let local: unknown = null
    if (typeof window !== 'undefined') { try { local = window.localStorage.getItem(KEY) } catch { local = null } }
    cache = isMode(local) ? local : 'folded'
  }
  return cache
}

export function setTalkMode(mode: TalkMode): void {
  if (!isMode(mode)) return
  cache = mode
  queueVillageIdentity([], { threads: { talk: mode } })
  if (typeof window !== 'undefined') { try { window.localStorage.setItem(KEY, mode) } catch { /* storage blocked */ } }
  version += 1
  listeners.forEach(listener => listener())
}

export function useTalkMode(): TalkMode {
  useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener) } }, () => version, () => 0)
  return getTalkMode()
}
