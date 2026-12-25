// Free Play as an answer to the first question (the owner, 24 Dec: "FREE PLAY should be bigger. like about as big an
// option as the 3 spells"), and what "skip all" does: the visitor is left alone from here on. No quest in the corner, no
// "Choose a spell" afterwards (that round waits for the chain to end, then asked), no "Cast a spell" pointer; not after
// a gate or a reload either. The spells stay one press away in the menu.

import { freePlay } from '../three-spells'
import { skipAllQuests } from './state'

/** SpellsNudge ends for good when it hears this. */
export const LEFT_ALONE_EVENT = 'oasis:free-play-chosen'

export function startFreePlay(): void {
  skipAllQuests()
  freePlay()
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(LEFT_ALONE_EVENT))
}
