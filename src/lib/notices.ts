// ░▒▓ NOTICES — what the Oasis tells the player, kept (Hipster; Anorak, 1 Dec, from the owner's words) ▓▒░
// The owner, 1 Dec: "sometimes they are red... they just disappear after three seconds... it's behind the agent panel,
// so I cannot even read it... could we have a real notification menu? A little bell..." So:
//   - a notice that matters (red, or one marked `sticky`: an agent or the engine wants him to read it) is a CARD that
//     stays until he presses OK; several stack;
//   - passing chatter is a TOAST for six seconds;
//   - every notice goes into the LOG (the last fifty, each with its time and who sent it), opened from the bell.
// Room is left for yes / no cards later (`actions`), not built now. Pure store, no React; the view is NoticeCenter.tsx.

export type NoticeTone = 'warn' | 'info' | 'error'

export interface NoticeEntry {
  id: number
  message: string
  tone: NoticeTone
  /** Who sent it ('the engine', an agent's name, 'the microphone'…); empty: the Oasis itself. */
  from: string
  at: number
  /** A card that stays until OK (else a toast). */
  sticky: boolean
  /** What it is about, for a later notice that takes its place (NoticeOptions.replaces). */
  about?: string
}

export interface NoticeOptions {
  from?: string
  sticky?: boolean
  /** Feedback on what you just did, or which key to press: a passing toast that never enters the log or the count
   *  (Anorak, 2 Dec: the log holds notices only, things that happened). */
  hint?: boolean
  /** Names what this card is about, so a later notice can take its place. */
  about?: string
  /** The card about this no longer holds: if it still stands, this notice stands there instead, until OK. */
  replaces?: string
}

export const NOTICE_LOG_MAX = 50
// Every notice shows first as a card for about eight seconds, then rests in the Agents list (Anorak, 3 Dec).
export const NOTICE_TOAST_MS = 8000

interface State { log: NoticeEntry[]; cards: NoticeEntry[]; toast: NoticeEntry | null; unread: number; seq: number }

let state: State = { log: [], cards: [], toast: null, unread: 0, seq: 0 }
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(fn => fn())

export function getNotices(): State { return state }
export function subscribeNotices(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn) } }

/** Red is always a card; anything marked sticky too. */
export function isSticky(tone: NoticeTone, opts: NoticeOptions = {}): boolean {
  return opts.sticky ?? tone === 'error'
}

/** Add a notice. The same words from the same sender within two seconds are one notice. Returns its entry. */
export function pushNotice(message: string, tone: NoticeTone = 'warn', opts: NoticeOptions = {}, now = Date.now()): NoticeEntry | null {
  const text = message.trim()
  if (!text) return null
  const from = (opts.from || '').trim()
  const last = state.log[0]
  const stale = opts.replaces ? state.cards.filter(card => card.about === opts.replaces) : []
  // Never when it has a card to replace or is one that is replaced later: the card it stands for would stay for good.
  if (!stale.length && !opts.about && last && last.message === text && last.from === from && now - last.at < 2000) return last
  const entry: NoticeEntry = { id: state.seq + 1, message: text, tone, from, at: now, sticky: opts.hint ? false : stale.length > 0 || isSticky(tone, opts), ...(opts.about ? { about: opts.about } : {}) }
  if (opts.hint) {
    state = { ...state, toast: entry, seq: entry.id }
    emit()
    return entry
  }
  state = {
    log: [entry, ...state.log].slice(0, NOTICE_LOG_MAX),
    cards: entry.sticky ? [...state.cards.filter(card => !stale.includes(card)), entry] : state.cards,
    toast: entry.sticky ? state.toast : entry,
    unread: state.unread + 1,
    seq: entry.id,
  }
  emit()
  return entry
}

/** OK on a card. */
export function dismissCard(id: number): void {
  if (!state.cards.some(c => c.id === id)) return
  state = { ...state, cards: state.cards.filter(c => c.id !== id) }
  emit()
}

/** The toast's time is up (only if it is still that one). */
export function clearToast(id: number): void {
  if (state.toast?.id !== id) return
  state = { ...state, toast: null }
  emit()
}

/** The bell was opened: everything in the log counts as read. */
export function markNoticesRead(): void {
  if (!state.unread) return
  state = { ...state, unread: 0 }
  emit()
}

export function resetNoticesForTests(): void { state = { log: [], cards: [], toast: null, unread: 0, seq: 0 } }
