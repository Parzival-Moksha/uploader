'use client'

// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// 04515 — Profile loader (was the Profile button and its dropdown panel)
// The owner, 26 Nov: "quests and stat points: and then the old profile menu comes out... the same menu twice."
// The Character menu (village/CharacterMenu.tsx) is the one place for who you are now: picture, name, bio,
// body, level, vitals, stat points. What stays here is what the page needs at start, with no panel:
//   · the body you chose, put on as the page opens (from /api/profile);
//   · the daily login XP, claimed once a day;
//   · "open the profile" from anywhere (the main menu's Profile tile) opens the Character menu.
// The old panel's quest list is gone on purpose: quests are being redesigned with the Academy.
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

import { useEffect, useRef } from 'react'
import { useOasisStore } from '@/store/oasisStore'
import { DEFAULT_PROFILE_AVATAR_3D_URL } from '@/lib/profile-defaults'
import { useIsHostedOasis } from '@/lib/oasis-mode-client'
import {
  getOrCreatePresencePlayerId,
  resolveClientAvatarUrl,
} from '@/lib/multiplayer-identity'
import { openCharacter } from '@/components/village/character-store'
import { readProfile } from '@/lib/profile-client'

/** The daily login is asked once per page, not per mount (three mounts asked three times in 10 ms, 28 Nov). */
let dailyLoginAsked = false

interface ProfileStart {
  avatar_3d_url?: string | null
  lastLoginDate?: string | null
}

/** Mounted once in the Scene. `hideRailButton` is kept for the Scene's call; there is no button any more. */
export function ProfileButton(_props: { hideRailButton?: boolean } = {}) {
  const setAvatar3dUrl = useOasisStore(s => s.setAvatar3dUrl)
  const hosted = useIsHostedOasis() || process.env.NEXT_PUBLIC_OASIS_MODE === 'hosted'
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    const seed = getOrCreatePresencePlayerId()
    const beforeReadAvatar = useOasisStore.getState().avatar3dUrl
    // Through the shared profile read (src/lib/profile-client.ts). The body is set on every mount; the daily login is
    // asked once per page, not per mount (Perf, 28 Nov: three DAILY_LOGIN posts in 10 ms on one demo visit).
    readProfile<ProfileStart>()
      .then(data => {
        if (!data) return
        if ('avatar_3d_url' in data && useOasisStore.getState().avatar3dUrl === beforeReadAvatar) {
          setAvatar3dUrl(resolveClientAvatarUrl({
            hosted,
            seed,
            profileAvatarUrl: data.avatar_3d_url,
            defaultAvatarUrl: DEFAULT_PROFILE_AVATAR_3D_URL,
          }))
        }
        // The daily login XP, at a low amount; the HUD shows the small gain.
        const today = new Date().toISOString().split('T')[0]
        if (data.lastLoginDate === today || dailyLoginAsked) return
        dailyLoginAsked = true
        return fetch('/api/xp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'DAILY_LOGIN' }) })
          .then(r => r.json())
          .then(bonus => {
            if (bonus?.xp > 0) {
              window.dispatchEvent(new CustomEvent('oasis:xp-awarded', { detail: bonus }))
              window.dispatchEvent(new CustomEvent('oasis:profile-updated'))
            }
          })
      })
      .catch(() => {})
  }, [hosted, setAvatar3dUrl])

  // The main menu's Profile tile (and anything else that asks for the profile): the Character menu.
  useEffect(() => {
    const open = () => openCharacter('character')
    window.addEventListener('oasis:open-profile', open)
    return () => window.removeEventListener('oasis:open-profile', open)
  }, [])

  return null
}
