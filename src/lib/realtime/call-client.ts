'use client'

// One realtime call, whatever the provider. The panel asks our server for a short-lived credential
// (/api/realtime-call/session), then this file speaks the provider's own wire: WebRTC + data channel
// (OpenAI), the OpenAI event protocol on a WebSocket (xAI Grok Voice, Mazed if it clones it), Gemini Live
// on a WebSocket, a plain SDP exchange with audio + video tracks (the Mazed slot), or a local test pattern.
// Every transport hands back the same things: normalized events, the agent's voice as a MediaStream (the
// panel runs it through the 3D panner and lip-sync), and a video MediaStream when there is one.

import { loadLivekitClient, type LkLocalTrack, type LkMediaTrack, type LkParticipant } from './livekit-loader'
import { float32ToPcm16Base64, pcm16Base64ToFloat32, resampleFloat32 } from '@/lib/gemini-live-audio'

import { parseGeminiLiveMessage, parseOpenAiRealtimeEvent, type RealtimeCallEvent } from './events'
import type { RealtimeCallSettings, RealtimeProviderId } from './providers'
import { runRealtimeTool, type RealtimeToolRun } from './tool-runner'
import { collabRoomInView, useCollabSession } from '@/lib/collab/collab-session'
import { AGENT_MIC_FENCED_LINE, agentGetUserMedia } from '@/lib/voice/mic-device'

export type RealtimeCallSource = RealtimeProviderId | 'test-pattern'

export interface RealtimeCallHandle {
  /** The agent's voice. Route it through the panner + lip-sync; it is not playing anywhere by itself. */
  voiceStream: MediaStream | null
  /** The agent's live video (video mode), with or without its own audio track. */
  videoStream: MediaStream | null
  micStream: MediaStream | null
  sendText(text: string): void
  /** Apply a setting mid-call. False when this transport can't: hang up and call again. */
  hotSwitch(settings: RealtimeCallSettings): boolean
  setMicMuted(muted: boolean): void
  /** LiveKit (Mazed) only: what the agent sees, switched mid-call. null shares nothing. Rejects if the
   *  browser refused (the camera or screen prompt). */
  setSight?(source: 'camera' | 'screen' | 'world' | null): Promise<void>
  stop(): void
}

export interface RealtimeToolCallInfo {
  callId: string
  name: string
  argumentsJson: string
}

export interface StartRealtimeCallOptions {
  source: RealtimeCallSource
  settings: RealtimeCallSettings
  /** The world the call opens in (sent to the server for the agent's instructions). */
  worldId: string
  /** The world tools act on, read at each tool call: the one on screen now, not the one the call began in. */
  getWorldId?(): string | null
  agentType: string
  playerContext?: unknown
  onEvent(event: RealtimeCallEvent): void
  /** Streams arrive after start() returns for WebRTC (ontrack); this fires each time one changes. */
  onStreams?(streams: { voice: MediaStream | null; video: MediaStream | null }): void
  /** The microphone as soon as it is open, before anything is sent: a mute pressed while the call still connects
   *  (a camera or screen still being granted) disables its tracks at once; the handle comes only once the call is up. */
  onMic?(mic: MediaStream): void
  onToolStart?(call: RealtimeToolCallInfo): void
  onToolDone?(call: RealtimeToolCallInfo, run: RealtimeToolRun): void
  signal?: AbortSignal
}

type SessionPayload =
  | { transport: 'openai-webrtc'; callsUrl: string; clientSecret: string }
  | { transport: 'openai-ws'; url: string; protocols: string[]; sessionUpdate: Record<string, unknown>; inputSampleRate: number; outputSampleRate: number }
  | { transport: 'gemini-ws'; url: string; setupMessage: Record<string, unknown>; inputSampleRate: number; outputSampleRate: number }
  | { transport: 'webrtc-sdp'; sdpUrl: string; authorization: string; iceServers: RTCIceServer[]; dataChannel: string; sessionUpdate: Record<string, unknown> | null }
  | { transport: 'livekit'; url: string; token: string; room: string; playerIdentity: string; hostIdentity: string; toolNames: string[] }

function audioContextClass(): typeof AudioContext {
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AC) throw new Error('This browser has no Web Audio.')
  return AC
}

function abortError(): Error {
  const error = new Error('The call was cancelled.')
  error.name = 'AbortError'
  return error
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw abortError()
}

/** Await one start step, but give up the moment the call is cancelled: the caller's bag is released by the
 *  abort listener right away, not when a slow step (a mic prompt, a Web Audio resume) finally returns. */
function raceAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise
  if (signal.aborted) return Promise.reject(abortError())
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError())
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      value => { signal.removeEventListener('abort', onAbort); resolve(value) },
      error => { signal.removeEventListener('abort', onAbort); reject(error) },
    )
  })
}

/** Everything a call start acquires (mic, audio contexts, sockets, peer connections), released newest first.
 *  A start that fails or is cancelled at any step releases the bag, so the mic never stays live; a running
 *  call's stop() releases the same bag. */
class ReleaseBag {
  private fns: Array<() => void> = []
  private released = false
  add(fn: () => void) {
    if (!this.released) { this.fns.push(fn); return }
    try { fn() } catch {}
  }
  release() {
    this.released = true
    for (const fn of this.fns.splice(0).reverse()) {
      try { fn() } catch {}
    }
  }
}

/** Open the mic into the bag; a cancel that lands while the browser was asking still lets go of it. */
async function openMic(bag: ReleaseBag, signal: AbortSignal | undefined, onFenced: () => void): Promise<MediaStream> {
  throwIfAborted(signal)
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser gives no microphone (it needs https or localhost).')
  // The agent mic fence (mic-device.ts): refused in a Collab Room, and a room coming into view ends the call.
  const pending = agentGetUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  }, { onFenced })
  // Whenever the grant lands, the bag owns it: a bag already released (a cancel while the browser asked)
  // stops the tracks the moment they arrive.
  void pending.then(mic => bag.add(() => mic.getTracks().forEach(track => track.stop())), () => {})
  const mic = await raceAbort(pending, signal)
  throwIfAborted(signal)
  return mic
}

/** Wait for a socket to open. Rejects on an error, a close before open, the timeout, or a cancel. */
function waitForSocketOpen(ws: WebSocket, args: { signal?: AbortSignal; timeoutMs: number; refused: string; timedOut: string; onOpen(): void }): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (error?: Error) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      args.signal?.removeEventListener('abort', onAbort)
      ws.removeEventListener('open', onOpen)
      ws.removeEventListener('error', onError)
      ws.removeEventListener('close', onClose)
      if (error) reject(error)
      else resolve()
    }
    const onOpen = () => {
      try { args.onOpen() } catch {}
      finish()
    }
    const onError = () => finish(new Error(args.refused))
    const onClose = (event: CloseEvent) => finish(new Error(`${args.refused}${event.reason ? ` (${event.reason})` : ` (code ${event.code})`}`))
    const onAbort = () => finish(abortError())
    const timer = window.setTimeout(() => finish(new Error(args.timedOut)), args.timeoutMs)
    ws.addEventListener('open', onOpen)
    ws.addEventListener('error', onError)
    ws.addEventListener('close', onClose)
    args.signal?.addEventListener('abort', onAbort)
    if (args.signal?.aborted) onAbort()
  })
}

/** Chrome only pulls a remote WebRTC audio track into Web Audio while a media element plays it. The element
 *  stays muted: the sound you hear comes out of the panel's panner. */
function keepRemoteStreamFlowing(stream: MediaStream): () => void {
  const el = new Audio()
  el.muted = true
  el.autoplay = true
  el.srcObject = stream
  void el.play().catch(() => {})
  return () => {
    el.pause()
    el.srcObject = null
  }
}

/** Mic -> PCM16 base64 chunks at the provider's rate. */
class PcmMicPump {
  private ctx: AudioContext | null = null
  private processor: ScriptProcessorNode | null = null
  private stopped = false
  muted = false
  constructor(private stream: MediaStream, private targetRate: number, private onChunk: (base64: string) => void) {}
  async start() {
    if (this.stopped) return
    const AC = audioContextClass()
    const ctx = new AC()
    this.ctx = ctx
    await ctx.resume().catch(() => {})
    if (this.stopped) return
    const source = ctx.createMediaStreamSource(this.stream)
    const processor = ctx.createScriptProcessor(4096, 1, 1)
    const silent = ctx.createGain()
    silent.gain.value = 0
    processor.onaudioprocess = event => {
      if (this.muted) return
      const samples = resampleFloat32(event.inputBuffer.getChannelData(0), ctx.sampleRate, this.targetRate)
      if (samples.length) this.onChunk(float32ToPcm16Base64(samples))
    }
    source.connect(processor)
    processor.connect(silent)
    silent.connect(ctx.destination)
    this.processor = processor
  }
  stop() {
    this.stopped = true
    if (this.processor) this.processor.onaudioprocess = null
    void this.ctx?.close().catch(() => {})
    this.ctx = null
  }
}

/** PCM16 chunks -> a gapless MediaStream (not the speakers: the panel decides where the voice comes from). */
class PcmStreamPlayer {
  private ctx: AudioContext
  private dest: MediaStreamAudioDestinationNode
  private nextTime = 0
  private sources = new Set<AudioBufferSourceNode>()
  readonly stream: MediaStream
  constructor(private onIdle: () => void) {
    const AC = audioContextClass()
    this.ctx = new AC()
    this.dest = this.ctx.createMediaStreamDestination()
    this.stream = this.dest.stream
  }
  async resume() { await this.ctx.resume().catch(() => {}) }
  play(base64: string, sampleRate: number) {
    const samples = pcm16Base64ToFloat32(base64)
    if (!samples.length) return
    const buffer = this.ctx.createBuffer(1, samples.length, sampleRate)
    buffer.getChannelData(0).set(samples)
    const source = this.ctx.createBufferSource()
    source.buffer = buffer
    source.connect(this.dest)
    const now = this.ctx.currentTime
    // A little lead on the first chunk of a turn so network jitter doesn't chop the first word.
    const startAt = this.nextTime > now ? this.nextTime : now + 0.12
    source.start(startAt)
    this.nextTime = startAt + buffer.duration
    this.sources.add(source)
    source.onended = () => {
      this.sources.delete(source)
      if (!this.sources.size) this.onIdle()
    }
  }
  interrupt() {
    for (const source of this.sources) {
      try { source.stop() } catch {}
    }
    this.sources.clear()
    this.nextTime = 0
  }
  close() {
    this.interrupt()
    void this.ctx.close().catch(() => {})
  }
}

async function fetchSession(options: StartRealtimeCallOptions): Promise<{ session: SessionPayload; settings: RealtimeCallSettings }> {
  const response = await fetch('/api/realtime-call/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      provider: options.source,
      settings: options.settings,
      worldId: options.worldId,
      playerContext: options.playerContext,
    }),
    signal: options.signal,
  })
  const payload = await response.json().catch(() => ({})) as { error?: string; session?: SessionPayload; settings?: RealtimeCallSettings }
  if (!response.ok || !payload.session) throw new Error(payload.error || `The call could not start (${response.status}).`)
  return { session: payload.session, settings: payload.settings || options.settings }
}

/** Runs tool calls once each (OpenAI sends a call twice: arguments.done and response.done) and asks for the
 *  next response only after the last call of a turn has its answer. */
function createToolDesk(options: StartRealtimeCallOptions, send: {
  result(call: RealtimeToolCallInfo, run: RealtimeToolRun): void
  afterAll(): void
}) {
  const seen = new Set<string>()
  let running = 0
  return (call: RealtimeToolCallInfo) => {
    if (seen.has(call.callId)) return
    seen.add(call.callId)
    running += 1
    options.onToolStart?.(call)
    // null: the screen has left the call's world; the tool must not act on the new one.
    const worldId = options.getWorldId ? options.getWorldId() : options.worldId
    const pending: Promise<RealtimeToolRun> = worldId === null
      ? Promise.resolve({ ok: false, output: { ok: false, error: 'The call left its world; nothing was changed.' }, image: null, durationMs: 0 })
      : runRealtimeTool({ name: call.name, argumentsJson: call.argumentsJson, worldId: worldId || options.worldId, agentType: options.agentType })
    void pending
      .then(run => {
        options.onToolDone?.(call, run)
        send.result(call, run)
      })
      .finally(() => {
        running -= 1
        if (running === 0) send.afterAll()
      })
  }
}

function waitForIceGathering(pc: RTCPeerConnection, timeoutMs: number): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve()
  return new Promise(resolve => {
    const done = () => {
      pc.removeEventListener('icegatheringstatechange', check)
      resolve()
    }
    const check = () => { if (pc.iceGatheringState === 'complete') done() }
    pc.addEventListener('icegatheringstatechange', check)
    window.setTimeout(done, timeoutMs)
  })
}

async function readSdpAnswer(response: Response): Promise<string> {
  const text = await response.text()
  if (!response.ok) throw new Error(`The provider refused the call: ${response.status} ${text.slice(0, 300)}`)
  if ((response.headers.get('content-type') || '').includes('json')) {
    try {
      const data = JSON.parse(text) as Record<string, unknown>
      const sdp = [data.sdp, data.answer, (data.answer as Record<string, unknown> | undefined)?.sdp].find(value => typeof value === 'string')
      if (typeof sdp === 'string') return sdp
    } catch {}
  }
  return text
}

/** OpenAI-protocol messages that send a tool result (+ a screenshot as an image message) back. */
function openAiToolResultMessages(call: RealtimeToolCallInfo, run: RealtimeToolRun, imagesAllowed: boolean): unknown[] {
  const messages: unknown[] = [{
    type: 'conversation.item.create',
    item: { type: 'function_call_output', call_id: call.callId, output: JSON.stringify(run.output) },
  }]
  if (imagesAllowed && run.image) {
    messages.push({
      type: 'conversation.item.create',
      item: {
        type: 'message',
        role: 'user',
        content: [
          { type: 'input_text', text: `Visual context from your embodied Oasis camera (${run.image.label}).` },
          { type: 'input_image', image_url: run.image.imageUrl },
        ],
      },
    })
  }
  return messages
}

function openAiTextMessages(text: string): unknown[] {
  return [
    { type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } },
    { type: 'response.create' },
  ]
}

// ---------------------------------------------------------------------------------------------------------
// WebRTC: OpenAI (data channel 'oai-events') and the generic SDP slot (Mazed), which may also bring video.

async function startWebRtc(options: StartRealtimeCallOptions, args: {
  sdpUrl: string
  authorization: string
  iceServers: RTCIceServer[]
  dataChannel: string
  sessionUpdate: Record<string, unknown> | null
  wantVideo: boolean
  fullIce: boolean
  imagesAllowed: boolean
}): Promise<RealtimeCallHandle> {
  const emit = options.onEvent
  const signal = options.signal
  const bag = new ReleaseBag()
  let stopped = false
  const stop = () => {
    stopped = true
    signal?.removeEventListener('abort', stop)
    bag.release()
  }
  signal?.addEventListener('abort', stop, { once: true })
  try {
    const mic = await openMic(bag, signal, () => { emit({ type: 'error', message: AGENT_MIC_FENCED_LINE, fatal: true }); stop() })
    options.onMic?.(mic)
    const pc = new RTCPeerConnection(args.iceServers.length ? { iceServers: args.iceServers } : undefined)
    bag.add(() => {
      pc.getSenders().forEach(sender => sender.track?.stop())
      pc.close()
    })
    let voice: MediaStream | null = null
    let video: MediaStream | null = null

    for (const track of mic.getAudioTracks()) pc.addTrack(track, mic)
    if (args.wantVideo) pc.addTransceiver('video', { direction: 'recvonly' })

    pc.ontrack = event => {
      if (stopped) return
      if (event.track.kind === 'video') {
        video = new MediaStream([event.track, ...(voice?.getAudioTracks() || [])])
      } else {
        voice = new MediaStream([event.track])
        bag.add(keepRemoteStreamFlowing(voice))
        if (video) video = new MediaStream([...video.getVideoTracks(), event.track])
      }
      options.onStreams?.({ voice, video })
    }
    pc.onconnectionstatechange = () => {
      if (stopped) return
      if (pc.connectionState === 'connected') emit({ type: 'state', state: 'live' })
      if (pc.connectionState === 'failed') emit({ type: 'error', message: 'The call connection failed.', fatal: true })
      if (pc.connectionState === 'disconnected') emit({ type: 'error', message: 'The call dropped.', fatal: false })
    }

    const dc = args.dataChannel ? pc.createDataChannel(args.dataChannel) : null
    if (dc) bag.add(() => { try { dc.close() } catch {} })
    const send = (message: unknown) => {
      if (!stopped && dc?.readyState === 'open') dc.send(JSON.stringify(message))
    }
    const desk = createToolDesk(options, {
      result: (call, run) => openAiToolResultMessages(call, run, args.imagesAllowed).forEach(send),
      afterAll: () => send({ type: 'response.create' }),
    })
    if (dc) {
      dc.onopen = () => {
        if (args.sessionUpdate && args.sessionUpdate.type !== 'noop') send(args.sessionUpdate)
      }
      dc.onmessage = event => {
        if (stopped) return
        let payload: unknown
        try { payload = JSON.parse(String(event.data)) } catch { return }
        for (const parsed of parseOpenAiRealtimeEvent(payload)) {
          if (parsed.type === 'tool-call') desk(parsed)
          else emit(parsed)
        }
      }
    }

    const offer = await raceAbort(pc.createOffer(), signal)
    await raceAbort(pc.setLocalDescription(offer), signal)
    if (args.fullIce) await raceAbort(waitForIceGathering(pc, 2500), signal)
    throwIfAborted(signal)
    const response = await fetch(args.sdpUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/sdp', ...(args.authorization ? { Authorization: args.authorization } : {}) },
      body: pc.localDescription?.sdp || offer.sdp || '',
      signal,
    })
    const answer = await raceAbort(readSdpAnswer(response), signal)
    await raceAbort(pc.setRemoteDescription({ type: 'answer', sdp: answer }), signal)
    throwIfAborted(signal)
    signal?.removeEventListener('abort', stop)

    return {
      get voiceStream() { return voice },
      get videoStream() { return video },
      micStream: mic,
      sendText(text) { openAiTextMessages(text).forEach(send) },
      hotSwitch(settings) {
        if (!dc || dc.readyState !== 'open') return false
        send({ type: 'session.update', session: { voice: settings.voice, avatar: settings.avatar, quality: settings.quality } })
        return true
      },
      setMicMuted(muted) { mic.getAudioTracks().forEach(track => { track.enabled = !muted }) },
      stop,
    }
  } catch (error) {
    // The handshake failed or was cancelled: let go of the mic and the connection, or the mic light stays on.
    stop()
    throw error
  }
}

// ---------------------------------------------------------------------------------------------------------
// WebSocket, OpenAI Realtime protocol: xAI Grok Voice (and Mazed if it speaks this).

async function startOpenAiWs(options: StartRealtimeCallOptions, session: Extract<SessionPayload, { transport: 'openai-ws' }>, imagesAllowed: boolean): Promise<RealtimeCallHandle> {
  const emit = options.onEvent
  const signal = options.signal
  const bag = new ReleaseBag()
  let stopped = false
  const stop = () => {
    stopped = true
    signal?.removeEventListener('abort', stop)
    bag.release()
  }
  signal?.addEventListener('abort', stop, { once: true })
  try {
    const mic = await openMic(bag, signal, () => { emit({ type: 'error', message: AGENT_MIC_FENCED_LINE, fatal: true }); stop() })
    options.onMic?.(mic)
    const player = new PcmStreamPlayer(() => { if (!stopped) emit({ type: 'speaking', on: false }) })
    bag.add(() => player.close())
    await raceAbort(player.resume(), signal)
    throwIfAborted(signal)
    const ws = session.protocols.length ? new WebSocket(session.url, session.protocols) : new WebSocket(session.url)
    bag.add(() => {
      ws.onmessage = null
      ws.onclose = null
      try { ws.close() } catch {}
    })
    const send = (message: unknown) => { if (!stopped && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message)) }
    const pump = new PcmMicPump(mic, session.inputSampleRate, audio => send({ type: 'input_audio_buffer.append', audio }))
    bag.add(() => pump.stop())
    const desk = createToolDesk(options, {
      result: (call, run) => openAiToolResultMessages(call, run, imagesAllowed).forEach(send),
      afterAll: () => send({ type: 'response.create' }),
    })

    await waitForSocketOpen(ws, {
      signal,
      timeoutMs: 15000,
      refused: 'The provider refused the WebSocket (wrong host, model or expired secret).',
      timedOut: 'The provider did not answer within 15 seconds.',
      onOpen: () => { if (session.sessionUpdate.type !== 'noop') send(session.sessionUpdate) },
    })
    ws.onmessage = event => {
      if (stopped) return
      let payload: unknown
      try { payload = JSON.parse(String(event.data)) } catch { return }
      for (const parsed of parseOpenAiRealtimeEvent(payload, session.outputSampleRate)) {
        if (parsed.type === 'audio-chunk') player.play(parsed.base64, parsed.sampleRate)
        else if (parsed.type === 'interrupted') { player.interrupt(); emit(parsed) }
        else if (parsed.type === 'tool-call') desk(parsed)
        else if (parsed.type === 'speaking' && !parsed.on) { /* the player says when the voice really ends */ }
        else emit(parsed)
      }
    }
    ws.onclose = event => {
      if (stopped) return
      emit({ type: 'error', message: `The call closed${event.reason ? `: ${event.reason}` : ` (code ${event.code})`}.`, fatal: true })
    }
    await raceAbort(pump.start(), signal)
    throwIfAborted(signal)
    signal?.removeEventListener('abort', stop)
    emit({ type: 'state', state: 'live' })

    return {
      voiceStream: player.stream,
      videoStream: null,
      micStream: mic,
      sendText(text) { openAiTextMessages(text).forEach(send) },
      hotSwitch(settings) {
        send({ type: 'session.update', session: { voice: settings.voice } })
        return true
      },
      setMicMuted(muted) { pump.muted = muted },
      stop,
    }
  } catch (error) {
    stop()
    throw error
  }
}

// ---------------------------------------------------------------------------------------------------------
// Gemini Live.

async function startGeminiWs(options: StartRealtimeCallOptions, session: Extract<SessionPayload, { transport: 'gemini-ws' }>): Promise<RealtimeCallHandle> {
  const emit = options.onEvent
  const signal = options.signal
  const bag = new ReleaseBag()
  let stopped = false
  const stop = () => {
    stopped = true
    signal?.removeEventListener('abort', stop)
    bag.release()
  }
  signal?.addEventListener('abort', stop, { once: true })
  try {
    const mic = await openMic(bag, signal, () => { emit({ type: 'error', message: AGENT_MIC_FENCED_LINE, fatal: true }); stop() })
    options.onMic?.(mic)
    const player = new PcmStreamPlayer(() => { if (!stopped) emit({ type: 'speaking', on: false }) })
    bag.add(() => player.close())
    await raceAbort(player.resume(), signal)
    throwIfAborted(signal)
    const ws = new WebSocket(session.url)
    bag.add(() => {
      ws.onmessage = null
      ws.onclose = null
      try {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }))
      } catch {}
      try { ws.close() } catch {}
    })
    const send = (message: unknown) => { if (!stopped && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message)) }
    const pump = new PcmMicPump(mic, session.inputSampleRate, data => send({
      realtimeInput: { audio: { mimeType: `audio/pcm;rate=${session.inputSampleRate}`, data } },
    }))
    bag.add(() => pump.stop())
    let pumping = false
    const pending: Array<{ id: string; name: string; response: Record<string, unknown> }> = []
    const desk = createToolDesk(options, {
      result: (call, run) => {
        pending.push({ id: call.callId, name: call.name, response: run.output })
        if (run.image?.base64) send({ realtimeInput: { video: { mimeType: run.image.mimeType || 'image/jpeg', data: run.image.base64 } } })
      },
      afterAll: () => {
        if (!pending.length) return
        send({ toolResponse: { functionResponses: pending.splice(0) } })
      },
    })

    await waitForSocketOpen(ws, {
      signal,
      timeoutMs: 15000,
      refused: 'Gemini refused the WebSocket.',
      timedOut: 'Gemini did not answer within 15 seconds.',
      onOpen: () => send(session.setupMessage),
    })
    throwIfAborted(signal)
    signal?.removeEventListener('abort', stop)
    ws.onmessage = async event => {
      if (stopped) return
      let payload: unknown
      try {
        const text = typeof event.data === 'string' ? event.data : await (event.data as Blob).text()
        payload = JSON.parse(text)
      } catch { return }
      if (stopped) return
      for (const parsed of parseGeminiLiveMessage(payload, session.outputSampleRate)) {
        if (parsed.type === 'audio-chunk') player.play(parsed.base64, parsed.sampleRate)
        else if (parsed.type === 'interrupted') { player.interrupt(); emit(parsed) }
        else if (parsed.type === 'tool-call') desk(parsed)
        else if (parsed.type === 'speaking' && !parsed.on) { /* the player says when the voice really ends */ }
        else {
          emit(parsed)
          if (parsed.type === 'state' && parsed.state === 'live' && !pumping) {
            pumping = true
            void pump.start().catch(error => emit({ type: 'error', message: error instanceof Error ? error.message : 'Microphone failed.', fatal: true }))
          }
        }
      }
    }
    ws.onclose = event => {
      if (stopped) return
      emit({ type: 'error', message: `Gemini closed the call${event.reason ? `: ${event.reason}` : ` (code ${event.code})`}.`, fatal: true })
    }

    return {
      voiceStream: player.stream,
      videoStream: null,
      micStream: mic,
      sendText(text) { send({ clientContent: { turns: [{ role: 'user', parts: [{ text }] }], turnComplete: true } }) },
      hotSwitch() { return false },
      setMicMuted(muted) { pump.muted = muted },
      stop,
    }
  } catch (error) {
    stop()
    throw error
  }
}

// ---------------------------------------------------------------------------------------------------------
// Test pattern: a drawn face + a synthetic voice, no provider, no key. Proves the in-world video surface,
// captions and lip-sync end to end before the Mazed kit exists.

// ---------------------------------------------------------------------------------------------------------
// LiveKit room: Mazed Percept. Percept joins the same room from Mazed's cloud, listens to our mic track and
// publishes its voice as an audio track and its captions as LiveKit transcription text streams. Its tool
// calls reach us through the local bridge as RPC "oasis.tool"; we run them like every other realtime tool.

/** What a seeing agent watches: the player's camera, a screen they pick, or the Oasis view itself (the 3D canvas). */
async function openSight(source: string): Promise<MediaStream> {
  if (source === 'camera') return agentGetUserMedia({ video: { width: 1280, height: 720, frameRate: 15 }, audio: false })
  if (source === 'screen') return navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 10 }, audio: false })
  // The biggest canvas on the page is the world.
  const canvases = Array.from(document.querySelectorAll('canvas'))
  const world = canvases.sort((a, b) => b.width * b.height - a.width * a.height)[0]
  if (!world) throw new Error('There is no Oasis view to share.')
  // In a Collab Room the view holds the room's people and their agents: a voice agent never watches it (Hacker,
  // 18 Dec). Refused while in a room, and a view already shared stops when this page goes into one.
  // The room is in view from Join until its bodies have left the scene after Leave (Merge Kid, 18 Dec).
  if (collabRoomInView()) throw new Error('Not while you are in a Collab Room: its people are in your view.')
  const stream = world.captureStream(10)
  const unsubscribe = useCollabSession.subscribe(state => {
    if (state.role === null) return
    stream.getTracks().forEach(track => track.stop())
    unsubscribe()
  })
  return stream
}

async function startLiveKit(options: StartRealtimeCallOptions, session: Extract<SessionPayload, { transport: 'livekit' }>): Promise<RealtimeCallHandle> {
  const emit = options.onEvent
  const signal = options.signal
  const { Room, RoomEvent, Track, LocalAudioTrack, LocalVideoTrack } = await raceAbort(loadLivekitClient(), signal)
  const bag = new ReleaseBag()
  let stopped = false
  const stop = () => {
    if (stopped) return
    stopped = true
    signal?.removeEventListener('abort', stop)
    bag.release()
  }
  signal?.addEventListener('abort', stop, { once: true })
  try {
    const mic = await openMic(bag, signal, () => { emit({ type: 'error', message: AGENT_MIC_FENCED_LINE, fatal: true }); stop() })
    options.onMic?.(mic)
    const room = new Room({ adaptiveStream: false, dynacast: false })
    bag.add(() => { void room.disconnect() })
    let voice: MediaStream | null = null
    let video: MediaStream | null = null
    let sightPub: { track: LkLocalTrack; stream: MediaStream } | null = null
    bag.add(() => { sightPub?.stream.getTracks().forEach(track => track.stop()); sightPub = null })
    // Each setSight is one generation: a camera or screen grant that arrives after a newer choice, a hang-up or a
    // failed publish is stopped at once, never published late (Kid's page read of the PR #11 port).
    let sightGen = 0
    const dropStream = (stream: MediaStream) => stream.getTracks().forEach(track => track.stop())
    // A granted camera or screen still being published is owned at once: Stop sharing, another choice and Hang up stop
    // it there and then, not when the publish settles (Kid's second page read).
    let sightPending: MediaStream | null = null
    const dropPending = () => { if (sightPending) dropStream(sightPending); sightPending = null }
    bag.add(dropPending)
    /** openSight; a grant that lands once it is no longer wanted is stopped (the browser prompt outlives an abort). */
    const openSightOwned = (source: string, wanted: () => boolean): Promise<MediaStream> => {
      const pending = openSight(source)
      pending.then(stream => { if (!wanted()) dropStream(stream) }, () => {})
      return pending
    }
    const isAgent = (identity: string) => identity !== session.playerIdentity && !identity.startsWith('oasis-host-')

    room.on(RoomEvent.TrackSubscribed, ((track: LkMediaTrack, _publication: unknown, participant: LkParticipant) => {
      if (stopped || !isAgent(participant.identity)) return
      if (track.kind === Track.Kind.Audio) {
        voice = new MediaStream([track.mediaStreamTrack])
        bag.add(keepRemoteStreamFlowing(voice))
        if (video) video = new MediaStream([...video.getVideoTracks(), track.mediaStreamTrack])
      } else if (track.kind === Track.Kind.Video) {
        video = new MediaStream([track.mediaStreamTrack, ...(voice?.getAudioTracks() || [])])
      }
      emit({ type: 'state', state: 'live' })
      options.onStreams?.({ voice, video })
    }) as never)
    room.on(RoomEvent.ActiveSpeakersChanged, ((speakers: LkParticipant[]) => {
      if (stopped) return
      emit({ type: 'speaking', on: speakers.some(p => isAgent(p.identity)) })
      emit({ type: 'listening', on: speakers.some(p => p.identity === session.playerIdentity) })
    }) as never)
    room.on(RoomEvent.ParticipantDisconnected, ((participant: LkParticipant) => {
      if (!stopped && participant.identity.startsWith('percept')) emit({ type: 'error', message: 'Mazed left the call.', fatal: true })
    }) as never)
    room.on(RoomEvent.Disconnected, () => {
      if (!stopped) emit({ type: 'error', message: 'The call dropped.', fatal: true })
    })

    // Captions: LiveKit transcription streams, one per segment, streamed in pieces.
    room.registerTextStreamHandler('lk.transcription', async (reader, from) => {
      const attrs = reader.info.attributes || {}
      const key = attrs['lk.segment_id'] || reader.info.id
      const role: 'user' | 'assistant' = from.identity === session.playerIdentity ? 'user' : 'assistant'
      let text = ''
      for await (const chunk of reader) {
        if (stopped) return
        text += chunk
        emit({ type: 'caption', role, key, text, append: false, final: false })
      }
      if (!stopped) emit({ type: 'caption', role, key, text, append: false, final: attrs['lk.transcription_final'] !== 'false' })
    })

    // Tools Percept calls, forwarded by the bridge.
    // Only our bridge may ask (Mazed's cloud participant can publish data too), and only for the tools this call
    // declared: the server's list already leaves out the NPC-only tools and the ones that place a second body.
    const allowed = new Set(session.toolNames)
    room.registerRpcMethod('oasis.tool', async data => {
      if (data.callerIdentity !== session.hostIdentity) return JSON.stringify({ ok: false, error: 'Only the Oasis bridge may run tools.' })
      let name = ''
      let argumentsJson = '{}'
      try {
        const parsed = JSON.parse(data.payload) as { name?: string; arguments?: unknown }
        name = String(parsed.name || '')
        argumentsJson = typeof parsed.arguments === 'string' ? parsed.arguments : JSON.stringify(parsed.arguments || {})
      } catch {}
      if (!allowed.has(name)) return JSON.stringify({ ok: false, error: `${name || 'That tool'} is not offered in this call.` })
      const call: RealtimeToolCallInfo = { callId: `lk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name, argumentsJson }
      options.onToolStart?.(call)
      const worldId = options.getWorldId ? options.getWorldId() : options.worldId
      const run: RealtimeToolRun = worldId === null
        ? { ok: false, output: { ok: false, error: 'The call left its world; nothing was changed.' }, image: null, durationMs: 0 }
        : await runRealtimeTool({ name, argumentsJson, worldId: worldId || options.worldId, agentType: options.agentType })
      options.onToolDone?.(call, run)
      return JSON.stringify(run.output)
    })

    await raceAbort(room.connect(session.url, session.token), signal)
    throwIfAborted(signal)
    const micTrack = mic.getAudioTracks()[0]
    const localMic = micTrack ? new LocalAudioTrack(micTrack, undefined, true) : null
    if (localMic) await raceAbort(room.localParticipant.publishTrack(localMic, { source: Track.Source.Microphone }), signal)
    // Muted while connecting (onMic): the room hears it as muted too, not only as silence.
    if (localMic && micTrack && !micTrack.enabled) void localMic.mute()
    throwIfAborted(signal)

    // Video mode: Percept sees what we share. The preview of it is the call's "video" (never shown above the avatar).
    if (options.settings.mode === 'video') {
      const sight = await raceAbort(openSightOwned(options.settings.avatar, () => !stopped), signal)
      bag.add(() => dropStream(sight))
      const sightTrack = sight.getVideoTracks()[0]
      if (sightTrack) {
        const source = options.settings.avatar === 'camera' ? Track.Source.Camera : Track.Source.ScreenShare
        const local = new LocalVideoTrack(sightTrack, undefined, true)
        // Stopped from the browser's own bar (Merge Kid, 18 Dec): taken back, and the preview goes with it. The
        // listener goes on before the publish, so a Stop sharing pressed while it is under way is not missed.
        let ended = false
        sightTrack.addEventListener('ended', () => {
          ended = true
          if (sightPub?.track !== local) return
          sightPub = null
          video = null
          void room.localParticipant.unpublishTrack(local, true).catch(() => {})
          options.onStreams?.({ voice, video })
          options.onEvent({ type: 'error', message: 'Sharing stopped.', fatal: false })
        })
        await raceAbort(room.localParticipant.publishTrack(local, { source, simulcast: false }), signal)
        if (ended) {
          // Stopped while the publish was under way: the late publication is taken back, and no preview shows.
          void room.localParticipant.unpublishTrack(local, true).catch(() => {})
          options.onEvent({ type: 'error', message: 'Sharing stopped.', fatal: false })
        } else {
          // The call's first sight is a publication like any later one: a later setSight replaces it, and Hang up ends it.
          sightPub = { track: local, stream: sight }
          video = new MediaStream([sightTrack])
          options.onStreams?.({ voice, video })
        }
      }
    }
    signal?.removeEventListener('abort', stop)

    return {
      get voiceStream() { return voice },
      get videoStream() { return video },
      micStream: mic,
      sendText(text) {
        if (!stopped && text.trim()) void room.localParticipant.sendText(text, { topic: 'lk.chat' }).catch(() => {})
      },
      hotSwitch() { return false },   // Percept's voice is fixed for a session
      async setSight(source) {
        const gen = ++sightGen
        const current = () => !stopped && gen === sightGen
        dropPending()
        if (stopped) return
        if (sightPub) {
          const old = sightPub
          sightPub = null
          video = null
          old.stream.getTracks().forEach(track => track.stop())
          try { await room.localParticipant.unpublishTrack(old.track, true) } catch { /* already gone */ }
        }
        if (!source || !current()) return
        let stream: MediaStream
        try {
          stream = await openSightOwned(source, current)
        } catch (error) {
          if (current()) throw error
          return
        }
        const track = stream.getVideoTracks()[0]
        if (!track || !current()) { dropStream(stream); return }
        sightPending = stream
        const local = new LocalVideoTrack(track, undefined, true)
        // The owner stopped a screen share from the browser's own bar. The listener goes on before the publish, so a
        // Stop sharing pressed while it is under way is not missed (Merge Kid, 18 Dec).
        let ended = false
        track.addEventListener('ended', () => {
          ended = true
          if (sightPub?.track !== local) return
          sightPub = null
          video = null
          void room.localParticipant.unpublishTrack(local, true).catch(() => {})
          options.onEvent({ type: 'error', message: 'Sharing stopped.', fatal: false })
        })
        try {
          await room.localParticipant.publishTrack(local, { source: source === 'camera' ? Track.Source.Camera : Track.Source.ScreenShare, simulcast: false })
        } catch (error) {
          dropStream(stream)
          if (sightPending === stream) sightPending = null
          if (current()) throw error
          return
        }
        // Superseded (Stop sharing, another source, Hang up) while the publish was under way: the stream was stopped
        // then; the late publication is taken back.
        if (!current()) {
          dropStream(stream)
          void room.localParticipant.unpublishTrack(local, true).catch(() => {})
          return
        }
        sightPending = null
        if (ended) {
          // Stopped from the browser's bar while the publish was under way: taken back, and no preview shows.
          dropStream(stream)
          void room.localParticipant.unpublishTrack(local, true).catch(() => {})
          options.onEvent({ type: 'error', message: 'Sharing stopped.', fatal: false })
          return
        }
        sightPub = { track: local, stream }
        video = new MediaStream([track])
      },
      setMicMuted(muted) {
        if (!localMic) return
        void (muted ? localMic.mute() : localMic.unmute())
      },
      stop,
    }
  } catch (error) {
    stop()
    throw error
  }
}

function startTestPattern(options: StartRealtimeCallOptions): RealtimeCallHandle {
  const emit = options.onEvent
  const AC = audioContextClass()
  const ctx = new AC()
  void ctx.resume().catch(() => {})
  const dest = ctx.createMediaStreamDestination()
  const osc = ctx.createOscillator()
  const formant = ctx.createBiquadFilter()
  const envelope = ctx.createGain()
  osc.type = 'sawtooth'
  osc.frequency.value = 140
  formant.type = 'bandpass'
  formant.frequency.value = 900
  formant.Q.value = 1.4
  envelope.gain.value = 0
  osc.connect(formant)
  formant.connect(envelope)
  envelope.connect(dest)
  osc.start()

  // Voice mode: no face at all, so no video track and no surface in the world.
  const wantVideo = options.settings.mode === 'video'
  const canvas = wantVideo ? document.createElement('canvas') : null
  if (canvas) {
    canvas.width = 512
    canvas.height = 512
  }
  const g = canvas?.getContext('2d') || null
  const videoTrack = canvas ? canvas.captureStream(30).getVideoTracks()[0] || null : null
  const voice = new MediaStream(dest.stream.getAudioTracks())
  const video = videoTrack ? new MediaStream([videoTrack, ...dest.stream.getAudioTracks()]) : null

  const lines = [
    'Test pattern online. This face is a live video stream on a texture in the world.',
    'My voice comes from my avatar, with positional sound, and drives its lips.',
    'When the Mazed kit lands, its video replaces this face in the same place.',
  ]
  let mouth = 0
  let speaking = false
  let lineIndex = 0
  let stopped = false
  const timers: number[] = []

  const speak = (text: string) => {
    speaking = true
    emit({ type: 'speaking', on: true })
    const key = `test-${Date.now()}`
    const words = text.split(' ')
    const t0 = ctx.currentTime + 0.05
    const perWord = 0.28
    words.forEach((word, i) => {
      const start = t0 + i * perWord
      envelope.gain.setValueAtTime(0, start)
      envelope.gain.linearRampToValueAtTime(0.55, start + 0.05)
      envelope.gain.linearRampToValueAtTime(0.15, start + perWord * 0.6)
      envelope.gain.linearRampToValueAtTime(0, start + perWord * 0.95)
      osc.frequency.setValueAtTime(120 + ((i * 37) % 60), start)
      formant.frequency.setValueAtTime(600 + ((i * 211) % 1400), start)
      timers.push(window.setTimeout(() => {
        if (!stopped) emit({ type: 'caption', role: 'assistant', key, text: `${i ? ' ' : ''}${word}`, append: true, final: false })
      }, (start - ctx.currentTime) * 1000))
    })
    const endMs = (t0 - ctx.currentTime + words.length * perWord) * 1000 + 150
    timers.push(window.setTimeout(() => {
      if (stopped) return
      speaking = false
      emit({ type: 'caption', role: 'assistant', key, text: '', append: true, final: true })
      emit({ type: 'speaking', on: false })
    }, endMs))
  }

  let raf = 0
  const draw = (time: number) => {
    if (stopped || !g) return
    const level = envelope.gain.value
    mouth += ((speaking ? level : 0) - mouth) * 0.35
    const hue = (time / 40) % 360
    g.fillStyle = `hsl(${hue}, 45%, 14%)`
    g.fillRect(0, 0, 512, 512)
    g.fillStyle = '#f2c9a0'
    g.beginPath(); g.ellipse(256, 250, 150, 185, 0, 0, Math.PI * 2); g.fill()
    g.fillStyle = '#1b1b1b'
    const blink = Math.sin(time / 900) > 0.97 ? 2 : 16
    g.beginPath(); g.ellipse(200, 210, 18, blink, 0, 0, Math.PI * 2); g.fill()
    g.beginPath(); g.ellipse(312, 210, 18, blink, 0, 0, Math.PI * 2); g.fill()
    g.fillStyle = '#7a2330'
    g.beginPath(); g.ellipse(256, 330, 52, 6 + mouth * 60, 0, 0, Math.PI * 2); g.fill()
    g.fillStyle = 'rgba(255,255,255,0.85)'
    g.font = 'bold 22px system-ui, sans-serif'
    g.fillText('OASIS TEST PATTERN', 140, 480)
    raf = window.requestAnimationFrame(draw)
  }
  if (g) raf = window.requestAnimationFrame(draw)

  emit({ type: 'state', state: 'live' })
  const sayNext = () => {
    if (stopped) return
    speak(lines[lineIndex % lines.length])
    lineIndex += 1
  }
  timers.push(window.setTimeout(sayNext, 400))
  const loop = window.setInterval(sayNext, 9000)

  return {
    voiceStream: voice,
    videoStream: video,
    micStream: null,
    sendText(text) {
      emit({ type: 'caption', role: 'user', key: `typed-${Date.now()}`, text, append: false, final: true })
      speak(`You typed: ${text}`)
    },
    hotSwitch() { return true },
    setMicMuted() {},
    stop() {
      stopped = true
      window.clearInterval(loop)
      timers.forEach(timer => window.clearTimeout(timer))
      if (raf) window.cancelAnimationFrame(raf)
      videoTrack?.stop()
      try { osc.stop() } catch {}
      void ctx.close().catch(() => {})
    },
  }
}

export async function startRealtimeCall(options: StartRealtimeCallOptions): Promise<{ handle: RealtimeCallHandle; settings: RealtimeCallSettings }> {
  options.onEvent({ type: 'state', state: 'connecting' })
  throwIfAborted(options.signal)
  if (options.source === 'test-pattern') {
    const handle = startTestPattern(options)
    options.onStreams?.({ voice: handle.voiceStream, video: handle.videoStream })
    return { handle, settings: options.settings }
  }
  const { session, settings } = await fetchSession(options)
  throwIfAborted(options.signal)
  let handle: RealtimeCallHandle
  switch (session.transport) {
    case 'openai-webrtc':
      handle = await startWebRtc(options, {
        sdpUrl: session.callsUrl,
        authorization: `Bearer ${session.clientSecret}`,
        iceServers: [],
        dataChannel: 'oai-events',
        sessionUpdate: null,
        wantVideo: false,
        fullIce: false,
        imagesAllowed: true,
      })
      break
    case 'openai-ws':
      handle = await startOpenAiWs(options, session, false)
      break
    case 'gemini-ws':
      handle = await startGeminiWs(options, session)
      break
    case 'webrtc-sdp':
      handle = await startWebRtc(options, {
        sdpUrl: session.sdpUrl,
        authorization: session.authorization,
        iceServers: session.iceServers || [],
        dataChannel: session.dataChannel,
        sessionUpdate: session.sessionUpdate,
        wantVideo: settings.mode === 'video',
        fullIce: true,
        imagesAllowed: false,
      })
      break
    case 'livekit':
      handle = await startLiveKit(options, session)
      break
    default:
      throw new Error('The server answered with a transport this page does not know.')
  }
  // A cancel that lands as the handshake finishes: hang up what just opened instead of handing it back.
  if (options.signal?.aborted) {
    handle.stop()
    throw abortError()
  }
  options.onStreams?.({ voice: handle.voiceStream, video: handle.videoStream })
  return { handle, settings }
}
