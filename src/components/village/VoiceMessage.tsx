'use client'

// ░▒▓ VOICE MESSAGES — record one for an agent, play it back in the thread ▓▒░
// The live mic (ElevenLabs or Moonshine) types while you talk; this records a message instead: the agent engine keeps
// the recording, ElevenLabs Scribe transcribes it (better quality), and the agent gets the transcript.
// The thread shows a small player with the transcript under it.
//   Click: start, click again: stop and send. Hold (over half a second): records until you let go.
//   No real limit (a forgotten recording stops after three hours). Esc doesn't touch it (it used to throw the
//   recording away): the voice widget at the bottom left has Send, Stop (keeps it as an unsent draft) and x.
// The recording belongs to the agent, not to the button: F (panel <-> screen) and a hot reload don't stop it,
// and one that fails to send stays as an unsent draft (click: send again).
// A reload, a crash or a closed tab doesn't lose it either (the owner lost 15 minutes to a hot reload, 26 Nov): every
// second of it goes into IndexedDB as it arrives (lib/voice-message-keep.ts), and after a reload it is back as an
// unsent message ("interrupted"), with Send, Listen and Discard, here and in the voice widget. While one is being
// recorded the browser asks before the page reloads. It is only forgotten when it was sent or he discards it.
// Continue (the owner, 5 Dec: "if it were still there, paused or resumed, that would be amazing UX"): an unsent one
// records on; the takes are kept as one chain (a reload brings them back together), listened to in order, and sent as
// one message, joined into one recording (lib/voice/join-takes.ts).

import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from 'react'

import { agentEngineFileUrl, getAgentEngineClient } from '../../lib/agent-engine-client'
import { chainOf, keepBegin, keepBlob, keepChunk, keepForget, keptLine, keepList, keepUpdate, keptDuration, nextPerAgent } from '../../lib/voice-message-keep'
import { joinTakes } from '../../lib/voice/join-takes'
import { useOasisStore } from '../../store/oasisStore'
import { getVoiceMessageEngine } from '../../lib/voice/voice-message-engine'
import { getLocalModel } from '../../lib/voice/local-voice-models'
import { openMicrophone } from '../../lib/voice/mic-device'
import { showNotice } from '../forge/GlobalNotice'

/** Only a guard against a recording left running by mistake: ElevenLabs Scribe takes long files. */
const MAX_MS = 3 * 60 * 60 * 1000
/** Plenty for speech, and an hour stays about 15 MB. */
const AUDIO_BITS_PER_SECOND = 32_000
const HOLD_MS = 450
const MIME_CHOICES = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm']

function pickMime(): string {
  if (typeof MediaRecorder === 'undefined') return ''
  return MIME_CHOICES.find(type => MediaRecorder.isTypeSupported?.(type)) || ''
}

export function formatClip(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}`
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || '').replace(/^data:[^,]*,/, ''))
    reader.onerror = () => reject(reader.error || new Error('could not read the recording'))
    reader.readAsDataURL(blob)
  })
}

type Phase = 'idle' | 'recording' | 'sending' | 'unsent'

// ─── the recording, per agent, outside React ─────────────────────────────────
// The side panel (E) and the screen (F) each have a voice button; F unmounts one and mounts the other. The
// recording belongs to the agent, not to a button: it keeps recording through F, N and a hot reload of this code
// (the state sits on globalThis), and a send that fails keeps the recording as an unsent draft to send again.

interface Recording {
  phase: Phase
  recorder: MediaRecorder | null
  stream: MediaStream | null
  chunks: Blob[]
  mime: string
  startedAt: number
  durationMs: number
  cancelled: boolean
  priority?: 'now' | 'later'
  blob: Blob | null
  timer: number
  /** Stopped to keep, not to send (the widget's Stop): it becomes an unsent draft. */
  keep: boolean
  /** Its id in the keep (IndexedDB), and the next piece's number there. */
  keepId: string
  seq: number
  /** Came back after a reload that cut it off while it was being recorded. */
  interrupted?: boolean
  /** Lets go of the lock that tells another tab this recording is alive. */
  releaseLock?: () => void
  /** The takes before this one (Continue), oldest first: sent with it, in order, as one message. */
  parts?: Take[]
  /** The unsent message this take records on from: it comes back if this take is cancelled or empty. */
  previous?: Recording
}

interface Take { keepId: string; blob: Blob; durationMs: number; startedAt: number }

/** The takes before this one. */
function beforeMs(r: Recording): number {
  return (r.parts || []).reduce((sum, p) => sum + p.durationMs, 0)
}
/** Its whole length: the takes before and this one (still recording: so far). */
function totalMs(r: Recording, now = Date.now()): number {
  return beforeMs(r) + (r.phase === 'recording' ? now - r.startedAt : r.durationMs)
}

interface VoiceStore {
  recordings: Map<string, Recording>
  listeners: Set<() => void>
  version: number
  escape?: ((event: KeyboardEvent) => void) | null
  /** This page load already brought kept recordings back (a hot update of this file must not do it twice). */
  restored?: boolean
  unloadGuard?: ((event: BeforeUnloadEvent) => void) | null
  listening?: { agentId: string; audio: HTMLAudioElement; url: string } | null
}
const gv = globalThis as unknown as { __oasisVoiceMessages?: VoiceStore }
const voiceStore: VoiceStore = gv.__oasisVoiceMessages ??= { recordings: new Map(), listeners: new Set(), version: 0 }
// An Escape listener from the code before this one (it threw the recording away) goes.
if (voiceStore.escape && typeof window !== 'undefined') { window.removeEventListener('keydown', voiceStore.escape, { capture: true }); voiceStore.escape = null }

function changed() {
  voiceStore.version += 1
  voiceStore.listeners.forEach(listener => listener())
}

function freeMic(r: Recording) {
  window.clearInterval(r.timer)
  r.stream?.getTracks().forEach(track => track.stop())
  r.stream = null
  r.releaseLock?.()
  r.releaseLock = undefined
}

const LOCK_PREFIX = 'oasis-voice-recording:'
const quiet = () => undefined

/** Forget a recording (sent or discarded) and bring the next one kept for that agent, if any. */
function forgetKept(agentId: string, r: Recording) {
  stopListening(agentId)
  const ids = [...(r.parts || []).map(p => p.keepId), r.keepId]
  void Promise.all(ids.map(id => keepForget(id).catch(quiet))).then(() => restoreKept())
}

export async function sendRecording(agentId: string, r: Recording) {
  if (!r.blob) return
  r.phase = 'sending'
  changed()
  try {
    // Continued: the takes joined in order into one recording, one message (lib/voice/join-takes.ts).
    const one = r.parts?.length ? await joinTakes([...r.parts.map(p => p.blob), r.blob]) : { blob: r.blob, durationMs: r.durationMs }
    const audio = await blobToBase64(one.blob)
    // Settings > Sound > Voice messages: local keeps the recording on this computer (the model picked there: Moonshine,
    // Parakeet v3 or Whisper Turbo), cloud is ElevenLabs.
    await getAgentEngineClient().voiceMessage(agentId, audio, one.blob.type, one.durationMs, r.priority, getVoiceMessageEngine(), getLocalModel('messages'))
    if (voiceStore.recordings.get(agentId) === r) voiceStore.recordings.delete(agentId)
    forgetKept(agentId, r)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    // An empty take (he cancelled, or said nothing) is his own doing, not something that happened to him (the owner,
    // 3 Dec: 'that was me cancelling the send... it was voluntary'): a passing hint, never a notice in the log.
    const empty = /heard no words|empty recording/i.test(message)
    showNotice(/unknown command/i.test(message)
      ? 'This agent engine is older than voice messages: restart it (pnpm dev:engine). The recording is kept: send it again.'
      : empty ? 'Nothing was heard in that recording, so nothing was sent.' : `Voice message not sent: ${message}. The recording is kept: click it to send again.`, empty ? 'info' : 'error', empty ? { hint: true } : {})
    r.phase = 'unsent'
  }
  changed()
}

export async function startRecording(agentId: string, priority?: 'now' | 'later', carry?: { previous: Recording }): Promise<void> {
  if (voiceStore.recordings.has(agentId)) return
  const previous = carry?.previous
  const parts: Take[] | undefined = previous?.blob
    ? [...(previous.parts || []), { keepId: previous.keepId, blob: previous.blob, durationMs: previous.durationMs, startedAt: previous.startedAt }]
    : undefined
  /** This take is gone (no mic, cancelled, empty): the unsent one it recorded on from comes back. */
  const giveBack = () => { if (previous) voiceStore.recordings.set(agentId, previous); else voiceStore.recordings.delete(agentId) }
  if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    showNotice('This browser cannot record audio.', 'error')
    return
  }
  const keepId = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`
  const r: Recording = { phase: 'recording', recorder: null, stream: null, chunks: [], mime: pickMime(), startedAt: Date.now(), durationMs: 0, cancelled: false, priority, blob: null, timer: 0, keep: false, keepId, seq: 0, ...(parts ? { parts, previous } : {}) }
  voiceStore.recordings.set(agentId, r)
  changed()
  try {
    // The input chosen in Settings > Sound > Microphone (mic-device.ts), else the system default.
    r.stream = await openMicrophone({ echoCancellation: true, noiseSuppression: true })
  } catch {
    giveBack()
    changed()
    showNotice('No microphone, or the browser is not allowed to use it.', 'error')
    return
  }
  if (voiceStore.recordings.get(agentId) !== r || r.cancelled) { freeMic(r); return }
  const recorder = new MediaRecorder(r.stream, { ...(r.mime ? { mimeType: r.mime } : {}), audioBitsPerSecond: AUDIO_BITS_PER_SECOND })
  r.recorder = recorder
  // Kept from its first second on (a reload, a crash or a closed tab doesn't lose it); a lock says it is alive here.
  void keepBegin({ id: keepId, agentId, startedAt: r.startedAt, lastChunkAt: r.startedAt, mime: recorder.mimeType || r.mime || 'audio/webm', priority, state: 'recording', durationMs: 0, ...(previous ? { continues: previous.keepId } : {}) })
    .catch(() => showNotice('This browser would not keep the recording on disk: a reload while you record would lose it.', 'warn'))
  void navigator.locks?.request(LOCK_PREFIX + keepId, () => new Promise<void>(resolve => { r.releaseLock = resolve })).catch(quiet)
  recorder.ondataavailable = event => {
    if (!event.data.size) return
    r.chunks.push(event.data)
    void keepChunk(keepId, r.seq++, event.data, Date.now()).catch(quiet)
  }
  recorder.onstop = () => {
    freeMic(r)
    r.durationMs = Date.now() - r.startedAt
    if (r.cancelled || !r.chunks.length || r.durationMs < 400) {
      if (voiceStore.recordings.get(agentId) === r) giveBack()
      void keepForget(keepId).catch(quiet)
      changed()
      return
    }
    r.blob = new Blob(r.chunks, { type: recorder.mimeType || r.mime || 'audio/webm' })
    // Stopped: kept as not sent until the engine has it (a reload mid-send still has it).
    void keepUpdate(keepId, { state: 'unsent', durationMs: r.durationMs }).catch(quiet)
    if (r.keep) {
      r.phase = 'unsent'
      changed()
      return
    }
    void sendRecording(agentId, r)
  }
  recorder.start(1000)
  // The clock on the buttons, and the runaway guard (kept, not sent, when it runs out).
  r.timer = window.setInterval(() => {
    if (Date.now() - r.startedAt >= MAX_MS) stopRecording(agentId, { keep: true })
    changed()
  }, 250)
}

/** Stop and send; keep: stop and keep it as an unsent draft; cancel: throw it away. */
export function stopRecording(agentId: string, { cancel = false, keep = false }: { cancel?: boolean; keep?: boolean } = {}): void {
  const r = voiceStore.recordings.get(agentId)
  if (!r || r.phase !== 'recording') return
  r.cancelled = cancel
  r.keep = keep
  if (r.recorder && r.recorder.state !== 'inactive') r.recorder.stop()
  else if (!r.recorder) { if (r.previous) voiceStore.recordings.set(agentId, r.previous); else voiceStore.recordings.delete(agentId); changed() } // still asking for the mic
}

export function discardUnsent(agentId: string) {
  const r = voiceStore.recordings.get(agentId)
  if (r?.phase === 'unsent') { voiceStore.recordings.delete(agentId); forgetKept(agentId, r); changed() }
}

/** Record on from an unsent message (Continue): the new take goes with it, in order, as one message. */
export function continueRecording(agentId: string): void {
  const r = voiceStore.recordings.get(agentId)
  if (!r || r.phase !== 'unsent' || !r.blob) return
  stopListening(agentId)
  voiceStore.recordings.delete(agentId)
  void startRecording(agentId, r.priority, { previous: r })
}

/** Play an unsent message here (before sending or discarding it), every take in order; again: stop. */
export function listenRecording(agentId: string): void {
  if (voiceStore.listening?.agentId === agentId) { stopListening(agentId); return }
  const r = voiceStore.recordings.get(agentId)
  if (!r?.blob) return
  stopListening()
  const queue = [...(r.parts || []).map(p => p.blob), r.blob]
  const playAt = (i: number) => {
    const was = voiceStore.listening
    if (was?.agentId === agentId) { was.audio.pause(); URL.revokeObjectURL(was.url); voiceStore.listening = null }
    if (i >= queue.length) { changed(); return }
    const url = URL.createObjectURL(queue[i])
    const audio = new Audio(url)
    voiceStore.listening = { agentId, audio, url }
    audio.onended = () => { if (voiceStore.listening?.audio === audio) playAt(i + 1) }
    void audio.play().catch(() => stopListening(agentId))
    changed()
  }
  playAt(0)
}

function stopListening(agentId?: string): void {
  const l = voiceStore.listening
  if (!l || (agentId && l.agentId !== agentId)) return
  l.audio.pause()
  URL.revokeObjectURL(l.url)
  voiceStore.listening = null
  changed()
}

export function listeningTo(): string | null {
  return voiceStore.listening?.agentId || null
}

// --- after a reload: the kept recordings come back ------------------------------------------------------------

let restoring: Promise<void> | null = null

/** Bring back what the keep holds: one per agent (the newest), as an unsent message; the line says so. */
export function restoreKept(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve()
  if (restoring) return restoring
  restoring = (async () => {
    const kept = await keepList().catch(() => [])
    if (!kept.length) return
    // A recording alive in another tab holds its lock: not ours to offer.
    const held = new Set(((await navigator.locks?.query().catch(() => null))?.held || []).map(lock => lock.name))
    for (const k of nextPerAgent(kept, agentId => voiceStore.recordings.has(agentId))) {
      if (held.has(LOCK_PREFIX + k.id) || voiceStore.recordings.has(k.agentId)) continue
      const blob = await keepBlob(k).catch(() => null)
      if (!blob) { void keepForget(k.id).catch(quiet); continue }
      const durationMs = keptDuration(k)
      const interrupted = k.state === 'recording'
      // Recorded on (Continue): the takes before it come back with it, in order (one missing is left out).
      const parts: Take[] = []
      for (const p of chainOf(kept, k).slice(0, -1)) {
        const b = await keepBlob(p).catch(() => null)
        if (b) parts.push({ keepId: p.id, blob: b, durationMs: keptDuration(p), startedAt: p.startedAt })
      }
      voiceStore.recordings.set(k.agentId, {
        phase: 'unsent', recorder: null, stream: null, chunks: [], mime: blob.type || k.mime, startedAt: k.startedAt, durationMs,
        cancelled: false, priority: k.priority, blob, timer: 0, keep: true, keepId: k.id, seq: 0, interrupted, ...(parts.length ? { parts } : {}),
      })
      if (interrupted) void keepUpdate(k.id, { state: 'unsent', durationMs }).catch(quiet)
      changed()
      // A take cut off by a reload happened to him (a notice); one he stopped himself is his own (a hint). Its whole
      // length and its first start, takes before included.
      const before = parts.reduce((sum, p) => sum + p.durationMs, 0)
      const first = parts[0]?.startedAt ?? k.startedAt
      sayKept(k.agentId, keptLine({ ...k, startedAt: first, lastChunkAt: first + before + durationMs, durationMs: before + durationMs }, 'NAME_HERE'), !interrupted)
    }
  })().finally(() => { restoring = null })
  return restoring
}

/** The line, once the agent's name is known (the roster comes after the page). */
function sayKept(agentId: string, line: string, hint = false) {
  let tries = 0
  const say = () => {
    const state = useOasisStore.getState()
    const name = state.agentEngine.agents[agentId]?.name
    // After the world is in (the notice line is mounted with the scene) and the agent is known.
    if ((!name || !state._worldReady) && tries++ < 120) { window.setTimeout(say, 500); return }
    showNotice(line.split('NAME_HERE').join(name || 'an agent'), 'warn', hint ? { hint: true } : {})
  }
  window.setTimeout(say, 1200)
}

if (typeof window !== 'undefined') {
  // Once per page load (not again on a hot update of this file).
  if (!voiceStore.restored) {
    voiceStore.restored = true
    void restoreKept()
  }
  // A reload while he records: the browser asks first (a hot reload too), and the last second is handed over.
  if (voiceStore.unloadGuard) window.removeEventListener('beforeunload', voiceStore.unloadGuard)
  voiceStore.unloadGuard = (event: BeforeUnloadEvent) => {
    const live = [...voiceStore.recordings.values()].filter(r => r.phase === 'recording')
    if (!live.length) return
    live.forEach(r => { try { if (r.recorder?.state === 'recording') r.recorder.requestData() } catch { /* stopping */ } })
    event.preventDefault()
    event.returnValue = ''
  }
  window.addEventListener('beforeunload', voiceStore.unloadGuard)
}

/** Every voice message being recorded, sent or waiting to be sent again (for the voice widget). */
/** startedAt: this take's start (its clock); firstStartedAt: the first take's; beforeMs: the takes before it; durationMs:
 *  the whole message once stopped. */
export function voiceMessageList(): Array<{ agentId: string; phase: Phase; startedAt: number; firstStartedAt: number; beforeMs: number; durationMs: number; interrupted: boolean; takes: number }> {
  return [...voiceStore.recordings.entries()].map(([agentId, r]) => ({
    agentId, phase: r.phase, startedAt: r.startedAt, firstStartedAt: r.parts?.[0]?.startedAt ?? r.startedAt, beforeMs: beforeMs(r),
    durationMs: beforeMs(r) + r.durationMs, interrupted: Boolean(r.interrupted || r.previous?.interrupted), takes: (r.parts?.length || 0) + 1,
  }))
}

export function subscribeVoiceMessages(listener: () => void): () => void {
  voiceStore.listeners.add(listener)
  return () => { voiceStore.listeners.delete(listener) }
}

export function voiceMessagesVersion(): number {
  return voiceStore.version
}

/** Send an unsent draft again (the widget, or a click on the button). */
export function resendRecording(agentId: string): void {
  const r = voiceStore.recordings.get(agentId)
  if (r?.phase === 'unsent') void sendRecording(agentId, r)
}

function useRecording(agentId: string): Recording | null {
  useSyncExternalStore(
    listener => { voiceStore.listeners.add(listener); return () => { voiceStore.listeners.delete(listener) } },
    () => voiceStore.version,
    () => 0,
  )
  return voiceStore.recordings.get(agentId) || null
}

export function VoiceMessageButton({ agentId, priority, large = false }: { agentId: string; priority?: 'now' | 'later'; large?: boolean }) {
  const r = useRecording(agentId)
  const phase: Phase = r?.phase || 'idle'
  /** The press that started a recording: held past HOLD_MS, letting go sends it. */
  const press = useRef<number | null>(null)

  const recording = phase === 'recording'
  const unsent = phase === 'unsent'
  const elapsed = r ? totalMs(r) : 0
  const title = recording
    ? 'Recording a voice message: click (or let go) to send'
    : phase === 'sending' ? 'Transcribing with ElevenLabs Scribe…'
      : unsent ? (r?.interrupted
        ? `A voice message of ${new Date(r.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} was interrupted by a reload: click to send it (play: listen, x: throw it away)`
        : 'This voice message was not sent: click to send it again (play: listen, x throws it away)')
        : 'Voice message: click to record (or hold), sent as a recording with its Scribe transcript'
  return (
    <span className="flex items-center gap-0.5">
      <button
        type="button"
        title={title}
        aria-label={title}
        aria-pressed={recording}
        disabled={phase === 'sending'}
        onPointerDown={event => {
          if (event.button !== 0 || phase === 'sending') return
          if (unsent && r) { void sendRecording(agentId, r); return }
          if (recording) { press.current = null; stopRecording(agentId); return } // second click: send
          press.current = Date.now()
          void startRecording(agentId, priority)
        }}
        onPointerUp={() => {
          // Held down: letting go sends it. A short click keeps recording until the next click.
          const at = press.current
          press.current = null
          if (at !== null && Date.now() - at > HOLD_MS && voiceStore.recordings.get(agentId)?.phase === 'recording') stopRecording(agentId)
        }}
        onKeyDown={event => { if (event.key !== 'Escape') event.stopPropagation() }}
        className={`flex items-center gap-1 rounded-md border px-2 py-1 font-bold transition disabled:opacity-60 ${large ? 'text-[12px]' : 'text-[11px]'} ${recording
          ? 'border-rose-300/70 bg-rose-500/25 text-rose-50'
          : unsent ? 'border-amber-300/70 bg-amber-500/20 text-amber-50'
            : 'border-white/20 bg-white/5 text-white/80 hover:bg-white/15'}`}
      >
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
          {recording
            ? <circle cx="12" cy="12" r="6" fill="currentColor" className="animate-pulse" />
            : <path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4" />}
        </svg>
        {recording ? formatClip(elapsed) : phase === 'sending' ? 'scribing…' : unsent ? `send ${formatClip(elapsed)}${r?.interrupted ? '' : ' again'}` : 'voice'}
      </button>
      {unsent && (
        <button type="button" data-part="listen" onClick={() => listenRecording(agentId)} aria-label={listeningTo() === agentId ? 'Stop listening' : 'Listen to the unsent voice message'} title={listeningTo() === agentId ? 'Stop' : 'Listen'} className="rounded px-1 text-[11px] text-white/70 hover:text-white">{listeningTo() === agentId ? '■' : '▶'}</button>
      )}
      {unsent && (
        <button type="button" data-part="continue" onClick={() => continueRecording(agentId)} aria-label="Record on: the new part goes with this one, in order" title="Continue: record on (both parts go together, in order)" className="rounded px-1 text-[11px] text-rose-200/80 hover:text-rose-100">●+</button>
      )}
      {unsent && (
        <button type="button" onClick={() => discardUnsent(agentId)} aria-label="Throw the unsent voice message away" title="Throw it away" className="rounded px-1 text-[11px] text-white/55 hover:text-white">x</button>
      )}
    </span>
  )
}

/** A voice message in the thread: play / pause, a bar that fills as it plays (click it to jump), elapsed / length. */
const SPEEDS = [1, 1.25, 1.5, 2, 0.75]

/**
 * A voice message, or a sound file an agent sent (name: shown above, its length read up front, a speed button):
 * play / pause, a bar that fills (click to jump), elapsed / length. It plays in the thread: the page never goes
 * to the file.
 */
export function VoiceClip({ fileId, durationMs, name, sizeLabel }: { fileId: string; durationMs?: number; name?: string; sizeLabel?: string }) {
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const [rate, setRate] = useState(1)
  const [playing, setPlaying] = useState(false)
  const [elapsedMs, setElapsedMs] = useState(0)
  const [length, setLength] = useState(durationMs || 0)
  const src = agentEngineFileUrl(fileId)
  // A recording from the browser (webm) says its duration is Infinity until it has played through, so the length
  // comes from the recording itself (durationMs) unless the file knows better.
  const lengthMs = length || durationMs || 0
  const progress = lengthMs ? Math.min(1, elapsedMs / lengthMs) : 0

  const ensure = () => {
    if (audioRef.current) return audioRef.current
    const audio = new Audio(src)
    audioRef.current = audio
    audio.preload = 'auto'
    audio.ontimeupdate = () => setElapsedMs(audio.currentTime * 1000)
    audio.ondurationchange = () => { if (Number.isFinite(audio.duration) && audio.duration > 0) setLength(audio.duration * 1000) }
    audio.onended = () => { setPlaying(false); setElapsedMs(0) }
    audio.onpause = () => setPlaying(false)
    audio.onplay = () => setPlaying(true)
    audio.onerror = () => { setPlaying(false); showNotice(`${name ? `${name} is` : 'That recording is'} gone (the agent engine keeps files until it restarts).`, 'warn') }
    return audio
  }

  // A sent sound file: read its length up front (no durationMs from a recording).
  useEffect(() => {
    if (!name || durationMs) return
    const audio = ensure()
    audio.preload = 'metadata'
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileId])

  const nextSpeed = () => {
    const next = SPEEDS[(SPEEDS.indexOf(rate) + 1) % SPEEDS.length]
    setRate(next)
    const audio = ensure()
    audio.playbackRate = next
  }

  const toggle = () => {
    const audio = ensure()
    if (audio.paused) void audio.play().catch(() => setPlaying(false))
    else audio.pause()
  }

  // The bar moves smoothly while it plays (timeupdate alone only fires a few times a second).
  useEffect(() => {
    if (!playing) return
    let frame = 0
    const tick = () => {
      const audio = audioRef.current
      if (audio) setElapsedMs(audio.currentTime * 1000)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing])

  const seek = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!lengthMs) return
    const box = event.currentTarget.getBoundingClientRect()
    const fraction = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width))
    const audio = ensure()
    audio.currentTime = (fraction * lengthMs) / 1000
    setElapsedMs(fraction * lengthMs)
    if (audio.paused) void audio.play().catch(() => setPlaying(false))
  }

  useEffect(() => () => { audioRef.current?.pause(); audioRef.current = null }, [])

  const started = playing || elapsedMs > 0
  const what = name ? name : 'voice message'
  const player = (
    <div className="mb-1 flex items-center gap-2" onClick={event => event.stopPropagation()} data-audio-player={name ? 'file' : 'voice'}>
      <button type="button" onClick={toggle} aria-label={`${playing ? 'Pause' : 'Play'} ${what}`} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sky-300/25 text-sky-50 hover:bg-sky-300/40">
        <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          {playing ? <path d="M6 5h4v14H6zM14 5h4v14h-4z" /> : <path d="M7 4.5v15l13-7.5z" />}
        </svg>
      </button>
      <div
        role="slider"
        aria-label={`${what} position`}
        aria-valuemin={0}
        aria-valuemax={Math.round(lengthMs / 1000)}
        aria-valuenow={Math.round(elapsedMs / 1000)}
        onPointerDown={seek}
        className="group relative flex h-4 min-w-[80px] flex-1 cursor-pointer items-center"
      >
        <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/15">
          <div data-voice-progress className="absolute inset-y-0 left-0 rounded-full bg-sky-300/85" style={{ width: `${(progress * 100).toFixed(2)}%` }} />
        </div>
        {started && <div className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 rounded-full bg-sky-100 shadow" style={{ left: `${(progress * 100).toFixed(2)}%` }} />}
      </div>
      <span data-voice-time className="shrink-0 font-mono text-[10px] tabular-nums text-sky-100/75">
        {lengthMs ? (started ? `${formatClip(elapsedMs)} / ${formatClip(lengthMs)}` : formatClip(lengthMs)) : started ? formatClip(elapsedMs) : name ? '…' : 'voice'}
      </span>
      {name && (
        <button type="button" onClick={nextSpeed} title="Playback speed" aria-label={`Playback speed ${rate} times`} className="shrink-0 rounded border border-sky-300/30 px-1 font-mono text-[10px] text-sky-100/85 hover:bg-sky-300/15">
          {rate}×
        </button>
      )}
    </div>
  )
  if (!name) return player
  return (
    <div className="rounded-lg border border-sky-300/25 bg-sky-400/[0.06] px-2 pb-0.5 pt-1.5" data-audio-file>
      <div className="mb-1 truncate text-[11px] text-sky-100/85" title={name}>🎵 {name}{sizeLabel ? <span className="text-sky-100/50"> · {sizeLabel}</span> : null}</div>
      {player}
    </div>
  )
}
