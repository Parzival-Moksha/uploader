'use client'

// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// OASIS CLIENT — Local-first. No auth. No routing. Just mount.
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

import { useEffect, useRef, useState, useCallback } from 'react'
import dynamic from 'next/dynamic'
import { useOasisStore } from '@/store/oasisStore'
import { registerStoreHandler } from '@/lib/event-bus'
import { registerAudioSubscriber } from '@/lib/audio-manager'
import { trackOasisEvent } from '@/lib/oasis-telemetry-client'
import { browserFamily, deviceClass, inAppBrowser } from '@/lib/device-class'
import { visitorRid } from '@/lib/visitor-rid'
import { demoLoadFailed, startDemoHits } from '@/lib/demo-hits'
import { WebglBoundary } from './WebglBoundary'
import { requestRealtimeCall } from '@/lib/realtime/realtime-call-request'
import {
  DEFAULT_LOCAL_CAPABILITIES,
  OasisModeProvider,
  type ClientOasisCapabilities,
  type ClientOasisMode,
} from '@/lib/oasis-mode-client'
import { IntroOverlay } from '@/components/forge/splash/IntroOverlay'
import { isIntroChoice } from '@/components/forge/splash/intro-overlay'
import { firstMinuteEnabled } from '@/lib/first-minute'
import { threeSpellsEnabled } from '@/lib/three-spells'
import { noteFirstQuestsParam, noteQuestLink } from '@/lib/first-quests/state'
import { isCollabGuest, isCollabSite, stripCollabLink } from '@/lib/collab/collab-session'
import { GuestVoiceNotice } from '@/components/collab/GuestVoiceNotice'
import { CollabInviteCard } from '@/components/collab/CollabInviteCard'
import { LocalOnlineUIProvider } from '@/components/online/LocalOnlineUIProvider'
import { ProfilePill } from '@/components/auth/ProfilePill'
import { isUnifiedAuthEnabled } from '@/lib/auth/unified-auth'
import { isHostedBuild } from '../lib/hosted-build'
import { addressBarCode, normalizeWorldShortCode } from '@/lib/world-code-format'
import { noteWorldCode } from '@/lib/forge/world-persistence'

const Scene = dynamic(() => import('@/components/Scene'), {
  ssr: false,
  loading: () => null,
})

export default function OasisClient({ initialWorldId, fallbackWorldId }: { initialWorldId?: string; fallbackWorldId?: string }) {
  const activeWorldId = useOasisStore(s => s.activeWorldId)
  const viewingWorldId = useOasisStore(s => s.viewingWorldId)
  const viewingWorldMeta = useOasisStore(s => s.viewingWorldMeta)
  const worldRegistry = useOasisStore(s => s.worldRegistry)
  const switchWorld = useOasisStore(s => s.switchWorld)
  const enterViewMode = useOasisStore(s => s.enterViewMode)
  const [ready, setReady] = useState(false)
  const [webglRefused, setWebglRefused] = useState(false)
  // The collab site without an invite (any path, /w/... too): only the plain invite card, never a world, spells,
  // quests, New world, share links or chat (Anorakdev P0 + Hacker, 18 Dec). Read after mount, so the server-rendered
  // page and the first client render agree.
  const [collabBare, setCollabBare] = useState(false)
  const [mounted, setMounted] = useState(false)
  useEffect(() => {
    setMounted(true)
    if (isCollabSite() && !isCollabGuest()) setCollabBare(true)
    // Next's router may have put the address back as the page was opened.
    if (isCollabSite()) stripCollabLink()
  }, [])
  const onWebglRefused = useCallback(() => { setWebglRefused(true); demoLoadFailed('webgl') }, [])
  const [mode, setMode] = useState<ClientOasisMode>('local')
  const [capabilities, setCapabilities] = useState<ClientOasisCapabilities>(DEFAULT_LOCAL_CAPABILITIES)
  const deepLinkAttemptRef = useRef<string | null>(null)
  const deepLinkCompletedRef = useRef(false)
  const openedByCode = useRef(false)
  const sessionStartedAtRef = useRef<number>(Date.now())
  const lastVisitedWorldRef = useRef<string | null>(null)
  const latestSessionContextRef = useRef({
    activeWorldId: activeWorldId || null,
    mode,
    role: capabilities.role,
  })

  useEffect(() => {
    deepLinkCompletedRef.current = false
    if (initialWorldId) window.__oasisPreferredWorldId = initialWorldId
    else delete window.__oasisPreferredWorldId
    // The first quests wait until this world is on screen (a /forms or /powerpoint link is never their home).
    noteQuestLink(initialWorldId || null)
    // A saved ?short= can be stale. Use it only as a hint and wait for this world's own code.
    openedByCode.current = Boolean(initialWorldId && normalizeWorldShortCode(new URLSearchParams(window.location.search).get('short')))
    delete window.__oasisPreferredShortCode
    if (fallbackWorldId) window.__oasisFallbackWorldId = fallbackWorldId
    else delete window.__oasisFallbackWorldId
  }, [fallbackWorldId, initialWorldId])

  // What visitors do on the deployed Oasis, as counts (lib/demo-hits.ts; the owner, 2 Dec): started at once on mount,
  // from the build's own hosted flag, so the world's first load is never missed.
  useEffect(() => {
    if (isHostedBuild()) startDemoHits()
  }, [])

  useEffect(() => {
    const shortCodes: Record<string, string> = {}
    for (const world of worldRegistry) {
      const shown = addressBarCode(world)
      if (shown) shortCodes[world.id] = shown
    }
    window.__oasisWorldShortCodes = shortCodes
  }, [worldRegistry])

  useEffect(() => {
    let cancelled = false
    // Register EventBus → oasisStore bridge
    // registerStoreHandler() handles its own dedup — safe to call on remount (HMR/StrictMode)
    const unregisterStore = registerStoreHandler()
    const unregisterAudio = registerAudioSubscriber()

    // Strip stale URL params, but keep the explicit mobile test override alive.
    if (window.location.search) {
      const params = new URLSearchParams(window.location.search)
      // ?first-minute=1 (the demo's first-minute prototype): read now, before the address is cleaned; kept for the tab.
      firstMinuteEnabled(window.location.search)
      // ?three-spells=1 / 0 (src/lib/three-spells.ts), kept for the tab before the address is cleaned.
      threeSpellsEnabled(window.location.search)
      // ?quests=1 plays the first quests again, ?quests=0 turns them off (src/lib/first-quests/state.ts).
      noteFirstQuestsParam(window.location.search)
      // ?call=<provider|test>[&callMode=video] spawns the Real-time agent: kept as a request the lazy panel takes when it
      // mounts, since the address is cleaned before it loads.
      const callParam = params.get('call')
      if (callParam !== null) requestRealtimeCall({ provider: callParam || undefined, mode: params.get('callMode') || undefined })
      const mobileOverride = params.get('mobile')
      if (mobileOverride === '1' || mobileOverride === '0') {
        window.localStorage.setItem('oasis-mobile-override', mobileOverride)
      }
      // ?profile= is gone (One Oasis, 19 Dec): every local page is the same Oasis, so an old link's flag is just dropped.
      const keptParams = new URLSearchParams()
      // The VR entry diagnostics mount after session init; keep this explicit request until then.
      if (params.get('vr') === '1') keptParams.set('vr', '1')
      // A session change can remount the intro after URL cleanup.
      const intro = params.get('intro')
      if (isIntroChoice(intro)) keptParams.set('intro', intro)
      const keptSearch = keptParams.toString() ? `?${keptParams}` : ''
      window.history.replaceState({}, '', `${window.location.pathname}${keptSearch}${window.location.hash}`)
    }

    // Kick off the Scene chunk download in parallel with session init. The
    // chunk normally starts fetching only when <Scene /> mounts; preloading
    // here typically shaves 100-300ms off cold-load time-to-playable.
    try {
      const sceneWithPreload = Scene as unknown as { preload?: () => void }
      sceneWithPreload.preload?.()
    } catch {}

    fetch('/api/session/init', { credentials: 'same-origin', cache: 'no-store' })
      .then(response => response.json().catch(() => null))
      .then(json => {
        if (cancelled) return
        const nextMode = json?.mode === 'hosted' ? 'hosted' : 'local'
        setMode(nextMode)
        if (json?.capabilities && typeof json.capabilities === 'object') {
          setCapabilities(json.capabilities)
        }
      })
      .catch(() => null)
      .finally(() => {
        if (!cancelled) setReady(true)
      })

    return () => {
      cancelled = true
      unregisterStore()
      unregisterAudio()
    }
  }, [])

  useEffect(() => {
    if (!ready || !initialWorldId || worldRegistry.length === 0) return
    if (deepLinkCompletedRef.current) return
    if (activeWorldId === initialWorldId || viewingWorldId === initialWorldId) {
      deepLinkAttemptRef.current = null
      deepLinkCompletedRef.current = true
      return
    }

    const ownedWorld = worldRegistry.some(world => world.id === initialWorldId)
    const attemptKey = `${initialWorldId}:${activeWorldId || ''}:${viewingWorldId || ''}:${ownedWorld ? 'owned' : 'view'}`
    if (deepLinkAttemptRef.current === attemptKey) return
    deepLinkAttemptRef.current = attemptKey
    deepLinkCompletedRef.current = true
    if (ownedWorld) {
      switchWorld(initialWorldId)
    } else {
      enterViewMode(initialWorldId, true)
    }
  }, [activeWorldId, enterViewMode, initialWorldId, ready, switchWorld, viewingWorldId, worldRegistry])

  useEffect(() => {
    if (!ready || !initialWorldId || !openedByCode.current || window.__oasisPreferredWorldId !== initialWorldId) return
    const meta = viewingWorldId === initialWorldId ? viewingWorldMeta
      : activeWorldId === initialWorldId ? worldRegistry.find(world => world.id === initialWorldId) : null
    if (!meta?.visibility) return
    noteWorldCode({ id: initialWorldId, visibility: meta.visibility, shortCode: meta.shortCode })
  }, [activeWorldId, initialWorldId, ready, viewingWorldId, viewingWorldMeta, worldRegistry])

  useEffect(() => {
    latestSessionContextRef.current = {
      activeWorldId: activeWorldId || null,
      mode,
      role: capabilities.role,
    }
  }, [activeWorldId, capabilities.role, mode])

  useEffect(() => {
    if (!ready) return
    sessionStartedAtRef.current = Date.now()
    // Coarse device and browser words, never the user-agent string (Anorak, 29 Nov: the first real room left us blind).
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : ''
    trackOasisEvent({
      eventType: 'session_start',
      worldId: activeWorldId,
      metadata: {
        mode,
        role: capabilities.role,
        device: deviceClass(ua, typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0),
        browser: browserFamily(ua),
        inApp: inAppBrowser(ua),
        // Do they come back (the owner, 1 Dec): a random number kept in this browser for 90 days, tied to nothing; hosted only.
        ...(mode === 'hosted' ? { rid: visitorRid() } : {}),
      },
    })

    // A phone often never fires pagehide (screen locked, app switched): the first time the page is hidden counts as
    // the end too, sent once.
    let ended = false
    const endSession = () => {
      if (ended) return
      ended = true
      const context = latestSessionContextRef.current
      trackOasisEvent({
        eventType: 'session_end',
        worldId: context.activeWorldId,
        durationMs: Date.now() - sessionStartedAtRef.current,
        metadata: {
          mode: context.mode,
          role: context.role,
        },
      }, { beacon: true })
    }

    const onHidden = () => { if (document.visibilityState === 'hidden') endSession() }
    // Which spell windows people open (and so where they stop): the spell id only.
    const onSpellPanel = (event: Event) => {
      const spellId = (event as CustomEvent<{ spellId?: unknown }>).detail?.spellId
      if (typeof spellId !== 'string' || !/^[a-z0-9-]{1,60}$/.test(spellId)) return
      trackOasisEvent({ eventType: 'spell_panel_open', worldId: latestSessionContextRef.current.activeWorldId, metadata: { spellId } })
    }
    window.addEventListener('pagehide', endSession)
    document.addEventListener('visibilitychange', onHidden)
    window.addEventListener('oasis:open-spelltab', onSpellPanel)
    return () => {
      window.removeEventListener('pagehide', endSession)
      document.removeEventListener('visibilitychange', onHidden)
      window.removeEventListener('oasis:open-spelltab', onSpellPanel)
      endSession()
    }
  }, [ready])

  useEffect(() => {
    if (!ready || !activeWorldId || lastVisitedWorldRef.current === activeWorldId) return
    lastVisitedWorldRef.current = activeWorldId
    trackOasisEvent({
      eventType: 'world_visit',
      worldId: activeWorldId,
      metadata: {
        mode,
        role: capabilities.role,
      },
    })
  }, [activeWorldId, capabilities.role, mode, ready])

  const localOnlineEnabled = mounted && ready && mode === 'local' && !isHostedBuild() && !isCollabSite()

  return (
    <OasisModeProvider mode={mode} capabilities={capabilities}>
      <LocalOnlineUIProvider enabled={localOnlineEnabled}>
        <main className="w-full h-screen bg-black">
          {mounted && isUnifiedAuthEnabled() && <ProfilePill />}
          {collabBare ? <CollabInviteCard /> : (
            <>
              {mounted && isCollabSite() && isCollabGuest() && <GuestVoiceNotice />}
              {ready && <WebglBoundary onRefused={onWebglRefused}><Scene /></WebglBoundary>}
            </>
          )}
        </main>
      </LocalOnlineUIProvider>
      {/* The world draws behind the intro until its shaders are ready. It stands outside the provider above: that one
          mounts everything inside it again when the page is ready, and the picture was gone for 0.14 s then (27 Dec). */}
      {!collabBare && !webglRefused && <IntroOverlay />}
    </OasisModeProvider>
  )
}
