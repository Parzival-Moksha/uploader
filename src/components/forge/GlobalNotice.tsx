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
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { KitButton, useKitStyle } from '@/components/ui-kit'
import { useFilmMode } from '@/lib/film-mode'
import { getLayersVersion, subscribeLayers, topmostLayer } from '@/lib/ui-kit/layers'
import { PHONE_CONNECTION_WARNING_CLEAR_VAR, PHONE_TOP_RIGHT_CLEAR_FALLBACK_PX, PHONE_TOP_RIGHT_CLEAR_VAR } from '@/lib/map/phone-top-clear'
import {
  NOTICE_TOAST_MS,
  clearToast,
  dismissCard,
  getNotices,
  getPhoneXpLaneState,
  holdNotices,
  markNoticesRead,
  pushNotice,
  subscribeNotices,
  subscribePhoneXpLane,
  type NoticeEntry,
  type NoticeOptions,
  type NoticeTone,
} from '@/lib/notices'

export type { NoticeTone } from '@/lib/notices'

export type NoticePlacement = 'desktop' | 'phone-world' | 'phone-menu'

/**
 * Decide where global notices sit: desktop & landscape phones stay unchanged;
 * upright phones use the free right-of-rail lane in the world (clearing left rail,
 * Fullscreen/FPS/ProfilePill, and bottom joystick/buttons) or dock as a single compact
 * bar at the bottom edge of an open menu so nothing above ever shifts or is covered.
 */
export function resolveNoticePlacement(input: { uprightPhone: boolean; overlayLayer: string | null }): NoticePlacement {
  if (!input.uprightPhone) return 'desktop'
  if (input.overlayLayer && input.overlayLayer !== 'world' && input.overlayLayer !== 'hud') return 'phone-menu'
  return 'phone-world'
}

function useUprightPhone(): boolean {
  return useSyncExternalStore(
    fn => {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
      const mq = window.matchMedia('(max-width: 700px) and (orientation: portrait)')
      mq.addEventListener('change', fn)
      return () => mq.removeEventListener('change', fn)
    },
    () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 700px) and (orientation: portrait)').matches
      : false),
    () => false,
  )
}

// Portrait-phone notice layout needs no menu-resizing CSS: menus keep a constant viewport height so scrollTop never clamps on expiry.

export type PhoneMenuDockPosition = { mode: 'under-panel'; top: number } | { mode: 'bottom-edge'; top: null }

/**
 * Decide whether a docked phone-menu notice sits straight under the active panel (when there is
 * clear room above the mobile bottom controls, e.g. a short World menu) or at the bottom edge.
 */
export function resolvePhoneMenuDockPosition(input: {
  panelBottom: number | null
  barHeight: number
  viewportHeight: number
  bottomControlsTop?: number | null
  gap?: number
}): PhoneMenuDockPosition {
  const gap = input.gap ?? 8
  if (input.panelBottom === null || input.barHeight <= 0 || input.viewportHeight <= 0) {
    return { mode: 'bottom-edge', top: null }
  }
  const candidateTop = Math.round(input.panelBottom + gap)
  const floor = Math.min(
    input.viewportHeight - gap,
    typeof input.bottomControlsTop === 'number' && input.bottomControlsTop > 0
      ? input.bottomControlsTop - gap
      : input.viewportHeight - gap,
  )
  if (candidateTop + input.barHeight <= floor && input.panelBottom < input.viewportHeight - input.barHeight - gap * 3) {
    return { mode: 'under-panel', top: candidateTop }
  }
  return { mode: 'bottom-edge', top: null }
}

function findActivePhoneMenuPanel(layerId: string | null): HTMLElement | null {
  if (typeof document === 'undefined') return null
  const byLayer: Record<string, string> = {
    'world-menu': '[data-ui-panel="world-menu"]',
    'character-menu': '[data-ui-panel="character-menu"]',
    spellbook: '[data-spellbook-menu-panel]',
    settings: '[data-rail-menu="settings"]',
  }
  if (layerId && byLayer[layerId]) {
    const exact = document.querySelector<HTMLElement>(byLayer[layerId])
    if (exact && exact.getBoundingClientRect().height > 0) return exact
  }
  for (const sel of Object.values(byLayer)) {
    const el = document.querySelector<HTMLElement>(sel)
    if (el && el.getBoundingClientRect().height > 0) return el
  }
  return null
}

function findPhoneBottomControlsTop(viewportHeight: number): number | null {
  if (typeof document === 'undefined') return null
  let minTop: number | null = null
  const nodes = document.querySelectorAll<HTMLElement>('[data-mobile-joystick], [data-mobile-stack], [data-mobile-transform-bar], .mab:not([data-mobile-fullscreen])')
  for (const el of nodes) {
    const r = el.getBoundingClientRect()
    if (r.width <= 0 || r.height <= 0 || r.top < viewportHeight * 0.4) continue
    if (minTop === null || r.top < minTop) minTop = Math.floor(r.top)
  }
  return minTop
}

/** Slice active notices for upright phones: in the world at most 2 at a time (rest wait their turn); with an open menu, 1 at a time with a +N waiting count. */
export function selectPhoneVisibleNotices(
  placement: NoticePlacement,
  cards: readonly NoticeEntry[],
  toasts: readonly NoticeEntry[],
  xpLaneActive = false,
  xpWaitingCount = 0,
): { visibleCards: NoticeEntry[]; visibleToasts: NoticeEntry[]; waitingCount: number } {
  if (placement === 'phone-menu') {
    if (cards.length > 0) {
      return {
        visibleCards: [cards[cards.length - 1]],
        visibleToasts: [],
        waitingCount: (cards.length - 1) + toasts.length + xpWaitingCount,
      }
    }
    if (xpLaneActive) {
      // ProfileChangeToast currently owns the shared bottom notice lane; global toasts wait their turn without expiring.
      return { visibleCards: [], visibleToasts: [], waitingCount: toasts.length }
    }
    if (toasts.length > 0) {
      return {
        visibleCards: [],
        visibleToasts: [toasts[0]],
        waitingCount: toasts.length - 1,
      }
    }
    return { visibleCards: [], visibleToasts: [], waitingCount: 0 }
  }
  // phone-world: at most 2 items visible at once (sticky cards take priority, then queued toasts); the rest wait their turn.
  const visibleCards = cards.slice(-2)
  const slotsLeft = Math.max(0, 2 - visibleCards.length)
  const visibleToasts = toasts.slice(0, slotsLeft)
  const waitingCount = Math.max(0, (cards.length - visibleCards.length) + (toasts.length - visibleToasts.length))
  return { visibleCards, visibleToasts, waitingCount }
}

const TONE: Record<NoticeTone, { color: string; word: string }> = {
  error: { color: '#fb7185', word: 'Problem' },
  warn: { color: '#fbbf24', word: 'Heads-up' },
  info: { color: '#67e8f9', word: 'Note' },
}

const PARCHMENT_TONE_COLOR: Record<NoticeTone, string> = {
  error: '#9b1c2c',
  warn: '#8a4f00',
  info: '#0e6073',
}

export interface PhoneNoteSurface {
  background: string
  backgroundClip?: 'padding-box' | 'border-box'
  toneColor: string
  textClass: string
  timeClass: string
  badgeClass: string
}

/** Opaque, kit-matched surface for free-standing upright-phone notes so text reads cleanly over bright sky, snow, sand, and night. */
export function phoneNoteSurface(kit: string, tone: NoticeTone): PhoneNoteSurface {
  if (kit === 'parchment') {
    return {
      background: 'rgba(248,238,210,0.96)',
      backgroundClip: 'padding-box',
      toneColor: PARCHMENT_TONE_COLOR[tone],
      textClass: 'text-[#2b1d0d]',
      timeClass: 'text-[#5d3a10]/80',
      badgeClass: 'border-[#6b4a1e]/40 bg-[#6b4a1e]/15 text-[#34230f]',
    }
  }
  if (kit === 'forged') {
    return {
      background: 'linear-gradient(180deg, rgba(12,14,22,0.96), rgba(10,12,18,0.97)) 3px 7.5px / calc(100% - 6.25px) calc(100% - 11px) no-repeat border-box',
      toneColor: TONE[tone].color,
      textClass: 'text-white/95',
      timeClass: 'text-white/60',
      badgeClass: 'border-white/25 bg-black/50 text-white/85',
    }
  }
  if (kit === 'terminal') {
    return {
      background: 'rgba(5,11,7,0.97)',
      toneColor: TONE[tone].color,
      textClass: 'text-[#b8f8c8]',
      timeClass: 'text-[#86efac]/75',
      badgeClass: 'border-[#22c55e]/55 bg-[#07140c] text-[#86efac]',
    }
  }
  return {
    background: 'rgba(12,14,22,0.95)',
    toneColor: TONE[tone].color,
    textClass: 'text-white/95',
    timeClass: 'text-white/60',
    badgeClass: 'border-white/25 bg-black/50 text-white/85',
  }
}

/** Kit-matched readable surface for desktop notices in non-Forged themes (Forged keeps its painted plate untouched). */
export function desktopNoticeSurface(kit: string, tone: NoticeTone): PhoneNoteSurface | null {
  if (kit === 'forged') return null
  if (kit === 'glass') {
    return {
      background: 'rgba(12,20,34,0.82)',
      toneColor: TONE[tone].color,
      textClass: 'text-white/95',
      timeClass: 'text-white/65',
      badgeClass: 'border-white/25 bg-black/50 text-white/85',
    }
  }
  return phoneNoteSurface(kit, tone)
}

const clock = (at: number) => new Date(at).toTimeString().slice(0, 5)

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el) return false
  return el.isContentEditable || el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['button', 'checkbox', 'radio', 'range'].includes((el as HTMLInputElement).type))
}

function Card({ entry, kit, compactPhone = false, waitingCount = 0 }: { entry: NoticeEntry; kit: string; compactPhone?: boolean; waitingCount?: number }) {
  const tone = TONE[entry.tone]
  const surface = compactPhone ? phoneNoteSurface(kit, entry.tone) : desktopNoticeSurface(kit, entry.tone)
  const labelColor = surface ? surface.toneColor : tone.color
  return (
    <div className={`kit-panel pointer-events-auto w-full shrink-0 ${compactPhone ? 'max-h-[38dvh] overflow-hidden px-3 py-2' : 'px-4 py-3'}`} data-kit-style={kit} data-compact role="alertdialog" aria-live="assertive" data-notice-card={entry.tone}
      style={{
        ...(surface ? { background: surface.background, ...(surface.backgroundClip ? { backgroundClip: surface.backgroundClip } : {}) } : {}),
        ...(kit === 'glass' ? { WebkitBackdropFilter: 'blur(8px)', backdropFilter: 'blur(8px)' } : {}),
        borderColor: kit === 'parchment' ? `${PARCHMENT_TONE_COLOR[entry.tone]}aa` : `${tone.color}aa`,
        boxShadow: `0 14px 36px rgba(0,0,0,0.55), 0 0 24px ${tone.color}33`,
      }}>
      <div className={`flex shrink-0 items-baseline justify-between gap-2 font-black uppercase tracking-[0.14em] ${compactPhone ? 'text-[9.5px]' : 'text-[10px]'}`} style={{ color: labelColor }}>
        <span className="truncate">{tone.word}{entry.from ? ` · ${entry.from}` : ''}</span>
        <span className={`shrink-0 font-mono normal-case tracking-normal ${surface ? surface.timeClass : 'text-white/50'}`}>{clock(entry.at)}</span>
      </div>
      <div className={`whitespace-pre-wrap break-words leading-snug ${surface ? surface.textClass : 'text-white/95'} ${compactPhone ? 'mt-1 min-h-0 flex-1 overflow-y-auto text-[12.5px]' : 'mt-1.5 text-[14px]'}`}>{entry.message}</div>
      <div className={`${compactPhone ? 'mt-1.5' : 'mt-2.5'} flex shrink-0 items-center justify-end gap-2`}>
        {compactPhone && waitingCount > 0 && (
          <span data-notice-waiting-badge="" className={`rounded-full border px-1.5 py-0.5 text-[10px] font-bold leading-none ${surface ? surface.badgeClass : 'border-white/25 bg-black/50 text-white/85'}`}>
            +{waitingCount}
          </span>
        )}
        <KitButton variant="primary" onClick={() => dismissCard(entry.id)} data-notice-ok>OK</KitButton>
      </div>
    </div>
  )
}

function PhoneToastItem({ entry, kit, docked = false, waitingCount = 0 }: { entry: NoticeEntry; kit: string; docked?: boolean; waitingCount?: number }) {
  const tone = TONE[entry.tone]
  if (docked) {
    const isLight = kit === 'parchment'
    return (
      <div
        className="kit-card pointer-events-none !flex w-full shrink-0 flex-row items-center gap-2 !px-3 !py-1.5"
        data-kit-style={kit}
        style={{
          background: isLight ? 'rgba(248,238,210,0.96)' : 'rgba(12,14,22,0.95)',
          borderColor: `${tone.color}aa`,
          boxShadow: `0 6px 18px rgba(0,0,0,0.48), 0 0 14px ${tone.color}30`,
          animation: 'oasisNoticePhoneUp 180ms ease-out',
        }}
        role="status"
        data-notice-toast={entry.tone}
      >
        <span className={`min-w-0 flex-1 break-words text-[12px] leading-snug ${isLight ? 'text-[#2b1d0d]' : 'text-white/95'}`}>{entry.message}</span>
        {waitingCount > 0 && (
          <span
            data-notice-waiting-badge=""
            className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-bold leading-none ${isLight ? 'border-[#6b4a1e]/40 bg-[#6b4a1e]/15 text-[#34230f]' : 'border-white/25 bg-black/50 text-white/85'}`}
          >
            +{waitingCount}
          </span>
        )}
      </div>
    )
  }
  const surface = phoneNoteSurface(kit, entry.tone)
  return (
    <div
      className="kit-panel pointer-events-none w-full shrink-0 px-3 py-2"
      data-kit-style={kit}
      data-compact
      style={{
        background: surface.background,
        ...(surface.backgroundClip ? { backgroundClip: surface.backgroundClip } : {}),
        borderColor: `${tone.color}aa`,
        boxShadow: `0 10px 28px rgba(0,0,0,0.5), 0 0 20px ${tone.color}3a`,
        animation: 'oasisNoticePhoneIn 200ms ease-out',
      }}
      role="status"
      data-notice-toast={entry.tone}
    >
      <div className="flex items-baseline justify-between gap-2 text-[9.5px] font-black uppercase tracking-[0.14em]" style={{ color: surface.toneColor }}>
        <span className="truncate">{entry.from || tone.word}</span>
        <span className={`shrink-0 font-mono normal-case tracking-normal ${surface.timeClass}`}>{clock(entry.at)}</span>
      </div>
      <div className={`mt-0.5 break-words text-[12.5px] leading-snug ${surface.textClass}`}>{entry.message}</div>
    </div>
  )
}

/** The log of the last fifty notices, newest first, each with its time and who sent it: shown inside the Agents menu
 *  (Anorak, 2 Dec: the bell moved there; nothing stays bottom right). Hints never come here. */
export function NoticeLogList() {
  const notices = useSyncExternalStore(subscribeNotices, getNotices, getNotices)
  const kit = useKitStyle()
  const isParchment = kit === 'parchment'
  useEffect(() => { markNoticesRead() }, [notices.log.length])
  if (notices.log.length === 0) return <div className="kit-hint py-1">Nothing has happened that needs you.</div>
  return (
    <div className="flex flex-col" data-notice-log>
      {notices.log.map(entry => (
        <div key={entry.id} className={`border-t py-1.5 first:border-t-0 ${isParchment ? 'border-[#6b4423]/25' : 'border-white/10'}`} data-notice-log-entry={entry.tone}>
          <div className="flex items-baseline justify-between gap-2 text-[11px]">
            <span className="font-bold uppercase tracking-[0.12em]" style={{ color: isParchment ? PARCHMENT_TONE_COLOR[entry.tone] : TONE[entry.tone].color }}>{entry.from || TONE[entry.tone].word}</span>
            <span className={`font-mono ${isParchment ? 'text-[#5d3a10]/85' : 'text-white/45'}`}>{clock(entry.at)}</span>
          </div>
          <div className={`break-words text-[13px] leading-snug ${isParchment ? 'text-[#2b1d0d]' : 'text-white/85'}`}>{entry.message}</div>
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
  const xpLane = useSyncExternalStore(subscribePhoneXpLane, getPhoneXpLaneState, getPhoneXpLaneState)
  const layersVersion = useSyncExternalStore(subscribeLayers, getLayersVersion, () => 0)
  const uprightPhone = useUprightPhone()
  const kit = useKitStyle()
  const [mounted, setMounted] = useState(false)
  const [menuDockPos, setMenuDockPos] = useState<PhoneMenuDockPosition>({ mode: 'bottom-edge', top: null })
  const phoneStackRef = useRef<HTMLDivElement>(null)
  const toastTimersRef = useRef<Map<number, number>>(new Map())
  useEffect(() => setMounted(true), [])
  // Film mode hides these (globals.css); their clocks stop, so what arrives meanwhile is there to read afterwards.
  const filming = useFilmMode()
  useLayoutEffect(() => { holdNotices(filming) }, [filming])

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

  const activeToasts = notices.toasts
  const shownCards = notices.cards.slice(-3)
  const hidden = notices.cards.length - shownCards.length
  const topLayer = layersVersion >= 0 ? topmostLayer() : null
  const overlayLayer = topLayer?.layer ?? null
  const topLayerId = topLayer?.id ?? null
  const placement = resolveNoticePlacement({ uprightPhone, overlayLayer })
  const phoneSelection = selectPhoneVisibleNotices(placement, notices.cards, activeToasts, xpLane.active, xpLane.waiting)
  const hasPhoneNotices = phoneSelection.visibleCards.length > 0 || phoneSelection.visibleToasts.length > 0
  const dockActive = mounted && placement === 'phone-menu' && hasPhoneNotices

  // Only currently visible toasts count down on upright phones, so waiting toasts keep their full read time once shown.
  const timedToasts = placement === 'desktop' ? activeToasts : phoneSelection.visibleToasts
  useEffect(() => {
    const timers = toastTimersRef.current
    const liveIds = new Set(filming ? [] : timedToasts.map(entry => entry.id))
    for (const [id, handle] of timers.entries()) {
      if (!liveIds.has(id)) {
        window.clearTimeout(handle)
        timers.delete(id)
      }
    }
    if (filming) return
    for (const entry of timedToasts) {
      if (!timers.has(entry.id)) {
        timers.set(entry.id, window.setTimeout(() => {
          timers.delete(entry.id)
          clearToast(entry.id)
        }, NOTICE_TOAST_MS))
      }
    }
  }, [timedToasts, filming])
  useEffect(() => {
    const timers = toastTimersRef.current
    return () => {
      for (const handle of timers.values()) window.clearTimeout(handle)
      timers.clear()
    }
  }, [])

  // Enter is OK on the newest card, unless he is typing somewhere.
  const newest = notices.cards[notices.cards.length - 1]
  useEffect(() => {
    if (!newest || filming) return // never OK a card nobody sees
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || event.repeat || isTyping(event.target)) return
      event.preventDefault()
      event.stopImmediatePropagation()
      dismissCard(newest.id)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [newest, filming])

  // While an upright-phone menu is open, place the bar straight under a short panel (e.g. World) when there is free
  // room above the mobile bottom controls; otherwise sit in the fixed bottom notice lane outside the menu scroller
  // without resizing any menu height, so controls and scrollTop stay at 0 px at top, middle, and bottom.
  useLayoutEffect(() => {
    if (typeof document === 'undefined') return
    if (!dockActive || topLayerId === 'character-menu') {
      setMenuDockPos(prev => (prev.mode === 'bottom-edge' && prev.top === null ? prev : { mode: 'bottom-edge', top: null }))
      return
    }
    const el = phoneStackRef.current
    const panelEl = findActivePhoneMenuPanel(topLayerId)
    const sync = () => {
      const h = el ? Math.ceil(el.getBoundingClientRect().height) : 0
      if (h <= 0) return
      const panelRect = panelEl ? panelEl.getBoundingClientRect() : null
      const panelBottom = panelRect && panelRect.height > 0 ? panelRect.bottom : null
      const bottomControlsTop = findPhoneBottomControlsTop(window.innerHeight)
      const nextPos = resolvePhoneMenuDockPosition({
        panelBottom,
        barHeight: h,
        viewportHeight: window.innerHeight,
        bottomControlsTop,
      })
      setMenuDockPos(prev => (prev.mode === nextPos.mode && prev.top === nextPos.top ? prev : nextPos))
    }
    sync()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(sync) : null
    if (observer && el) observer.observe(el)
    if (observer && panelEl) observer.observe(panelEl)
    window.addEventListener('resize', sync)
    return () => {
      window.removeEventListener('resize', sync)
      observer?.disconnect()
    }
  }, [dockActive, topLayerId, phoneSelection.visibleCards.length, phoneSelection.visibleToasts.length, phoneSelection.waitingCount])

  if (!mounted || typeof document === 'undefined') return null
  const toast = notices.toast

  if (placement !== 'desktop') {
    if (!hasPhoneNotices) return null
    const inMenu = placement === 'phone-menu'
    const menuMaxHeight = phoneSelection.visibleCards.length > 0 ? '40dvh' : '26dvh'
    const menuStyle = menuDockPos.mode === 'under-panel' && menuDockPos.top !== null
      ? {
          zIndex: 'calc(var(--z-notice) + 20)',
          top: `${menuDockPos.top}px`,
          maxHeight: menuMaxHeight,
        }
      : {
          zIndex: 'calc(var(--z-notice) + 20)',
          bottom: 'max(8px, env(safe-area-inset-bottom, 0px))',
          maxHeight: menuMaxHeight,
        }
    return createPortal(
      <>
        <style>{`@keyframes oasisNoticePhoneIn { 0% { opacity: 0; transform: translateY(-6px) scale(0.97); } 100% { opacity: 1; transform: none; } }@keyframes oasisNoticePhoneUp { 0% { opacity: 0; transform: translateY(6px) scale(0.97); } 100% { opacity: 1; transform: none; } }`}</style>
        <div
          ref={phoneStackRef}
          data-notice-phone-stack={inMenu ? 'menu' : 'world'}
          data-notice-phone-dock-mode={inMenu ? menuDockPos.mode : undefined}
          className={inMenu
            ? 'pointer-events-none fixed left-2 right-2 flex flex-col gap-1.5'
            : 'pointer-events-none fixed left-[120px] right-2 flex flex-col gap-1.5 overflow-y-auto'}
          style={inMenu
            ? menuStyle
            : {
                zIndex: 'calc(var(--z-notice) + 20)',
                top: `max(calc(var(${PHONE_TOP_RIGHT_CLEAR_VAR}, ${PHONE_TOP_RIGHT_CLEAR_FALLBACK_PX}px) + 26px + var(--oasis-profile-pill, 0px)), var(${PHONE_CONNECTION_WARNING_CLEAR_VAR}, 0px))`,
                maxHeight: `calc(100dvh - 210px - max(calc(var(${PHONE_TOP_RIGHT_CLEAR_VAR}, ${PHONE_TOP_RIGHT_CLEAR_FALLBACK_PX}px) + 26px + var(--oasis-profile-pill, 0px)), var(${PHONE_CONNECTION_WARNING_CLEAR_VAR}, 0px)))`,
              }}
        >
          {phoneSelection.visibleCards.map(entry => (
            <Card key={entry.id} entry={entry} kit={kit} compactPhone waitingCount={inMenu ? phoneSelection.waitingCount : 0} />
          ))}
          {phoneSelection.visibleToasts.map(entry => (
            <PhoneToastItem key={entry.id} entry={entry} kit={kit} docked={inMenu} waitingCount={inMenu ? phoneSelection.waitingCount : 0} />
          ))}
          {!inMenu && phoneSelection.waitingCount > 0 && (
            <div data-notice-waiting-badge="" className="self-end rounded-full border border-white/20 bg-black/70 px-2 py-0.5 text-[10px] font-bold leading-none text-white/85">
              +{phoneSelection.waitingCount} waiting
            </div>
          )}
        </div>
      </>,
      document.body,
    )
  }

  return createPortal(
    <>
      {shownCards.length > 0 && (
        <div className="pointer-events-none fixed left-1/2 top-[22%] flex w-[min(440px,calc(100vw-1.5rem))] -translate-x-1/2 flex-col gap-2 max-[700px]:top-[14%]" style={{ zIndex: 'calc(var(--z-notice) + 20)', top: `max(22%, var(${PHONE_CONNECTION_WARNING_CLEAR_VAR}, 0px))` }} data-notice-cards>
          {hidden > 0 && <div className="self-center rounded bg-black/70 px-2 py-0.5 text-[10.5px] text-white/70">+{hidden} more under these</div>}
          {shownCards.map(entry => <Card key={entry.id} entry={entry} kit={kit} />)}
        </div>
      )}
      {/* Every notice shows first here: a small card top centre, in front of every panel, for about eight seconds, then
          it rests in the Agents list (the owner, 3 Dec: 'the notices are supposed to appear in front of me... I need to
          see them'). Below the recording card's place. */}
      {toast && (() => {
        const toastSurface = desktopNoticeSurface(kit, toast.tone)
        return (
          <div key={toast.id} className="kit-panel pointer-events-none fixed left-1/2 top-[168px] w-max max-w-[min(520px,90vw)] -translate-x-1/2 px-4 py-2.5 max-[700px]:top-[12%]"
            data-kit-style={kit} data-compact
            style={{
              zIndex: 'calc(var(--z-notice) + 10)',
              top: `max(168px, var(${PHONE_CONNECTION_WARNING_CLEAR_VAR}, 0px))`,
              ...(toastSurface ? { background: toastSurface.background, ...(toastSurface.backgroundClip ? { backgroundClip: toastSurface.backgroundClip } : {}) } : {}),
              ...(kit === 'glass' ? { WebkitBackdropFilter: 'blur(8px)', backdropFilter: 'blur(8px)' } : {}),
              borderColor: kit === 'parchment' ? `${PARCHMENT_TONE_COLOR[toast.tone]}aa` : `${TONE[toast.tone].color}aa`,
              boxShadow: `0 12px 36px rgba(0,0,0,0.55), 0 0 26px ${TONE[toast.tone].color}44`,
              animation: 'oasisNoticeIn 220ms ease-out',
            }}
            role="status" data-notice-toast={toast.tone}>
            <div className="flex items-baseline justify-between gap-4 text-[10.5px] font-black uppercase tracking-[0.16em]" style={{ color: toastSurface ? toastSurface.toneColor : TONE[toast.tone].color }}>
              <span>{toast.from || TONE[toast.tone].word}</span>
              <span className={`font-mono normal-case tracking-normal ${toastSurface ? toastSurface.timeClass : 'text-white/45'}`}>{clock(toast.at)}</span>
            </div>
            <div className={`mt-1 text-[14px] leading-snug ${toastSurface ? toastSurface.textClass : 'text-white/95'}`}>{toast.message}</div>
          </div>
        )
      })()}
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
