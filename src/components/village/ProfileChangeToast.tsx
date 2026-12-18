'use client'

// The banner that says what changing your picture or body paid (src/lib/profile-change-xp.ts). It sits over the
// Character menu, big and gold when XP was paid, plain when it was not, and stays four seconds. Owned by Hipster.

import { useEffect, useState } from 'react'
import { PROFILE_CHANGE_EVENT, profileChangeWords, type ProfileChangeOutcome, type ProfileChangeWords } from '@/lib/profile-change-xp'

const SHOWN_MS = 4500

export function ProfileChangeToast() {
  const [words, setWords] = useState<(ProfileChangeWords & { id: number }) | null>(null)
  useEffect(() => {
    let id = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const onChange = (event: Event) => {
      const outcome = (event as CustomEvent<ProfileChangeOutcome>).detail
      if (!outcome) return
      setWords({ ...profileChangeWords(outcome), id: ++id })
      clearTimeout(timer)
      timer = setTimeout(() => setWords(null), SHOWN_MS)
    }
    window.addEventListener(PROFILE_CHANGE_EVENT, onChange)
    return () => { window.removeEventListener(PROFILE_CHANGE_EVENT, onChange); clearTimeout(timer) }
  }, [])
  if (!words) return null
  return (
    <div
      key={words.id}
      role="status"
      aria-live="polite"
      data-profile-change-toast={words.paid ? 'paid' : 'plain'}
      className="pointer-events-none absolute left-1/2 top-4 flex max-w-[92%] -translate-x-1/2 flex-col items-center gap-0.5 rounded-xl border px-6 py-3 text-center"
      style={{
        zIndex: 5,
        animation: 'profileChangeIn 260ms ease-out',
        background: words.paid ? 'linear-gradient(180deg, rgba(70,48,8,0.97), rgba(36,24,4,0.97))' : 'rgba(10,14,24,0.95)',
        borderColor: words.paid ? 'rgba(245,201,106,0.95)' : 'rgba(150,170,200,0.45)',
        boxShadow: words.paid ? '0 0 36px rgba(245,201,106,0.55), 0 8px 24px rgba(0,0,0,0.5)' : '0 8px 24px rgba(0,0,0,0.5)',
      }}
    >
      <style>{'@keyframes profileChangeIn { from { opacity: 0; transform: translate(-50%, -12px) scale(0.92) } to { opacity: 1; transform: translate(-50%, 0) scale(1) } }'}</style>
      <span className={words.paid ? 'text-[34px] font-black leading-none tracking-wide' : 'text-[15px] font-bold'} style={{ color: words.paid ? '#f5c96a' : '#e5ecf8', textShadow: words.paid ? '0 0 18px rgba(245,201,106,0.7)' : undefined }}>{words.title}</span>
      <span className="text-[13px]" style={{ color: words.paid ? '#fde7b0' : '#9fb0c8' }}>{words.line}</span>
    </div>
  )
}
