import 'server-only'

// Server half of the one-realtime-agent registry: the ONE tool list and the ONE instruction block every
// provider gets, which providers this server can sign in to, and the short-lived credentials the browser
// uses to reach them. API keys never leave this file except where an env flag explicitly allows it.

import { GoogleGenAI } from '@google/genai'

import { getRealtimeApiKey, getRealtimeSessionTools, buildRealtimeInstructions, buildTurnDetection } from '@/lib/realtime-voice-server'
import { GEMINI_LIVE_WEBSOCKET_ENDPOINT, getGeminiApiKey, getGeminiLiveToolDeclarations } from '@/lib/gemini-live-server'
import { isHostedOasis } from '@/lib/oasis-profile'
import {
  REALTIME_PROVIDERS,
  REALTIME_PROVIDER_IDS,
  normalizeCallSettings,
  type RealtimeAuthKind,
  type RealtimeCallConfigPayload,
  type RealtimeCallSettings,
  type RealtimeProviderDescriptor,
  type RealtimeProviderId,
  type RealtimeProviderOption,
  type RealtimeTransport,
} from './providers'

export interface SharedRealtimeTool {
  name: string
  description: string
  parameters: Record<string, unknown>
}

/** Tools only an NPC trial may call; a free realtime agent never gets them. */
const NPC_ONLY_TOOLS = new Set(['npc_judgement'])

/** The one tool list. Built from the OpenAI and Gemini lists that already exist (OpenAI's schema wins on a
 *  shared name: it is the stricter one), so a tool added to either reaches every provider. */
export function getSharedRealtimeTools(): SharedRealtimeTool[] {
  const byName = new Map<string, SharedRealtimeTool>()
  for (const tool of getRealtimeSessionTools()) {
    if (NPC_ONLY_TOOLS.has(tool.name)) continue
    byName.set(tool.name, { name: tool.name, description: tool.description, parameters: tool.parameters })
  }
  for (const tool of getGeminiLiveToolDeclarations()) {
    if (NPC_ONLY_TOOLS.has(tool.name) || byName.has(tool.name)) continue
    byName.set(tool.name, { name: tool.name, description: tool.description, parameters: tool.parameters })
  }
  return [...byName.values()]
}

/** The OpenAI Realtime tool shape (OpenAI, xAI, and OpenAI-protocol clones). */
export function toOpenAiRealtimeTools(tools: SharedRealtimeTool[]) {
  return tools.map(tool => ({ type: 'function' as const, name: tool.name, description: tool.description, parameters: tool.parameters }))
}

/** The one instruction block: the Merlin realtime prompt plus live world context (same builder OpenAI uses),
 *  then a few lines that tell the model which provider, voice and mode it runs on. */
export async function buildSharedRealtimeInstructions(args: {
  worldId: string
  provider: RealtimeProviderId
  settings: RealtimeCallSettings
  operatorPrompt?: string
  userId?: string
}): Promise<string> {
  const base = await buildRealtimeInstructions({
    worldId: args.worldId || 'active browser world',
    promptTemplate: args.operatorPrompt?.trim() || undefined,
    userId: args.userId,
  })
  const provider = REALTIME_PROVIDERS[args.provider]
  return [
    base,
    '',
    '## This call',
    `- You run on ${provider.label}${args.settings.model ? `, model ${args.settings.model}` : ''}${args.settings.voice ? `, voice ${args.settings.voice}` : ''}. If asked which model or voice you are, say exactly that.`,
    args.settings.mode === 'video'
      ? '- This is a video call: the player sees you as a live video avatar on a screen in the world. Keep gestures and expressions natural; keep spoken turns short.'
      : '- This is a voice call: you speak through your avatar in the world, with positional sound.',
    '- Never say you called, placed, changed or checked something unless the tool call really ran and returned.',
  ].join('\n')
}

function envList(name: string): RealtimeProviderOption[] {
  const raw = process.env[name]?.trim()
  if (!raw) return []
  return raw.split(',').map(entry => entry.trim()).filter(Boolean).map(entry => {
    const [id, ...rest] = entry.split(':')
    const label = rest.join(':').trim()
    return { id: id.trim(), label: label || id.trim() }
  }).filter(option => option.id)
}

function firstEnv(names: string[]): string {
  for (const name of names) {
    const value = process.env[name]?.trim()
    if (value) return value
  }
  return ''
}

export function getXaiApiKey(): string {
  return firstEnv(REALTIME_PROVIDERS.xai.apiKeyEnv)
}

export function getMazedApiKey(): string {
  return firstEnv(REALTIME_PROVIDERS.mazed.apiKeyEnv)
}

function mazedTransport(): RealtimeTransport {
  const raw = process.env.MAZED_TRANSPORT?.trim()
  return raw === 'openai-ws' ? 'openai-ws' : 'webrtc-sdp'
}

/** Mazed is configured when it has a key AND a place to reach: a session URL (our server mints there) or a
 *  direct SDP / WebSocket URL with the browser-key opt-in. */
function mazedBlocker(): string {
  if (!getMazedApiKey()) return 'Set MAZED_API_KEY (from the kit handed out Friday 10:00).'
  if (process.env.MAZED_SESSION_URL?.trim()) return ''
  const direct = mazedTransport() === 'openai-ws' ? process.env.MAZED_WS_URL?.trim() : process.env.MAZED_SDP_URL?.trim()
  if (!direct) return `Set MAZED_SESSION_URL (our server asks Mazed for a call), or ${mazedTransport() === 'openai-ws' ? 'MAZED_WS_URL' : 'MAZED_SDP_URL'} with MAZED_ALLOW_BROWSER_KEY=1.`
  // A direct URL hands the raw key to the browser: never on a hosted Oasis, whatever the opt-in says.
  if (isHostedOasis()) return 'A direct Mazed URL hands the key to the browser, which a hosted Oasis never does: use MAZED_SESSION_URL.'
  if (process.env.MAZED_ALLOW_BROWSER_KEY?.trim() !== '1') return 'A direct Mazed URL hands the key to the browser: set MAZED_ALLOW_BROWSER_KEY=1 to allow that on this machine, or use MAZED_SESSION_URL.'
  return ''
}

function describeProvider(id: RealtimeProviderId): RealtimeCallConfigPayload['providers'][number] {
  const base: RealtimeProviderDescriptor = { ...REALTIME_PROVIDERS[id] }
  let blocker = ''
  const authKinds: RealtimeAuthKind[] = ['api-key']
  switch (id) {
    case 'openai':
      blocker = getRealtimeApiKey() ? '' : 'Set OPENAI_REALTIME_API_KEY or OPENAI_API_KEY.'
      break
    case 'gemini':
      blocker = getGeminiApiKey() ? '' : 'Set GEMINI_API_KEY or GOOGLE_API_KEY.'
      break
    case 'xai':
      blocker = getXaiApiKey() ? '' : 'Set XAI_API_KEY (console.x.ai).'
      break
    case 'mazed': {
      blocker = mazedBlocker()
      base.transport = mazedTransport()
      const models = envList('MAZED_MODELS')
      const voices = envList('MAZED_VOICES')
      const avatars = envList('MAZED_AVATARS')
      if (models.length) base.models = models
      if (voices.length) base.voices = voices
      if (avatars.length) base.avatars = avatars
      if (process.env.MAZED_VIDEO?.trim() === '0') base.modes = ['voice']
      break
    }
    case 'claude':
      blocker = 'Anthropic offers no realtime speech-to-speech API yet (Claude Code voice is dictation into the prompt).'
      break
  }
  return { ...base, configured: !blocker, blocker, authKinds }
}

export function getRealtimeCallConfig(): RealtimeCallConfigPayload {
  const providers = REALTIME_PROVIDER_IDS.map(describeProvider)
  const wanted = process.env.OASIS_REALTIME_DEFAULT_PROVIDER?.trim()
  const fallback = providers.find(p => p.configured)?.id || 'openai'
  const defaultProvider = (providers.find(p => p.id === wanted)?.id) || fallback
  return { providers, defaultProvider }
}

export function getProviderForSession(id: RealtimeProviderId) {
  return describeProvider(id)
}

export function sanitizeCallSettings(id: RealtimeProviderId, wanted: Partial<RealtimeCallSettings>): RealtimeCallSettings {
  return normalizeCallSettings(describeProvider(id), wanted)
}

/** What the browser needs to open a WebSocket in the OpenAI Realtime protocol. */
export interface OpenAiWsSessionPayload {
  transport: 'openai-ws'
  url: string
  protocols: string[]
  /** session.update to send as the first message once the socket opens. */
  sessionUpdate: Record<string, unknown>
  inputSampleRate: number
  outputSampleRate: number
  expiresAt: number | null
}

export interface WebRtcSdpSessionPayload {
  transport: 'webrtc-sdp'
  sdpUrl: string
  /** Authorization header value for the SDP POST, if the provider wants one. */
  authorization: string
  iceServers: RTCIceServer[]
  /** If the provider takes an OpenAI-style data channel for events, its label; tools and captions ride it. */
  dataChannel: string
  sessionUpdate: Record<string, unknown> | null
  expiresAt: number | null
}

export interface OpenAiWebRtcSessionPayload {
  transport: 'openai-webrtc'
  callsUrl: string
  clientSecret: string
  expiresAt: number | null
}

export interface GeminiWsSessionPayload {
  transport: 'gemini-ws'
  url: string
  setupMessage: Record<string, unknown>
  inputSampleRate: number
  outputSampleRate: number
  expiresAt: number | null
}

export type RealtimeCallSessionPayload = OpenAiWsSessionPayload | WebRtcSdpSessionPayload | OpenAiWebRtcSessionPayload | GeminiWsSessionPayload

const OPENAI_TRANSCRIPTION_MODEL = process.env.OPENAI_REALTIME_TRANSCRIPTION_MODEL?.trim() || 'gpt-4o-mini-transcribe'

async function openAiSession(settings: RealtimeCallSettings, instructions: string): Promise<OpenAiWebRtcSessionPayload> {
  const apiKey = getRealtimeApiKey()
  if (!apiKey) throw new Error('OPENAI_REALTIME_API_KEY or OPENAI_API_KEY is not configured.')
  const response = await fetch('https://api.openai.com/v1/realtime/client_secrets', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      session: {
        type: 'realtime',
        model: settings.model,
        instructions,
        tools: toOpenAiRealtimeTools(getSharedRealtimeTools()),
        tool_choice: 'auto',
        audio: {
          input: {
            transcription: { model: OPENAI_TRANSCRIPTION_MODEL },
            turn_detection: buildTurnDetection('semantic_vad', 'auto'),
          },
          output: { voice: settings.voice },
        },
      },
    }),
    cache: 'no-store',
  })
  if (!response.ok) throw new Error(`OpenAI would not open a realtime call: ${response.status} ${(await response.text()).slice(0, 400)}`)
  const data = await response.json() as { value?: string; expires_at?: number | null; client_secret?: { value?: string; expires_at?: number | null } }
  const clientSecret = data.value?.trim() || data.client_secret?.value?.trim() || ''
  if (!clientSecret) throw new Error('OpenAI answered without a client secret.')
  return {
    transport: 'openai-webrtc',
    callsUrl: `https://api.openai.com/v1/realtime/calls?model=${encodeURIComponent(settings.model)}`,
    clientSecret,
    expiresAt: data.expires_at ?? data.client_secret?.expires_at ?? null,
  }
}

/** Gemini's function schemas take a subset of JSON Schema: drop what it refuses. */
function toGeminiSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(toGeminiSchema)
  if (!value || typeof value !== 'object') return value
  const output: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (key === 'additionalProperties' || key === 'minItems' || key === 'maxItems') continue
    output[key] = toGeminiSchema(child)
  }
  if (typeof output.description === 'string' && output.type === undefined && output.properties === undefined
    && output.items === undefined && output.enum === undefined) {
    output.type = 'string'
  }
  return output
}

export function toGeminiFunctionDeclarations(tools: SharedRealtimeTool[]) {
  return tools.map(tool => ({ name: tool.name, description: tool.description, parameters: toGeminiSchema(tool.parameters) as Record<string, unknown> }))
}

async function geminiSession(settings: RealtimeCallSettings, instructions: string): Promise<GeminiWsSessionPayload> {
  const apiKey = getGeminiApiKey()
  if (!apiKey) throw new Error('GEMINI_API_KEY or GOOGLE_API_KEY is not configured.')
  const connectConfig = {
    responseModalities: ['AUDIO'],
    speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: settings.voice } } },
    systemInstruction: { parts: [{ text: instructions }] },
    tools: [{ functionDeclarations: toGeminiFunctionDeclarations(getSharedRealtimeTools()) }],
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    realtimeInputConfig: { activityHandling: 'START_OF_ACTIVITY_INTERRUPTS' },
  }
  const expiresAt = Date.now() + 30 * 60 * 1000
  const ai = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: 'v1alpha' } })
  const token = await ai.authTokens.create({
    config: {
      uses: 1,
      expireTime: new Date(expiresAt).toISOString(),
      newSessionExpireTime: new Date(Date.now() + 60 * 1000).toISOString(),
      // Same shape the existing Gemini panel locks its tokens to; the cast keeps the SDK's narrower enum types out.
      liveConnectConstraints: { model: settings.model, config: connectConfig as never },
      httpOptions: { apiVersion: 'v1alpha' },
    },
  })
  const accessToken = typeof token.name === 'string' ? token.name : ''
  if (!accessToken) throw new Error('Gemini did not return a Live token.')
  return {
    transport: 'gemini-ws',
    url: `${GEMINI_LIVE_WEBSOCKET_ENDPOINT}?access_token=${encodeURIComponent(accessToken)}`,
    setupMessage: {
      setup: {
        model: `models/${settings.model}`,
        generationConfig: { responseModalities: connectConfig.responseModalities, speechConfig: connectConfig.speechConfig },
        systemInstruction: connectConfig.systemInstruction,
        tools: connectConfig.tools,
        inputAudioTranscription: connectConfig.inputAudioTranscription,
        outputAudioTranscription: connectConfig.outputAudioTranscription,
        realtimeInputConfig: connectConfig.realtimeInputConfig,
      },
    },
    inputSampleRate: 16000,
    outputSampleRate: 24000,
    expiresAt,
  }
}

const XAI_DEFAULT_BASES = ['https://api.x.ai', 'https://api.grok.com']

async function mintXaiSecret(apiKey: string): Promise<{ base: string; value: string; expiresAt: number | null }> {
  const configured = process.env.XAI_REALTIME_BASE?.trim().replace(/\/+$/, '')
  const bases = configured ? [configured] : XAI_DEFAULT_BASES
  let lastError = ''
  for (const base of bases) {
    try {
      const response = await fetch(`${base}/v1/realtime/client_secrets`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ expires_after: { seconds: 300 } }),
        cache: 'no-store',
      })
      if (!response.ok) {
        lastError = `${base}: ${response.status} ${(await response.text()).slice(0, 300)}`
        continue
      }
      const data = await response.json() as { value?: string; expires_at?: number; client_secret?: { value?: string; expires_at?: number } }
      const value = data.value?.trim() || data.client_secret?.value?.trim() || ''
      if (!value) {
        lastError = `${base}: no client secret in the answer`
        continue
      }
      return { base, value, expiresAt: data.expires_at ?? data.client_secret?.expires_at ?? null }
    } catch (error) {
      lastError = `${base}: ${error instanceof Error ? error.message : 'request failed'}`
    }
  }
  throw new Error(`xAI would not mint a realtime client secret. ${lastError}`)
}

export function buildOpenAiWsSessionUpdate(args: {
  instructions: string
  voice: string
  tools: SharedRealtimeTool[]
  sampleRate: number
  transcriptionModel?: string
}): Record<string, unknown> {
  return {
    type: 'session.update',
    session: {
      instructions: args.instructions,
      voice: args.voice,
      turn_detection: { type: 'server_vad' },
      audio: {
        input: {
          format: { type: 'audio/pcm', rate: args.sampleRate },
          ...(args.transcriptionModel ? { transcription: { model: args.transcriptionModel } } : {}),
        },
        output: { format: { type: 'audio/pcm', rate: args.sampleRate } },
      },
      tools: toOpenAiRealtimeTools(args.tools),
      tool_choice: 'auto',
    },
  }
}

async function xaiSession(settings: RealtimeCallSettings, instructions: string): Promise<OpenAiWsSessionPayload> {
  const apiKey = getXaiApiKey()
  if (!apiKey) throw new Error('XAI_API_KEY is not configured.')
  const secret = await mintXaiSecret(apiKey)
  const wsBase = secret.base.replace(/^http/, 'ws')
  const sampleRate = 24000
  return {
    transport: 'openai-ws',
    url: `${wsBase}/v1/realtime?model=${encodeURIComponent(settings.model || 'grok-voice-latest')}`,
    protocols: [`xai-client-secret.${secret.value}`],
    sessionUpdate: buildOpenAiWsSessionUpdate({
      instructions,
      voice: settings.voice || 'eve',
      tools: getSharedRealtimeTools(),
      sampleRate,
      transcriptionModel: process.env.XAI_TRANSCRIPTION_MODEL?.trim() || 'grok-transcribe',
    }),
    inputSampleRate: sampleRate,
    outputSampleRate: sampleRate,
    expiresAt: secret.expiresAt,
  }
}

function pickString(record: Record<string, unknown> | null | undefined, keys: string[]): string {
  if (!record) return ''
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
    if (value && typeof value === 'object') {
      const nested = (value as Record<string, unknown>).value
      if (typeof nested === 'string' && nested.trim()) return nested.trim()
    }
  }
  return ''
}

/** Mazed: unknown until the kit. Two ways in, both configured by env, so the slot is filled by setting
 *  variables rather than by writing code at 10:00:
 *   - MAZED_SESSION_URL: our server POSTs the call settings, tools and instructions there with the key and
 *     reads back an SDP URL / WebSocket URL and a token (field names tried below), so the key stays here.
 *   - MAZED_SDP_URL or MAZED_WS_URL with MAZED_ALLOW_BROWSER_KEY=1: the browser goes straight there. */
async function mazedSession(settings: RealtimeCallSettings, instructions: string): Promise<RealtimeCallSessionPayload> {
  const apiKey = getMazedApiKey()
  const blocker = mazedBlocker()
  if (blocker) throw new Error(blocker)
  const transport = mazedTransport()
  const tools = getSharedRealtimeTools()
  const sampleRate = Number(process.env.MAZED_SAMPLE_RATE) || 24000
  const authScheme = process.env.MAZED_AUTH_SCHEME?.trim() || 'Bearer'

  let url = transport === 'openai-ws' ? (process.env.MAZED_WS_URL?.trim() || '') : (process.env.MAZED_SDP_URL?.trim() || '')
  let token = apiKey
  let iceServers: RTCIceServer[] = []
  let expiresAt: number | null = null

  const sessionUrl = process.env.MAZED_SESSION_URL?.trim()
  if (sessionUrl) {
    const response = await fetch(sessionUrl, {
      method: 'POST',
      headers: { Authorization: `${authScheme} ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: settings.mode,
        model: settings.model === 'default' ? undefined : settings.model,
        voice: settings.voice === 'default' ? undefined : settings.voice,
        avatar: settings.mode === 'video' && settings.avatar !== 'default' ? settings.avatar : undefined,
        quality: settings.quality === 'auto' ? undefined : settings.quality,
        video: settings.mode === 'video',
        instructions,
        tools: toOpenAiRealtimeTools(tools),
      }),
      cache: 'no-store',
    })
    const text = await response.text()
    if (!response.ok) throw new Error(`Mazed refused the call: ${response.status} ${text.slice(0, 400)}`)
    let data: Record<string, unknown> = {}
    try { data = JSON.parse(text) as Record<string, unknown> } catch { throw new Error(`Mazed answered without JSON: ${text.slice(0, 200)}`) }
    url = pickString(data, transport === 'openai-ws' ? ['ws_url', 'wsUrl', 'websocket_url', 'url'] : ['sdp_url', 'sdpUrl', 'webrtc_url', 'whip_url', 'url']) || url
    token = pickString(data, ['client_secret', 'token', 'access_token', 'value', 'secret']) || ''
    iceServers = Array.isArray(data.ice_servers) ? data.ice_servers as RTCIceServer[] : Array.isArray(data.iceServers) ? data.iceServers as RTCIceServer[] : []
    expiresAt = typeof data.expires_at === 'number' ? data.expires_at : null
    if (!url) throw new Error(`Mazed's answer had no URL to connect to. Keys it sent: ${Object.keys(data).join(', ')}`)
  }

  const sessionUpdate = process.env.MAZED_SEND_SESSION_UPDATE?.trim() === '0'
    ? null
    : buildOpenAiWsSessionUpdate({ instructions, voice: settings.voice === 'default' ? '' : settings.voice, tools, sampleRate })

  if (transport === 'openai-ws') {
    const protocolTemplate = process.env.MAZED_WS_PROTOCOL?.trim()
    const protocols = token && protocolTemplate ? [protocolTemplate.replace('{token}', token)] : []
    const tokenParam = process.env.MAZED_WS_TOKEN_PARAM?.trim()
    const finalUrl = token && tokenParam
      ? `${url}${url.includes('?') ? '&' : '?'}${encodeURIComponent(tokenParam)}=${encodeURIComponent(token)}`
      : url
    return {
      transport: 'openai-ws',
      url: finalUrl,
      protocols,
      sessionUpdate: sessionUpdate || { type: 'noop' },
      inputSampleRate: sampleRate,
      outputSampleRate: sampleRate,
      expiresAt,
    }
  }
  return {
    transport: 'webrtc-sdp',
    sdpUrl: url,
    authorization: token ? `${authScheme} ${token}` : '',
    iceServers,
    dataChannel: process.env.MAZED_DATA_CHANNEL?.trim() || 'oai-events',
    sessionUpdate,
    expiresAt,
  }
}

export async function createRealtimeCallSession(args: {
  provider: RealtimeProviderId
  settings: RealtimeCallSettings
  worldId: string
  userId?: string
}): Promise<RealtimeCallSessionPayload> {
  const instructions = await buildSharedRealtimeInstructions({
    worldId: args.worldId,
    provider: args.provider,
    settings: args.settings,
    operatorPrompt: args.settings.instructions,
    userId: args.userId,
  })
  switch (args.provider) {
    case 'openai': return openAiSession(args.settings, instructions)
    case 'gemini': return geminiSession(args.settings, instructions)
    case 'xai': return xaiSession(args.settings, instructions)
    case 'mazed': return mazedSession(args.settings, instructions)
    default: throw new Error(describeProvider(args.provider).blocker || `${REALTIME_PROVIDERS[args.provider].label} has no realtime call yet.`)
  }
}
