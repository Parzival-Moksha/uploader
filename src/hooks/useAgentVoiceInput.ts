import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'

import { registerLipSync, unregisterLipSync, resumeLipSyncContext, type LipSyncController } from '@/lib/lip-sync'
import { PLAYER_AVATAR_LIPSYNC_ID } from '@/lib/player-avatar-runtime'
import { createWLipSyncLegacyController } from '@/lib/wlipsync-driver'
import {
  isLiveDictationSupported,
  joinDictation,
  type DictationLine,
  type LiveDictation,
} from '@/lib/voice/live-dictation'
import { isBrowserDictationSupported } from '@/lib/voice/browser-dictation'
// The engine's ears (ElevenLabs, the local helper) when it has some, else the browser's own (dictation-route.ts).
import { startVillageDictation } from '@/lib/voice/dictation-route'
import { micErrorLine, micStatusLine } from '@/lib/voice/mic-wait'
import { stopMic } from '@/lib/voice/mic-still-wanted'
import { keepTypingRecordings, recordTypingStream, type TypingRecording } from '@/lib/voice/voice-typing-recorder'
import { completeCapturedVoiceInput, type CapturedVoiceCompletion } from '@/lib/voice/voice-input-completion'

// ░▒▓ The mic on every agent text box: live dictation (Moonshine Medium Streaming in the agent engine). ▓▒░
// Words arrive while you talk (onLiveText); the whole dictation goes to onTranscript once it has settled.
// Replaced the record-then-transcribe faster-whisper path (2026-11-08): that one waited for the whole
// clip and took ~20 s to load and read it.

export type VoiceBackendState = 'idle' | 'loading' | 'ready' | 'error'

export interface UseAgentVoiceInputOptions {
  /** The box of one of the owner's own agents: its mic works in a quiet Online World too. */
  ownWords?: boolean
  enabled?: boolean
  /** Kept for old call sites; live dictation goes to the agent engine instead. */
  transcribeEndpoint?: string
  statusEndpoint?: string
  onTranscript: (transcript: string) => void
  /** Opt in to transcript and delayed-focus callbacks bound to the same recording eligibility. */
  captureCompletion?: () => CapturedVoiceCompletion
  /** The dictation so far, every time a line grows or settles (empty string when it starts). */
  onLiveText?: (text: string) => void
  focusTargetRef?: RefObject<{ focus: () => void } | null>
  enablePlayerLipSync?: boolean
  lang?: string
  /**
   * Where the words went, kept with their sound (voice-typing-recorder.ts; Anorak, 29 Nov: every voice-typed message
   * kept, Mindcraft notes and boxes other than an agent's too). Worked out when the dictation ends; a text field.
   */
  keepAs?: string | (() => string)
}

export interface AgentVoiceInputController {
  supported: boolean
  ready: boolean
  warming: boolean
  backendState: VoiceBackendState
  backendMessage: string
  listening: boolean
  transcribing: boolean
  /** Mic loudness 0..1, for a level meter (live dictation only). */
  level?: number
  error: string
  clearError: () => void
  stop: () => void
  toggle: () => Promise<void>
}

export function useAgentVoiceInput({
  enabled = true,
  onTranscript,
  captureCompletion,
  onLiveText,
  focusTargetRef,
  enablePlayerLipSync = false,
  lang = 'en',
  keepAs,
  ownWords = false,
}: UseAgentVoiceInputOptions): AgentVoiceInputController {
  // The sound of this dictation (the same mic stream, the browser's Opus encoder off the main thread): kept on this PC
  // with its words when it ends. These boxes have no "send", so the end of the dictation is when it counts.
  const recordingRef = useRef<TypingRecording | null>(null)
  const keepAsRef = useRef(keepAs)
  keepAsRef.current = keepAs
  const dictationRef = useRef<LiveDictation | null>(null)
  /** The start still on its way: the engine asked, the browser's microphone question up, the worklet loading. */
  const startingRef = useRef<AbortController | null>(null)
  const linesRef = useRef(new Map<number, DictationLine>())
  const lipSyncRef = useRef<LipSyncController | null>(null)
  const captureCompletionRef = useRef(captureCompletion)
  captureCompletionRef.current = captureCompletion
  const onTranscriptRef = useRef(onTranscript)
  const onLiveTextRef = useRef(onLiveText)
  onTranscriptRef.current = onTranscript
  onLiveTextRef.current = onLiveText

  const [supported, setSupported] = useState(false)
  const [backendState, setBackendState] = useState<VoiceBackendState>('idle')
  const [backendMessage, setBackendMessage] = useState('')
  const [listening, setListening] = useState(false)
  const [transcribing, setTranscribing] = useState(false)
  const [level, setLevel] = useState(0)
  const [error, setError] = useState('')

  const stopPlayerLipSync = useCallback(() => {
    const ctrl = lipSyncRef.current
    if (!ctrl) return
    unregisterLipSync(PLAYER_AVATAR_LIPSYNC_ID, ctrl)
    ctrl.detach()
    lipSyncRef.current = null
  }, [])

  const startPlayerLipSync = useCallback(async (stream: MediaStream) => {
    if (!enablePlayerLipSync) return
    let ctrl = lipSyncRef.current
    if (!ctrl) {
      ctrl = createWLipSyncLegacyController()
      lipSyncRef.current = ctrl
    }
    registerLipSync(PLAYER_AVATAR_LIPSYNC_ID, ctrl)
    await resumeLipSyncContext().catch(() => null)
    if (lipSyncRef.current !== ctrl) return
    ctrl.attachStream(stream)
  }, [enablePlayerLipSync])

  const clearError = useCallback(() => setError(''), [])

  // Stopped before it began (the panel closed while the browser still asked): a microphone allowed later goes off at once.
  const abandonStart = useCallback(() => {
    const start = startingRef.current
    if (!start) return
    startingRef.current = null
    start.abort()
    recordingRef.current?.stop()
    recordingRef.current = null
    stopPlayerLipSync()
    setLevel(0)
    setBackendState('idle')
    setBackendMessage('')
  }, [stopPlayerLipSync])

  const stop = useCallback(() => {
    abandonStart()
    const dictation = dictationRef.current
    if (!dictation) return
    setListening(false)
    setTranscribing(true)
    stopPlayerLipSync()
    dictation.stop()
  }, [abandonStart, stopPlayerLipSync])

  const toggle = useCallback(async () => {
    if (!enabled) return
    if (dictationRef.current) {
      stop()
      return
    }
    if (startingRef.current) return
    if (typeof window !== 'undefined' && !window.isSecureContext && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
      setError('Mic input needs localhost or HTTPS. Open Oasis locally or behind HTTPS and try again.')
      return
    }
    if (!isLiveDictationSupported() && !isBrowserDictationSupported()) {
      setError('Browser microphone capture is unavailable here.')
      return
    }
    setError('')
    linesRef.current = new Map()
    const start = new AbortController()
    startingRef.current = start
    const abandoned = () => start.signal.aborted
    setBackendState('loading')
    setBackendMessage('Connecting to the voice helper…')
    onLiveTextRef.current?.('')
    let finished = false
    try {
      const recordingCompletion = captureCompletionRef.current?.()
      const dictation = await startVillageDictation({
        lang,
        ownWords,
        signal: start.signal,
        onStream: stream => {
          if (abandoned()) { stopMic(stream); return }
          if (!recordingRef.current) recordingRef.current = recordTypingStream(stream)
          void startPlayerLipSync(stream)
        },
        // In plain words, with how long (mic-wait.ts, the onboarding's trip point 5).
        onStatus: text => { if (abandoned()) return; setBackendState('loading'); setBackendMessage(micStatusLine(text)) },
        onReady: () => { if (abandoned()) return; setBackendState('ready'); setBackendMessage('') },
        onLevel: value => { if (!abandoned()) setLevel(value) },
        onError: text => { if (abandoned()) return; const line = micErrorLine(text); setError(line); setBackendState('error'); setBackendMessage(line) },
        onLine: line => {
          if (abandoned()) return
          linesRef.current.set(line.line, line)
          if (line.text) setBackendState('ready')
          onLiveTextRef.current?.(joinDictation(linesRef.current))
        },
        onDone: () => {
          finished = true
          if (abandoned()) return // nothing was heard, and another start may be running by now
          dictationRef.current = null
          setListening(false)
          setTranscribing(false)
          setLevel(0)
          stopPlayerLipSync()
          setBackendState(current => (current === 'error' ? current : 'idle'))
          setBackendMessage('')
          const transcript = joinDictation(linesRef.current)
          const recording = recordingRef.current
          recordingRef.current = null
          recording?.stop()
          if (recording && transcript.trim()) {
            const where = typeof keepAsRef.current === 'function' ? keepAsRef.current() : keepAsRef.current
            void keepTypingRecordings(where || 'a text field', transcript.trim(), [recording])
          }
          if (transcript) {
            if (recordingCompletion) {
              completeCapturedVoiceInput(recordingCompletion, transcript, focus => { window.setTimeout(focus, 80) })
            } else {
              onTranscriptRef.current(transcript)
              window.setTimeout(() => focusTargetRef?.current?.focus(), 80)
            }
          }
        },
      })
      if (abandoned()) { dictation.cancel(); return }
      if (!finished) {
        dictationRef.current = dictation
        setListening(true)
      }
    } catch (nextError) {
      if (abandoned()) return // a start stopped on purpose is no error
      stopPlayerLipSync()
      setListening(false)
      setBackendState('error')
      setError(micErrorLine(nextError instanceof Error ? nextError.message : 'Unable to access the microphone.'))
    } finally {
      if (startingRef.current === start) startingRef.current = null
    }
  }, [enabled, focusTargetRef, lang, startPlayerLipSync, stop, stopPlayerLipSync])

  useEffect(() => {
    setSupported(isLiveDictationSupported() || isBrowserDictationSupported())
  }, [enabled])

  useEffect(() => {
    if (enabled) return
    abandonStart()
    dictationRef.current?.cancel()
    dictationRef.current = null
    stopPlayerLipSync()
    setListening(false)
  }, [abandonStart, enabled, stopPlayerLipSync])

  useEffect(() => () => {
    abandonStart()
    dictationRef.current?.cancel()
    dictationRef.current = null
    stopPlayerLipSync()
  }, [abandonStart, stopPlayerLipSync])

  return {
    supported,
    // The helper wakes on the first press; the button is always usable.
    ready: supported,
    warming: false,
    backendState,
    backendMessage,
    listening,
    transcribing,
    level,
    error,
    clearError,
    stop,
    toggle,
  }
}
