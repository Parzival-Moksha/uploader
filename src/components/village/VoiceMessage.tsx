'use client'

// ░▒▓ VOICE MESSAGES — record one for an agent, play it back in the thread ▓▒░
// The engine keeps the recording, transcribes it locally or with ElevenLabs Scribe and sends the text to the agent.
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
import { joinOrSplit, joinTakes } from '../../lib/voice/join-takes'
import { useOasisStore } from '../../store/oasisStore'
import { getVoiceMessageEngine, getVoiceMessageTranscriber, voiceMessagePicksReady } from '../../lib/voice/voice-message-engine'
import { getSavedLocalModel } from '../../lib/voice/local-voice-models'
import { AGENT_MIC_FENCED_LINE, AgentMicFencedError, getMicChoice, openMicrophone } from '../../lib/voice/mic-device'
import { MESSAGE_AUDIO_BITS, messageMicConstraints, micLine, micUsed, sizeStep, type MicUsed } from '../../lib/voice/message-audio'
import { showNotice } from '../forge/GlobalNotice'
import { missionLaneOf, MISSION_KEEP_AS, missionFileOf, missionTargetOf } from '../../lib/village/mission-voice'
import { markWorkActivity, startMissionWorkClock, stopMissionWork } from './work-vow-client'
import { postMissionThreadMessage } from './mission-thread-client'
import { nowChanged } from '../../lib/village/mission-board-events'
import { recoverMissionVoiceDraft, stopAllDictations } from '../../lib/voice/village-dictation'
import { THREAD_TEXT_MAX } from '../../../packages/oasis-agent-engine/src/mission-thread.js'

/** Only a guard against a recording left running by mistake: ElevenLabs Scribe takes long files. */
const MAX_MS = 3 * 60 * 60 * 1000
/** Studio quality for a voice (the owner, 6 Dec: 'a little more lavish with the bits per second'): about 58 MB an hour
 *  (lib/voice/message-audio.ts). It was 32 kbit/s, a phone call. */
const AUDIO_BITS_PER_SECOND = MESSAGE_AUDIO_BITS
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

// ─── takes with an owner and a handle (VR, 6 Dec; docs/missions/quest-vr.md 'Recorder ownership contract') ───────────
// The owner: the left grip records in VR whatever the desktop was doing. A desktop take lives in its agent's slot (as
// before); a VR take in its own slot, so a desktop draft, a send on its way and a VR take never meet. Every VR operation
// takes the exact handle. One microphone: a new take first stops and KEEPS any live capture and waits for its last piece.
export type TakeOwner = 'desktop' | 'xr-grip' | 'xr-panel'
export interface TakeHandle { readonly id: string; readonly agentId: string; readonly owner: TakeOwner }
export type StartResult = { ok: true; take: TakeHandle } | { ok: false; reason: 'no-mic' | 'unsupported' | 'aborted' }
export interface PendingTake { readonly take: TakeHandle; readonly started: Promise<StartResult>; abort(): void }
export type TakePhase = 'starting' | 'recording' | 'sending' | 'unsent' | 'gone'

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
  /** Somebody has said what becomes of this take (send, keep or cancel): the first word holds until its stop event. */
  decided?: boolean
  /** Its id in the keep (IndexedDB), and the next piece's number there. */
  keepId: string
  seq: number
  localOnly?: boolean
  /** A previously cloud-eligible draft cannot use Local until recovery will also use Local. */
  needsLocalSave?: boolean
  /** Came back after a reload that cut it off while it was being recorded. */
  interrupted?: boolean
  /** Lets go of the lock that tells another tab this recording is alive. */
  releaseLock?: () => void
  /** The takes before this one (Continue), oldest first: sent with it, in order, as one message. */
  parts?: Take[]
  missionTranscript?: string
  missionDraftRecovery?: boolean
  missionStart?: Promise<number | null>
  /** The unsent message this take records on from: it comes back if this take is cancelled or empty. */
  previous?: Recording
  /** The microphone it was really recorded on (its track's name and settings), shown while it records and kept. */
  mic?: MicUsed
  /** Its bytes so far, and whether the 'over an hour' notice was given (sizeStep: the engine takes 70 MB). */
  bytes?: number
  sizeWarned?: boolean
  /** Where it lives in the store (a desktop take: its agent's id; a VR take: take:<id>), whose it is, and for whom. */
  slot?: string
  agentId?: string
  owner?: TakeOwner
  /** Resolves when its capture has ended (the last piece in) or never began. */
  stopped?: Promise<void>
  markStopped?: () => void
}

interface Take { keepId: string; blob: Blob; durationMs: number; startedAt: number; missionTranscript?: string }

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
const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`)

/** One line per take transition, no audio and no words (quest-vr.md telemetry). */
function tel(take: { id: string; agentId: string; owner: TakeOwner }, from: string, to: string, trigger: string) {
  try {
    console.info('[voice-take]', JSON.stringify({ owner: take.owner, id: take.id, agentId: take.agentId, from, to, trigger, visible: typeof document !== 'undefined' ? document.visibilityState : null }))
  } catch { /* no console */ }
}

/** Forget a recording (sent or discarded) and bring the next one kept for that agent, if any. */
function forgetKept(agentId: string, r: Recording) {
  // Listen plays the agent's desktop draft: a VR take sent or thrown away leaves it playing (Merge Goat on 7872df2e).
  if (!r.owner || r.owner === 'desktop') stopListening(agentId)
  const ids = [...(r.parts || []).map(p => p.keepId), r.keepId]
  void Promise.all(ids.map(id => keepForget(id).catch(quiet))).then(() => restoreKept())
}

/** Once this recording uses Local, never send its audio to the cloud, even on a retry or after a reload.
 *  A recording made during setup can still pick up Local when the helper becomes ready. */
async function transcriberFor(r: Recording) {
  const localOnly = r.localOnly || r.previous?.localOnly || getVoiceMessageEngine() === 'local'
  if (r.localOnly === undefined) {
    // New capture. The initial row already protects Local and each chunk carries the choice.
    r.localOnly = localOnly
    void keepUpdate(r.keepId, { localOnly }).catch(quiet)
  } else if (!r.localOnly && localOnly) {
    // A stopped draft may have no further audio or stop event to save this transition.
    r.localOnly = true
    r.needsLocalSave = true
  }
  if (r.needsLocalSave) {
    const save = () => keepUpdate(r.keepId, { localOnly: true })
    try {
      await save().catch(save) // retry one interrupted transaction before any audio leaves the page
    } catch {
      throw new Error('Could not save the Local setting for this draft. Check browser storage and try again')
    }
    r.needsLocalSave = false
  }
  return r.localOnly ? 'local' : getVoiceMessageTranscriber()
}

export async function sendRecording(agentId: string, r: Recording) {
  if (!r.blob || r.phase === 'sending') return
  r.phase = 'sending'
  changed()
  const recipient = r.agentId ?? agentId
  const missionFile = missionFileOf(recipient)
  const lane = missionLaneOf(recipient)
  try {
    // Settings > Sound > Voice messages: local keeps the recording on this computer (the model picked there: Moonshine,
    // Parakeet v3 or Cohere Nano), cloud is ElevenLabs. The machine's defaults are read first (a second and a half at
    // most): set through the engine after his pick, they win once (voice-message-engine.ts).
    await voiceMessagePicksReady()
    const post = async (blob: Blob, durationMs: number, take: Pick<Take, 'keepId' | 'missionTranscript'>) => {
      if (missionFile) {
        if (!take.missionTranscript) {
          const audio = await blobToBase64(blob)
          const got = await getAgentEngineClient().voiceNote(audio, blob.type, durationMs, await transcriberFor(r), getSavedLocalModel('messages') ?? undefined, r.mic, MISSION_KEEP_AS)
          const words = String(got?.data?.transcript || '').trim()
          if (!words) throw new Error('Heard no words')
          take.missionTranscript = words
        }
        const text = take.missionTranscript
        await keepUpdate(take.keepId, { missionTranscript: text }).catch(quiet)
        if (r.missionDraftRecovery || text.length > THREAD_TEXT_MAX) {
          if (!r.missionDraftRecovery) {
            r.missionDraftRecovery = true
            await keepUpdate(r.keepId, { missionDraftRecovery: true }).catch(quiet)
          }
          if (!await recoverMissionVoiceDraft(recipient, take.keepId, text)) {
            throw new Error('The mission draft could not be saved on this device. The recording is still available')
          }
          return
        }
        const result = await postMissionThreadMessage({
          lane, file: missionFile, countedAtSend: null, deliveryId: take.keepId,
          takeDraft: () => ({ text, sent: quiet }),
        })
        if (!result.ok) throw new Error(result.error || 'Another message to this mission is sending. Try the recording again')
        nowChanged()
        return
      }
      const audio = await blobToBase64(blob)
      await getAgentEngineClient().voiceMessage(recipient, audio, blob.type, durationMs, r.priority, await transcriberFor(r), getSavedLocalModel('messages') ?? undefined, r.mic)
    }
    // Continued: the takes joined in order into one recording, one message (lib/voice/join-takes.ts); too long to join
    // (about 65 minutes in all), each take its own message, in order, and a take sent is forgotten at once, so a send
    // that stops part way sends only the rest again (Merge Goat on 6574b889).
    const parts = r.parts || []
    const totalSeconds = (parts.reduce((sum, p) => sum + p.durationMs, 0) + r.durationMs) / 1000
    if (!parts.length) await post(r.blob, r.durationMs, r)
    else if (!parts.some(part => part.missionTranscript) && joinOrSplit(totalSeconds) === 'join') {
      // A joined recording with a saved transcript needs no more audio processing on retry.
      const one = r.missionTranscript ? { blob: r.blob, durationMs: r.durationMs } : await joinTakes([...parts.map(p => p.blob), r.blob])
      await post(one.blob, one.durationMs, r)
    } else {
      while (r.parts?.length) {
        const first = r.parts[0]
        await post(first.blob, first.durationMs, first)
        r.parts = r.parts.slice(1)
        void keepForget(first.keepId).catch(quiet)
        changed()
      }
      await post(r.blob, r.durationMs, r)
    }
    if (r.missionDraftRecovery) showNotice('Long recording saved to the mission draft. Edit or split it into messages of up to 50,000 characters, then press Send.', 'info')
    if (!r.missionDraftRecovery && missionFile && r.missionStart) {
      // The exact start can still be in flight. Its timestamp keeps a later run safe, even for this same mission.
      void r.missionStart.then(startedAt => {
        if (startedAt !== null) return stopMissionWork(missionFile, lane, startedAt)
      }).catch(quiet)
    }
    const slot = r.slot ?? agentId
    if (voiceStore.recordings.get(slot) === r) voiceStore.recordings.delete(slot)
    if (r.owner) tel({ id: r.keepId, agentId: r.agentId ?? agentId, owner: r.owner }, 'sending', 'gone', r.missionDraftRecovery ? 'saved to draft' : 'sent')
    forgetKept(agentId, r)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    // An empty take (he cancelled, or said nothing) is his own doing, not something that happened to him (the owner,
    // 3 Dec: 'that was me cancelling the send... it was voluntary'): a passing hint, never a notice in the log.
    const empty = /heard no words|empty recording/i.test(message)
    const toMission = Boolean(missionFileOf(r.agentId ?? agentId))
    showNotice(/unknown command/i.test(message)
      ? (toMission
        ? 'This agent engine is older than voice messages to a mission: restart it (Menu > Settings > Misc). The recording is kept: send it again.'
        : 'This agent engine is older than voice messages: restart it (pnpm dev:engine). The recording is kept: send it again.')
      : empty ? 'Nothing was heard in that recording, so nothing was sent.' : `Voice message not sent: ${message}. The recording is kept: click it to send again.`, empty ? 'info' : 'error', empty ? { hint: true } : {})
    r.phase = 'unsent'
    if (r.owner) tel({ id: r.keepId, agentId: r.agentId ?? agentId, owner: r.owner }, 'sending', 'unsent', empty ? 'nothing heard' : 'send failed')
  }
  changed()
}

export async function startRecording(agentId: string, priority?: 'now' | 'later', carry?: { previous: Recording }): Promise<void> {
  await startCapture(agentId, agentId, 'desktop', priority, carry)
}

/** Said again this often while he records: the engine keeps an unused model for ten minutes. */
const WARM_AGAIN_MS = 4 * 60_000

/** The engine loads this computer's voice model while he talks, not after he presses send (the owner, 22 Dec: 20 to 30
 *  seconds of nothing). An older engine, or none: the message is heard as before. True: it hears the pieces too. */
async function warmForMessage(r: Recording): Promise<boolean> {
  try {
    await voiceMessagePicksReady()
    const got = await getAgentEngineClient().warmVoiceMessage(await transcriberFor(r), getSavedLocalModel('messages') ?? undefined)
    return got?.early === true
  } catch { return false /* it loads when the message arrives */ }
}

/**
 * The recorder's pieces on their way to the engine, which hears them while he talks, so that only the end is left when
 * he sends. One after the other; the first no (the cloud, the processor, an older engine) ends it. The message brings
 * the whole recording anyway, so nothing here can lose a word.
 */
function earlyPieces(r: Recording, wanted: Promise<boolean>) {
  const take = r.keepId
  let on = true
  let sent = 0
  let line: Promise<void> = wanted.then(yes => { on = on && yes })
  const say = async (piece: Parameters<ReturnType<typeof getAgentEngineClient>['voicePiece']>[0]) =>
    getAgentEngineClient().voicePiece(piece, await transcriberFor(r), getSavedLocalModel('messages') ?? undefined)
  return {
    push(data: Blob) {
      if (!on) return
      line = line.then(async () => {
        if (!on) return
        const seq = sent++
        on = (await say({ take, seq, audio: await blobToBase64(data) })).early && on
      }).catch(() => { on = false })
    },
    /** Sent: the message itself brings the rest. Thrown away: the engine may forget it. */
    end(cancelled: boolean) {
      const tell = cancelled && on
      on = false
      if (tell) line = line.then(async () => { if (sent) await say({ take, cancelled: true }) }).catch(quiet)
    },
  }
}

async function startCapture(slot: string, agentId: string, owner: TakeOwner, priority?: 'now' | 'later', carry?: { previous: Recording }, opts: { keepId?: string; aborted?: () => boolean } = {}): Promise<StartResult> {
  if (voiceStore.recordings.has(slot)) return { ok: false, reason: 'aborted' }
  const previous = carry?.previous
  const parts: Take[] | undefined = previous?.blob
    ? [...(previous.parts || []), { keepId: previous.keepId, blob: previous.blob, durationMs: previous.durationMs, startedAt: previous.startedAt }]
    : undefined
  /** This take is gone (no mic, cancelled, empty): the unsent one it recorded on from comes back. */
  const giveBack = () => { if (previous) voiceStore.recordings.set(slot, previous); else voiceStore.recordings.delete(slot) }
  if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    showNotice('This browser cannot record audio.', 'error')
    return { ok: false, reason: 'unsupported' }
  }
  // One mic: a voice typing still on (any box, its panel maybe closed) stops first, its words kept. Left on, it typed this
  // message's words into that other box as well (the owner, 12 Dec 01:30: hours of talk in Wizard's box).
  stopAllDictations()
  const keepId = opts.keepId ?? newId()
  const take = { id: keepId, agentId, owner }
  let markStopped: () => void = () => {}
  const stopped = new Promise<void>(resolve => { markStopped = resolve })
  const r: Recording = { phase: 'recording', recorder: null, stream: null, chunks: [], mime: pickMime(), startedAt: Date.now(), durationMs: 0, cancelled: false, priority, blob: null, timer: 0, keep: false, keepId, seq: 0, ...(parts ? { parts, previous } : {}), slot, agentId, owner, stopped, markStopped }
  voiceStore.recordings.set(slot, r)
  changed()
  try {
    // The input chosen in Settings > Sound > Microphone (mic-device.ts), else the system default. A chosen one records
    // as it is (no echo cancelling, noise suppression or automatic gain: his Steinberg); the default keeps the cleaning.
    // Voice joined mid-recording: the recording ends and is kept unsent (his words so far), nothing goes by itself.
    r.stream = await openMicrophone(messageMicConstraints(getMicChoice() !== null), { ownWords: true, onFenced: () => { if (voiceStore.recordings.get(slot) === r) stopSlot(slot, { keep: true }) } })
    r.mic = micUsed(r.stream.getAudioTracks()[0])
    console.info(`[voice-message] recording on ${micLine(r.mic)}`)
  } catch (error) {
    if (voiceStore.recordings.get(slot) === r) giveBack()
    markStopped()
    changed()
    tel(take, 'starting', 'gone', 'no-mic')
    // The agent mic fence (mic-device.ts): in a shared world only a quiet Online World lets a voice message through.
    showNotice(error instanceof AgentMicFencedError ? AGENT_MIC_FENCED_LINE : 'No microphone, or the browser is not allowed to use it.', 'error')
    return { ok: false, reason: 'no-mic' }
  }
  // Stopped or aborted while the microphone was being asked for: no late capture, nobody left listening.
  if (voiceStore.recordings.get(slot) !== r || r.cancelled || opts.aborted?.()) {
    freeMic(r)
    if (voiceStore.recordings.get(slot) === r) giveBack()
    markStopped()
    changed()
    tel(take, 'starting', 'gone', 'aborted')
    return { ok: false, reason: 'aborted' }
  }
  const recorder = new MediaRecorder(r.stream, { ...(r.mime ? { mimeType: r.mime } : {}), audioBitsPerSecond: AUDIO_BITS_PER_SECOND })
  r.recorder = recorder
  // The headset may end the microphone stream itself. Only an explicit Send should
  // deliver a panel take. sendTake calls stopSlot with keep=false before stopping it.
  if (owner === 'xr-panel') r.keep = true
  // Kept from its first second on (a reload, a crash or a closed tab doesn't lose it); a lock says it is alive here.
  // The recorder can produce audio before setup answers. Recovery stays local until a choice is saved.
  // Keep the decision with the audio and stop state too, so no standalone metadata write is essential.
  void keepBegin({ id: keepId, agentId, startedAt: r.startedAt, lastChunkAt: r.startedAt, mime: recorder.mimeType || r.mime || 'audio/webm', priority, state: 'recording', durationMs: 0, owner, localOnly: true, ...(previous ? { continues: previous.keepId } : {}), ...(r.mic ? { mic: r.mic } : {}) })
    .catch(() => showNotice('This browser would not keep the recording on disk: a reload while you record would lose it.', 'warn'))
  void navigator.locks?.request(LOCK_PREFIX + keepId, () => new Promise<void>(resolve => { r.releaseLock = resolve })).catch(quiet)
  // Its model loads now, and hears it meanwhile; a take recorded on from another is sent joined, so heard at the end.
  // In the headset (xr-grip, xr-panel) the model loads but hears it at the end, as before (Merge Kid's PAGE HOLD on
  // d0b62bd2): no pieces go while he talks there, whatever the engine answers.
  const wanted = warmForMessage(r)
  const early = parts || owner !== 'desktop' ? null : earlyPieces(r, wanted)
  recorder.ondataavailable = event => {
    if (!event.data.size) return
    r.chunks.push(event.data)
    early?.push(event.data)
    void keepChunk(keepId, r.seq++, event.data, Date.now(), r.localOnly ?? true).catch(quiet)
    // The engine takes 70 MB a message (about 72 minutes at this quality): a notice past an hour, and before the limit
    // the take stops and is kept, so it can still be sent (Merge Goat on 250ab907).
    r.bytes = (r.bytes || 0) + event.data.size
    const step = sizeStep(r.bytes, Boolean(r.sizeWarned))
    if (step === 'warn') {
      r.sizeWarned = true
      showNotice('This voice message is over an hour: about 10 minutes more and it stops and is kept (send it, then record on in a new one).', 'warn')
    } else if (step === 'stop' && r.phase === 'recording' && (!r.keep || (owner === 'xr-panel' && recorder.state !== 'inactive'))) {
      showNotice('This voice message reached the size the agent engine takes (about 70 minutes): it is stopped and kept. Send it, then record the rest as a new one.', 'warn')
      stopSlot(slot, { keep: true })
    }
  }
  recorder.onstop = () => {
    early?.end(r.cancelled)
    freeMic(r)
    markStopped()
    r.durationMs = Date.now() - r.startedAt
    if (r.cancelled || !r.chunks.length || (r.durationMs < 400 && !(owner === 'xr-panel' && r.keep))) {
      if (voiceStore.recordings.get(slot) === r) giveBack()
      void keepForget(keepId).catch(quiet)
      tel(take, 'recording', 'gone', r.cancelled ? 'discarded' : 'empty')
      changed()
      return
    }
    r.blob = new Blob(r.chunks, { type: recorder.mimeType || r.mime || 'audio/webm' })
    // Stopped: kept as not sent until the engine has it (a reload mid-send still has it).
    void keepUpdate(keepId, { state: 'unsent', durationMs: r.durationMs, localOnly: r.localOnly ?? true }).catch(quiet)
    if (r.keep) {
      r.phase = 'unsent'
      tel(take, 'recording', 'unsent', 'kept')
      changed()
      return
    }
    tel(take, 'recording', 'sending', 'stopped to send')
    void sendRecording(agentId, r)
  }
  recorder.start(1000)
  let warmedAt = Date.now()
  tel(take, 'starting', 'recording', 'mic')
  // A voice message begun on a mission counts toward it, and keeps counting while he walks and changes world.
  const mission = missionFileOf(agentId)
  if (mission) {
    r.missionStart = startMissionWorkClock(mission, missionLaneOf(agentId)).then(async started => {
      if (!started || started.run) return null
      await keepUpdate(keepId, { missionStartedAt: started.startedAt }).catch(quiet)
      return started.startedAt
    }).catch(() => null)
  }
  // The clock on the buttons, and the runaway guard (kept, not sent, when it runs out).
  r.timer = window.setInterval(() => {
    // Talking is work, with no key pressed.
    if (mission) markWorkActivity()
    if (Date.now() - r.startedAt >= MAX_MS) stopSlot(slot, { keep: true })
    if (Date.now() - warmedAt >= WARM_AGAIN_MS) { warmedAt = Date.now(); void warmForMessage(r) }
    changed()
  }, 250)
  return { ok: true, take }
}

/** Stop and send; keep: stop and keep it as an unsent draft; cancel: throw it away. */
export function stopRecording(agentId: string, opts: { cancel?: boolean; keep?: boolean } = {}): void {
  stopSlot(agentId, opts)
}

function stopSlot(slot: string, { cancel = false, keep = false }: { cancel?: boolean; keep?: boolean } = {}): void {
  const r = voiceStore.recordings.get(slot)
  // The recorder's stop event comes a moment after stop(): a release, a timer or a joined room voice in that gap must
  // not turn a kept take into a sent one, or a thrown away one into a draft (Hacker 1844).
  if (!r || r.phase !== 'recording' || r.decided) return
  r.decided = true
  r.cancelled = cancel
  r.keep = keep
  if (r.recorder && r.recorder.state !== 'inactive') r.recorder.stop()
  else if (!r.recorder) { if (r.previous) voiceStore.recordings.set(slot, r.previous); else voiceStore.recordings.delete(slot); r.markStopped?.(); changed() } // still asking for the mic
}

// ─── the take API (VR) ───────────────────────────────────────────────────────

const slotOfTake = (take: TakeHandle) => (take.owner === 'desktop' ? take.agentId : `take:${take.id}`)
/** The recording this exact handle names (its id must match: an older clip in the same slot is never adopted). */
function recordingOf(take: TakeHandle): Recording | null {
  const r = voiceStore.recordings.get(slotOfTake(take))
  return r && r.keepId === take.id ? r : null
}
const pendingTakes = new Map<string, () => void>()

/**
 * A new take for `agentId`, owned by `owner`. Any live capture (the desktop's, another take's: there is one microphone)
 * is stopped and KEPT first and its last piece awaited; drafts and sends on their way stay as they are. abort() before
 * the microphone opens: no capture at all; after: the same as keepTake.
 */
export function beginTake(agentId: string, owner: TakeOwner, opts: { priority?: 'now' | 'later' } = {}): PendingTake {
  const take: TakeHandle = { id: newId(), agentId, owner }
  const slot = slotOfTake(take)
  let aborted = false
  const abort = () => {
    if (aborted) return
    aborted = true
    pendingTakes.delete(take.id)
    const r = recordingOf(take)
    if (r?.phase === 'recording' && r.recorder) stopSlot(slot, { keep: true })
    tel(take, r ? r.phase : 'starting', r?.recorder ? 'unsent' : 'gone', 'abort')
  }
  pendingTakes.set(take.id, abort)
  tel(take, 'idle', 'starting', 'begin')
  const started = (async (): Promise<StartResult> => {
    const live = [...voiceStore.recordings.values()].filter(r => r.phase === 'recording')
    for (const r of live) {
      const liveSlot = r.slot ?? r.agentId
      if (liveSlot) stopSlot(liveSlot, { keep: true })
      if (r.owner) tel({ id: r.keepId, agentId: r.agentId ?? '', owner: r.owner }, 'recording', 'unsent', `kept for ${owner}`)
    }
    await Promise.all(live.map(r => r.stopped ?? Promise.resolve()))
    if (aborted) return { ok: false, reason: 'aborted' }
    const result = await startCapture(slot, agentId, owner, opts.priority, undefined, { keepId: take.id, aborted: () => aborted })
    pendingTakes.delete(take.id)
    return result
  })()
  return { take, started, abort }
}

/** Send exactly this take (stopping it if it records). A take still starting is aborted: nothing was recorded yet. */
export function sendTake(take: TakeHandle): void {
  if (pendingTakes.has(take.id) && !recordingOf(take)?.recorder) { pendingTakes.get(take.id)?.(); return }
  const r = recordingOf(take)
  if (!r) return
  if (r.phase === 'recording') stopSlot(slotOfTake(take))
  else if (r.phase === 'unsent') void sendRecording(take.agentId, r)
}

/** Stop exactly this take and keep it as an unsent draft (B, focus lost, the session ending, a controller gone). */
export function keepTake(take: TakeHandle): void {
  if (pendingTakes.has(take.id) && !recordingOf(take)?.recorder) { pendingTakes.get(take.id)?.(); return }
  const r = recordingOf(take)
  if (r?.phase === 'recording') stopSlot(slotOfTake(take), { keep: true })
}

/** Throw exactly this take away (recording or kept). */
export function discardTake(take: TakeHandle): void {
  if (pendingTakes.has(take.id) && !recordingOf(take)?.recorder) { pendingTakes.get(take.id)?.(); return }
  const r = recordingOf(take)
  if (!r) return
  const slot = slotOfTake(take)
  if (r.phase === 'recording') stopSlot(slot, { cancel: true })
  else if (r.phase === 'unsent') { voiceStore.recordings.delete(slot); forgetKept(take.agentId, r); changed(); tel(take, 'unsent', 'gone', 'discarded') }
}

/** Where exactly this take is, how long, on which microphone. */
export function takeState(take: TakeHandle): { phase: TakePhase; durationMs: number; mic: string | null } {
  const r = recordingOf(take)
  if (!r) return { phase: pendingTakes.has(take.id) ? 'starting' : 'gone', durationMs: 0, mic: null }
  const phase: TakePhase = r.phase === 'recording' ? (r.recorder ? 'recording' : 'starting') : r.phase === 'idle' ? 'gone' : r.phase
  return { phase, durationMs: totalMs(r), mic: r.mic ? micLine(r.mic) : null }
}

export function discardUnsent(agentId: string) {
  const r = voiceStore.recordings.get(agentId)
  if (r?.phase === 'unsent') { voiceStore.recordings.delete(agentId); forgetKept(agentId, r); changed() }
}

/** Record on from an unsent message (Continue): the new take goes with it, in order, as one message. */
export function continueRecording(agentId: string): void {
  const r = voiceStore.recordings.get(agentId)
  if (!r || r.phase !== 'unsent' || !r.blob) return
  if (r.missionDraftRecovery || r.missionTranscript || r.parts?.some(part => part.missionTranscript)) {
    showNotice('Send or discard this recording before recording more for the mission.', 'info', { hint: true })
    return
  }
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
    // A VR take cut off by a reload comes back in its own slot, beside a desktop one (quest-vr.md).
    for (const k of kept) {
      if (!k.owner || k.owner === 'desktop' || held.has(LOCK_PREFIX + k.id)) continue
      const slot = `take:${k.id}`
      if (voiceStore.recordings.has(slot)) continue
      const blob = await keepBlob(k).catch(() => null)
      if (!blob) { void keepForget(k.id).catch(quiet); continue }
      const durationMs = keptDuration(k)
      voiceStore.recordings.set(slot, {
        phase: 'unsent', recorder: null, stream: null, chunks: [], mime: blob.type || k.mime, startedAt: k.startedAt, durationMs,
        cancelled: false, priority: k.priority, blob, timer: 0, keep: true, keepId: k.id, seq: 0, interrupted: k.state === 'recording',
        localOnly: k.localOnly ?? false,
        missionTranscript: k.missionTranscript, missionDraftRecovery: k.missionDraftRecovery,
        missionStart: Promise.resolve(k.missionStartedAt ?? null),
        slot, agentId: k.agentId, owner: k.owner as TakeOwner, ...(k.mic ? { mic: k.mic } : {}),
      })
      if (k.state === 'recording') void keepUpdate(k.id, { state: 'unsent', durationMs }).catch(quiet)
      changed()
    }
    for (const k of nextPerAgent(kept.filter(k => !k.owner || k.owner === 'desktop'), agentId => voiceStore.recordings.has(agentId))) {
      if (held.has(LOCK_PREFIX + k.id) || voiceStore.recordings.has(k.agentId)) continue
      const blob = await keepBlob(k).catch(() => null)
      if (!blob) { void keepForget(k.id).catch(quiet); continue }
      const durationMs = keptDuration(k)
      const interrupted = k.state === 'recording'
      // Recorded on (Continue): the takes before it come back with it, in order (one missing is left out).
      const parts: Take[] = []
      const chain = chainOf(kept, k)
      for (const p of chain.slice(0, -1)) {
        const b = await keepBlob(p).catch(() => null)
        if (b) parts.push({ keepId: p.id, blob: b, durationMs: keptDuration(p), startedAt: p.startedAt, missionTranscript: p.missionTranscript })
      }
      voiceStore.recordings.set(k.agentId, {
        phase: 'unsent', recorder: null, stream: null, chunks: [], mime: blob.type || k.mime, startedAt: k.startedAt, durationMs,
        cancelled: false, priority: k.priority, blob, timer: 0, keep: true, keepId: k.id, seq: 0, interrupted, ...(parts.length ? { parts } : {}), ...(k.mic ? { mic: k.mic } : {}),
        localOnly: chain.some(part => part.localOnly),
        missionTranscript: k.missionTranscript, missionDraftRecovery: k.missionDraftRecovery,
        missionStart: Promise.resolve(k.missionStartedAt ?? null),
        slot: k.agentId, agentId: k.agentId, owner: 'desktop',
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
export function voiceMessageList(): Array<{ id: string; owner: TakeOwner; agentId: string; phase: Phase; startedAt: number; firstStartedAt: number; beforeMs: number; durationMs: number; interrupted: boolean; takes: number; mic: string | null }> {
  return [...voiceStore.recordings.entries()].map(([slot, r]) => ({
    id: r.keepId, owner: r.owner ?? 'desktop', agentId: r.agentId ?? slot, phase: r.phase, startedAt: r.startedAt, firstStartedAt: r.parts?.[0]?.startedAt ?? r.startedAt, beforeMs: beforeMs(r),
    durationMs: beforeMs(r) + r.durationMs, interrupted: Boolean(r.interrupted || r.previous?.interrupted), takes: (r.parts?.length || 0) + 1,
    mic: r.mic ? micLine(r.mic) : null,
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
  const mission = Boolean(missionFileOf(agentId))
  const unsent = phase === 'unsent'
  const elapsed = r ? totalMs(r) : 0
  const title = recording
    ? `Recording a voice message${r?.mic ? ` on ${micLine(r.mic)}` : ''}: click (or let go) to send`
    : phase === 'sending' ? (mission ? 'Transcribing and sending to the mission' : 'Transcribing voice message')
      : unsent ? (r?.interrupted
        ? `A voice message of ${new Date(r.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} was interrupted by a reload: click to send it (play: listen, x: throw it away)`
        : 'This voice message was not sent: click to send it again (play: listen, x throws it away)')
        : mission ? 'Voice message to this mission: click to record, then click again to send'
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
