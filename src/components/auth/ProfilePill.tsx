'use client'

/**
 * Top-right Unified Auth Profile Pill for Next.js Oasis pages.
 * Built strictly on the shared Oasis UI kit (KitChip, KitPanel, KitButton, useLayer) so all four themes
 * (glass, forged, parchment, rune) style it automatically with zero hardcoded slate/black boxes or raw z-indices.
 *
 * Works with host-only __Host-oasis_id on auth.04515.xyz (zero wildcard Domain=.04515.xyz cookies).
 * Gated OFF by default until NEXT_PUBLIC_OASIS_UNIFIED_AUTH === '1' (or enabled={true} explicitly).
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { KitButton, KitChip, KitPanel } from '@/components/ui-kit'
import { useLayer } from '@/lib/ui-kit/layers'
import {
  buildUnifiedLoginUrl,
  fetchUnifiedMe,
  getOnlineWorldsUrl,
  getUnifiedAuthOrigin,
  handleInitial,
  isUnifiedAuthEnabled,
  logoutUnifiedAuth,
  normalizeAuthOrigin,
  type UnifiedAuthMe,
} from '@/lib/auth/unified-auth'
import { syncAnonymousProgressOnSignIn } from '@/lib/auth/local-claim'

export interface ProfilePillProps {
  /** Defaults to NEXT_PUBLIC_OASIS_UNIFIED_AUTH === '1' (false by default). */
  enabled?: boolean
  /** Override auth broker origin (defaults to https://auth.04515.xyz). */
  authOrigin?: string
  /** Override Online Worlds destination (defaults to https://collab.04515.xyz). */
  onlineUrl?: string
  /** Optional initial state (useful for SSR/tests). */
  initialState?: UnifiedAuthMe
  /** Optional initial popover open state (useful for SSR/tests). */
  initialOpen?: boolean
  /** Override placement class (defaults to reserved top-right HUD slot). */
  className?: string
  /** Injectable fetch/navigate for tests. */
  fetchImpl?: typeof fetch
  onNavigate?: (url: string) => void
}

export function ProfilePill({
  enabled = isUnifiedAuthEnabled(),
  authOrigin,
  onlineUrl,
  initialState,
  initialOpen = false,
  className,
  fetchImpl,
  onNavigate,
}: ProfilePillProps) {
  if (!enabled) return null
  return (
    <ProfilePillActive
      authOrigin={authOrigin}
      onlineUrl={onlineUrl}
      initialState={initialState}
      initialOpen={initialOpen}
      className={className}
      fetchImpl={fetchImpl}
      onNavigate={onNavigate}
    />
  )
}

function ProfilePillActive({
  authOrigin,
  onlineUrl,
  initialState,
  initialOpen,
  className,
  fetchImpl,
  onNavigate,
}: Omit<ProfilePillProps, 'enabled'>) {
  const resolvedAuthOrigin = normalizeAuthOrigin(authOrigin ?? getUnifiedAuthOrigin())
  const resolvedOnlineUrl = normalizeAuthOrigin(onlineUrl ?? getOnlineWorldsUrl())

  const [me, setMe] = useState<UnifiedAuthMe>(initialState ?? { signedIn: false, unanswered: true })
  const [open, setOpen] = useState(Boolean(initialOpen))
  const [busy, setBusy] = useState(false)
  const [logoutError, setLogoutError] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const authEpochRef = useRef(0)
  const loadAbortRef = useRef<AbortController | null>(null)

  const close = useCallback(() => {
    setOpen(false)
    setLogoutError(null)
  }, [])
  const popoverZ = useLayer('oasis-profile-pill', 'panel', open, close)

  useEffect(() => {
    if (initialState) return
    const controller = new AbortController()
    loadAbortRef.current = controller
    const epoch = ++authEpochRef.current
    let active = true
    const isStillCurrent = () => active && !controller.signal.aborted && authEpochRef.current === epoch
    fetchUnifiedMe({ authOrigin: resolvedAuthOrigin, fetchImpl, signal: controller.signal }).then(next => {
      if (!isStillCurrent()) return
      setMe(next)
      if (!next.signedIn) return
      void syncAnonymousProgressOnSignIn({
        me: next,
        authOrigin: resolvedAuthOrigin,
        fetchImpl,
        signal: controller.signal,
        isActive: isStillCurrent,
      }).then(merged => {
        if (isStillCurrent()) setMe(merged)
      })
    })
    return () => {
      active = false
      authEpochRef.current += 1
      controller.abort()
      if (loadAbortRef.current === controller) loadAbortRef.current = null
    }
  }, [fetchImpl, initialState, resolvedAuthOrigin])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && event.target instanceof Node && rootRef.current.contains(event.target)) return
      close()
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [close, open])

  const goTo = useCallback(
    (url: string) => {
      if (onNavigate) {
        onNavigate(url)
        return
      }
      if (typeof window !== 'undefined') window.location.assign(url)
    },
    [onNavigate],
  )

  const handleSignIn = useCallback(() => {
    const returnTo = typeof window !== 'undefined' ? window.location.href : 'https://04515.xyz/'
    goTo(buildUnifiedLoginUrl(resolvedAuthOrigin, returnTo))
  }, [goTo, resolvedAuthOrigin])

  const handleSignOut = useCallback(async () => {
    if (busy) return
    setBusy(true)
    setLogoutError(null)
    try {
      const ok = await logoutUnifiedAuth({ authOrigin: resolvedAuthOrigin, fetchImpl })
      if (!ok) {
        setLogoutError('Could not sign out. Try again.')
        return
      }
      authEpochRef.current += 1
      loadAbortRef.current?.abort()
      setMe({ signedIn: false })
      setOpen(false)
    } finally {
      setBusy(false)
    }
  }, [busy, fetchImpl, resolvedAuthOrigin])

  // No button before auth.04515.xyz has answered this page: it would lead nowhere (a site it does not know yet, a server
  // that is down), and a signed-in visitor would see "Sign in" for a moment. While it shows, the corner under it moves down.
  const shown = me.signedIn || !me.unanswered
  useEffect(() => {
    if (!shown || className) return
    const root = document.documentElement
    root.style.setProperty('--oasis-profile-pill', '44px')
    return () => { root.style.removeProperty('--oasis-profile-pill') }
  }, [shown, className])
  if (!shown) return null

  const wrapperClass = className ?? [
    'pointer-events-auto fixed top-3 right-3 z-[calc(var(--z-hud)+20)]',
    // Phones: the corner holds Fullscreen, Map and the FPS there, so it sits below them, and a finger can hit it.
    'max-[700px]:right-[10px] max-[700px]:top-[calc(var(--oasis-mobile-top-right-clear,60px)_+_24px)] max-[700px]:[&_button]:min-h-[36px]',
    // A phone's quest card takes the whole width there, with its "skip" under this button: the button steps aside until it closes.
    'max-[700px]:[:root:has([data-first-quests])_&]:hidden',
    '[@media(max-height:480px)_and_(pointer:coarse)]:right-[10px] [@media(max-height:480px)_and_(pointer:coarse)]:top-[calc(var(--oasis-mobile-top-right-clear,48px)_+_22px)] [@media(max-height:480px)_and_(pointer:coarse)]:[&_button]:min-h-[36px]',
  ].join(' ')

  return (
    <div ref={rootRef} className={wrapperClass} data-oasis-profile-pill="1">
      {!me.signedIn ? (
        <KitChip onClick={handleSignIn} aria-label="Sign in to The Oasis" title="Sign in across 04515.xyz">
          <span aria-hidden="true">○</span>
          <span>Sign in</span>
        </KitChip>
      ) : (
        <div className="relative flex flex-col items-end">
          <KitChip
            pressed={open}
            onClick={() => setOpen(v => !v)}
            aria-expanded={open}
            aria-haspopup="menu"
            title={me.handle}
          >
            <span
              aria-hidden="true"
              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold"
              style={{ background: 'var(--kit-accent, #f3c37a)', color: '#140b1c' }}
            >
              {handleInitial(me.handle)}
            </span>
            {/* 100 px: the whole button ends before the quest card, which stands 168 px from the edge. */}
            <span className="max-w-[100px] truncate">{me.handle}</span>
          </KitChip>

          {open && (
            <KitPanel
              title={me.handle}
              onClose={close}
              className="mt-2 w-[236px] max-w-[calc(100vw-24px)]"
              style={{ position: 'absolute', top: '100%', right: 0, zIndex: popoverZ }}
              role="menu"
              aria-label="Account menu"
            >
              <div className="flex flex-col gap-2">
                <span className="kit-hint" style={{ marginTop: 0 }}>
                  {me.linkedLocalKeys > 0 ? 'Synced with Local Oasis' : '04515 Account'}
                  {(me.xp ?? 0) > 0 ? ` · Lv.${me.level ?? 1} · ${(me.xp ?? 0).toLocaleString()} XP` : ''}
                </span>
                {logoutError && (
                  <span className="kit-hint" role="alert" style={{ marginTop: 0, opacity: 1 }}>
                    {logoutError}
                  </span>
                )}
                <KitButton variant="plain" onClick={() => goTo(resolvedOnlineUrl)} role="menuitem">
                  My Online Worlds
                </KitButton>
                <KitButton variant="plain" onClick={() => goTo(`${resolvedAuthOrigin}/account`)} role="menuitem">
                  Edit Profile
                </KitButton>
                <KitButton variant="danger" disabled={busy} onClick={handleSignOut} role="menuitem">
                  {busy ? 'Signing out…' : 'Sign out'}
                </KitButton>
              </div>
            </KitPanel>
          )}
        </div>
      )}
    </div>
  )
}
