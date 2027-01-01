// Bloom while a slide deck is on screen.
// The saved Graphics switch is an input. This module never writes it.
// A deck draws with bloom off until the player flips Bloom during that visit.
// The flip belongs to the displayed deck. The next deck does not inherit it.
// Leaving the decks drops every flip, so other worlds keep the saved switch.

type Listener = () => void

let deckOn = false
/** The deck whose picture is committed. Null when the visit was published without a name. */
let deckId: string | null = null
/** A visit that was published with no name. Named decks never read this. */
let anonHand: boolean | null = null
const hands = new Map<string, boolean>()
const listeners = new Set<Listener>()

function emit(): void {
  for (const listener of listeners) listener()
}

/** Saved bloom when no deck is up. While a deck is up: the hand flip, or off. */
export function deckBloomOn(deckOnScreen: boolean, savedBloom: boolean, handChoice: boolean | null): boolean {
  if (!deckOnScreen) return savedBloom
  return handChoice ?? false
}

/** The bloom pass Scene draws: the deck rule, then the saver cap. */
export function bloomDrawn(deckOnScreen: boolean, savedBloom: boolean, handChoice: boolean | null, capsBloom: boolean): boolean {
  return deckBloomOn(deckOnScreen, savedBloom, handChoice) && capsBloom
}

/** The world the picture is showing. A view uses the visited world, otherwise the active one. */
export function displayedDeckId(state: {
  isViewMode?: boolean
  viewingWorldId?: string | null
  activeWorldId?: string | null
}): string | null {
  const id = state.isViewMode ? (state.viewingWorldId || state.activeWorldId) : state.activeWorldId
  return typeof id === 'string' && id.length > 0 ? id : null
}

export function getDeckOnScreen(): boolean {
  return deckOn
}

/**
 * The flip stored for one deck. No argument: the deck published as on screen.
 * A named read returns only that deck's flip, never another's.
 */
export function getDeckBloomHand(identity?: string | null): boolean | null {
  if (!deckOn) return null
  if (identity === undefined) return deckId == null ? anonHand : (hands.get(deckId) ?? null)
  if (identity == null || identity.length === 0) return null
  return hands.get(identity) ?? null
}

/** Publish whether a deck is on screen, and which deck the picture is. Leaving drops every flip. */
export function setDeckOnScreen(next: boolean, identity?: string | null): void {
  const id = next && typeof identity === 'string' && identity.length > 0 ? identity : null
  const same = deckOn === next && (next ? deckId === id : deckId == null)
  const leftover = !next && (anonHand !== null || hands.size > 0)
  if (same && !leftover) return
  deckOn = next
  if (!next) {
    deckId = null
    anonHand = null
    hands.clear()
  } else {
    // The flip expires with the visit. Returning to the same deck is a new visit.
    if (deckId !== id) {
      if (deckId) hands.delete(deckId)
      else anonHand = null
    }
    deckId = id
  }
  emit()
}

/** Record a flip for the deck on screen. A flip with no deck on screen is ignored. */
export function setDeckBloomHand(next: boolean | null): void {
  if (!deckOn && next !== null) return
  if (deckId == null) {
    if (anonHand === next) return
    anonHand = next
    emit()
    return
  }
  const prev = hands.get(deckId) ?? null
  if (prev === next) return
  if (next == null) hands.delete(deckId)
  else hands.set(deckId, next)
  emit()
}

export function subscribeDeckBloom(listener: Listener): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
