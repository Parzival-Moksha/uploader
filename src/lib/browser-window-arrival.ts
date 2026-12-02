// ░▒▓ A BROWSER WINDOW JUST PLACED — the owner, 1 Dec (the demo's first minute): "if I select browser and put it down
// somewhere... I automatically zoom into it... with the cursor already blinking in the address bar... the same behaviour
// in the deployed Oasis and the local Oasis", as pressing E next to one. Only for the person who placed it (the store's
// addAgentWindow is his own placement; a window an agent or another viewer places arrives by world event and is left
// alone). The store focuses the window as E does; this hands its address bar the cursor once the window is drawn. ▓▒░

export const BROWSER_ADDRESS_FOCUS_EVENT = 'oasis:browser-address-focus'
/** A window takes the cursor only this long after it was placed (it may take a moment to be drawn). */
export const BROWSER_ARRIVAL_MS = 10_000
/** The zoom waits for the placing click to finish (placement hands the keys back first). */
export const BROWSER_FOCUS_DELAY_MS = 300

let pending: { id: string; until: number } | null = null

/** He placed this browser window: its address bar is owed the cursor. */
export function markPlacedBrowserWindow(id: string, now = Date.now()): void {
  pending = { id, until: now + BROWSER_ARRIVAL_MS }
}

/** The window asks once it is drawn: true (once) when it is the one he just placed. */
export function takePlacedBrowserWindow(id: string, now = Date.now()): boolean {
  if (!pending || pending.id !== id) return false
  const fresh = now <= pending.until
  pending = null
  return fresh
}

/** Tests only. */
export function resetBrowserWindowArrival(): void {
  pending = null
}
