// The body you wore last time in this browser, so a page starts loading yours at once. Before, every page first fetched and
// read the default body (5.4 MB) and only then yours, 0.3 to 0.8 s later (Perf, 28 Dec). The profile still has the last word.

const KEY = 'oasis-own-body'

export function rememberedOwnBody(): string | null {
  try { return (typeof window !== 'undefined' && window.localStorage.getItem(KEY)) || null } catch { return null }
}

export function rememberOwnBody(url: string): void {
  try { window.localStorage.setItem(KEY, url) } catch { /* no storage (private window): the next page starts with the default */ }
}
