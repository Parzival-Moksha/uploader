'use client'

// ░▒▓ NOTICES — cards that stay, toasts that pass, a bell with the log (Hipster; the store: src/lib/notices.ts) ▓▒░
// The owner, 1 Dec: red notices vanished after three seconds, half behind the agent panel. Now everything here is drawn
// straight on the page (a portal to <body>, on the notice layer), so no panel can cover it:
//   - a notice that matters (red, or sticky: an agent or the engine wants him to read it) is a card in the middle that
//     stays until OK (the button, or Enter when he is not typing); several stack;
//   - passing chatter is a small toast for six seconds;
//   - the log of the last fifty (time and sender) lives in the Agents menu, its count on the Agents button (Anorak,
//     2 Dec: the bell bottom right was 'the ugliest possible position'). Hints (key help, 'done') never enter it.
// Anyone fires `showNotice(message, tone?, { from?, sticky? })`, or the window event `oasis:notice`.

import { useIsHostedOasis } from '@/lib/oasis-mode-client'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { KitButton, useKitStyle } from '@/components/ui-kit'
import { useLayer } from '@/lib/ui-kit/layers'
import {
  NOTICE_TOAST_MS,
  clearToast,
  dismissCard,
  getNotices,
  markNoticesRead,
  pushNotice,
  subscribeNotices,
  type NoticeEntry,
  type NoticeOptions,
  type NoticeTone,
} from '@/lib/notices'

export type { NoticeTone } from '@/lib/notices'

const TONE: Record<NoticeTone, { color: string; word: string }> = {
  error: { color: '#fb7185', word: 'Problem' },
  warn: { color: '#fbbf24', word: 'Heads-up' },
  info: { color: '#67e8f9', word: 'Note' },
}

const clock = (at: number) => new Date(at).toTimeString().slice(0, 5)

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el) return false
  return el.isContentEditable || el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['button', 'checkbox', 'radio', 'range'].includes((el as HTMLInputElement).type))
}

function Card({ entry, kit }: { entry: NoticeEntry; kit: string }) {
  const tone = TONE[entry.tone]
  return (
    <div className="kit-panel pointer-events-auto w-full px-4 py-3" data-kit-style={kit} data-compact role="alertdialog" aria-live="assertive" data-notice-card={entry.tone}
      style={{ borderColor: `${tone.color}aa`, boxShadow: `0 18px 50px rgba(0,0,0,0.55), 0 0 30px ${tone.color}33` }}>
      <div className="flex items-baseline justify-between gap-3 text-[10px] font-black uppercase tracking-[0.16em]" style={{ color: tone.color }}>
        <span>{tone.word}{entry.from ? ` · ${entry.from}` : ''}</span>
        <span className="font-mono normal-case tracking-normal text-white/50">{clock(entry.at)}</span>
      </div>
      <div className="mt-1.5 whitespace-pre-wrap break-words text-[14px] leading-snug text-white/95">{entry.message}</div>
      <div className="mt-2.5 flex justify-end">
        <KitButton variant="primary" onClick={() => dismissCard(entry.id)} data-notice-ok>OK</KitButton>
      </div>
    </div>
  )
}

/** The log of the last fifty notices, newest first, each with its time and who sent it: shown inside the Agents menu
 *  (Anorak, 2 Dec: the bell moved there; nothing stays bottom right). Hints never come here. */
export function NoticeLogList() {
  const notices = useSyncExternalStore(subscribeNotices, getNotices, getNotices)
  useEffect(() => { markNoticesRead() }, [notices.log.length])
  if (notices.log.length === 0) return <div className="kit-hint py-1">Nothing has happened that needs you.</div>
  return (
    <div className="flex flex-col" data-notice-log>
      {notices.log.map(entry => (
        <div key={entry.id} className="border-t border-white/10 py-1.5 first:border-t-0" data-notice-log-entry={entry.tone}>
          <div className="flex items-baseline justify-between gap-2 text-[11px]">
            <span className="font-bold uppercase tracking-[0.12em]" style={{ color: TONE[entry.tone].color }}>{entry.from || TONE[entry.tone].word}</span>
            <span className="font-mono text-white/45">{clock(entry.at)}</span>
          </div>
          <div className="break-words text-[13px] leading-snug text-white/85">{entry.message}</div>
        </div>
      ))}
    </div>
  )
}

/** How many notices came since the person last looked (for the count on the Agents button). */
export function useUnreadNotices(): number {
  return useSyncExternalStore(subscribeNotices, () => getNotices().unread, () => 0)
}

export function GlobalNotice() {
  const notices = useSyncExternalStore(subscribeNotices, getNotices, getNotices)
  const kit = useKitStyle()
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  // The window event (any part of the Oasis, even before this mounted its store reader).
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent).detail || {}
      const message = typeof detail.message === 'string' ? detail.message : ''
      if (!message) return
      const tone: NoticeTone = detail.tone === 'info' || detail.tone === 'error' ? detail.tone : 'warn'
      pushNotice(message, tone, { from: typeof detail.from === 'string' ? detail.from : undefined, sticky: typeof detail.sticky === 'boolean' ? detail.sticky : undefined, hint: detail.hint === true,
        about: typeof detail.about === 'string' ? detail.about : undefined, replaces: typeof detail.replaces === 'string' ? detail.replaces : undefined })
    }
    window.addEventListener('oasis:notice', handler)
    return () => window.removeEventListener('oasis:notice', handler)
  }, [])

  // Each notice shown is kept where agents can read it (/api/notices/shown, the last fifty; local Oasis only), so when
  // he says 'I got a weird notice' an agent can look. Hints never enter the log, so they never go there either.
  const hosted = useIsHostedOasis()
  const lastPosted = useRef(0)
  const newestLogged = notices.log[0]
  useEffect(() => {
    if (hosted || !newestLogged || newestLogged.id <= lastPosted.current) return
    lastPosted.current = newestLogged.id
    const { message, tone, from, at, sticky } = newestLogged
    void fetch('/api/notices/shown', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message, tone, from, at, sticky }) }).catch(() => {})
  }, [hosted, newestLogged])

  // The toast goes after its time (NOTICE_TOAST_MS).
  const toast = notices.toast
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => clearToast(toast.id), NOTICE_TOAST_MS)
    return () => window.clearTimeout(timer)
  }, [toast])

  // Enter is OK on the newest card, unless he is typing somewhere.
  const newest = notices.cards[notices.cards.length - 1]
  useEffect(() => {
    if (!newest) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || event.repeat || isTyping(event.target)) return
      event.preventDefault()
      event.stopImmediatePropagation()
      dismissCard(newest.id)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [newest])

  if (!mounted || typeof document === 'undefined') return null
  const shownCards = notices.cards.slice(-3)
  const hidden = notices.cards.length - shownCards.length

  return createPortal(
    <>
      {shownCards.length > 0 && (
        <div className="pointer-events-none fixed left-1/2 top-[22%] flex w-[min(440px,calc(100vw-1.5rem))] -translate-x-1/2 flex-col gap-2 max-[700px]:top-[14%]" style={{ zIndex: 'calc(var(--z-notice) + 20)' }} data-notice-cards>
          {hidden > 0 && <div className="self-center rounded bg-black/70 px-2 py-0.5 text-[10.5px] text-white/70">+{hidden} more under these</div>}
          {shownCards.map(entry => <Card key={entry.id} entry={entry} kit={kit} />)}
        </div>
      )}
      {/* Every notice shows first here: a small card top centre, in front of every panel, for about eight seconds, then
          it rests in the Agents list (the owner, 3 Dec: 'the notices are supposed to appear in front of me... I need to
          see them'). Below the recording card's place. */}
      {toast && (
        <div key={toast.id} className="kit-panel pointer-events-none fixed left-1/2 top-[168px] w-max max-w-[min(520px,90vw)] -translate-x-1/2 px-4 py-2.5 max-[700px]:top-[12%]"
          data-kit-style={kit} data-compact
          style={{ zIndex: 'calc(var(--z-notice) + 10)', borderColor: `${TONE[toast.tone].color}aa`, boxShadow: `0 12px 36px rgba(0,0,0,0.55), 0 0 26px ${TONE[toast.tone].color}44`, animation: 'oasisNoticeIn 220ms ease-out' }}
          role="status" data-notice-toast={toast.tone}>
          <div className="flex items-baseline justify-between gap-4 text-[10.5px] font-black uppercase tracking-[0.16em]" style={{ color: TONE[toast.tone].color }}>
            <span>{toast.from || TONE[toast.tone].word}</span>
            <span className="font-mono normal-case tracking-normal text-white/45">{clock(toast.at)}</span>
          </div>
          <div className="mt-1 text-[14px] leading-snug text-white/95">{toast.message}</div>
        </div>
      )}
      <style>{`@keyframes oasisNoticeIn { 0% { opacity: 0; transform: translate(-50%, -8px) scale(0.96); } 100% { opacity: 1; transform: translate(-50%, 0) scale(1); } }`}</style>
    </>,
    document.body,
  )
}

/** Tell the player something. Red (or sticky: true) stays as a card until OK; the rest is a six-second toast. Both go
 *  into the log under the bell. `from`: who says it (an agent's name, 'the engine'), shown on the card and in the log. */
export function showNotice(message: string, tone: NoticeTone = 'warn', opts: NoticeOptions = {}) {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent('oasis:notice', { detail: { message, tone, ...opts } }))
}
