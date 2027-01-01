/** Leave /powerpoint for the deck that was just built. A page that cannot navigate keeps the link. */
export function openMadeDeck(url: string): boolean {
  if (typeof window === 'undefined' || !url) return false
  try {
    window.location.assign(url)
    return true
  } catch {
    return false
  }
}
