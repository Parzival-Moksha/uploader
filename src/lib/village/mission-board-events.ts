export const NOW_CHANGED = 'oasis:now-changed'

/** Tell every Now list to read again (after an answer, a start, an end). */
export function nowChanged(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(NOW_CHANGED))
}
