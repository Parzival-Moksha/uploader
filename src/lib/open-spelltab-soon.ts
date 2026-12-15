// ░▒▓ OPEN A SPELL WINDOW ON THE NEXT TICK, UNLESS IT IS CLOSED FIRST ▓▒░
// Scene opens a spell's window one tick after the cast, so the panels React is about to show are mounted and hear it.
// A close in between (Next spell, Free play, a placement starting) used to miss that window, which then opened over
// whatever came next (Merge Kid, 11 Dec: Portal Craft over the new three cards). 'oasis:close-spelltabs' now takes the
// waiting open with it, whichever of the two callbacks would have run first.

let waiting: ReturnType<typeof setTimeout> | null = null

function dropWaiting(): void {
  if (waiting !== null) clearTimeout(waiting)
  waiting = null
  window.removeEventListener('oasis:close-spelltabs', dropWaiting)
}

/** Fires 'oasis:open-spelltab' for this spell on the next tick; a close before that cancels it, a newer open replaces it. */
export function openSpelltabSoon(spellId: string): void {
  dropWaiting()
  window.addEventListener('oasis:close-spelltabs', dropWaiting)
  waiting = setTimeout(() => {
    dropWaiting()
    window.dispatchEvent(new CustomEvent('oasis:open-spelltab', { detail: { spellId } }))
  }, 0)
}
