// ░▒▓ PICKING A SPELL: the checks before a cast, one path for the book and the dock ▓▒░
// Merge Kid, 12 Dec: the dock forwarded every card straight to Scene, so a spell with no key opened its tab instead of the keychain, a
// "not in this build" spell was armed anyway, and a refused cast replaced the armed tile. The book's card click and the dock's spell icon
// now ask this one function what to do; each draws the answer its own way.

import { HOSTED_LOCKED_SPELL_LINE, type SpellId } from './spellbook'

export interface FeatureKeyLike {
  ready: boolean
  keychainKey?: string | null
  line?: string
}

/**
 * On the public Oasis, a spell the server reports as not ready and with no key a visitor could add
 * (for example Text to Music, or Text to Pic while paid spells are off) uses the public-Oasis lock
 * rather than "needs a key". When the server switches it to ready: true, it opens by itself.
 */
export function isHostedServerLockedSpell(hosted: boolean, keyState?: FeatureKeyLike | null): boolean {
  return hosted && keyState?.ready === false && !keyState.keychainKey
}

export type SpellPickAction =
  /** Not in the build, and this is the deployed Oasis: the one "get the full Oasis" note. */
  | 'full-oasis-note'
  /** Not in this build: say why, cast nothing. */
  | 'not-in-build'
  /** Its service key is missing: open the keychain at that key. */
  | 'needs-key'
  /** Greyed for this world or this visitor, and the caller does not arm greyed spells: say why, change nothing. */
  | 'locked'
  /** Go on to the cast (Scene arms it, opens its tab, enters placement). */
  | 'cast'

export interface SpellPickInput {
  /** The "not in this build" line for this spell, if it has one. */
  notYet?: string
  hosted: boolean
  /** Greyed: read-only world, hosted lock. */
  locked: boolean
  /** A generation spell whose service key is not on this machine. */
  needsKey: boolean
  /** The book hands a greyed spell to Scene (which says why without changing the ready spell); the dock refuses inline. */
  armLocked: boolean
}

export function spellPickAction(input: SpellPickInput): SpellPickAction {
  if (input.notYet) return input.hosted ? 'full-oasis-note' : 'not-in-build'
  if (input.needsKey && !input.locked) return 'needs-key'
  if (input.locked && !input.armLocked) return 'locked'
  return 'cast'
}

/** Why a greyed spell is greyed (the dock says it as a notice). */
export function lockedReason(
  id: SpellId,
  opts: { readOnly?: boolean; lockedSpellIds?: readonly SpellId[]; hostedServerLocked?: boolean; combat: boolean },
): string {
  if (opts.hostedServerLocked || opts.lockedSpellIds?.includes(id)) return HOSTED_LOCKED_SPELL_LINE
  if (opts.readOnly && !opts.combat) return "You don't have write access to this world"
  return 'That spell is not available here'
}
