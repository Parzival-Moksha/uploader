'use client'

// The React side of the controls table (./keybindings.ts): components re-render when a key is rebound, in any window.

import { useSyncExternalStore } from 'react'
import { DEFAULT_CONTROL_CODES, getControlSnapshot, keyShort, subscribeControls, type ControlId } from './keybindings'

/** The current main keys of the rebindable actions (re-renders on a change in any window). */
export function useControlCodes(): Record<ControlId, string> {
  return useSyncExternalStore(subscribeControls, getControlSnapshot, () => DEFAULT_CONTROL_CODES)
}

/** The short name of an action's key now, for an on-screen hint (so a rebinding never leaves a hint naming the old key). */
export function useControlKey(id: ControlId): string {
  return keyShort(useControlCodes()[id])
}
