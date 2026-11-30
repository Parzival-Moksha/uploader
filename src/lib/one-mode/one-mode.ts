// ░▒▓ ONE MODE — the switch, the one selection, and the store of what the keys act on (specs/one-mode-input.md) ▓▒░
// Behind the switch until the owner has seen the film (Anorak, 29 Nov): `oneMode` off by default, saved per browser.
// Off, nothing here changes anything: the keys-target tick only runs with it on.
// - The one selection reads today's two stores (the village's selected agent, the world's selected object) as one.
//   Nothing moves out of either store; today's callers keep working.
// - The keys target is filled four times a second by BrowserWindowFocus.tsx (the tick that fed the video hint) from
//   lib/one-mode/keys-target.ts; Hipster's action bar only draws it. React hooks: use-one-mode.ts.

import { useOasisStore } from '@/store/oasisStore'
import { getSelectedVillageAgent, selectVillageAgent } from '@/lib/village/agent-selection'
import { oneSelection, sameKeysTarget, type KeysTarget, type Selection } from './keys-target'

// ── the switch ──────────────────────────────────────────────────────────

const KEY = 'oasis-one-mode'
let on: boolean | null = null
const switchListeners = new Set<() => void>()

/** The package (NEXT_PUBLIC_OASIS_EDITION=slim) never runs one mode until the owner has tried it (Anorak, 30 Nov). */
export const ONE_MODE_IN_THIS_EDITION = process.env.NEXT_PUBLIC_OASIS_EDITION !== 'slim'

export function getOneMode(): boolean {
  if (typeof window === 'undefined' || !ONE_MODE_IN_THIS_EDITION) return false
  if (on === null) {
    try { on = window.localStorage.getItem(KEY) === '1' } catch { on = false }
  }
  return on
}

export function setOneMode(next: boolean): void {
  on = next
  try { window.localStorage.setItem(KEY, next ? '1' : '0') } catch { /* private mode */ }
  if (!next) setKeysTarget(null)
  switchListeners.forEach(fn => fn())
}

export function subscribeOneMode(fn: () => void): () => void {
  switchListeners.add(fn)
  return () => { switchListeners.delete(fn) }
}

// ── the one selection ───────────────────────────────────────────────────
// One at a time already holds today: AgentSelectionLayer lets the selected agent go when an object is selected and
// the other way round (a selected object and a selected agent would both answer a right click). This reads the two as
// one; in the frame between a choice and that clearing, the object counts.

/** The one selection (an agent or an object), or null. */
export function getSelection(): Selection | null {
  return oneSelection(getSelectedVillageAgent(), useOasisStore.getState().selectedObjectId, null)
}

/** Select an agent or an object (the other is let go), or nothing. */
export function select(next: Selection | null): void {
  if (!next || next.kind === 'agent') useOasisStore.getState().selectObject(null)
  if (!next || next.kind === 'object') selectVillageAgent(null)
  if (next?.kind === 'agent') selectVillageAgent(next.id)
  if (next?.kind === 'object') useOasisStore.getState().selectObject(next.id)
}

// ── what the keys act on ────────────────────────────────────────────────

let target: KeysTarget | null = null
const targetListeners = new Set<() => void>()

export function getKeysTarget(): KeysTarget | null {
  return target
}

/** Set by the tick; listeners hear only a real change. */
export function setKeysTarget(next: KeysTarget | null): void {
  if (sameKeysTarget(target, next)) return
  target = next
  targetListeners.forEach(fn => fn())
}

export function subscribeKeysTarget(fn: () => void): () => void {
  targetListeners.add(fn)
  return () => { targetListeners.delete(fn) }
}

