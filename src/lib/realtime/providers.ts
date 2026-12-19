// One realtime agent, many providers. This file is the client-safe half of the provider registry:
// what each provider is called, what it can do (voice, video), how it signs in, and which models,
// voices, avatars and quality steps its picker offers. The server half (keys, tokens, tools) lives in
// realtime-call-server.ts; the browser transports live in ./adapters.

export const REALTIME_PROVIDER_IDS = ['openai', 'gemini', 'xai', 'mazed', 'claude'] as const
export type RealtimeProviderId = typeof REALTIME_PROVIDER_IDS[number]

export type RealtimeCallMode = 'voice' | 'video'

/** How the browser reaches the provider once our server minted a short-lived credential. */
export type RealtimeTransport =
  | 'openai-webrtc'        // SDP offer to the provider, audio both ways on RTP, events on a data channel
  | 'openai-ws'            // the OpenAI Realtime event protocol on a WebSocket, PCM16 base64 audio
  | 'gemini-ws'            // Gemini Live BidiGenerateContent on a WebSocket
  | 'webrtc-sdp'           // plain WHIP-style SDP exchange: mic out, audio (+ video) tracks in
  | 'livekit'              // a LiveKit room: the browser joins, the agent (Mazed Percept) joins the same room
  | 'test-pattern'         // local stand-in stream that proves the video surface + lip-sync pipe
  | 'none'                 // nothing to connect to (yet)

export type RealtimeAuthKind = 'api-key' | 'subscription'

export interface RealtimeProviderOption {
  id: string
  label: string
}

export interface RealtimeProviderDescriptor {
  id: RealtimeProviderId
  label: string
  accent: string
  /** Modes this provider can run in. A voice-only provider greys out the Video side of the switch. */
  modes: RealtimeCallMode[]
  transport: RealtimeTransport
  /** Env names any of which signs the provider in on our server. Never the key itself. */
  apiKeyEnv: string[]
  /** What we know about signing in with a subscription instead of a key. */
  subscription: 'supported' | 'not-offered' | 'unknown'
  models: RealtimeProviderOption[]
  voices: RealtimeProviderOption[]
  /** Video avatars (only for providers with a video mode). */
  avatars: RealtimeProviderOption[]
  qualities: RealtimeProviderOption[]
  /** Settings that change mid-call without hanging up. Everything else reconnects. */
  hotSwitch: Array<'voice' | 'avatar' | 'quality' | 'model'>
  notes: string
}

export interface RealtimeCallSettings {
  provider: RealtimeProviderId
  mode: RealtimeCallMode
  model: string
  voice: string
  avatar: string
  quality: string
  instructions: string
}

/** What GET /api/realtime-call/config returns: the static descriptors plus what this server can sign in to. */
export interface RealtimeCallConfigPayload {
  providers: Array<RealtimeProviderDescriptor & {
    configured: boolean
    /** Why it can't connect right now, in plain words; empty when it can. */
    blocker: string
    authKinds: RealtimeAuthKind[]
  }>
  defaultProvider: RealtimeProviderId
}

const opts = (...ids: string[]): RealtimeProviderOption[] => ids.map(id => ({ id, label: id }))

export const QUALITY_OPTIONS: RealtimeProviderOption[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'high', label: 'High' },
  { id: 'balanced', label: 'Balanced' },
  { id: 'low', label: 'Low (saves bandwidth)' },
]

export const REALTIME_PROVIDERS: Record<RealtimeProviderId, RealtimeProviderDescriptor> = {
  openai: {
    id: 'openai',
    label: 'OpenAI',
    accent: '#C084FC',
    modes: ['voice'],
    transport: 'openai-webrtc',
    apiKeyEnv: ['OPENAI_REALTIME_API_KEY', 'OPENAI_API_KEY'],
    subscription: 'not-offered',
    models: opts('gpt-realtime-2', 'gpt-realtime-1.5', 'gpt-realtime', 'gpt-realtime-mini'),
    voices: opts('marin', 'cedar', 'alloy', 'ash', 'ballad', 'coral', 'echo', 'sage', 'shimmer', 'verse'),
    avatars: [],
    qualities: [],
    hotSwitch: [],
    notes: 'WebRTC straight to OpenAI with a one-minute client secret. A ChatGPT plan does not sign in the Realtime API: key only.',
  },
  gemini: {
    id: 'gemini',
    label: 'Gemini Live',
    accent: '#67E8F9',
    modes: ['voice'],
    transport: 'gemini-ws',
    apiKeyEnv: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
    subscription: 'not-offered',
    models: opts('gemini-3.1-flash-live-preview'),
    voices: opts('Zephyr', 'Puck', 'Charon', 'Kore', 'Fenrir', 'Leda', 'Orus', 'Aoede'),
    avatars: [],
    qualities: [],
    hotSwitch: [],
    notes: 'WebSocket to the Live API with a one-use ephemeral token. A Google AI subscription does not sign in the Live API: key only.',
  },
  xai: {
    id: 'xai',
    label: 'Grok Voice',
    accent: '#F5F5F5',
    modes: ['voice'],
    transport: 'openai-ws',
    apiKeyEnv: ['XAI_API_KEY', 'GROK_API_KEY'],
    subscription: 'not-offered',
    models: opts('grok-voice-latest', 'grok-voice-3.0'),
    voices: opts('eve', 'ara', 'leo', 'rex', 'sal'),
    avatars: [],
    qualities: [],
    hotSwitch: ['voice'],
    notes: 'xAI Grok Speech to Speech: the OpenAI Realtime event protocol on a WebSocket, signed in with an ephemeral client secret (subprotocol xai-client-secret.<token>). Host from XAI_REALTIME_BASE (api.x.ai, falls back to api.grok.com). Key only; a SuperGrok plan does not sign in the API.',
  },
  mazed: {
    id: 'mazed',
    label: 'Mazed',
    accent: '#FB7185',
    modes: ['voice', 'video'],
    transport: 'webrtc-sdp',
    apiKeyEnv: ['MAZED_API_KEY'],
    subscription: 'unknown',
    models: [{ id: 'default', label: 'Mazed default' }],
    voices: [{ id: 'default', label: 'Mazed default' }],
    avatars: [{ id: 'default', label: 'Mazed default' }],
    qualities: QUALITY_OPTIONS,
    hotSwitch: ['voice', 'avatar', 'quality'],
    notes: 'Needs MAZED_API_KEY from mazed.ai in .env.local. With a LiveKit project (LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET from cloud.livekit.io) calls run in a LiveKit room; otherwise the slot speaks WebRTC SDP (audio + video tracks in) or the OpenAI Realtime WebSocket protocol, chosen by MAZED_TRANSPORT; lists come from MAZED_MODELS / MAZED_VOICES / MAZED_AVATARS.',
  },
  claude: {
    id: 'claude',
    label: 'Claude',
    accent: '#F59E0B',
    modes: ['voice'],
    transport: 'none',
    apiKeyEnv: ['ANTHROPIC_API_KEY'],
    subscription: 'unknown',
    models: [],
    voices: [],
    avatars: [],
    qualities: [],
    hotSwitch: [],
    notes: 'No realtime speech-to-speech endpoint on the Claude Platform API that we could find; Claude Code voice is a client feature. The slot is here so it can plug in the day one exists.',
  },
}

/** Video test pattern: always available, needs no key. Proves the live video surface and lip-sync pipe. */
export const TEST_PATTERN_PROVIDER_NOTE = 'Local test pattern: a drawn face and a synthetic voice, so the in-world video surface and lip-sync can be checked without any provider.'

export function isRealtimeProviderId(value: unknown): value is RealtimeProviderId {
  return typeof value === 'string' && (REALTIME_PROVIDER_IDS as readonly string[]).includes(value)
}

function pickOption(options: RealtimeProviderOption[], wanted: unknown): string {
  const want = typeof wanted === 'string' ? wanted.trim() : ''
  if (want && options.some(option => option.id === want)) return want
  return options[0]?.id || ''
}

/** Settings that make sense for this provider: unknown model/voice/avatar fall back to its first option,
 *  and a mode the provider can't do falls back to voice. */
export function normalizeCallSettings(
  provider: Pick<RealtimeProviderDescriptor, 'id' | 'modes' | 'models' | 'voices' | 'avatars' | 'qualities'>,
  wanted: Partial<RealtimeCallSettings>,
): RealtimeCallSettings {
  const mode: RealtimeCallMode = wanted.mode === 'video' && provider.modes.includes('video') ? 'video' : 'voice'
  return {
    provider: provider.id,
    mode,
    model: pickOption(provider.models, wanted.model),
    voice: pickOption(provider.voices, wanted.voice),
    avatar: pickOption(provider.avatars, wanted.avatar),
    quality: pickOption(provider.qualities, wanted.quality),
    instructions: typeof wanted.instructions === 'string' ? wanted.instructions : '',
  }
}

/** Which changed settings need a reconnect (anything the provider can't hot-switch). */
export function settingsNeedReconnect(
  provider: Pick<RealtimeProviderDescriptor, 'hotSwitch'>,
  before: RealtimeCallSettings,
  after: RealtimeCallSettings,
): boolean {
  if (before.provider !== after.provider || before.mode !== after.mode || before.instructions !== after.instructions) return true
  const keys: Array<'voice' | 'avatar' | 'quality' | 'model'> = ['model', 'voice', 'avatar', 'quality']
  return keys.some(key => before[key] !== after[key] && !provider.hotSwitch.includes(key))
}
