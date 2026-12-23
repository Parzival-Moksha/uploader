// ░▒▓ VILLAGE DICTATION — the mic and the draft of each agent's box, outside React ▓▒░
// The owner lost words (2026-11-16): F stopped or orphaned the dictation, a hot reload ended it, stopping the mic
// shrank the text, and a long dictation stopped showing new lines. So the draft and the running dictation live
// here, not in the box that shows them: the side panel (E) and the screen (F) are two views of the same draft and
// the same mic session, and a box that unmounts (F, N, Fast Refresh) changes nothing. The state sits on
// globalThis, so even this module being reloaded keeps it, and drafts are saved to localStorage, so a full page
// reload keeps the text (the mic itself ends with the page).
// The rules (tests: village-dictation.test.ts):
//   - words already in the box leave it only by the owner's own edit or a send;
//   - a line still being spoken shows as it grows; when the mic stops, or the session ends any way, its last
//     words stay even if no settled version came;
//   - typing while the mic is on keeps everything: what is in the box becomes the draft, and new lines go after;
//   - after a send, words of that dictation still settling are not added again (they were in the message).
// One dictation at a time (the engine's helper takes one mic): starting another stops the first, keeping its words.
// A mic left on stops by itself, its words kept (the owner, 12 Dec 01:30: hours of other talk had piled up in Wizard's
// box): after QUIET_STOP_MS without a new word, or after the page has been hidden for AWAY_STOP_MS.

import { registerLipSync, unregisterLipSync, resumeLipSyncContext, type LipSyncController } from '../lip-sync'
import { PLAYER_AVATAR_LIPSYNC_ID } from '../player-avatar-runtime'
import { createWLipSyncLegacyController } from '../wlipsync-driver'
import { isLiveDictationSupported, type DictationLine, type LiveDictation, type LiveDictationHandlers } from './live-dictation'
import { isBrowserDictationSupported } from './browser-dictation'
import { startVillageDictation } from './dictation-route'
import { keepTypingRecordings, recordTypingStream, type TypingRecorderFactory, type TypingRecording } from './voice-typing-recorder'
import { keepLabelOf, missionTargetOf } from '../village/mission-voice'

export type DictationPhase = 'idle' | 'starting' | 'listening' | 'stopping'

interface Session {
  phase: DictationPhase
  dictation: LiveDictation | null
  /** Lines of this dictation not yet folded into the draft. */
  lines: Map<number, DictationLine>
  /** Line numbers up to this one are in the draft already (or were sent): later news about them is ignored. */
  frozenThrough: number
  stopRequested: boolean
  status: string
  level: number
  lipSync: LipSyncController | null
  startedAt: number
  /** The microphone this dictation hears, and the recording of it running now (voice-typing-recorder.ts). */
  stream: MediaStream | null
  recording: TypingRecording | null
  /** When its last new word came (or it started): a mic quiet this long stops itself. */
  lastWordAt: number
  /** Since when the page has been hidden while it listens (null: shown). */
  hiddenSince: number | null
  watch: ReturnType<typeof setInterval> | null
  /** Its visibilitychange listener: a hidden tab's timers may not run at all (Merge Kid on e44a588c). */
  onVisibility: (() => void) | null
  /** Aborted by a stop before the dictation's handle came: the starter starts nothing more. */
  startup: AbortController
}

/** A mic that heard no new word for this long stops by itself (its words stay in the box). */
export const QUIET_STOP_MS = 5 * 60_000
/** A mic on a page hidden (minimised, another tab) this long stops by itself: whatever is said then is not for this box. */
export const AWAY_STOP_MS = 2 * 60_000
const WATCH_MS = 10_000

interface Store {
  drafts: Map<string, string>
  savedDrafts: Map<string, string>
  sessions: Map<string, Session>
  errors: Map<string, string>
  listeners: Set<() => void>
  version: number
  saveTimer: ReturnType<typeof setTimeout> | null
  /** Tests only: a fake dictation. Otherwise every press goes through startVillageDictation (dictation-route.ts). */
  testStarter?: (handlers: LiveDictationHandlers) => Promise<LiveDictation>
  lipSync: boolean
  /** The sound behind each agent's draft, oldest first: kept with the text when it is sent, dropped when it is cleared. */
  recordings: Map<string, TypingRecording[]>
  typingRecorder: TypingRecorderFactory | null
  typingKeeper: (agentId: string, text: string, recordings: TypingRecording[]) => Promise<void>
}

const STORAGE_KEY = 'oasis.village.drafts.v1'
const VOICE_RECEIPTS = '$missionVoiceTakes'

function readStoredDrafts(): Record<string, unknown> {
  const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null
  try {
    const data: unknown = raw ? JSON.parse(raw) : {}
    return data && typeof data === 'object' && !Array.isArray(data) ? data as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

function loadDrafts(): Map<string, string> {
  try {
    return new Map(Object.entries(readStoredDrafts()).filter((entry): entry is [string, string] =>
      entry[0] !== VOICE_RECEIPTS && typeof entry[1] === 'string' && entry[1].length > 0))
  } catch {
    return new Map()
  }
}

const g = globalThis as unknown as { __oasisVillageDictation?: Store }
const initialDrafts = loadDrafts()
const store: Store = g.__oasisVillageDictation ??= {
  drafts: new Map(initialDrafts),
  savedDrafts: initialDrafts,
  sessions: new Map(),
  errors: new Map(),
  listeners: new Set(),
  version: 0,
  saveTimer: null,
  lipSync: true,
  recordings: new Map(),
  typingRecorder: recordTypingStream,
  typingKeeper: keepTypingRecordings,
}
// A store from before the recordings (a hot reload) gets them.
store.recordings ??= new Map()
store.savedDrafts ??= initialDrafts
if (store.typingRecorder === undefined) store.typingRecorder = recordTypingStream
store.typingKeeper ??= keepTypingRecordings

export function joinText(base: string, spoken: string): string {
  if (!spoken) return base
  if (!base) return spoken
  return /\s$/.test(base) ? `${base}${spoken}` : `${base} ${spoken}`
}

function liveText(session: Session | undefined): string {
  if (!session) return ''
  return [...session.lines.values()]
    .filter(line => line.line > session.frozenThrough)
    .sort((a, b) => a.line - b.line)
    .map(line => line.text.trim())
    .filter(Boolean)
    .join(' ')
}

function notify(save = true): void {
  store.version += 1
  store.listeners.forEach(listener => listener())
  if (save) saveSoon()
}

function appendDraft(base: string, addition: string): string {
  return base && addition ? `${base}\n\n${addition}` : base || addition
}

/** Use one origin-wide lock for all writes to the shared draft record. */
async function withDraftStorage<T>(write: () => T): Promise<T> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
  return locks ? locks.request(STORAGE_KEY, write) : write()
}

function pendingDrafts() {
  const record = Object.assign(Object.create(null), readStoredDrafts()) as Record<string, unknown>
  const local = new Map<string, string>()
  const mergedBases = new Map<string, string>()
  for (const agentId of new Set([...store.savedDrafts.keys(), ...store.drafts.keys(), ...store.sessions.keys()])) {
    const base = store.drafts.get(agentId) || ''
    const spoken = liveText(store.sessions.get(agentId))
    const previous = store.savedDrafts.get(agentId) || ''
    let text = joinText(base, spoken)
    if (text !== previous) {
      const saved = record[agentId]
      if (missionTargetOf(agentId) && typeof saved === 'string' && saved !== previous) {
        // Recovery appends a paragraph. Carry that unseen suffix forward even if this tab
        // changed or cleared the old draft. If both tabs rewrote it, keep both versions.
        const prefix = `${previous}\n\n`
        const addition = previous && saved.startsWith(prefix) ? saved.slice(prefix.length) : saved
        const merged = appendDraft(base, addition)
        mergedBases.set(agentId, merged)
        text = joinText(merged, spoken)
      }
      if (text) record[agentId] = text
      else delete record[agentId]
    }
    if (text) local.set(agentId, text)
  }
  return { record, local, mergedBases }
}

function commitDrafts({ record, local, mergedBases }: ReturnType<typeof pendingDrafts>): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(record))
  store.savedDrafts = local
  for (const [agentId, base] of mergedBases) {
    if (base) store.drafts.set(agentId, base)
    else store.drafts.delete(agentId)
  }
}

/** A completed conversation can outlive its engine cleanup. The draft and receipt
 * must reach storage in the same write, even if the page reloads immediately. */
export function conversationAdded(jobId: string): boolean {
  const receipts = readStoredDrafts()[VOICE_RECEIPTS]
  return Array.isArray(receipts) && receipts.includes('conversation:' + jobId)
}

export async function addConversationDraft(agentId: string, jobId: string, text: string): Promise<void> {
  await withDraftStorage(() => {
    const pending = pendingDrafts()
    const { record, local } = pending
    const saved = record[VOICE_RECEIPTS]
    const receipts = Array.isArray(saved) ? saved : []
    const receipt = 'conversation:' + jobId
    if (receipts.includes(receipt)) return
    // Keep an active dictation live, just as appendDraftText does.
    const spoken = liveText(store.sessions.get(agentId))
    const base = spoken ? store.drafts.get(agentId) : record[agentId]
    const next = appendDraft(typeof base === 'string' ? base.trimEnd() : '', text)
    const draft = joinText(next, spoken)
    record[agentId] = draft
    record[VOICE_RECEIPTS] = [...receipts, receipt]
    local.set(agentId, draft)
    commitDrafts(pending)
    store.drafts.set(agentId, next)
    notify(false)
  })
}

/** Commit one take and its text together before the recorder releases the audio. */
export async function recoverMissionVoiceDraft(agentId: string, takeId: string, transcript: string): Promise<boolean> {
  if (typeof localStorage === 'undefined') return false
  try {
    return await withDraftStorage(() => {
      const pending = pendingDrafts()
      const { record, local, mergedBases } = pending
      const savedReceipts = record[VOICE_RECEIPTS]
      const receipts = Array.isArray(savedReceipts) ? savedReceipts : []
      if (receipts.includes(takeId)) return true
      const existing = record[agentId]
      const text = appendDraft(typeof existing === 'string' ? existing : '', transcript)
      record[agentId] = text
      record[VOICE_RECEIPTS] = [...receipts, takeId]
      local.set(agentId, text)
      mergedBases.delete(agentId)
      commitDrafts(pending)
      setDraftText(agentId, text)
      return true
    })
  } catch {
    return false
  }
}

function saveSoon(): void {
  if (typeof localStorage === 'undefined' || store.saveTimer) return
  store.saveTimer = setTimeout(() => {
    store.saveTimer = null
    void withDraftStorage(() => {
      const pending = pendingDrafts()
      commitDrafts(pending)
      if (pending.mergedBases.size) notify(false)
    }).catch(() => { /* full or private: the in-memory draft stays */ })
  }, 250)
}

/** What the box shows: the draft and the dictation's words not folded into it yet. */
export function draftText(agentId: string): string {
  return joinText(store.drafts.get(agentId) || '', liveText(store.sessions.get(agentId)))
}

/** Fold what the dictation said so far into the draft; later news about those lines is ignored. */
function freeze(agentId: string, session: Session): void {
  const text = draftText(agentId)
  if (text) store.drafts.set(agentId, text)
  for (const line of session.lines.keys()) session.frozenThrough = Math.max(session.frozenThrough, line)
  session.lines.clear()
}

/**
 * Words added to the box by a button (Mindcraft's "talk about this mission"), not typed over it: a running dictation
 * is not touched, so its live line goes on after them and its settled version still lands (Merge Kid on e44a588c).
 */
export function appendDraftText(agentId: string, addition: string): void {
  if (!addition) return
  const base = (store.drafts.get(agentId) || '').trimEnd()
  store.drafts.set(agentId, base ? `${base}\n\n${addition}` : addition)
  notify()
}

/** The owner typed or deleted: what is in the box is the draft. A running dictation goes on after it. */
export function setDraftText(agentId: string, text: string): void {
  const session = store.sessions.get(agentId)
  if (session) {
    for (const line of session.lines.keys()) session.frozenThrough = Math.max(session.frozenThrough, line)
    session.lines.clear()
  }
  if (text) store.drafts.set(agentId, text)
  else {
    store.drafts.delete(agentId)
    dropTypingRecordings(agentId)
  }
  notify()
}

// ─── the sound of voice typing (the owner, 27 Nov: "recorded and saved together with its text") ─────────────────
// Not for the md reader's mic (md:<file>): that text is a file he edits, not a message.

function startTypingRecording(agentId: string, session: Session): void {
  const stream = session.stream
  if (!stream || !store.typingRecorder || agentId.startsWith('md:')) return
  const tracks = typeof stream.getAudioTracks === 'function' ? stream.getAudioTracks() : null
  if (tracks && !tracks.some(track => track.readyState === 'live')) return
  const recording = store.typingRecorder(stream)
  if (!recording) return
  session.recording = recording
  const list = store.recordings.get(agentId) || []
  list.push(recording)
  store.recordings.set(agentId, list)
}

function stopTypingRecording(session: Session): void {
  session.recording?.stop()
  session.recording = null
}

/** The box was emptied without a send: its sound goes too. A dictation still running records on from now. */
function dropTypingRecordings(agentId: string): void {
  const list = store.recordings.get(agentId)
  if (!list?.length) return
  for (const recording of list) recording.stop()
  store.recordings.delete(agentId)
  const session = store.sessions.get(agentId)
  if (session?.recording) {
    session.recording = null
    if (session.phase === 'listening' || session.phase === 'starting') startTypingRecording(agentId, session)
  }
}

/**
 * A send takes the box. Call it when the send starts: the mic stops, and the words of this dictation still
 * settling are not added again (they are in the message). Returns the text to send; the draft is kept until
 * `sent` says it went (a failed send leaves the box as it was).
 */
export function takeDraftForSend(agentId: string): { text: string; sent: () => void } {
  const session = store.sessions.get(agentId)
  if (session) {
    freeze(agentId, session)
    stopDictation(agentId)
  }
  const text = draftText(agentId)
  // The recordings behind this text (a dictation started after this press belongs to the next message).
  const taken = store.recordings.get(agentId)?.length || 0
  notify()
  return {
    text,
    sent: () => {
      // Only what was sent goes: words typed after pressing send stay.
      const now = store.drafts.get(agentId) || ''
      const rest = now.startsWith(text) ? now.slice(text.length).trim() : (now === text ? '' : now)
      if (rest) store.drafts.set(agentId, rest)
      else store.drafts.delete(agentId)
      // Its sound is kept with the text as sent (on this PC, by the engine).
      const list = store.recordings.get(agentId) || []
      const recordings = list.splice(0, taken)
      if (!list.length) store.recordings.delete(agentId)
      // A mission's box (mission:<file>) files its sound under 'Carbon missions', as before (mission-voice.ts).
      if (recordings.length && text.trim()) void store.typingKeeper(keepLabelOf(agentId), text.trim(), recordings).catch(() => {})
      notify()
    },
  }
}

function stopLipSync(session: Session): void {
  const ctrl = session.lipSync
  if (!ctrl) return
  session.lipSync = null
  try { unregisterLipSync(PLAYER_AVATAR_LIPSYNC_ID, ctrl); ctrl.detach() } catch { /* already gone */ }
}

async function startLipSync(session: Session, stream: MediaStream): Promise<void> {
  if (!store.lipSync) return
  try {
    const ctrl = createWLipSyncLegacyController()
    session.lipSync = ctrl
    registerLipSync(PLAYER_AVATAR_LIPSYNC_ID, ctrl)
    await resumeLipSyncContext().catch(() => null)
    if (session.lipSync === ctrl && session.phase !== 'idle') ctrl.attachStream(stream)
  } catch { /* the avatar's mouth is a nicety */ }
}

/** The dictation ended (stopped, closed, failed): every word it gave stays in the draft. */
function finish(agentId: string, session: Session): void {
  if (store.sessions.get(agentId) !== session) return
  unwatch(session)
  freeze(agentId, session)
  stopLipSync(session)
  stopTypingRecording(session)
  session.phase = 'idle'
  session.level = 0
  store.sessions.delete(agentId)
  notify()
}

function unwatch(session: Session): void {
  if (session.watch) clearInterval(session.watch)
  session.watch = null
  if (session.onVisibility && typeof document !== 'undefined') document.removeEventListener?.('visibilitychange', session.onVisibility)
  session.onVisibility = null
}

/** Stop the microphone's tracks now: the mic light goes off even before the dictation's own handle exists. */
function stopTracks(stream: MediaStream | null): void {
  try { stream?.getTracks?.().forEach(track => track.stop()) } catch { /* already gone */ }
}

function pageHidden(): boolean {
  return typeof document !== 'undefined' && document.visibilityState === 'hidden'
}

/**
 * A mic quiet too long, or on a page hidden too long, stops (stopDictation: the words stay). Checked every few seconds
 * and on every visibility change: a hidden tab's timers can be paused for minutes, so the time away is also measured
 * from the moment it was hidden when the page comes back.
 */
function watch(agentId: string, session: Session): void {
  const check = () => {
    if (store.sessions.get(agentId) !== session || session.phase === 'stopping' || session.phase === 'idle') { unwatch(session); return }
    const now = Date.now()
    const away = session.hiddenSince !== null && now - session.hiddenSince >= AWAY_STOP_MS
    if (pageHidden()) session.hiddenSince ??= now
    else session.hiddenSince = null
    const why = away
      ? 'The mic stopped by itself while the Oasis was out of sight. Your words are in the box.'
      : now - session.lastWordAt >= QUIET_STOP_MS
        ? `The mic stopped by itself after ${Math.round(QUIET_STOP_MS / 60_000)} minutes without words. Your words are in the box.`
        : ''
    if (!why) return
    unwatch(session)
    store.errors.set(agentId, why)
    stopDictation(agentId)
  }
  if (pageHidden()) session.hiddenSince = Date.now()
  session.watch = setInterval(check, WATCH_MS)
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    session.onVisibility = check
    document.addEventListener('visibilitychange', check)
  }
}

/** Stop every running dictation (the words stay): a voice message takes the mic, or T stops it from anywhere. */
export function stopAllDictations(): boolean {
  let stopped = false
  for (const agentId of [...store.sessions.keys()]) if (stopDictation(agentId)) stopped = true
  return stopped
}

export async function startDictation(agentId: string, lang = 'en'): Promise<void> {
  if (store.sessions.has(agentId)) return
  // One mic at a time: another agent's dictation stops first, keeping its words.
  for (const other of [...store.sessions.keys()]) if (other !== agentId) stopDictation(other)
  store.errors.delete(agentId)
  const session: Session = { phase: 'starting', dictation: null, lines: new Map(), frozenThrough: -1, stopRequested: false, status: 'Connecting to the voice helper…', level: 0, lipSync: null, startedAt: Date.now(), stream: null, recording: null, lastWordAt: Date.now(), hiddenSince: null, watch: null, onVisibility: null, startup: new AbortController() }
  store.sessions.set(agentId, session)
  watch(agentId, session)
  notify(false)
  const mine = () => store.sessions.get(agentId) === session
  try {
    const dictation = await (store.testStarter || startVillageDictation)({
      ownWords: true,
      lang,
      signal: session.startup.signal,
      onStream: stream => {
        session.stream = stream
        // A stop asked while the mic was coming up: this stream goes off at once, nothing records or moves the mouth.
        if (!mine() || session.stopRequested) { stopTracks(stream); return }
        startTypingRecording(agentId, session)
        void startLipSync(session, stream)
      },
      onStatus: text => { if (!mine()) return; session.status = text; notify(false) },
      onReady: () => { if (!mine()) return; session.status = ''; notify(false) },
      onLevel: value => { if (!mine()) return; session.level = value; notify(false) },
      onError: text => { if (!mine()) return; store.errors.set(agentId, text); notify(false) },
      onLine: line => {
        if (!mine() || line.line <= session.frozenThrough) return
        // A line that goes quiet keeps its words: an empty update never wipes what it said.
        const before = session.lines.get(line.line)
        if (!line.text.trim() && before?.text.trim()) return
        if (line.text.trim() && line.text.trim() !== before?.text.trim()) session.lastWordAt = Date.now()
        session.lines.set(line.line, line)
        if (line.text) session.status = ''
        notify()
      },
      onDone: () => finish(agentId, session),
    })
    if (!mine()) { dictation.cancel(); return }
    session.dictation = dictation
    session.phase = session.stopRequested ? 'stopping' : 'listening'
    notify(false)
    if (session.stopRequested) dictation.stop()
  } catch (error) {
    // A start stopped on purpose is no error: its box keeps what it had.
    if (!session.stopRequested) store.errors.set(agentId, error instanceof Error ? error.message : 'Unable to access the microphone.')
    finish(agentId, session)
  }
}

/** Stop the mic: the last words settle, and all of them stay in the box. */
export function stopDictation(agentId: string): boolean {
  const session = store.sessions.get(agentId)
  if (!session || session.phase === 'stopping') return false
  unwatch(session)
  stopLipSync(session)
  stopTypingRecording(session)
  if (!session.dictation) {
    // Still starting: the starter is told to stop (it closes its socket and any mic at once), and the session ends
    // now, not when the starter's promises settle (they may never): the box can start again at once, and anything the
    // old start sends later (a stream, an error, a handle) is stopped or ignored (Merge Kid on e6e04f54).
    session.stopRequested = true
    stopTracks(session.stream)
    session.startup.abort()
    finish(agentId, session)
    return true
  }
  session.phase = 'stopping'
  notify(false)
  session.dictation.stop()
  return true
}

export function toggleDictation(agentId: string, lang = 'en'): void {
  const session = store.sessions.get(agentId)
  if (session) {
    if (session.phase === 'starting' || session.phase === 'listening') stopDictation(agentId)
    return
  }
  void startDictation(agentId, lang)
}

export interface DictationView {
  text: string
  phase: DictationPhase
  /** The mic is on (or turning on). */
  listening: boolean
  /** Stopped, the last words settling. */
  settling: boolean
  level: number
  status: string
  error: string
  supported: boolean
}

export function dictationView(agentId: string): DictationView {
  const session = store.sessions.get(agentId)
  const phase = session?.phase || 'idle'
  return {
    text: draftText(agentId),
    phase,
    listening: phase === 'starting' || phase === 'listening',
    settling: phase === 'stopping',
    level: session?.level || 0,
    status: session?.status || '',
    error: store.errors.get(agentId) || '',
    supported: isLiveDictationSupported() || isBrowserDictationSupported(),
  }
}

/** The last few words of what the box holds (for the voice widget): the words being said now come last. */
export function lastWords(agentId: string, count = 8): string {
  const words = draftText(agentId).trim().split(/\s+/).filter(Boolean)
  return words.length > count ? `…${words.slice(-count).join(' ')}` : words.join(' ')
}

/** Every running dictation (normally one), for the voice widget. */
export function runningDictations(): Array<{ agentId: string; phase: DictationPhase; startedAt: number; level: number; status: string }> {
  return [...store.sessions.entries()].map(([agentId, session]) => ({ agentId, phase: session.phase, startedAt: session.startedAt, level: session.level, status: session.status }))
}

export function clearDictationError(agentId: string): void {
  if (store.errors.delete(agentId)) notify(false)
}

export function subscribeDictation(listener: () => void): () => void {
  store.listeners.add(listener)
  return () => { store.listeners.delete(listener) }
}

export function dictationVersion(): number {
  return store.version
}

/** Tests: a fake live dictation, no lip sync, no saved drafts. */
export function __setDictationStarterForTest(starter: NonNullable<Store['testStarter']>): void {
  store.testStarter = starter
  store.lipSync = false
  store.drafts.clear()
  for (const session of store.sessions.values()) unwatch(session)
  store.sessions.clear()
  store.errors.clear()
  store.recordings.clear()
  store.typingRecorder = null
}

/** Tests: a fake recorder of the dictation's sound, and what receives the recordings of a sent text. */
export function __setTypingRecorderForTest(recorder: TypingRecorderFactory | null, keeper: Store['typingKeeper']): void {
  store.typingRecorder = recorder
  store.typingKeeper = keeper
}
