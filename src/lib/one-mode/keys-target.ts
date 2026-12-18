// ░▒▓ ONE MODE — what the keys act on now, and what each key does to it (specs/one-mode-input.md, step 2) ▓▒░
// The input side decides, the page draws: Hipster's action bar names `KeysTarget.name` and draws `keys` as keycaps,
// never re-deriving the rules. Order, as E acts today (components/forge/BrowserWindowFocus.tsx onKeyDown, then the
// village's keys): an open agent view keeps every key (no target); the one selection (an agent or an object); a video
// or a piece of music in reach; a functional object in reach; the browser window E means; the agent in reach. The caller
// resolves each candidate as today's rules have it (media or a functional object only when no agent is nearer: the village's
// proximity rivals); this file only picks and lists. Pure: no React, no store.

import type { ControlId } from '@/lib/controls/keybindings'
import type { BlockedMediaKeys, PlayState } from '@/lib/video-keys'

export type Selection = { kind: 'agent' | 'object'; id: string }

export type Thing =
  | { kind: 'agent'; id: string; name: string }
  /** `blocked`: media keys the handler gives to something else now (E is fly-down in free flight); the bar leaves them out. */
  | { kind: 'video'; id: string; name: string; state: PlayState | undefined; arrows: boolean; blocked?: BlockedMediaKeys }
  | { kind: 'functional'; id: string; name: string }
  | { kind: 'window'; id: string; name: string }
  | { kind: 'object'; id: string; name: string }

/** One key (or a pair, like the video arrows) and the word for what it does now. */
export interface KeyAction { controls: ControlId[]; word: string }

export interface KeysTarget {
  kind: Thing['kind']
  id: string
  name: string
  /** Selected (gold ring), not just the nearest in reach. */
  selected: boolean
  keys: KeyAction[]
}

/**
 * What each key does to a thing, in the bar's order (E, the arrows, F, G, X / Delete, T). Only what works today:
 * a key joins the list in the same commit that makes it work (F on a selected object with step 1, G and X with step 4).
 */
export function keysFor(thing: Thing): KeyAction[] {
  switch (thing.kind) {
    case 'agent': return [
      { controls: ['use'], word: 'open' },
      { controls: ['focus'], word: 'full screen' },
      { controls: ['talk'], word: 'talk' },
    ]
    case 'video': return [
      ...(thing.blocked?.play ? [] : [{ controls: ['video-play' as const], word: (thing.state ?? 'playing') === 'playing' ? 'pause' : 'play' }]),
      ...(thing.blocked?.back ? [] : [{ controls: ['video-back' as const], word: '5 s' }]),
      ...(thing.blocked?.forward ? [] : [{ controls: ['video-forward' as const], word: '15 s' }]),
    ]
    case 'functional': return [{ controls: ['use'], word: 'use' }]
    case 'window': return [{ controls: ['use'], word: 'open' }]
    case 'object': return [{ controls: ['delete'], word: 'delete' }]
  }
}

export interface KeysTargetCandidates {
  /** An agent's view is open (its panel or full screen): its keys are its own. */
  agentViewOpen: boolean
  selected: Thing | null
  video: Thing | null
  functional: Thing | null
  window: Thing | null
  nearbyAgent: Thing | null
}

/** The thing the keys act on now and its keys, or null (nothing in reach and nothing selected: the bar hides). */
export function pickKeysTarget(c: KeysTargetCandidates): KeysTarget | null {
  if (c.agentViewOpen) return null
  const selected = c.selected
  const thing = selected ?? c.video ?? c.functional ?? c.window ?? c.nearbyAgent
  if (!thing) return null
  return { kind: thing.kind, id: thing.id, name: thing.name, selected: Boolean(selected), keys: keysFor(thing) }
}

/**
 * The one selection, from today's two (the village's selected agent, the world's selected object). With both set, the
 * one chosen last (one mode clears the other as it happens; this covers the moment between).
 */
export function oneSelection(agentId: string | null, objectId: string | null, last: 'agent' | 'object' | null): Selection | null {
  if (agentId && objectId) return last === 'agent' ? { kind: 'agent', id: agentId } : { kind: 'object', id: objectId }
  if (agentId) return { kind: 'agent', id: agentId }
  if (objectId) return { kind: 'object', id: objectId }
  return null
}

/** The same target? (The store only notifies on a real change, four times a second at most.) */
export function sameKeysTarget(a: KeysTarget | null, b: KeysTarget | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return a.kind === b.kind && a.id === b.id && a.name === b.name && a.selected === b.selected
    && a.keys.length === b.keys.length
    && a.keys.every((k, i) => k.word === b.keys[i].word && k.controls.join() === b.keys[i].controls.join())
}
