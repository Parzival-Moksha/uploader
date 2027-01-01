'use client'

// The banner that says what changing your picture or body paid (src/lib/profile-change-xp.ts). On desktop and landscape
// phones it sits over the Character menu, big and gold when XP was paid, plain when it was not, and stays four seconds.
// On upright portrait phones it portals into the single fixed bottom notice lane outside the Character panel and scroller
// (one at a time with +N if more XP or global notices wait, identical messages counted once) so nothing inside Character
// is ever covered or shifted. Owned by Hipster.

import { useEffect, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { getNotices, setPhoneXpLaneState, subscribeNotices } from '@/lib/notices'
import { useFilmMode } from '@/lib/film-mode'
import { PROFILE_CHANGE_EVENT, profileChangeWords, type ProfileChangeOutcome, type ProfileChangeWords } from '@/lib/profile-change-xp'

const SHOWN_MS = 4500
const MAX_QUEUED = 6

export type ProfileChangeBannerItem = ProfileChangeWords & { id: number }

export function appendProfileChangeItem(
  existing: readonly ProfileChangeBannerItem[],
  item: ProfileChangeBannerItem,
): ProfileChangeBannerItem[] {
  // Same message twice counts once: refresh in place instead of queueing a duplicate.
  const sameIdx = existing.findIndex(e => e.title === item.title && e.line === item.line)
  if (sameIdx >= 0) {
    const next = [...existing]
    next[sameIdx] = item
    return next
  }
  const next = [...existing, item]
  return next.length > MAX_QUEUED ? next.slice(-MAX_QUEUED) : next
}

function useUprightPortraitPhone(): boolean {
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

export function ProfileChangeToast() {
  const [items, setItems] = useState<ProfileChangeBannerItem[]>([])
  const [mounted, setMounted] = useState(false)
  const uprightPhone = useUprightPortraitPhone()
  const notices = useSyncExternalStore(subscribeNotices, getNotices, getNotices)
  const filming = useFilmMode()
  useEffect(() => setMounted(true), [])

  useEffect(() => {
    let seq = 0
    const onChange = (event: Event) => {
      const outcome = (event as CustomEvent<ProfileChangeOutcome>).detail
      if (!outcome) return
      const next: ProfileChangeBannerItem = { ...profileChangeWords(outcome), id: ++seq }
      setItems(prev => appendProfileChangeItem(prev, next))
    }
    window.addEventListener(PROFILE_CHANGE_EVENT, onChange)
    return () => { window.removeEventListener(PROFILE_CHANGE_EVENT, onChange) }
  }, [])

  // On upright portrait phones, sticky error/alert cards always take priority in the shared bottom lane.
  const pausedByStickyCard = uprightPhone && notices.cards.length > 0
  const current = items[0] ?? null
  const holdsPhoneLane = mounted && uprightPhone && Boolean(current) && !pausedByStickyCard

  useEffect(() => {
    setPhoneXpLaneState(holdsPhoneLane, items.length)
    return () => { setPhoneXpLaneState(false, 0) }
  }, [holdsPhoneLane, items.length])

  // Only the front item counts down while visible; queued items wait their turn so nothing disappears unread.
  useEffect(() => {
    if (!current || pausedByStickyCard || filming) return
    const timer = setTimeout(() => {
      setItems(prev => prev.filter(item => item.id !== current.id))
    }, SHOWN_MS)
    return () => clearTimeout(timer)
  }, [current, pausedByStickyCard, filming])

  if (!current || pausedByStickyCard) return null

  if (uprightPhone) {
    if (!mounted || typeof document === 'undefined') return null
    const waiting = (items.length - 1) + notices.toasts.length
    return createPortal(
      <div
        data-profile-change-stack="phone-lane"
        className="pointer-events-none fixed left-2 right-2 flex flex-col"
        style={{
          zIndex: 'calc(var(--z-notice) + 15)',
          bottom: 'max(8px, env(safe-area-inset-bottom, 0px))',
        }}
      >
        <style>{'@keyframes profileChangeIn { from { opacity: 0; transform: translateY(6px) scale(0.97) } to { opacity: 1; transform: none } }'}</style>
        <div
          key={current.id}
          role="status"
          aria-live="polite"
          data-profile-change-toast={current.paid ? 'paid' : 'plain'}
          className="flex w-full flex-row items-center gap-2 rounded-xl border px-3 py-1.5 text-left"
          style={{
            animation: 'profileChangeIn 200ms ease-out',
            background: current.paid ? 'linear-gradient(180deg, rgba(70,48,8,0.97), rgba(36,24,4,0.97))' : 'rgba(10,14,24,0.95)',
            borderColor: current.paid ? 'rgba(245,201,106,0.95)' : 'rgba(150,170,200,0.45)',
            boxShadow: current.paid ? '0 0 24px rgba(245,201,106,0.4), 0 6px 18px rgba(0,0,0,0.45)' : '0 6px 18px rgba(0,0,0,0.45)',
          }}
        >
          <span
            className={current.paid ? 'shrink-0 whitespace-nowrap text-[16px] font-black leading-none tracking-wide' : 'shrink-0 whitespace-nowrap text-[12.5px] font-bold'}
            style={{ color: current.paid ? '#f5c96a' : '#e5ecf8', textShadow: current.paid ? '0 0 18px rgba(245,201,106,0.7)' : undefined }}
          >
            {current.title}
          </span>
          <span className="min-w-0 flex-1 break-words text-[12px] leading-snug" style={{ color: current.paid ? '#fde7b0' : '#9fb0c8' }}>{current.line}</span>
          {waiting > 0 && (
            <span data-profile-change-waiting="" className="shrink-0 rounded-full border border-white/25 bg-black/50 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white/85">
              +{waiting}
            </span>
          )}
        </div>
      </div>,
      document.body,
    )
  }

  return (
    <div
      data-profile-change-stack=""
      className="pointer-events-none absolute left-1/2 top-4 z-[5] flex w-max max-w-[92%] -translate-x-1/2 flex-col items-center gap-2"
    >
      <style>{'@keyframes profileChangeIn { from { opacity: 0; transform: translateY(6px) scale(0.97) } to { opacity: 1; transform: none } }'}</style>
      <div
        key={current.id}
        role="status"
        aria-live="polite"
        data-profile-change-toast={current.paid ? 'paid' : 'plain'}
        className="flex flex-col items-center gap-0.5 rounded-xl border px-6 py-3 text-center"
        style={{
          animation: 'profileChangeIn 200ms ease-out',
          background: current.paid ? 'linear-gradient(180deg, rgba(70,48,8,0.97), rgba(36,24,4,0.97))' : 'rgba(10,14,24,0.95)',
          borderColor: current.paid ? 'rgba(245,201,106,0.95)' : 'rgba(150,170,200,0.45)',
          boxShadow: current.paid ? '0 0 24px rgba(245,201,106,0.4), 0 6px 18px rgba(0,0,0,0.45)' : '0 6px 18px rgba(0,0,0,0.45)',
        }}
      >
        <span
          className={current.paid ? 'shrink-0 whitespace-nowrap text-[34px] font-black leading-none tracking-wide' : 'shrink-0 whitespace-nowrap text-[15px] font-bold'}
          style={{ color: current.paid ? '#f5c96a' : '#e5ecf8', textShadow: current.paid ? '0 0 18px rgba(245,201,106,0.7)' : undefined }}
        >
          {current.title}
        </span>
        <span className="text-[13px]" style={{ color: current.paid ? '#fde7b0' : '#9fb0c8' }}>{current.line}</span>
      </div>
    </div>
  )
}
