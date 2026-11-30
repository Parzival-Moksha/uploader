// ░▒▓ THREAD ANCHOR — where the owner was in an agent's thread, kept across a reload ▓▒░
// The owner (2026-11-24, through Debugger and Anorak): after a reload he is back where he was, the panel that was open
// opens again (Debugger's reload-resume.ts), and its thread is where it was (this). Kept per agent in this tab's
// sessionStorage, for 3 hours: the entry at the top of the view and how far below the top it was; at the newest
// line nothing is kept (the thread opens at the newest, as always). The session view saves while it scrolls and,
// when it mounts, loads older history until that entry is there and scrolls to it.

const KEY = 'oasis.village.threadAnchor.v1'
const KEEP_MS = 3 * 3600_000

export interface ThreadAnchor {
  /** The thread item's key (data-thread-key). */
  key: string
  /** Its top, in pixels below the top of the thread's view. */
  offset: number
  at: number
  /**
   * The transcript line (its byte offset) its first entry came from, when it came from history. A history entry's key
   * carries the start of the piece it was loaded in, and after a reload the pieces start elsewhere (the transcript has
   * grown), so the key is not found again; the line is (28 Nov: put back only on tool cards, else 12 pieces loaded
   * for nothing).
   */
  line?: number
}

/** The key the kept place has in this thread now: found by its transcript line when it has one, else its own key. */
export function anchorKeyNow(anchor: ThreadAnchor, log: ReadonlyArray<{ key: string; at?: number }>): string {
  if (typeof anchor.line === 'number') {
    const entry = log.find(e => e.at === anchor.line)
    if (entry) return entry.key
  }
  return anchor.key
}

function readAll(): Record<string, ThreadAnchor> {
  try {
    const raw = window.sessionStorage.getItem(KEY)
    const data = raw ? JSON.parse(raw) as Record<string, ThreadAnchor> : {}
    return data && typeof data === 'object' ? data : {}
  } catch {
    return {}
  }
}

function writeAll(data: Record<string, ThreadAnchor>): void {
  try { window.sessionStorage.setItem(KEY, JSON.stringify(data)) } catch { /* storage full or blocked */ }
}

/**
 * The first time this page opens an agent's thread (after a reload: the owner's case) a kept place is put back however
 * far up it is; later opens (E again, F) put it back only if it is among the groups already drawn. Putting back a
 * place far up draws everything below it: on the ASI Piller's history scrolled to its start, every later E drew 1,002
 * groups, 20,705 page elements and 1-2 s of long frames (Debugger, 28 Nov, a built page with copies).
 */
const openedThisPage = new Set<string>()
export function firstOpenThisPage(agentId: string): boolean {
  if (openedThisPage.has(agentId)) return false
  openedThisPage.add(agentId)
  return true
}

export function readThreadAnchor(agentId: string, now = Date.now()): ThreadAnchor | null {
  const anchor = readAll()[agentId]
  if (!anchor || typeof anchor.key !== 'string' || now - anchor.at > KEEP_MS) return null
  return anchor
}

/** null: at the newest line (nothing to keep). */
export function writeThreadAnchor(agentId: string, anchor: ThreadAnchor | null): void {
  const all = readAll()
  if (anchor) all[agentId] = anchor
  else delete all[agentId]
  writeAll(all)
}

/**
 * The anchor of a column-reverse thread as it stands: null at the newest (scrollTop counts from the bottom, 0 is the
 * newest), else the first item whose bottom is below the view's top.
 */
export function anchorOf(scroller: HTMLElement, now = Date.now()): ThreadAnchor | null {
  if (scroller.scrollTop > -8) return null
  const top = scroller.getBoundingClientRect().top
  for (const el of scroller.querySelectorAll<HTMLElement>('[data-thread-key]')) {
    const box = el.getBoundingClientRect()
    if (box.bottom > top + 1) return { key: el.dataset.threadKey || '', offset: Math.round(box.top - top), at: now }
  }
  return null
}

/** Scroll so the anchored item sits where it was. False when it is not in the thread (yet). */
export function scrollToAnchor(scroller: HTMLElement, anchor: ThreadAnchor): boolean {
  // A folded tool run ("run:<its first call>") gets another key when older calls join it: its first call is still in
  // whichever group holds it now (data-thread-entries, AgentSessionView).
  const entry = anchor.key.startsWith('run:') ? anchor.key.slice(4) : anchor.key
  const el = scroller.querySelector<HTMLElement>(`[data-thread-key="${CSS.escape(anchor.key)}"]`)
    ?? scroller.querySelector<HTMLElement>(`[data-thread-entries~="${CSS.escape(entry)}"]`)
  if (!el) return false
  const top = scroller.getBoundingClientRect().top
  scroller.scrollTop += el.getBoundingClientRect().top - top - anchor.offset
  return true
}
