'use client'

// The one realtime agent panel: OpenAI Realtime, Gemini Live, Grok Voice, the Mazed slot, a Claude stub and a
// local test pattern, behind one screen panel. A big Voice / Video switch on top, then provider, model, voice,
// avatar and quality. The agent speaks through an avatar in the world (3D positional sound + lip-sync); in
// video mode its live video plays here and on a surface above that avatar, with captions under the video.
//
// Opens with: window event 'oasis:open-realtime-call' ({ detail: { provider?, mode?, avatarId? } }), the URL param
// ?call=<provider|test>, the Real-time spell, the quick agent launcher, or focusing (F / E / click) a placed
// Real-time agent window, which opens this panel with that agent's avatar as the voice instead of the old panel.

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'

import { getCameraSnapshot } from '@/lib/camera-bridge'
import { createLipSyncController, registerLipSync, resumeLipSyncContext, unregisterLipSync, type LipSyncController } from '@/lib/lip-sync'
import { useUILayer } from '@/lib/input-manager'
import { getLiveObjectTransform } from '@/lib/live-object-transforms'
import { useIsHostedOasis } from '@/lib/oasis-mode-client'
import { isVillageProfileClient } from '@/lib/oasis-profile'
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
import { watchCallVisit, type CallVisit } from '@/lib/realtime/call-visit'
import { useOasisStore } from '@/store/oasisStore'

type ProviderEntry = RealtimeCallConfigPayload['providers'][number]

const SETTINGS_KEY = 'oasis-realtime-call-v1'
const VIDEO_ID = 'realtime-call'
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
  const [open, setOpen] = useState(false)
  const [expanded, setExpanded] = useState(false)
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

  useUILayer('realtime-call', open && typing)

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

  const updateStored = useCallback((updater: (value: StoredSettings) => StoredSettings) => {
    setStored(previous => {
      const next = updater(previous)
      writeStored(next)
      return next
    })
  }, [])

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
      setOpen(true)
    }
    // The event carries the request; take the kept copy too so it cannot open the panel a second time.
    const onOpen = (event: Event) => {
      takeRealtimeCallRequest()
      apply((event as CustomEvent<RealtimeCallRequest>).detail || {})
    }
    window.addEventListener(REALTIME_CALL_EVENT, onOpen)
    // A request made before this lazy panel loaded (the Real-time spell cast early) is kept: take it now.
    const queued = takeRealtimeCallRequest()
    if (queued) apply(queued)
    const param = new URLSearchParams(window.location.search).get('call')
    if (param !== null) apply({ provider: param || undefined, mode: new URLSearchParams(window.location.search).get('callMode') || undefined })
    return () => window.removeEventListener(REALTIME_CALL_EVENT, onOpen)
  }, [hosted, updateStored])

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
    if (!open || hosted || config) return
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
  }, [config, hosted, open])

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
    detachVoice()
    attachMicLipSync(null)
    removeLiveVideo(VIDEO_ID)
    void outCtxRef.current?.close().catch(() => {})
    outCtxRef.current = null
  }, []) // eslint-disable-line react-hooks/exhaustive-deps -- both callbacks are stable

  useEffect(() => {
    const el = transcriptRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [lines])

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
  if (!open) {
    // The village has no quick agent launcher: a small pill opens the call there.
    if (!isVillageProfileClient()) return null
    return (
      <button
        type="button"
        data-oasis-panel="realtime-call-pill"
        onClick={() => setOpen(true)}
        className="fixed bottom-4 right-4 z-[9997] rounded-full border border-white/15 bg-[#07090f]/85 px-3 py-1.5 text-[12px] font-semibold text-white/80 shadow-lg backdrop-blur hover:text-white"
      >
        📡 Realtime call
      </button>
    )
  }

  const mode = settings?.mode || stored.mode
  const videoMode = mode === 'video'
  const captionLines = lines.filter(line => line.role === 'user' || line.role === 'assistant').slice(-3)
  const panelStyle = expanded
    ? { left: '6vw', right: '6vw', top: '6vh', bottom: '6vh' }
    : { right: 16, top: 72, bottom: 24, width: videoMode ? 460 : 400 }

  return (
    <div
      data-oasis-panel="realtime-call"
      className="fixed z-[9998] flex flex-col overflow-hidden rounded-2xl border bg-[#07090f]/92 text-white shadow-2xl backdrop-blur-md"
      style={{ ...panelStyle, borderColor: `${currentAccent}55`, boxShadow: `0 0 36px ${currentAccent}22, 0 12px 40px rgba(0,0,0,0.55)` }}
      onPointerDown={event => event.stopPropagation()}
      onWheel={event => event.stopPropagation()}
    >
      {/* Voice / Video: the big switch on top */}
      <div className="flex items-center gap-2 border-b border-white/10 px-3 py-2.5">
        <div className="flex flex-1 rounded-xl bg-white/[0.06] p-1">
          {(['voice', 'video'] as const).map(option => {
            const active = mode === option
            const disabled = option === 'video' && !videoCapable
            return (
              <button
                key={option}
                type="button"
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
        <button type="button" onClick={() => setExpanded(value => !value)} className="rounded-md px-2 py-1 text-[13px] text-white/60 hover:bg-white/10 hover:text-white" title={expanded ? 'Dock to the side' : 'Full screen'}>
          {expanded ? '⤡' : '⤢'}
        </button>
        <button type="button" onClick={() => { hangUp(); setOpen(false) }} className="rounded-md px-2 py-1 text-[15px] text-white/60 hover:bg-white/10 hover:text-white" title="Hang up and close">
          ✕
        </button>
      </div>

      {/* Provider chips */}
      <div className="flex flex-wrap gap-1.5 px-3 pt-2.5">
        {!config && !configError && <span className="text-[12px] text-white/50">Loading providers…</span>}
        {configError && <span className="text-[12px] text-rose-300">{configError}</span>}
        {config && providers.map(provider => {
          const source: RealtimeCallSource = provider.transport === 'test-pattern' ? 'test-pattern' : provider.id
          const active = stored.source === source
          return (
            <button
              key={source}
              type="button"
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

      {/* Selectors */}
      {settings && current && (
        <div className="flex flex-wrap gap-2 px-3 pt-2.5">
          <Select label="Model" value={settings.model} options={current.models} onChange={value => setSourceSetting('model', value)} />
          <Select label="Voice" value={settings.voice} options={current.voices} onChange={value => setSourceSetting('voice', value)} />
          {videoMode && <Select label={sees ? `${currentLabel} sees` : 'Video avatar'} value={settings.avatar} options={current.avatars} onChange={value => setSourceSetting('avatar', value)} />}
          {videoMode && !sees && <Select label="Quality" value={settings.quality} options={current.qualities} onChange={value => setSourceSetting('quality', value)} />}
          <Select
            label="Speaks through"
            value={speakerAvatarId || 'none'}
            options={[...voiceAvatarOptions, { id: 'none', label: 'No avatar (plain sound)' }]}
            onChange={value => updateStored(previous => ({ ...previous, avatarId: value }))}
          />
        </div>
      )}
      {current && !current.configured && (
        <div className="mx-3 mt-2.5 rounded-lg border border-amber-300/30 bg-amber-300/10 px-3 py-2 text-[12px] leading-snug text-amber-100">
          {current.blocker}
        </div>
      )}
      {current && current.configured && current.notes && !inCall && (
        <div className="mx-3 mt-2 text-[11px] leading-snug text-white/40">{current.notes}</div>
      )}

      {/* Call controls */}
      <div className="flex items-center gap-2 px-3 pt-3">
        {inCall ? (
          <button type="button" onClick={() => hangUp()} className="flex-1 rounded-xl bg-rose-500 px-3 py-2.5 text-[14px] font-bold text-white hover:bg-rose-400">
            Hang up
          </button>
        ) : (
          <button
            type="button"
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
          disabled={!inCall}
          onClick={() => {
            const next = !micMuted
            setMicMuted(next)
            handleRef.current?.setMicMuted(next)
          }}
          className="rounded-xl border border-white/15 px-3 py-2.5 text-[13px] font-semibold disabled:opacity-30"
          title={micMuted ? 'Unmute the microphone' : 'Mute the microphone'}
        >
          {micMuted ? '🔇' : '🎙'}
        </button>
      </div>
      <div className="flex items-center gap-2 px-3 pt-1.5 text-[11px] text-white/55">
        <span className="h-2 w-2 rounded-full" style={{ background: callState === 'live' ? '#4ade80' : callState === 'connecting' ? '#facc15' : callState === 'error' ? '#f87171' : '#64748b' }} />
        <span>{STATE_LABEL[callState]}</span>
        {callState === 'live' && listening && <span className="text-sky-300">· hearing you</span>}
        {callState === 'live' && speaking && <span style={{ color: currentAccent }}>· speaking</span>}
        {callDetail && <span className="truncate text-rose-300" title={callDetail}>· {callDetail}</span>}
      </div>

      {/* Video stage with captions under it */}
      {videoMode && (
        <div className="px-3 pt-2.5">
          <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-white/10 bg-black">
            <video ref={videoElRef} muted playsInline autoPlay className="h-full w-full object-contain" />
            {!videoStream && (
              <div className="absolute inset-0 flex items-center justify-center text-[12px] text-white/40">
                {sees ? (inCall ? 'Starting what it sees…' : `What ${currentLabel} sees shows here`) : inCall ? 'Waiting for video…' : 'Video shows here and above the avatar in the world'}
              </div>
            )}
          </div>
          <div className="mt-1.5 min-h-[44px] rounded-lg bg-black/60 px-2.5 py-1.5 text-[13px] leading-snug">
            {captionLines.length === 0
              ? <span className="text-white/30">Captions</span>
              : captionLines.map(line => (
                <div key={line.id} className={line.role === 'user' ? 'text-sky-200/80' : 'text-white'}>
                  <span className="mr-1 text-[10px] uppercase tracking-wider opacity-50">{line.role === 'user' ? 'You' : currentLabel}</span>
                  {line.text}
                </div>
              ))}
          </div>
          {!sees && <label className="mt-1.5 flex items-center gap-2 text-[11px] text-white/50">
            <input type="checkbox" checked={stored.videoInWorld} onChange={event => updateStored(value => ({ ...value, videoInWorld: event.target.checked }))} />
            Also show the video in the world, above the avatar
          </label>}
        </div>
      )}

      {/* Transcript */}
      <div ref={transcriptRef} className="mt-2.5 min-h-0 flex-1 space-y-1.5 overflow-y-auto border-t border-white/10 px-3 py-2.5">
        {lines.length === 0 && <div className="text-[12px] text-white/30">The transcript of the call shows here.</div>}
        {lines.map(line => (
          <div key={line.id} className="text-[12.5px] leading-snug">
            {line.role === 'tool' ? (
              <span className={line.toolState === 'failed' ? 'text-rose-300' : line.toolState === 'running' ? 'text-amber-200' : 'text-emerald-300/80'}>
                {line.toolState === 'running' ? '⟳' : line.toolState === 'failed' ? '✕' : '✓'} {line.text}
              </span>
            ) : line.role === 'system' ? (
              <span className="text-white/40">{line.text}</span>
            ) : (
              <>
                <span className="mr-1.5 text-[10px] font-semibold uppercase tracking-wider" style={{ color: line.role === 'user' ? '#7dd3fc' : currentAccent }}>
                  {line.role === 'user' ? 'You' : currentLabel}
                </span>
                <span className={line.final ? 'text-white/90' : 'text-white/70'}>{line.text}</span>
              </>
            )}
          </div>
        ))}
      </div>

      {/* Type to it */}
      <div className="flex gap-2 border-t border-white/10 px-3 py-2.5">
        <input
          value={text}
          disabled={!inCall}
          onChange={event => setText(event.target.value)}
          onKeyDown={onKeyDown}
          onKeyUp={event => event.stopPropagation()}
          onFocus={() => setTyping(true)}
          onBlur={() => setTyping(false)}
          placeholder={inCall ? 'Type to it (Enter sends)' : 'Start a call to talk or type'}
          className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/50 px-2.5 py-1.5 text-[13px] text-white outline-none placeholder:text-white/30 focus:border-white/40 disabled:opacity-40"
        />
        <button type="button" disabled={!inCall || !text.trim()} onClick={sendText} className="rounded-lg border border-white/15 px-3 text-[13px] font-semibold disabled:opacity-30">
          Send
        </button>
      </div>
    </div>
  )
}

export default RealtimeCallPanel

// Keep the descriptor table reachable from the panel module for anyone reading the UI first.
export const REALTIME_CALL_PROVIDERS = REALTIME_PROVIDERS
