// Normalized events every provider adapter emits, and pure parsers that turn each provider's own wire
// messages into them. Pure on purpose: the parsers are tested without a socket, a mic or a browser.

export type RealtimeCallState = 'idle' | 'connecting' | 'live' | 'error'

export type RealtimeCallEvent =
  | { type: 'state'; state: RealtimeCallState; detail?: string }
  | { type: 'listening'; on: boolean }
  | { type: 'speaking'; on: boolean }
  /** A caption line: user (what you said) or assistant (what it says). `final` closes the line. */
  | { type: 'caption'; role: 'user' | 'assistant'; key: string; text: string; append: boolean; final: boolean }
  | { type: 'tool-call'; callId: string; name: string; argumentsJson: string }
  | { type: 'interrupted' }
  | { type: 'error'; message: string; fatal: boolean }
  | { type: 'audio-chunk'; base64: string; sampleRate: number }

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function rec(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}

/** The OpenAI Realtime event protocol (OpenAI over WebRTC data channel or WebSocket, xAI Grok Voice, and any
 *  provider that cloned it). Handles both the GA names (response.output_audio.delta) and the beta ones
 *  (response.audio.delta) because clones lag behind. */
export function parseOpenAiRealtimeEvent(payload: unknown, outputSampleRate = 24000): RealtimeCallEvent[] {
  const event = rec(payload)
  const type = str(event?.type)
  if (!event || !type) return []

  switch (type) {
    case 'session.created':
    case 'session.updated':
    case 'conversation.created':
      return [{ type: 'state', state: 'live' }]
    case 'input_audio_buffer.speech_started':
      return [{ type: 'listening', on: true }, { type: 'interrupted' }]
    case 'input_audio_buffer.speech_stopped':
      return [{ type: 'listening', on: false }]
    case 'conversation.item.input_audio_transcription.updated': {
      // xAI: whether this carries the whole line so far or a piece of it is not documented; take either.
      const whole = str(event.transcript)
      if (whole) return [{ type: 'caption', role: 'user', key: str(event.item_id) || 'user', text: whole, append: false, final: false }]
      const piece = str(event.delta)
      return piece ? [{ type: 'caption', role: 'user', key: str(event.item_id) || 'user', text: piece, append: true, final: false }] : []
    }
    case 'conversation.item.input_audio_transcription.delta': {
      const delta = str(event.delta)
      return delta ? [{ type: 'caption', role: 'user', key: str(event.item_id) || 'user', text: delta, append: true, final: false }] : []
    }
    case 'conversation.item.input_audio_transcription.completed': {
      return [{ type: 'caption', role: 'user', key: str(event.item_id) || 'user', text: str(event.transcript), append: false, final: true }]
    }
    case 'response.output_audio.delta':
    case 'response.audio.delta': {
      const delta = str(event.delta)
      return delta ? [{ type: 'speaking', on: true }, { type: 'audio-chunk', base64: delta, sampleRate: outputSampleRate }] : [{ type: 'speaking', on: true }]
    }
    case 'output_audio_buffer.started':
      // WebRTC: audio rides RTP, so the data channel only says when the voice starts and stops.
      return [{ type: 'speaking', on: true }]
    case 'output_audio_buffer.stopped':
    case 'output_audio_buffer.cleared':
    case 'response.output_audio.done':
    case 'response.audio.done':
      return [{ type: 'speaking', on: false }]
    case 'response.output_audio_transcript.delta':
    case 'response.audio_transcript.delta':
    case 'response.output_text.delta':
    case 'response.text.delta': {
      const delta = str(event.delta)
      const key = str(event.response_id) || str(event.item_id) || 'assistant'
      return delta ? [{ type: 'caption', role: 'assistant', key, text: delta, append: true, final: false }] : []
    }
    case 'response.output_audio_transcript.done':
    case 'response.audio_transcript.done': {
      const key = str(event.response_id) || str(event.item_id) || 'assistant'
      const transcript = str(event.transcript)
      return [{ type: 'caption', role: 'assistant', key, text: transcript, append: !transcript, final: true }]
    }
    case 'response.function_call_arguments.done': {
      const name = str(event.name)
      const callId = str(event.call_id)
      return name && callId ? [{ type: 'tool-call', callId, name, argumentsJson: str(event.arguments) || '{}' }] : []
    }
    case 'response.done': {
      // Function calls also arrive whole in response.done. The adapter keeps a set of call ids it has
      // already run (from function_call_arguments.done) so a call never runs twice.
      const response = rec(event.response)
      const outputs = Array.isArray(response?.output) ? response!.output as unknown[] : []
      const calls: RealtimeCallEvent[] = []
      for (const entry of outputs) {
        const item = rec(entry)
        if (item?.type !== 'function_call') continue
        const name = str(item.name)
        const callId = str(item.call_id)
        if (name && callId) calls.push({ type: 'tool-call', callId, name, argumentsJson: str(item.arguments) || '{}' })
      }
      return [{ type: 'speaking', on: false }, ...calls]
    }
    case 'error': {
      const error = rec(event.error)
      const message = str(error?.message) || JSON.stringify(event.error ?? event)
      return [{ type: 'error', message, fatal: false }]
    }
    default:
      return []
  }
}

/** Gemini Live server messages. */
export function parseGeminiLiveMessage(payload: unknown, outputSampleRate = 24000): RealtimeCallEvent[] {
  const message = rec(payload)
  if (!message) return []
  const out: RealtimeCallEvent[] = []

  if (message.setupComplete !== undefined) out.push({ type: 'state', state: 'live' })
  if (message.error) {
    out.push({ type: 'error', message: typeof message.error === 'string' ? message.error : JSON.stringify(message.error), fatal: true })
  }

  const toolCall = rec(message.toolCall)
  const calls = Array.isArray(toolCall?.functionCalls) ? toolCall!.functionCalls as unknown[] : []
  for (const entry of calls) {
    const call = rec(entry)
    const name = str(call?.name)
    if (!call || !name) continue
    const callId = str(call.id) || `gemini-${name}-${Math.random().toString(36).slice(2, 8)}`
    const args = call.args
    out.push({ type: 'tool-call', callId, name, argumentsJson: typeof args === 'string' ? args : JSON.stringify(args ?? {}) })
  }

  const content = rec(message.serverContent)
  if (content) {
    if (content.interrupted) out.push({ type: 'interrupted' }, { type: 'speaking', on: false })
    const inputText = str(rec(content.inputTranscription)?.text)
    if (inputText) out.push({ type: 'caption', role: 'user', key: 'gemini-user', text: inputText, append: true, final: false })
    const outputText = str(rec(content.outputTranscription)?.text)
    if (outputText) out.push({ type: 'caption', role: 'assistant', key: 'gemini-assistant', text: outputText, append: true, final: false })
    const turn = rec(content.modelTurn)
    const parts = Array.isArray(turn?.parts) ? turn!.parts as unknown[] : []
    for (const entry of parts) {
      const part = rec(entry)
      if (!part) continue
      const inline = rec(part.inlineData)
      const data = str(inline?.data)
      const mime = str(inline?.mimeType)
      if (data && (!mime || mime.includes('audio'))) {
        const rate = Number(/rate=(\d+)/.exec(mime)?.[1]) || outputSampleRate
        out.push({ type: 'speaking', on: true }, { type: 'audio-chunk', base64: data, sampleRate: rate })
      }
    }
    if (content.turnComplete || content.generationComplete) {
      out.push(
        { type: 'caption', role: 'user', key: 'gemini-user', text: '', append: true, final: true },
        { type: 'caption', role: 'assistant', key: 'gemini-assistant', text: '', append: true, final: true },
      )
    }
  }
  return out
}

/** One caption line in the call's transcript. */
export interface RealtimeCaptionLine {
  id: string
  role: 'user' | 'assistant' | 'tool' | 'system'
  text: string
  final: boolean
  at: number
  toolName?: string
  toolState?: 'running' | 'done' | 'failed'
}

/** Fold a caption event into the transcript. Lines are keyed by role + provider key; a final line is
 *  closed, so the next caption with the same key (Gemini reuses one key per turn) opens a new line. */
export function applyCaption(
  lines: RealtimeCaptionLine[],
  event: Extract<RealtimeCallEvent, { type: 'caption' }>,
  now: number,
  maxLines = 200,
): RealtimeCaptionLine[] {
  const open = [...lines].reverse().find(line => line.role === event.role && !line.final && line.id.endsWith(`:${event.key}`))
  if (open) {
    const text = event.append ? `${open.text}${event.text}` : (event.text || open.text)
    if (event.final && !text.trim()) return lines.filter(line => line !== open)
    return lines.map(line => line === open ? { ...line, text, final: event.final } : line)
  }
  if (!event.text.trim()) return lines
  const next: RealtimeCaptionLine = { id: `${now}-${lines.length}:${event.key}`, role: event.role, text: event.text, final: event.final, at: now }
  return [...lines, next].slice(-maxLines)
}
