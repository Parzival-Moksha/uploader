'use client'

// The Real-time agent: OpenAI Realtime, Gemini Live, Grok Voice, the Mazed slot, a Claude stub and a local test
// pattern, with a body in the world and the village agent's two views (the owner, 18 Dec 13:50: "I want a full F
// key agent. Every real time agent shall henceforth spawn with the F key menu."): E opens its side panel, F its
// full screen, Esc closes (the village's table, lib/realtime/realtime-agent-view.ts). Both views have a Call page
// (Voice / Video, Start / Hang up, the mic, video with captions, the transcript, typing) and a Settings page
// (provider, model, voice, video avatar, quality, the body it speaks through, video in the world). The agent speaks
// through its body (3D positional sound + lip-sync); in video mode its live video plays in the view and on a surface
// above that body. Closing a view keeps the call going; Hang up ends it.
//
// Spawns (a body, then the F screen) with: window event 'oasis:open-realtime-call' ({ detail: { provider?, mode?,
// avatarId? } }), the URL param ?call=<provider|test>, the Real-time spell, the quick agent launcher, or focusing a
// placed Real-time agent window (old saved worlds). Walking up to the body and pressing E or F opens it again.

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react'

import { getCameraSnapshot } from '@/lib/camera-bridge'
import { createLipSyncController, registerLipSync, resumeLipSyncContext, unregisterLipSync, type LipSyncController } from '@/lib/lip-sync'
import { hasActiveUILayer, useInputManager, useUILayer } from '@/lib/input-manager'
import { useLayer } from '@/lib/ui-kit/layers'
import { KitChip, KitTabs, useKitStyle } from '@/components/ui-kit'
import {
  addVillageKeyYield,
  addVillageProximityRival,
  getSessionPanelGeometry,
  getVillageActorPosition,
  isFocusInputState,
  isTypingTarget,
  isVillageFocusBlocked,
  leaveVillageFocus,
} from '@/components/village/village-actions'
import {
  REALTIME_AGENT_AVATAR_TYPE,
  REALTIME_AGENT_AVATAR_URL,
  realtimeBodyInReach,
  realtimeBodyFor,
  realtimeKeyAction,
  realtimeWinsProximity,
  type RealtimeViewKind,
} from '@/lib/realtime/realtime-agent-view'
import { getLiveObjectTransform } from '@/lib/live-object-transforms'
import { useIsHostedOasis } from '@/lib/oasis-mode-client'
import { PLAYER_AVATAR_LIPSYNC_ID, getPlayerAvatarPose } from '@/lib/player-avatar-runtime'
import { createWLipSyncLegacyController } from '@/lib/wlipsync-driver'
import { startRealtimeCall, type RealtimeCallHandle, type RealtimeCallSource } from '@/lib/realtime/call-client'
import { applyCaption, type RealtimeCallEvent, type RealtimeCallState, type RealtimeCaptionLine } from '@/lib/realtime/events'
import { publishLiveVideo, removeLiveVideo, updateLiveVideo } from '@/lib/realtime/live-video-registry'
import {
  REALTIME_PROVIDERS,
  TEST_PATTERN_PROVIDER_NOTE,
  isRealtimeProviderId,
  normalizeCallSettings,
  settingsNeedReconnect,
  type RealtimeCallConfigPayload,
  type RealtimeCallMode,
  type RealtimeCallSettings,
  type RealtimeProviderOption,
} from '@/lib/realtime/providers'
import { REALTIME_CALL_AGENT_TYPE } from '@/lib/realtime/tool-runner'
import { realtimeWindowAvatar } from '@/lib/realtime/realtime-window-redirect'
import { REALTIME_CALL_EVENT, requestRealtimeCall, takeRealtimeCallRequest, type RealtimeCallRequest } from '@/lib/realtime/realtime-call-request'
import { shownWorldOf, watchCallVisit, type CallVisit } from '@/lib/realtime/call-visit'
import { useOasisStore } from '@/store/oasisStore'

type ProviderEntry = RealtimeCallConfigPayload['providers'][number]

const SETTINGS_KEY = 'oasis-realtime-call-v1'
const VIDEO_ID = 'realtime-call'
/** UI layer while a view is open: world keys stay off it, and a click on the world that drops every layer closes it. */
const VIEW_LAYER = 'realtime-agent'
const MIC_LIPSYNC_TUNING = { minVolume: -1.4, maxVolume: -0.45, smoothness: 0.12 }
const SPATIAL_RANGE = 28
const AVATAR_MOUTH_HEIGHT = 1.45
/** Avatar agent types that may speak for a realtime call, best first. */
const VOICE_AVATAR_TYPES = ['realtime', 'gemini', 'merlin']

const TEST_PATTERN_ENTRY: ProviderEntry = {
  id: 'mazed',
  label: 'Test pattern',
  accent: '#A3E635',
  modes: ['voice', 'video'],
  transport: 'test-pattern',
  apiKeyEnv: [],
  subscription: 'not-offered',
  models: [{ id: 'local', label: 'Local' }],
  voices: [{ id: 'synth', label: 'Synth' }],
  avatars: [{ id: 'drawn-face', label: 'Drawn face' }],
  qualities: [],
  hotSwitch: ['voice', 'avatar', 'quality', 'model'],
  notes: TEST_PATTERN_PROVIDER_NOTE,
  configured: true,
  blocker: '',
  authKinds: [],
}

interface StoredSettings {
  source: RealtimeCallSource
  mode: RealtimeCallMode
  perSource: Partial<Record<RealtimeCallSource, Partial<RealtimeCallSettings>>>
  avatarId: string
  videoInWorld: boolean
}

function readStored(): StoredSettings {
  const fallback: StoredSettings = { source: 'openai', mode: 'voice', perSource: {}, avatarId: '', videoInWorld: true }
  if (typeof window === 'undefined') return fallback
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<StoredSettings>
    return {
      source: parsed.source === 'test-pattern' || isRealtimeProviderId(parsed.source) ? parsed.source : fallback.source,
      mode: parsed.mode === 'video' ? 'video' : 'voice',
      perSource: parsed.perSource && typeof parsed.perSource === 'object' ? parsed.perSource : {},
      avatarId: typeof parsed.avatarId === 'string' ? parsed.avatarId : '',
      videoInWorld: parsed.videoInWorld !== false,
    }
  } catch {
    return fallback
  }
}

function writeStored(value: StoredSettings) {
  try { window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(value)) } catch {}
}

function setAudioParam3(node: PannerNode | AudioListener, keys: ['positionX', 'positionY', 'positionZ'] | ['forwardX', 'forwardY', 'forwardZ'], value: [number, number, number]) {
  const target = node as unknown as Record<string, AudioParam | undefined>
  const [a, b, c] = keys.map(key => target[key])
  if (a && b && c) {
    a.value = value[0]
    b.value = value[1]
    c.value = value[2]
    return
  }
  const legacy = node as unknown as { setPosition?: (x: number, y: number, z: number) => void; setOrientation?: (...args: number[]) => void }
  if (keys[0] === 'positionX') legacy.setPosition?.(value[0], value[1], value[2])
  else legacy.setOrientation?.(value[0], value[1], value[2], 0, 1, 0)
}

const STATE_LABEL: Record<RealtimeCallState, string> = {
  idle: 'Not in a call',
  connecting: 'Calling…',
  live: 'Live',
  error: 'Call failed',
}

function Select({ label, value, options, onChange, disabled }: {
  label: string
  value: string
  options: RealtimeProviderOption[]
  onChange: (value: string) => void
  disabled?: boolean
}) {
  if (!options.length) return null
  return (
    <label className="flex min-w-0 flex-1 flex-col gap-1">
      <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/45">{label}</span>
      <select
        value={value}
        disabled={disabled}
        onChange={event => onChange(event.target.value)}
        className="w-full min-w-0 rounded-md border border-white/15 bg-black/50 px-2 py-1.5 text-[12px] text-white outline-none focus:border-white/40 disabled:opacity-40"
      >
        {options.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
      </select>
    </label>
  )
}

export function RealtimeCallPanel() {
  const hosted = useIsHostedOasis()
  /** Which view is open: nothing, the side panel (E) or the full screen (F). */
  const [view, setView] = useState<RealtimeViewKind>('none')
  const [tab, setTab] = useState<'call' | 'settings'>('call')
  /** The Real-time body within reach (the E / F hint), null when none is. */
  const [near, setNear] = useState<{ id: string; distance: number } | null>(null)
  const [viewport, setViewport] = useState(() => ({ width: typeof window === 'undefined' ? 1280 : window.innerWidth, height: typeof window === 'undefined' ? 720 : window.innerHeight }))
  const [config, setConfig] = useState<RealtimeCallConfigPayload | null>(null)
  const [configError, setConfigError] = useState('')
  const [stored, setStored] = useState<StoredSettings>(() => readStored())
  const [callState, setCallState] = useState<RealtimeCallState>('idle')
  const [callDetail, setCallDetail] = useState('')
  const [listening, setListening] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const [micMuted, setMicMuted] = useState(false)
  const [lines, setLines] = useState<RealtimeCaptionLine[]>([])
  const [text, setText] = useState('')
  const [typing, setTyping] = useState(false)
  const [videoStream, setVideoStream] = useState<MediaStream | null>(null)
  const [liveSettings, setLiveSettings] = useState<RealtimeCallSettings | null>(null)

  const handleRef = useRef<RealtimeCallHandle | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const callSeqRef = useRef(0)
  /** Which source the running call uses: the test pattern borrows the Mazed id, so settings alone can't tell. */
  const liveSourceRef = useRef<RealtimeCallSource | null>(null)
  const outCtxRef = useRef<AudioContext | null>(null)
  const outNodesRef = useRef<{ source: MediaStreamAudioSourceNode; gain: GainNode; panner: PannerNode } | null>(null)
  const voiceLipSyncRef = useRef<{ avatarId: string; ctrl: LipSyncController } | null>(null)
  const micLipSyncRef = useRef<LipSyncController | null>(null)
  const videoElRef = useRef<HTMLVideoElement | null>(null)
  const transcriptRef = useRef<HTMLDivElement | null>(null)
  const anchorRef = useRef<[number, number, number] | null>(null)
  /** What the running (or still connecting) call was asked for. Settings are compared with this, not with what
   *  the server answered, so a provider that rounds a setting doesn't make the panel call again and again. */
  const requestedRef = useRef<{ source: RealtimeCallSource; settings: RealtimeCallSettings } | null>(null)
  /** The one world visit the call belongs to: the first departure ends the call (lib/realtime/call-visit.ts). */
  const visitRef = useRef<CallVisit | null>(null)
  const micMutedRef = useRef(micMuted)
  micMutedRef.current = micMuted

  useUILayer('realtime-call', view !== 'none' && typing)
  const viewRef = useRef<RealtimeViewKind>('none')
  const nearRef = useRef<{ id: string; distance: number } | null>(null)
  /** The village agent within reach as the village last saw it (its distance, null when none). */
  const villageAgentRef = useRef<{ distance: number | null; holds: boolean; at: number } | null>(null)
  /** The raw microphone of the call being placed, so a mute pressed while it connects silences it at once. */
  const micRef = useRef<MediaStream | null>(null)
  const kitStyle = useKitStyle()
  const zIndex = useLayer(VIEW_LAYER, 'panel', view !== 'none', () => setViewTo('none'))
  const villageFocused = useOasisStore(state => Boolean(state.agentEngine?.focusedAgentId))

  const shownWorldId = useOasisStore(state => state.viewingWorldId || state.activeWorldId || '')
  const avatars = useOasisStore(state => state.placedAgentAvatars)
  const voiceAvatarOptions = useMemo(() => {
    const ranked = [...avatars].sort((a, b) => {
      const ra = VOICE_AVATAR_TYPES.indexOf(a.agentType); const rb = VOICE_AVATAR_TYPES.indexOf(b.agentType)
      return (ra < 0 ? 99 : ra) - (rb < 0 ? 99 : rb)
    })
    return ranked.map(avatar => ({ id: avatar.id, label: `${avatar.label || avatar.agentType}${avatar.agentType ? ` (${avatar.agentType})` : ''}` }))
  }, [avatars])
  const speakerAvatarId = useMemo(() => {
    if (stored.avatarId === 'none') return ''
    if (stored.avatarId && avatars.some(avatar => avatar.id === stored.avatarId)) return stored.avatarId
    return voiceAvatarOptions[0]?.id || ''
  }, [avatars, stored.avatarId, voiceAvatarOptions])
  const speakerAvatarIdRef = useRef(speakerAvatarId)
  speakerAvatarIdRef.current = speakerAvatarId

  const providers = useMemo<ProviderEntry[]>(() => [...(config?.providers || []), TEST_PATTERN_ENTRY], [config])
  const providerFor = useCallback((source: RealtimeCallSource): ProviderEntry | null => {
    if (source === 'test-pattern') return TEST_PATTERN_ENTRY
    return config?.providers.find(provider => provider.id === source) || null
  }, [config])
  const current = providerFor(stored.source)
  // Mazed Percept over LiveKit has no video face: in video mode it SEES (camera, screen or this Oasis view), and the
  // stage previews what it sees. That preview never goes above the avatar in the world.
  const sees = current?.transport === 'livekit'
  const settings = useMemo<RealtimeCallSettings | null>(() => {
    if (!current) return null
    return normalizeCallSettings(current, { ...stored.perSource[stored.source], mode: stored.mode })
  }, [current, stored])
  const videoCapable = Boolean(current?.modes.includes('video'))
  const inCall = callState === 'connecting' || callState === 'live'
  const inCallRef = useRef(inCall)
  inCallRef.current = inCall

  const updateStored = useCallback((updater: (value: StoredSettings) => StoredSettings) => {
    setStored(previous => {
      const next = updater(previous)
      writeStored(next)
      return next
    })
  }, [])

  // ── the views: E side panel, F full screen ───────────────────────────────────────────────────────────
  /** Open, switch or close a view. Opening takes agent focus (a free mouse, the world's keys off) from whoever had
   *  it; closing gives the camera and the look back unless a village agent or a world window took over. */
  const setViewTo = useCallback((next: RealtimeViewKind) => {
    const previous = viewRef.current
    if (previous === next) return
    if (next !== 'none' && previous === 'none') {
      // Whoever had the focus lets go first, while this view still reads as closed: their way out (an image's
      // focusImage(null) runs returnToPrevious at once) must not look like someone closing this view.
      const store = useOasisStore.getState()
      if (store.agentEngine?.focusedAgentId) leaveVillageFocus()
      if (store.focusedAgentWindowId) store.focusAgentWindow(null)
      if (store.focusedImageId) store.focusImage(null)
    }
    viewRef.current = next
    setView(next)
    if (next !== 'none' && previous === 'none') {
      // Placing or painting owns the camera's way back: the view opens over it without taking focus.
      if (isVillageFocusBlocked()) return
      const input = useInputManager.getState()
      input.pushUILayer(VIEW_LAYER)
      if (useInputManager.getState().inputState !== 'agent-focus') useInputManager.getState().enterAgentFocus()
      return
    }
    if (next === 'none') {
      useInputManager.getState().popUILayer(VIEW_LAYER)
      const store = useOasisStore.getState()
      if (store.agentEngine?.focusedAgentId || store.focusedAgentWindowId || store.focusedImageId) return
      const after = useInputManager.getState()
      if (isFocusInputState(after.inputState) && after._uiLayerStack.length === 0) after.returnToPrevious()
    }
  }, [])

  /** A body the next view speaks through: asked for by a request, placed once the world has loaded; its full screen
   *  opens then too (opened earlier, the world's load takes the focus back and closes it). */
  const wantBodyRef = useRef<{ requested: string | null; world: string } | null>(null)
  /** A world has loaded since the page opened: from then on a spawn is fenced to the world it was asked in. */
  const worldLoadedRef = useRef(false)
  const placeWantedBody = useCallback(() => {
    const want = wantBodyRef.current
    if (!want) return
    const store = useOasisStore.getState()
    // The spawn belongs to the world it was asked in: gone to another before that world loaded, it is dropped.
    // Asked while the page was still booting (no world loaded yet: ?call=), it takes the first world that loads.
    if (want.world && shownWorldOf(store) !== want.world) { wantBodyRef.current = null; return }
    if (!store._worldReady) return
    worldLoadedRef.current = true
    wantBodyRef.current = null
    const id = realtimeBodyFor(store.placedAgentAvatars, want.requested)
      || store.assignSharedAgentAvatar(REALTIME_AGENT_AVATAR_TYPE, REALTIME_AGENT_AVATAR_URL)
    if (id) updateStored(value => (value.avatarId === id ? value : { ...value, avatarId: id }))
    setViewTo('screen')
  }, [setViewTo, updateStored])

  // The spawn is dropped the moment the screen leaves its world, so A to B and back to A between polls drops it too.
  useEffect(() => useOasisStore.subscribe(state => {
    const want = wantBodyRef.current
    if (want?.world && shownWorldOf(state) !== want.world) wantBodyRef.current = null
  }), [])

  /** Every way in (the spell, the launcher, ?call=, an old Real-time window): a body, then its full screen. */
  const spawnAgent = useCallback((avatarId: string | null) => {
    const store = useOasisStore.getState()
    if (store._worldReady) worldLoadedRef.current = true
    wantBodyRef.current = { requested: avatarId, world: worldLoadedRef.current ? shownWorldOf(store) : '' }
    placeWantedBody()
  }, [placeWantedBody])

  /** Which body E / F and the hint go to now. Run inside the village's proximity call, so the keys and the village
   *  hint are one answer from the same tick; the panel's own tick runs it only while the village does not. */
  const updateReach = useCallback(() => {
    const store = useOasisStore.getState()
    const village = villageAgentRef.current
    const fresh = Boolean(village && performance.now() - village.at < 1000)
    const found = realtimeBodyInReach({
      actor: getVillageActorPosition(),
      avatars: store.placedAgentAvatars,
      speakerId: speakerAvatarIdRef.current || null,
      inCall: inCallRef.current,
      villageAgentDistance: fresh && village ? village.distance : null,
      villageAgentHolds: fresh && village ? village.holds : false,
      positionOf: avatar => getLiveObjectTransform(avatar.id)?.position || avatar.position,
    })
    nearRef.current = found
    setNear(previous => ((previous?.id ?? null) === (found?.id ?? null) ? previous : found))
  }, [])

  /** E / F from the world speak through the body you walked up to. */
  const openAt = useCallback((next: RealtimeViewKind) => {
    const body = nearRef.current
    if (next !== 'none' && viewRef.current === 'none' && body) updateStored(value => (value.avatarId === body.id ? value : { ...value, avatarId: body.id }))
    setViewTo(next)
  }, [setViewTo, updateStored])

  /** What E, F or Esc does to this agent (null: not its key). The village asks the same before it acts. */
  const keyAction = useCallback((event: KeyboardEvent): RealtimeViewKind | null => {
    const store = useOasisStore.getState()
    return realtimeKeyAction({
      code: event.code,
      ctrl: event.ctrlKey,
      meta: event.metaKey,
      alt: event.altKey,
      repeat: event.repeat,
      typing: isTypingTarget(event.target),
      view: viewRef.current,
      nearAvatarId: nearRef.current?.id ?? null,
      villageFocused: Boolean(store.agentEngine?.focusedAgentId),
      blocked: hasActiveUILayer() || isVillageFocusBlocked() || Boolean(store.focusedAgentWindowId || store.focusedImageId),
    })
  }, [])

  useEffect(() => {
    if (hosted) return
    const onKeyDown = (event: KeyboardEvent) => {
      const next = keyAction(event)
      if (next === null) return
      event.preventDefault()
      event.stopImmediatePropagation()
      openAt(next)
    }
    window.addEventListener('keydown', onKeyDown, { capture: true })
    // The village's own E / F stay off while these keys are this agent's (its handler runs first).
    const removeYield = addVillageKeyYield(event => keyAction(event) !== null)
    // Standing nearer to this body than to a village agent (or with a view open): the village agent's hint goes quiet.
    const removeRival = addVillageProximityRival((actor, agentDistance) => {
      // No actor with an agent in reach: the village keeps quiet for an agent that holds the keys (called or following
      // and close, or open), so this body takes neither its keys nor its hint.
      villageAgentRef.current = { distance: agentDistance, holds: actor === null && agentDistance !== null, at: performance.now() }
      updateReach()
      return actor
        ? realtimeWinsProximity(viewRef.current !== 'none', nearRef.current?.distance ?? null, agentDistance)
        : viewRef.current !== 'none'
    })
    return () => {
      window.removeEventListener('keydown', onKeyDown, { capture: true })
      removeYield()
      removeRival()
    }
  }, [hosted, keyAction, openAt, updateReach])

  // Which body is within reach (the hint and E / F), and a wanted body once the world has loaded.
  useEffect(() => {
    if (hosted) return
    const tick = () => {
      placeWantedBody()
      const store = useOasisStore.getState()
      if (store._worldReady) worldLoadedRef.current = true
      // While the village ticks, its proximity call decides (with its hint); otherwise this tick does.
      const village = villageAgentRef.current
      if (!village || performance.now() - village.at >= 300) updateReach()
    }
    tick()
    const timer = window.setInterval(tick, 150)
    return () => window.clearInterval(timer)
  }, [hosted, placeWantedBody, updateReach])

  // Whoever else ends the focus (Esc in the world, a click on it, a village agent or a world window opening) closes
  // the view; a pointer lock landing while it is open is undone (the view needs a free mouse).
  useEffect(() => {
    if (hosted) return
    const offInput = useInputManager.subscribe((state, previous) => {
      if (viewRef.current === 'none') return
      const layerDropped = previous._uiLayerStack.includes(VIEW_LAYER) && !state._uiLayerStack.includes(VIEW_LAYER)
      if ((isFocusInputState(previous.inputState) && !isFocusInputState(state.inputState)) || layerDropped) {
        setViewTo('none')
        return
      }
      if (state.pointerLocked && !previous.pointerLocked && isFocusInputState(state.inputState)) state.releasePointerLock()
    })
    const offStore = useOasisStore.subscribe((state, previous) => {
      if (viewRef.current === 'none') return
      const villageOpened = Boolean(state.agentEngine?.focusedAgentId) && !previous.agentEngine?.focusedAgentId
      const windowOpened = Boolean(state.focusedAgentWindowId) && state.focusedAgentWindowId !== previous.focusedAgentWindowId
        && realtimeWindowAvatar(state, state.focusedAgentWindowId) === null
      const imageOpened = Boolean(state.focusedImageId) && !previous.focusedImageId
      if (villageOpened || windowOpened || imageOpened) setViewTo('none')
    })
    return () => { offInput(); offStore() }
  }, [hosted, setViewTo])

  useEffect(() => {
    const onResize = () => setViewport({ width: window.innerWidth, height: window.innerHeight })
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // Unmount (a world switch keeps it; leaving the Oasis does not): let go of the layer.
  useEffect(() => () => { useInputManager.getState().popUILayer(VIEW_LAYER) }, [])

  // ── opening ────────────────────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (hosted) return
    const apply = (request: RealtimeCallRequest) => {
      // A summoned character (the summon circle's Mazed tile) also hands over its voice and who it is.
      const detail = request as RealtimeCallRequest & { voice?: unknown; instructions?: unknown }
      const source = detail.provider === 'test' || detail.provider === 'test-pattern' ? 'test-pattern' : isRealtimeProviderId(detail.provider) ? detail.provider : null
      const avatarId = typeof detail.avatarId === 'string' && detail.avatarId ? detail.avatarId : null
      const voice = typeof detail.voice === 'string' ? detail.voice : null
      const instructions = typeof detail.instructions === 'string' ? detail.instructions : null
      if (source || detail.mode === 'video' || detail.mode === 'voice' || avatarId) {
        updateStored(value => ({
          ...value,
          ...(source ? { source } : {}),
          ...(detail.mode === 'video' || detail.mode === 'voice' ? { mode: detail.mode } : {}),
          ...(avatarId ? { avatarId } : {}),
          ...(source && (voice !== null || instructions !== null) ? { perSource: { ...value.perSource, [source]: {
            ...(value.perSource[source] || {}),
            ...(voice !== null ? { voice } : {}),
            ...(instructions !== null ? { instructions } : {}),
          } } } : {}),
        }))
      }
      spawnAgent(avatarId)
    }
    // The event carries the request; take the kept copy too so it cannot open the panel a second time.
    const onOpen = (event: Event) => {
      takeRealtimeCallRequest()
      apply((event as CustomEvent<RealtimeCallRequest>).detail || {})
    }
    window.addEventListener(REALTIME_CALL_EVENT, onOpen)
    // A request made before this lazy panel loaded (the Real-time spell cast early, or ?call= in the address, which
    // OasisClient turns into a request before it cleans the address) is kept: take it now.
    const queued = takeRealtimeCallRequest()
    if (queued) apply(queued)
    return () => window.removeEventListener(REALTIME_CALL_EVENT, onOpen)
  }, [hosted, spawnAgent, updateStored])

  // A placed Real-time agent window (the old OpenAI voice window, still in saved worlds): focusing it (F, E, a
  // click, the agents menu) opens this panel with that agent's avatar as the voice instead of the old panel.
  // NPC windows (Quest Zero) and Gemini windows keep their own panels.
  useEffect(() => {
    if (hosted) return
    const redirect = (focusedId: string | null) => {
      const avatarId = realtimeWindowAvatar(useOasisStore.getState(), focusedId)
      if (avatarId === null) return
      useOasisStore.getState().focusAgentWindow(null)
      requestRealtimeCall(avatarId ? { avatarId } : {})
    }
    redirect(useOasisStore.getState().focusedAgentWindowId)
    return useOasisStore.subscribe((state, previous) => {
      if (state.focusedAgentWindowId !== previous.focusedAgentWindowId) redirect(state.focusedAgentWindowId)
    })
  }, [hosted])

  useEffect(() => {
    if (view === 'none' || hosted || config) return
    let cancelled = false
    fetch('/api/realtime-call/config', { cache: 'no-store' })
      .then(async response => {
        const payload = await response.json() as RealtimeCallConfigPayload
        if (!response.ok || !Array.isArray(payload.providers)) throw new Error('The realtime config did not load.')
        if (cancelled) return
        setConfig(payload)
        setStored(value => {
          if (window.localStorage.getItem(SETTINGS_KEY)) return value
          const next = { ...value, source: payload.defaultProvider as RealtimeCallSource }
          writeStored(next)
          return next
        })
      })
      .catch(error => { if (!cancelled) setConfigError(error instanceof Error ? error.message : 'The realtime config did not load.') })
    return () => { cancelled = true }
  }, [config, hosted, view])

  // ── audio out: the voice through a 3D panner at the speaking avatar, and into its lip-sync ─────────
  /** Bumped by every detach: a voice attach still waiting on the audio context checks it and gives up, so a
   *  hang-up during that wait can't bring the old call's voice back. */
  const voiceGenRef = useRef(0)
  const detachVoice = useCallback(() => {
    voiceGenRef.current += 1
    const nodes = outNodesRef.current
    if (nodes) {
      try { nodes.source.disconnect() } catch {}
      try { nodes.gain.disconnect() } catch {}
      try { nodes.panner.disconnect() } catch {}
      outNodesRef.current = null
    }
    const lip = voiceLipSyncRef.current
    if (lip) {
      unregisterLipSync(lip.avatarId, lip.ctrl)
      lip.ctrl.detach()
      voiceLipSyncRef.current = null
    }
  }, [])

  const attachVoice = useCallback(async (stream: MediaStream | null) => {
    detachVoice()
    const gen = voiceGenRef.current
    if (!stream || !stream.getAudioTracks().length) return
    let ctx = outCtxRef.current
    if (!ctx || ctx.state === 'closed') {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      ctx = new AC()
      outCtxRef.current = ctx
    }
    await ctx.resume().catch(() => {})
    // Hung up, the panel closed, or another stream took over while the context woke up.
    if (gen !== voiceGenRef.current || outCtxRef.current !== ctx || ctx.state === 'closed') return
    const source = ctx.createMediaStreamSource(stream)
    const gain = ctx.createGain()
    const panner = ctx.createPanner()
    panner.panningModel = 'HRTF'
    panner.distanceModel = 'linear'
    panner.refDistance = 1
    panner.maxDistance = SPATIAL_RANGE
    panner.rolloffFactor = 1
    source.connect(gain)
    gain.connect(panner)
    panner.connect(ctx.destination)
    outNodesRef.current = { source, gain, panner }

    const avatarId = speakerAvatarIdRef.current
    if (avatarId) {
      const ctrl = createLipSyncController()
      registerLipSync(avatarId, ctrl)
      voiceLipSyncRef.current = { avatarId, ctrl }
      void resumeLipSyncContext().then(() => {
        if (voiceLipSyncRef.current?.ctrl === ctrl) ctrl.attachStream(stream)
      }).catch(() => {})
    }
  }, [detachVoice])

  // Keep the panner on the avatar and the listener on the camera.
  useEffect(() => {
    if (!inCall) return
    let raf = 0
    const tick = () => {
      raf = window.requestAnimationFrame(tick)
      const ctx = outCtxRef.current
      const nodes = outNodesRef.current
      if (!ctx || !nodes) return
      const listener = getCameraSnapshot() || (() => {
        const pose = getPlayerAvatarPose()
        return pose ? { position: pose.position, forward: pose.forward } : null
      })()
      if (listener) {
        setAudioParam3(ctx.listener, ['positionX', 'positionY', 'positionZ'], listener.position)
        setAudioParam3(ctx.listener, ['forwardX', 'forwardY', 'forwardZ'], listener.forward)
      }
      const avatarId = speakerAvatarIdRef.current
      const store = useOasisStore.getState()
      const live = avatarId ? getLiveObjectTransform(avatarId) : null
      const placed = avatarId ? store.placedAgentAvatars.find(avatar => avatar.id === avatarId) : null
      const base = live?.position || placed?.position || null
      // No avatar: the voice sits on the listener (plain stereo, full volume).
      const at: [number, number, number] = base
        ? [base[0], base[1] + AVATAR_MOUTH_HEIGHT, base[2]]
        : listener?.position || [0, AVATAR_MOUTH_HEIGHT, 0]
      setAudioParam3(nodes.panner, ['positionX', 'positionY', 'positionZ'], at)
    }
    raf = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(raf)
  }, [inCall])

  const attachMicLipSync = useCallback((stream: MediaStream | null) => {
    if (micLipSyncRef.current) {
      unregisterLipSync(PLAYER_AVATAR_LIPSYNC_ID, micLipSyncRef.current)
      micLipSyncRef.current.detach()
      micLipSyncRef.current = null
    }
    if (!stream) return
    const ctrl = createWLipSyncLegacyController(MIC_LIPSYNC_TUNING)
    micLipSyncRef.current = ctrl
    registerLipSync(PLAYER_AVATAR_LIPSYNC_ID, ctrl)
    void resumeLipSyncContext().then(() => { if (micLipSyncRef.current === ctrl) ctrl.attachStream(stream) }).catch(() => {})
  }, [])

  // ── video: the panel's own screen and the surface in the world ────────────────────────────────────
  const currentAccent = current?.accent || '#C084FC'
  const currentLabel = current?.label || 'Realtime'
  const videoStreamRef = useRef<MediaStream | null>(null)
  videoStreamRef.current = videoStream
  /** The view's video element (the panel's or the screen's: a view change mounts a new one) gets the stream at once. */
  const setVideoEl = useCallback((el: HTMLVideoElement | null) => {
    videoElRef.current = el
    const stream = videoStreamRef.current
    if (el && stream) {
      el.srcObject = new MediaStream(stream.getVideoTracks())
      void el.play().catch(() => {})
    }
  }, [])
  useEffect(() => {
    const el = videoElRef.current
    if (el && el.srcObject !== videoStream) {
      el.srcObject = videoStream ? new MediaStream(videoStream.getVideoTracks()) : null
      if (videoStream) void el.play().catch(() => {})
    }
    if (!videoStream || !videoStream.getVideoTracks().length) {
      removeLiveVideo(VIDEO_ID)
      return
    }
    if (!anchorRef.current) {
      const pose = getPlayerAvatarPose()
      anchorRef.current = pose
        ? [pose.position[0] + pose.forward[0] * 2.6, pose.position[1], pose.position[2] + pose.forward[2] * 2.6]
        : [0, 0, -3]
    }
    publishLiveVideo({
      id: VIDEO_ID,
      stream: videoStream,
      avatarId: speakerAvatarId || null,
      label: currentLabel,
      accent: currentAccent,
      anchor: anchorRef.current,
      inWorld: stored.videoInWorld && !sees,
    })
  }, [videoStream]) // eslint-disable-line react-hooks/exhaustive-deps -- the entry's details follow below without re-publishing

  useEffect(() => {
    updateLiveVideo(VIDEO_ID, { avatarId: speakerAvatarId || null, inWorld: stored.videoInWorld && !sees, accent: currentAccent, label: currentLabel })
  }, [currentAccent, currentLabel, speakerAvatarId, stored.videoInWorld, sees])

  // A new speaking avatar mid-call: move the lip-sync to it.
  useEffect(() => {
    const handle = handleRef.current
    if (!handle || !inCall) return
    if ((voiceLipSyncRef.current?.avatarId || '') === speakerAvatarId) return
    void attachVoice(handle.voiceStream)
  }, [attachVoice, inCall, speakerAvatarId])

  // ── the call ───────────────────────────────────────────────────────────────────────────────────────
  const pushSystem = useCallback((message: string) => {
    setLines(previous => [...previous, { id: `${Date.now()}-${previous.length}:system`, role: 'system' as const, text: message, final: true, at: Date.now() }].slice(-200))
  }, [])

  const hangUp = useCallback((reason?: string) => {
    callSeqRef.current += 1
    abortRef.current?.abort()
    abortRef.current = null
    handleRef.current?.stop()
    handleRef.current = null
    micRef.current = null
    detachVoice()
    attachMicLipSync(null)
    setVideoStream(null)
    removeLiveVideo(VIDEO_ID)
    anchorRef.current = null
    setListening(false)
    setSpeaking(false)
    setLiveSettings(null)
    liveSourceRef.current = null
    requestedRef.current = null
    visitRef.current?.stop()
    visitRef.current = null
    setCallState(reason ? 'error' : 'idle')
    setCallDetail(reason || '')
    if (reason) pushSystem(reason)
  }, [attachMicLipSync, detachVoice, pushSystem])

  const onEvent = useCallback((seq: number, event: RealtimeCallEvent) => {
    if (callSeqRef.current !== seq) return
    switch (event.type) {
      case 'state':
        setCallState(event.state)
        if (event.detail) setCallDetail(event.detail)
        break
      case 'listening': setListening(event.on); break
      case 'speaking': setSpeaking(event.on); break
      case 'interrupted': setSpeaking(false); break
      case 'caption': setLines(previous => applyCaption(previous, event, Date.now())); break
      case 'error':
        if (event.fatal) hangUp(event.message)
        else pushSystem(event.message)
        break
      default: break
    }
  }, [hangUp, pushSystem])

  const startCall = useCallback(async () => {
    if (!settings || !current) return
    // Whatever comes next, the old call ends first (also when the new provider turns out to be unavailable).
    hangUp()
    if (!current.configured) {
      setCallState('error')
      setCallDetail(current.blocker)
      return
    }
    const seq = callSeqRef.current
    const abort = new AbortController()
    abortRef.current = abort
    requestedRef.current = { source: stored.source, settings }
    // Bound to this visit: leaving its world even for one store update (B then back to A in one batch) ends it.
    const visit = watchCallVisit(useOasisStore, () => {
      if (callSeqRef.current === seq) hangUp('The call stopped because you left its world.')
    })
    visitRef.current = visit
    liveSourceRef.current = stored.source
    setCallState('connecting')
    setCallDetail('')
    void resumeLipSyncContext().catch(() => {})
    const pose = getPlayerAvatarPose()
    try {
      const { handle, settings: used } = await startRealtimeCall({
        source: stored.source,
        settings,
        worldId: visit.world,
        // Tools act on the call's world while its visit lasts; null (refuse the tool) once the call was
        // replaced or the visit ended, even if the screen is back on the same world.
        getWorldId: () => (callSeqRef.current === seq ? visit.toolWorld() : null),
        agentType: REALTIME_CALL_AGENT_TYPE,
        playerContext: pose ? { avatar: { position: pose.position } } : undefined,
        signal: abort.signal,
        onEvent: event => onEvent(seq, event),
        onMic: mic => {
          if (callSeqRef.current !== seq) return
          micRef.current = mic
          mic.getAudioTracks().forEach(track => { track.enabled = !micMutedRef.current })
        },
        onStreams: streams => {
          if (callSeqRef.current !== seq) return
          void attachVoice(streams.voice)
          setVideoStream(streams.video)
        },
        onToolStart: call => {
          if (callSeqRef.current !== seq) return
          setLines(previous => [...previous, {
            id: `${Date.now()}-${previous.length}:tool-${call.callId}`,
            role: 'tool' as const, text: call.name, final: false, at: Date.now(), toolName: call.name, toolState: 'running' as const,
          }].slice(-200))
        },
        onToolDone: (call, run) => {
          if (callSeqRef.current !== seq) return
          setLines(previous => previous.map(line => line.id.endsWith(`:tool-${call.callId}`)
            ? { ...line, final: true, toolState: run.ok ? 'done' as const : 'failed' as const, text: `${call.name} · ${(run.durationMs / 1000).toFixed(1)} s${run.ok ? '' : ` · ${String(run.output.error || 'failed')}`}` }
            : line))
        },
      })
      if (callSeqRef.current !== seq) {
        handle.stop()
        return
      }
      handleRef.current = handle
      setLiveSettings(used)
      attachMicLipSync(handle.micStream)
      // The mute button may have been pressed while the call was connecting.
      handle.setMicMuted(micMutedRef.current)
      pushSystem(`${current.label} · ${used.model}${used.voice ? ` · ${used.voice}` : ''}${used.mode === 'video' ? ' · video' : ''}`)
    } catch (error) {
      if (callSeqRef.current !== seq) return
      hangUp(error instanceof Error ? error.message : 'The call could not start.')
    }
  }, [attachMicLipSync, attachVoice, current, hangUp, onEvent, pushSystem, settings, shownWorldId, stored.source])

  // Settings changed mid-call (or while it was still connecting): hot-switch when the provider can, otherwise
  // call again with the new ones. A source change always calls again.
  useEffect(() => {
    const requested = requestedRef.current
    if (!requested || !settings || !current) return
    if (callState !== 'connecting' && callState !== 'live') return
    const sameSource = requested.source === stored.source
    if (sameSource && JSON.stringify(requested.settings) === JSON.stringify(settings)) return
    const handle = handleRef.current
    if (sameSource && callState === 'live' && handle && !settingsNeedReconnect(current, requested.settings, settings) && handle.hotSwitch(settings)) {
      requestedRef.current = { source: stored.source, settings }
      setLiveSettings(settings)
      pushSystem(`Switched live: ${settings.voice}${settings.mode === 'video' ? ` · ${settings.avatar} · ${settings.quality}` : ''}`)
      return
    }
    pushSystem(sameSource ? 'Reconnecting with the new settings…' : `Switching to ${current.label}…`)
    void startCall()
  }, [settings, stored.source, callState]) // eslint-disable-line react-hooks/exhaustive-deps -- a settings, source or call-state change triggers a switch

  // Unmount: cancel a call still connecting, hang up a live one, and let go of the voice, the lips and the video.
  useEffect(() => () => {
    callSeqRef.current += 1
    visitRef.current?.stop()
    visitRef.current = null
    abortRef.current?.abort()
    abortRef.current = null
    handleRef.current?.stop()
    handleRef.current = null
    micRef.current = null
    detachVoice()
    attachMicLipSync(null)
    removeLiveVideo(VIDEO_ID)
    void outCtxRef.current?.close().catch(() => {})
    outCtxRef.current = null
  }, []) // eslint-disable-line react-hooks/exhaustive-deps -- both callbacks are stable

  useEffect(() => {
    const el = transcriptRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [lines, tab, view])

  const setSourceSetting = useCallback((key: keyof RealtimeCallSettings, value: string) => {
    updateStored(previous => ({
      ...previous,
      perSource: { ...previous.perSource, [previous.source]: { ...previous.perSource[previous.source], [key]: value } },
    }))
  }, [updateStored])

  const sendText = useCallback(() => {
    const value = text.trim()
    if (!value || !handleRef.current) return
    handleRef.current.sendText(value)
    if (liveSourceRef.current !== 'test-pattern') {
      setLines(previous => [...previous, { id: `${Date.now()}-${previous.length}:typed`, role: 'user' as const, text: value, final: true, at: Date.now() }].slice(-200))
    }
    setText('')
  }, [text])

  const onKeyDown = (event: ReactKeyboardEvent) => {
    event.stopPropagation()
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      sendText()
    }
    if (event.key === 'Escape') (event.target as HTMLElement).blur()
  }

  if (hosted) return null

  const mode = settings?.mode || stored.mode
  const videoMode = mode === 'video'
  const captionLines = lines.filter(line => line.role === 'user' || line.role === 'assistant').slice(-3)
  const textured = kitStyle !== 'glass'
  const body = avatars.find(avatar => avatar.id === speakerAvatarId) || null
  const agentName = body?.label || 'Real-time agent'
  const stateColor = callState === 'live' ? '#4ade80' : callState === 'connecting' ? '#facc15' : callState === 'error' ? '#f87171' : '#64748b'

  if (view === 'none') {
    const hint = near && !villageFocused
    // No floating launcher (the owner, 19 Dec): a Real-time agent is summoned from the Summon spell like any other.
    if (!hint && !inCall) return null
    return (
      <>
        {hint && (
          <div
            data-oasis-panel="realtime-agent-hint"
            className="pointer-events-none fixed bottom-24 left-1/2 z-[9997] -translate-x-1/2 rounded-full border border-white/15 bg-[#07090f]/80 px-3.5 py-1.5 text-[12px] font-semibold text-white/85 shadow-lg backdrop-blur"
          >
            <span style={{ color: currentAccent }}>{avatars.find(avatar => avatar.id === near.id)?.label || 'Real-time agent'}</span>
            <span className="text-white/55"> · E side panel · F full screen</span>
          </div>
        )}
        {inCall ? (
          <div
            data-oasis-panel="realtime-agent-chip"
            className="fixed bottom-4 right-4 z-[9997] flex items-center gap-2 rounded-full border border-white/15 bg-[#07090f]/85 py-1 pl-3 pr-1 text-[12px] text-white/85 shadow-lg backdrop-blur"
            onPointerDown={event => event.stopPropagation()}
          >
            <span className="h-2 w-2 rounded-full" style={{ background: stateColor }} />
            <span className="font-semibold">{agentName}</span>
            <span className="text-white/50">{speaking ? 'speaking' : listening ? 'hearing you' : STATE_LABEL[callState]}</span>
            <button type="button" onClick={() => setViewTo('panel')} className="rounded-full px-2.5 py-1 font-semibold text-white/80 hover:bg-white/10 hover:text-white">Open</button>
            <button type="button" onClick={() => hangUp()} className="rounded-full bg-rose-500/90 px-2.5 py-1 font-semibold text-white hover:bg-rose-400">Hang up</button>
          </div>
        ) : null}
      </>
    )
  }

  const screen = view === 'screen'
  const geometry = getSessionPanelGeometry(viewport.width, viewport.height)
  const frameStyle: CSSProperties = screen
    ? { left: 24, right: 24, top: 24, bottom: 24 }
    : geometry.side === 'right'
      ? { right: geometry.margin, top: geometry.margin, width: geometry.width, height: geometry.height }
      : { left: geometry.margin, bottom: geometry.margin, width: geometry.width, height: geometry.height }
  const glassStyle: CSSProperties = {
    background: screen ? 'linear-gradient(160deg, rgba(8,12,24,0.94) 0%, rgba(4,6,14,0.96) 100%)' : 'linear-gradient(160deg, rgba(10,16,30,0.86) 0%, rgba(4,8,18,0.92) 100%)',
    border: `1px solid ${currentAccent}66`,
    boxShadow: `inset 0 3px 0 ${currentAccent}, 0 0 46px ${currentAccent}2a, 0 12px 40px rgba(0,0,0,0.55)`,
    backdropFilter: 'blur(10px)',
  }

  const modeSwitch = (
    <div className="flex w-full shrink-0 rounded-xl bg-white/[0.06] p-1">
      {(['voice', 'video'] as const).map(option => {
        const active = mode === option
        const disabled = option === 'video' && !videoCapable
        return (
          <button
            key={option}
            type="button"
            data-realtime-mode={option}
            disabled={disabled}
            title={disabled ? `${currentLabel} has no video` : undefined}
            onClick={() => updateStored(value => ({ ...value, mode: option }))}
            className="flex-1 rounded-lg px-3 py-2 text-[14px] font-bold tracking-wide transition disabled:cursor-not-allowed disabled:opacity-30"
            style={active ? { background: currentAccent, color: '#07090f' } : { color: 'rgba(255,255,255,0.75)' }}
          >
            {option === 'voice' ? '🎙 Voice' : '🎥 Video'}
          </button>
        )
      })}
    </div>
  )

  const callControls = (
    <>
      <div className="flex items-center gap-2">
        {inCall ? (
          <button type="button" data-realtime-action="hang-up" onClick={() => hangUp()} className="flex-1 rounded-xl bg-rose-500 px-3 py-2.5 text-[14px] font-bold text-white hover:bg-rose-400">
            Hang up
          </button>
        ) : (
          <button
            type="button"
            data-realtime-action="start"
            disabled={!current?.configured || !settings}
            onClick={() => void startCall()}
            className="flex-1 rounded-xl px-3 py-2.5 text-[14px] font-bold text-[#07090f] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-35"
            style={{ background: currentAccent }}
          >
            {videoMode ? 'Start video call' : 'Start voice call'}
          </button>
        )}
        <button
          type="button"
          data-realtime-action="mic"
          disabled={!inCall}
          onClick={() => {
            const next = !micMuted
            setMicMuted(next)
            micMutedRef.current = next
            // Still connecting: the handle is not here yet, so the open microphone is silenced directly.
            micRef.current?.getAudioTracks().forEach(track => { track.enabled = !next })
            handleRef.current?.setMicMuted(next)
          }}
          className="rounded-xl border border-white/15 px-3 py-2.5 text-[13px] font-semibold disabled:opacity-30"
          title={micMuted ? 'Unmute the microphone' : 'Mute the microphone'}
        >
          {micMuted ? '🔇' : '🎙'}
        </button>
      </div>
      <div className="flex items-center gap-2 pt-1.5 text-[11px] text-white/55" data-realtime-state={callState}>
        <span className="h-2 w-2 rounded-full" style={{ background: stateColor }} />
        <span>{STATE_LABEL[callState]}</span>
        <span className="text-white/40">· {currentLabel}{settings ? ` · ${settings.voice}` : ''}</span>
        {callState === 'live' && listening && <span className="text-sky-300">· hearing you</span>}
        {callState === 'live' && speaking && <span style={{ color: currentAccent }}>· speaking</span>}
        {callDetail && <span className="truncate text-rose-300" title={callDetail}>· {callDetail}</span>}
      </div>
      {current && !current.configured && (
        <div className="mt-2 rounded-lg border border-amber-300/30 bg-amber-300/10 px-3 py-2 text-[12px] leading-snug text-amber-100">
          {current.blocker} <button type="button" className="underline" onClick={() => setTab('settings')}>Pick another in Settings</button>
        </div>
      )}
    </>
  )

  const stage = (
    <div className={`flex min-h-0 flex-col ${screen ? 'flex-1' : ''}`}>
      <div className={`relative w-full overflow-hidden rounded-xl border border-white/10 bg-black ${screen ? 'min-h-0 flex-1' : 'aspect-video'}`}>
        <video ref={setVideoEl} data-realtime-video muted playsInline autoPlay className="absolute inset-0 h-full w-full object-contain" />
        {!videoStream && (
          <div className="absolute inset-0 flex items-center justify-center text-[12px] text-white/40">
            {sees ? (inCall ? 'Starting what it sees…' : `What ${currentLabel} sees shows here`) : inCall ? 'Waiting for video…' : 'Video shows here and above the body in the world'}
          </div>
        )}
      </div>
      <div className={`mt-1.5 min-h-[44px] rounded-lg bg-black/60 px-2.5 py-1.5 leading-snug ${screen ? 'text-[16px]' : 'text-[13px]'}`}>
        {captionLines.length === 0
          ? <span className="text-white/30">Captions</span>
          : captionLines.map(line => (
            <div key={line.id} className={line.role === 'user' ? 'text-sky-200/80' : 'text-white'}>
              <span className="mr-1 text-[10px] uppercase tracking-wider opacity-50">{line.role === 'user' ? 'You' : agentName}</span>
              {line.text}
            </div>
          ))}
      </div>
    </div>
  )

  const transcript = (
    <div ref={transcriptRef} data-realtime-transcript className="min-h-0 flex-1 space-y-1.5 overflow-y-auto border-t border-white/10 py-2.5">
      {lines.length === 0 && <div className="text-[12px] text-white/30">The transcript of the call shows here.</div>}
      {lines.map(line => (
        <div key={line.id} className={screen ? 'text-[14px] leading-snug' : 'text-[12.5px] leading-snug'} data-line-role={line.role}>
          {line.role === 'tool' ? (
            <span className={line.toolState === 'failed' ? 'text-rose-300' : line.toolState === 'running' ? 'text-amber-200' : 'text-emerald-300/80'}>
              {line.toolState === 'running' ? '⟳' : line.toolState === 'failed' ? '✕' : '✓'} {line.text}
            </span>
          ) : line.role === 'system' ? (
            <span className="text-white/40">{line.text}</span>
          ) : (
            <>
              <span className="mr-1.5 text-[10px] font-semibold uppercase tracking-wider" style={{ color: line.role === 'user' ? '#7dd3fc' : currentAccent }}>
                {line.role === 'user' ? 'You' : agentName}
              </span>
              <span className={line.final ? 'text-white/90' : 'text-white/70'}>{line.text}</span>
            </>
          )}
        </div>
      ))}
    </div>
  )

  const composer = (
    <div className="flex gap-2 border-t border-white/10 pt-2.5">
      <input
        data-realtime-input
        value={text}
        disabled={!inCall}
        onChange={event => setText(event.target.value)}
        onKeyDown={onKeyDown}
        onKeyUp={event => event.stopPropagation()}
        onFocus={() => setTyping(true)}
        onBlur={() => setTyping(false)}
        placeholder={inCall ? 'Type to it (Enter sends)' : 'Start a call to talk or type'}
        className={`min-w-0 flex-1 rounded-lg border border-white/15 bg-black/50 px-2.5 text-white outline-none placeholder:text-white/30 focus:border-white/40 disabled:opacity-40 ${screen ? 'py-2.5 text-[15px]' : 'py-1.5 text-[13px]'}`}
      />
      <button type="button" disabled={!inCall || !text.trim()} onClick={sendText} className="rounded-lg border border-white/15 px-3 text-[13px] font-semibold disabled:opacity-30">
        Send
      </button>
    </div>
  )

  const settingsPage = (
    <div data-realtime-settings className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
      <div>
        <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/45">Provider</div>
        <div className="flex flex-wrap gap-1.5">
          {!config && !configError && <span className="text-[12px] text-white/50">Loading providers…</span>}
          {configError && <span className="text-[12px] text-rose-300">{configError}</span>}
          {config && providers.map(provider => {
            const source: RealtimeCallSource = provider.transport === 'test-pattern' ? 'test-pattern' : provider.id
            const active = stored.source === source
            return (
              <button
                key={source}
                type="button"
                data-realtime-provider={source}
                onClick={() => updateStored(value => ({ ...value, source, mode: provider.modes.includes(value.mode) ? value.mode : 'voice' }))}
                title={provider.configured ? provider.notes : provider.blocker}
                className="flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-semibold transition"
                style={active
                  ? { borderColor: provider.accent, background: `${provider.accent}26`, color: '#fff' }
                  : { borderColor: 'rgba(255,255,255,0.14)', color: provider.configured ? 'rgba(255,255,255,0.78)' : 'rgba(255,255,255,0.38)' }}
              >
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: provider.configured ? '#4ade80' : '#f87171' }} />
                {provider.label}
                {provider.modes.includes('video') && <span className="text-[10px] opacity-70">🎥</span>}
              </button>
            )
          })}
        </div>
        {current && !current.configured && (
          <div className="mt-2 rounded-lg border border-amber-300/30 bg-amber-300/10 px-3 py-2 text-[12px] leading-snug text-amber-100">{current.blocker}</div>
        )}
        {current && current.configured && current.notes && (
          <div className="mt-2 text-[11px] leading-snug text-white/40">{current.notes}</div>
        )}
      </div>
      {settings && current && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Select label="Model" value={settings.model} options={current.models} onChange={value => setSourceSetting('model', value)} />
          <Select label="Voice" value={settings.voice} options={current.voices} onChange={value => setSourceSetting('voice', value)} />
          {videoMode && <Select label={sees ? `${currentLabel} sees` : 'Video avatar'} value={settings.avatar} options={current.avatars} onChange={value => setSourceSetting('avatar', value)} />}
          {videoMode && !sees && <Select label="Quality" value={settings.quality} options={current.qualities} onChange={value => setSourceSetting('quality', value)} />}
          <Select
            label="Speaks through (body)"
            value={speakerAvatarId || 'none'}
            options={[...voiceAvatarOptions, { id: 'none', label: 'No body (plain sound)' }]}
            onChange={value => updateStored(previous => ({ ...previous, avatarId: value }))}
          />
        </div>
      )}
      {!sees && <label className="flex items-center gap-2 text-[12px] text-white/60">
        <input type="checkbox" checked={stored.videoInWorld} onChange={event => updateStored(value => ({ ...value, videoInWorld: event.target.checked }))} />
        In video calls, also show the video in the world, above the body
      </label>}
      <div className="text-[11px] leading-snug text-white/35">Settings change a live call at once when the provider can; otherwise it calls again with them.</div>
    </div>
  )

  return (
    <div
      data-oasis-panel="realtime-agent"
      data-realtime-view={view}
      data-kit-style={textured ? kitStyle : undefined}
      className={`${textured ? 'kit-panel' : 'rounded-2xl'} fixed flex flex-col overflow-hidden text-white`}
      style={{ ...frameStyle, zIndex, padding: screen ? 18 : 14, ...(textured ? {} : glassStyle) }}
      onPointerDown={event => event.stopPropagation()}
      onPointerUp={event => event.stopPropagation()}
      onWheel={event => event.stopPropagation()}
      onDoubleClick={event => event.stopPropagation()}
    >
      {/* Header: who, the call's light, the two pages, the other view, close */}
      <div className="flex shrink-0 items-center gap-2 pb-2.5">
        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: stateColor, boxShadow: `0 0 10px ${stateColor}` }} />
        <div className="min-w-0 flex-1">
          <div className={`truncate font-bold ${screen ? 'text-[18px]' : 'text-[15px]'}`}>{agentName}</div>
          <div className="truncate text-[11px] text-white/45">Real-time agent · {currentLabel}</div>
        </div>
        <KitTabs<'call' | 'settings'> tabs={[{ id: 'call', label: 'Call' }, { id: 'settings', label: 'Settings' }]} active={tab} onChange={setTab} />
        <KitChip onClick={() => setViewTo(screen ? 'panel' : 'screen')} title={screen ? 'Side panel (E)' : 'Full screen (F)'}>{screen ? 'E panel' : 'F screen'}</KitChip>
        <button type="button" data-realtime-action="close" onClick={() => setViewTo('none')} className="rounded-md px-2 py-1 text-[15px] text-white/60 hover:bg-white/10 hover:text-white" title={inCall ? 'Close (the call goes on; Esc)' : 'Close (Esc)'}>
          ✕
        </button>
      </div>

      {screen && videoMode ? (
        <div className="flex min-h-0 flex-1 gap-4">
          <div className="flex min-h-0 min-w-0 flex-[3] flex-col">{stage}</div>
          <div className="flex min-h-0 min-w-[320px] flex-[2] flex-col gap-2.5">
            {modeSwitch}
            {tab === 'call' ? (
              <>
                {callControls}
                {transcript}
                {composer}
              </>
            ) : settingsPage}
          </div>
        </div>
      ) : tab === 'call' ? (
        <div className="flex min-h-0 flex-1 flex-col gap-2.5">
          {modeSwitch}
          {callControls}
          {videoMode && stage}
          {transcript}
          {composer}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2.5">
          {modeSwitch}
          {settingsPage}
        </div>
      )}
    </div>
  )
}

export default RealtimeCallPanel

// Keep the descriptor table reachable from the panel module for anyone reading the UI first.
export const REALTIME_CALL_PROVIDERS = REALTIME_PROVIDERS
