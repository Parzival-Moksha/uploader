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
export const NOTICE_TOAST_MAX = 12
// Every notice shows first as a card for about eight seconds, then rests in the Agents list (Anorak, 3 Dec).
export const NOTICE_TOAST_MS = 8000

/** What waited while Film mode was on, as one card. */
export const HELD_NOTICES_FROM = 'While you were filming'

interface State { log: NoticeEntry[]; cards: NoticeEntry[]; toasts: NoticeEntry[]; toast: NoticeEntry | null; unread: number; seq: number }

let state: State = { log: [], cards: [], toasts: [], toast: null, unread: 0, seq: 0 }
/** Film mode: toasts keep instead of passing (no clock runs in the view), up to the length of the log. */
let held = false
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(fn => fn())

export function getNotices(): State { return state }
export function subscribeNotices(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn) } }

/** Red is always a card; anything marked sticky too. */
export function isSticky(tone: NoticeTone, opts: NoticeOptions = {}): boolean {
  return opts.sticky ?? tone === 'error'
}

function appendToast(existing: readonly NoticeEntry[], entry: NoticeEntry): NoticeEntry[] {
  // The same message twice counts once (Anorakdev, 28 Dec): refresh it in place without duplicating.
  const sameIdx = existing.findIndex(t => t.message === entry.message && t.from === entry.from)
  if (sameIdx >= 0) {
    const next = [...existing]
    next[sameIdx] = entry
    return next
  }
  const next = [...existing, entry]
  const max = held ? NOTICE_LOG_MAX : NOTICE_TOAST_MAX
  return next.length > max ? next.slice(-max) : next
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
    const toasts = appendToast(state.toasts, entry)
    state = { ...state, toasts, toast: entry, seq: entry.id }
    emit()
    return entry
  }
  const toasts = entry.sticky ? state.toasts : appendToast(state.toasts, entry)
  state = {
    log: [entry, ...state.log].slice(0, NOTICE_LOG_MAX),
    cards: entry.sticky ? [...state.cards.filter(card => !stale.includes(card)), entry] : state.cards,
    toasts,
    toast: toasts[toasts.length - 1] ?? null,
    unread: state.unread + 1,
    seq: entry.id,
  }
  emit()
  return entry
}

/**
 * Film mode on / off. While it is on nothing passes unread. At its end one toast shows as always; several come as one card
 * with a line each (shown one after another over each other, only the last would be read). They are in the log already.
 */
export function holdNotices(on: boolean, now = Date.now()): void {
  if (held === on) return
  held = on
  if (on || state.toasts.length < 2) return
  const tone: NoticeTone = state.toasts.some(t => t.tone === 'error') ? 'error' : state.toasts.some(t => t.tone === 'warn') ? 'warn' : 'info'
  const message = state.toasts.map(t => (t.from ? `${t.from}: ${t.message}` : t.message)).join('\n')
  const card: NoticeEntry = { id: state.seq + 1, message, tone, from: HELD_NOTICES_FROM, at: now, sticky: true }
  state = { ...state, cards: [...state.cards, card], toasts: [], toast: null, seq: card.id }
  emit()
}

/** OK on a card. */
export function dismissCard(id: number): void {
  if (!state.cards.some(c => c.id === id)) return
  state = { ...state, cards: state.cards.filter(c => c.id !== id) }
  emit()
}

/** The toast's time is up (removes that entry from the queue). */
export function clearToast(id: number): void {
  if (!state.toasts.some(t => t.id === id) && state.toast?.id !== id) return
  const toasts = state.toasts.filter(t => t.id !== id)
  state = { ...state, toasts, toast: toasts[toasts.length - 1] ?? null }
  emit()
}

/** The bell was opened: everything in the log counts as read. */
export function markNoticesRead(): void {
  if (!state.unread) return
  state = { ...state, unread: 0 }
  emit()
}

export interface PhoneXpLaneState {
  active: boolean
  waiting: number
}

let phoneXpLane: PhoneXpLaneState = { active: false, waiting: 0 }
const phoneXpLaneListeners = new Set<() => void>()
function emitPhoneXpLane() { for (const fn of phoneXpLaneListeners) fn() }

/** Coordinate the single fixed bottom notice lane on upright portrait phones between ProfileChangeToast and GlobalNotice. */
export function setPhoneXpLaneState(active: boolean, waiting: number): void {
  const nextWaiting = active ? Math.max(0, waiting) : 0
  if (phoneXpLane.active === active && phoneXpLane.waiting === nextWaiting) return
  phoneXpLane = { active, waiting: nextWaiting }
  emitPhoneXpLane()
}

export function getPhoneXpLaneState(): PhoneXpLaneState { return phoneXpLane }

export function subscribePhoneXpLane(fn: () => void): () => void {
  phoneXpLaneListeners.add(fn)
  return () => { phoneXpLaneListeners.delete(fn) }
}

export function resetNoticesForTests(): void {
  state = { log: [], cards: [], toasts: [], toast: null, unread: 0, seq: 0 }
  phoneXpLane = { active: false, waiting: 0 }
  held = false
}
