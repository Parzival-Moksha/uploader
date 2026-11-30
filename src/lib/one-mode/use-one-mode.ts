'use client'

// React hooks for one mode (lib/one-mode/one-mode.ts): the switch and what the keys act on, for Hipster's action bar,
// ring and cursor pieces.

import { useSyncExternalStore } from 'react'
import { getKeysTarget, getOneMode, subscribeKeysTarget, subscribeOneMode } from './one-mode'
import type { KeysTarget } from './keys-target'

export function useOneMode(): boolean {
  return useSyncExternalStore(subscribeOneMode, getOneMode, () => false)
}

/** What the keys act on now and each key's word, or null (the bar hides). Only filled with one mode on. */
export function useKeysTarget(): KeysTarget | null {
  return useSyncExternalStore(subscribeKeysTarget, getKeysTarget, () => null)
}
