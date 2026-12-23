// ░▒▓ MICROPHONE — which input voice typing and voice messages listen to ▓▒░
// The owner, 27 Nov: "I want the Steinberg to be the recording device, but can we even choose it? It's actually the
// browser tab that chooses it." Settings > Sound > Microphone picks one of the inputs the browser offers; it is kept
// per browser and asked for by its id (live-dictation.ts for voice typing, VoiceMessage.tsx for voice messages).
// "System default" (nothing chosen) is the browser's own pick, as before. A chosen input that is gone (his Steinberg
// has dropped off USB before) is looked for under its name (the browser can give it a new id), else the system
// default is used and a notice says so: never a silent switch. The browser's own speech recognition (the fallback
// when the engine has no ears) always hears the system default: a page cannot choose its microphone.

import { collabRoomInView, useCollabSession } from '../collab/collab-session'
import { collabVoiceCallUp } from '../collab/collab-voice'

// ░▒▓ THE AGENT MIC FENCE (Hacker's 8B spec, 19 Dec) ▓▒░
// In a Collab Room other people's voices are in the room: no agent path hears them. Every agent-path capture (voice
// typing, voice messages, realtime calls, dictation, the VR mic, mic takes, the Gemini/OpenClaw/Realtime panels, the
// Settings mic test) opens through agentGetUserMedia, which refuses while a room is in view. A capture that becomes
// forbidden is stopped and its owner told (onFenced), and 'oasis:agent-mic-fenced' fires; nothing restarts. Only the
// collab voice module opens a mic for a room, with a call of its own (agent-mic-fence.test.ts fails on any other).
//
// One narrow opening (Anorakdev, 23 Dec; contract item 9): voice typing and voice messages to the owner's own agents
// (`ownWords`) work in a welcomed, stable Online World while this page is not in room voice at all. Live calls, the
// browser's own recognizer, the camera and every other capture stay shut in any room.

export const AGENT_MIC_FENCED_LINE = 'Not now: in a shared world agents only get voice typing and voice messages, in an online world with room voice off.'
export const AGENT_CAMERA_FENCED_LINE = 'Not while you are in a Collab Room: its people are in your view.'
export const AGENT_MIC_FENCED_EVENT = 'oasis:agent-mic-fenced'

export class AgentMicFencedError extends Error {
  constructor(line: string = AGENT_MIC_FENCED_LINE) {
    super(line)
    this.name = 'AgentMicFencedError'
  }
}

/** A welcomed Online World, its snapshot in, and no room voice here: not joining, on or failed, and no call still up. */
function quietOnlineVisit(): boolean {
  const s = useCollabSession.getState()
  return s.role === 'online' && s.status === 'live' && s.onlineWorldIn && !s.restoringLocal && !s.missionsVisible && s.voice === 'off'
}

/** May an agent path open the microphone now? `ownWords`: voice typing or a voice message to the owner's own agent. */
export function agentMicAllowed(ownWords = false): boolean {
  // The session can say voice is off a moment before the old call is torn down (Merge Kid 5080): ask the call too.
  if (collabVoiceCallUp()) return false
  return !collabRoomInView() || (ownWords && quietOnlineVisit())
}

interface Capture { video: boolean; ownWords: boolean; onFenced?: () => void }

/** The refusal for this capture, or null when it may be open. */
function refusal(capture: Capture): AgentMicFencedError | null {
  if (capture.video && collabRoomInView()) return new AgentMicFencedError(AGENT_CAMERA_FENCED_LINE)
  return agentMicAllowed(capture.ownWords && !capture.video) ? null : new AgentMicFencedError()
}

const liveCaptures = new Map<MediaStream, Capture>()

function stopStream(stream: MediaStream): void {
  for (const track of stream.getTracks()) {
    try { track.stop() } catch { /* already gone */ }
  }
}

/** How many agent captures are open (tests and the probe). */
export function agentCaptureCount(): number {
  for (const stream of [...liveCaptures.keys()]) {
    if (stream.getTracks().every(track => track.readyState === 'ended')) liveCaptures.delete(stream)
  }
  return liveCaptures.size
}

export interface AgentCaptureOptions {
  devices?: Pick<MediaDevices, 'getUserMedia'>
  /** Called once if the fence shuts while this capture is open (its tracks are already stopped). */
  onFenced?: () => void
  /** Voice typing or a voice message to the owner's own agent (see the narrow opening above). */
  ownWords?: boolean
}

/**
 * The one way an agent path opens a mic or camera. Refused (AgentMicFencedError) while the fence is shut, checked
 * before the browser asks and again when the grant lands (a room or voice may have come while the prompt was up).
 */
export async function agentGetUserMedia(constraints: MediaStreamConstraints, options: AgentCaptureOptions = {}): Promise<MediaStream> {
  const capture: Capture = { video: Boolean(constraints.video), ownWords: options.ownWords === true, onFenced: options.onFenced }
  const before = refusal(capture)
  if (before) throw before
  const devices = options.devices ?? navigator.mediaDevices
  const stream = await devices.getUserMedia(constraints)
  const after = refusal(capture)
  if (after) {
    stopStream(stream)
    throw after
  }
  liveCaptures.set(stream, capture)
  watchFence()
  return stream
}

/** Stops the open agent captures (all, or those picked) and tells their owners. Returns how many were stopped. */
export function fenceAgentCaptures(picked: (capture: Capture) => boolean = () => true): number {
  const open = [...liveCaptures.entries()].filter(([, capture]) => picked(capture))
  for (const [stream] of open) liveCaptures.delete(stream)
  for (const [stream, { onFenced }] of open) {
    stopStream(stream)
    try { onFenced?.() } catch { /* the owner's cleanup failing must not keep another mic open */ }
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    try { window.dispatchEvent(new CustomEvent(AGENT_MIC_FENCED_EVENT, { detail: { stopped: open.length } })) } catch { /* a page without events still has its captures stopped */ }
  }
  return open.length
}

let watching = false
/** Once per page: a capture that the session now forbids is stopped (a room comes, a visit wavers, voice is joined). */
function watchFence(): void {
  if (watching) return
  watching = true
  const forbidden = (capture: Capture) => refusal(capture) !== null
  useCollabSession.subscribe(() => {
    if ([...liveCaptures.values()].some(forbidden)) fenceAgentCaptures(forbidden)
  })
}

export interface MicChoice {
  deviceId: string
  /** Its name when chosen ("Steinberg UR22C"), to say which one is missing and to find it again under a new id. */
  label: string
}

const STORAGE_KEY = 'oasis.voice.microphone.v1'
const listeners = new Set<() => void>()
let cached: { raw: string | null; value: MicChoice | null } | null = null

function parse(raw: string | null): MicChoice | null {
  if (!raw) return null
  try {
    const data = JSON.parse(raw) as Partial<MicChoice>
    return typeof data.deviceId === 'string' && data.deviceId ? { deviceId: data.deviceId, label: typeof data.label === 'string' ? data.label : '' } : null
  } catch {
    return null
  }
}

/** The chosen input; null: the system default. (The same object while unchanged, for useSyncExternalStore.) */
export function getMicChoice(): MicChoice | null {
  if (typeof window === 'undefined') return null
  let raw: string | null = null
  try { raw = window.localStorage.getItem(STORAGE_KEY) } catch { /* private mode */ }
  if (cached && cached.raw === raw) return cached.value
  cached = { raw, value: parse(raw) }
  return cached.value
}

export function setMicChoice(choice: MicChoice | null): void {
  try {
    if (choice) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(choice))
    else window.localStorage.removeItem(STORAGE_KEY)
  } catch { /* private mode: this tab only */ }
  listeners.forEach(listener => listener())
}

export function subscribeMicChoice(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => { if (event.key === STORAGE_KEY) listener() }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

/** The caller's audio constraints, asking for this input exactly. */
export function withMic(audio: MediaTrackConstraints, deviceId: string | null): MediaTrackConstraints {
  return deviceId ? { ...audio, deviceId: { exact: deviceId } } : audio
}

/** A chosen input that cannot be opened because it is not there (or busy elsewhere): fall back. Not a refused permission. */
function isMissing(error: unknown): boolean {
  const name = (error as { name?: string } | null)?.name
  return name === 'OverconstrainedError' || name === 'NotFoundError' || name === 'NotReadableError'
}

function noticeOnPage(text: string): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent('oasis:notice', { detail: { message: text, tone: 'warn', from: 'Microphone' } }))
}

export interface OpenMicOptions {
  devices?: Pick<MediaDevices, 'getUserMedia' | 'enumerateDevices'>
  choice?: MicChoice | null
  notice?: (text: string) => void
  onFenced?: () => void
  ownWords?: boolean
}

/**
 * Open the chosen microphone with these constraints. Gone: the same name under a new id (and that id is kept), else
 * the system default with a notice. Refused permission and the like are thrown as before.
 */
export async function openMicrophone(audio: MediaTrackConstraints, options: OpenMicOptions = {}): Promise<MediaStream> {
  const devices = options.devices ?? navigator.mediaDevices
  const open = (constraints: MediaTrackConstraints) => agentGetUserMedia({ audio: constraints }, { devices, onFenced: options.onFenced, ownWords: options.ownWords })
  const choice = options.choice !== undefined ? options.choice : getMicChoice()
  if (!choice) return open(audio)
  try {
    return await open(withMic(audio, choice.deviceId))
  } catch (error) {
    if (!isMissing(error)) throw error
  }
  if (choice.label) {
    const list = await devices.enumerateDevices().catch(() => [] as MediaDeviceInfo[])
    const same = list.find(device => device.kind === 'audioinput' && device.label === choice.label && device.deviceId !== choice.deviceId)
    if (same) {
      try {
        const stream = await open(withMic(audio, same.deviceId))
        if (options.choice === undefined) setMicChoice({ deviceId: same.deviceId, label: choice.label })
        return stream
      } catch (error) {
        if (!isMissing(error)) throw error
      }
    }
  }
  const stream = await open(audio)
  ;(options.notice ?? noticeOnPage)(`${choice.label || 'The chosen microphone'} is not connected: listening with the system default (Settings > Sound > Microphone).`)
  return stream
}
