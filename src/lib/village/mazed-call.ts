// One Mazed call for the whole village. The side panel and the F screen both show it; neither owns it,
// so opening the desk does not hang up and dial again. The call starts when that resident is focused
// (E, T, click, the agents menu) and ends when the panel and the full screen have both left them.

import { getCameraSnapshot } from '@/lib/camera-bridge'
import { createLipSyncController, registerLipSync, resumeLipSyncContext, unregisterLipSync, type LipSyncController } from '@/lib/lip-sync'
import { getPlayerAvatarPose, PLAYER_AVATAR_LIPSYNC_ID } from '@/lib/player-avatar-runtime'
import { startRealtimeCall, type RealtimeCallHandle } from '@/lib/realtime/call-client'
import { watchCallVisit, type CallVisit } from '@/lib/realtime/call-visit'
import { applyCaption, type RealtimeCallEvent, type RealtimeCallState, type RealtimeCaptionLine } from '@/lib/realtime/events'
import type { RealtimeCallSettings } from '@/lib/realtime/providers'
import { REALTIME_CALL_AGENT_TYPE } from '@/lib/realtime/tool-runner'
import { createWLipSyncLegacyController } from '@/lib/wlipsync-driver'
import { useOasisStore } from '@/store/oasisStore'

import { getVillageAnchors } from '../../components/village/village-actions'
import { villageLipSyncId } from '../../components/village/village-companion'
import { getMazedResidents, mazedInstructions, setMazedCallStatus, type MazedResident } from './mazed-residents'

const SPATIAL_RANGE = 28
const AVATAR_MOUTH_HEIGHT = 1.45
const MIC_LIPSYNC_TUNING = { minVolume: -1.4, maxVolume: -0.45, smoothness: 0.12 }

export interface MazedCallSnapshot {
  activeId: string | null
  state: RealtimeCallState
  detail: string
  listening: boolean
  speaking: boolean
  linesById: Record<string, RealtimeCaptionLine[]>
  /** The owner muted the microphone (a button in the thread). Kept across calls. */
  micMuted: boolean
  /** The owner left the panel, but Mazed is still finishing what it was asked (a tool, a sentence). */
  lingering: boolean
  /** What Mazed sees: the owner's camera, screen, the 3D world, or nothing. Kept across calls. */
  sight: MazedSight
  sightBusy: boolean
  /** The picture Mazed is being sent right now (the preview in the thread). null when nothing is shared. */
  sightStream: MediaStream | null
}

export type MazedSight = 'camera' | 'screen' | 'world' | null

const listeners = new Set<() => void>()
let snap: MazedCallSnapshot = { activeId: null, state: 'idle', detail: '', listening: false, speaking: false, linesById: {}, micMuted: false, lingering: false, sight: null, sightBusy: false, sightStream: null }
let seq = 0
let desired: { id: string; voice: string; role: string } | null = null
/** The resident whose call the owner ended (Hang up, or a reason): only they are not dialled again until Call. */
let blocked: string | null = null
let forceRestart = false
let handle: RealtimeCallHandle | null = null
let abort: AbortController | null = null
let visit: CallVisit | null = null
let voiceGen = 0
let raf = 0
let audio: AudioContext | null = null
let nodes: { source: MediaStreamAudioSourceNode; gain: GainNode; panner: PannerNode } | null = null
let voiceLip: { avatarId: string; ctrl: LipSyncController; shown: LipSyncController } | null = null
let micLip: LipSyncController | null = null
let toolsRunning = 0
/** One per sharing choice; a call's end bumps it too, so a retired call's sharing never clears the next one's busy. */
let sightOp = 0
let lastToolAt = 0
let lingerTimer = 0
let lingerSince = 0
/** After the owner leaves with a task under way, the call stays until no tool has run for this long. */
const LINGER_QUIET_MS = 10_000
/** A tool this recent counts as a task under way (a build often comes in several tool calls). */
const TASK_RECENT_MS = 15_000
/** And never longer than this. */
const LINGER_MAX_MS = 5 * 60_000

/**
 * The mouth: the analyser on Mazed's voice, and when it hears nothing while LiveKit says Mazed is speaking
 * (a remote WebRTC stream can reach Web Audio silent), a plain talking flap so the lips still move.
 */
function withSpeakingFlap(inner: LipSyncController): LipSyncController {
  const flap: LipSyncController = {
    ...inner,
    update() {
      const state = inner.update()
      const level = state.aa + state.oh + state.ee + state.ou + state.ih
      if (level > 0.06 || !snap.speaking) return state
      const t = performance.now() / 1000
      const open = Math.max(0, Math.sin(t * 11.3) * 0.5 + Math.sin(t * 6.7 + 1.3) * 0.35 + 0.15)
      return { aa: open * 0.7, oh: open * 0.35, ee: Math.max(0, Math.sin(t * 4.1)) * 0.2, ou: 0, ih: Math.max(0, Math.sin(t * 9.4 + 2)) * 0.15 }
    },
    get isActive() { return inner.isActive || snap.speaking },
  }
  return flap
}

function publish(partial: Partial<MazedCallSnapshot>): void {
  snap = { ...snap, ...partial }
  for (const listener of listeners) listener()
}

export function getMazedCall(): MazedCallSnapshot {
  return snap
}

export function subscribeMazedCall(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function mazedCallBlocked(id?: string | null): boolean {
  return blocked !== null && (id === undefined || id === blocked)
}

function linesOf(agentId: string): RealtimeCaptionLine[] {
  return snap.linesById[agentId] || []
}

function setLines(agentId: string, lines: RealtimeCaptionLine[]): void {
  if (lines === snap.linesById[agentId]) return
  publish({ linesById: { ...snap.linesById, [agentId]: lines } })
}

function pushLine(agentId: string, line: RealtimeCaptionLine): void {
  setLines(agentId, [...linesOf(agentId), line].slice(-200))
}

function stopHandle(): void {
  abort?.abort()
  abort = null
  try { handle?.stop() } catch { /* already stopped */ }
  handle = null
  sightOp += 1
  if (snap.sightBusy) publish({ sightBusy: false })
}

function detachVoice(): void {
  voiceGen += 1
  if (nodes) {
    try { nodes.source.disconnect() } catch { /* already gone */ }
    try { nodes.gain.disconnect() } catch { /* already gone */ }
    try { nodes.panner.disconnect() } catch { /* already gone */ }
    nodes = null
  }
  if (voiceLip) {
    unregisterLipSync(voiceLip.avatarId, voiceLip.shown)
    voiceLip.ctrl.detach()
    voiceLip = null
  }
}

function detachMic(): void {
  if (!micLip) return
  unregisterLipSync(PLAYER_AVATAR_LIPSYNC_ID, micLip)
  micLip.detach()
  micLip = null
}

function stopPan(): void {
  if (raf) window.cancelAnimationFrame(raf)
  raf = 0
}

function setAudioParam3(node: PannerNode | AudioListener, keys: ['positionX', 'positionY', 'positionZ'] | ['forwardX', 'forwardY', 'forwardZ'], value: [number, number, number]): void {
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

function startPan(agentId: string): void {
  stopPan()
  const tick = () => {
    raf = window.requestAnimationFrame(tick)
    if (!audio || !nodes) return
    const listener = getCameraSnapshot() || (() => {
      const pose = getPlayerAvatarPose()
      return pose ? { position: pose.position, forward: pose.forward } : null
    })()
    if (listener) {
      setAudioParam3(audio.listener, ['positionX', 'positionY', 'positionZ'], listener.position)
      setAudioParam3(audio.listener, ['forwardX', 'forwardY', 'forwardZ'], listener.forward)
    }
    const at = getVillageAnchors()[agentId]
    const mouth: [number, number, number] = at
      ? [at[0], at[1] + AVATAR_MOUTH_HEIGHT, at[2]]
      : listener?.position || [0, AVATAR_MOUTH_HEIGHT, 0]
    setAudioParam3(nodes.panner, ['positionX', 'positionY', 'positionZ'], mouth)
  }
  raf = window.requestAnimationFrame(tick)
}

async function attachVoice(stream: MediaStream | null, agentId: string): Promise<void> {
  detachVoice()
  const gen = voiceGen
  if (!stream || !stream.getAudioTracks().length) return
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!audio || audio.state === 'closed') audio = new AC()
  const ctx = audio
  await ctx.resume().catch(() => {})
  if (gen !== voiceGen || audio !== ctx || ctx.state === 'closed') return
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
  if (snap.lingering) gain.gain.value = 0
  nodes = { source, gain, panner }
  const lipId = villageLipSyncId(agentId)
  const ctrl = createLipSyncController()
  const shown = withSpeakingFlap(ctrl)
  registerLipSync(lipId, shown)
  voiceLip = { avatarId: lipId, ctrl, shown }
  void resumeLipSyncContext().then(() => {
    if (voiceLip?.ctrl === ctrl) ctrl.attachStream(stream)
  }).catch(() => {})
  startPan(agentId)
}

function attachMic(stream: MediaStream | null): void {
  detachMic()
  if (!stream) return
  const ctrl = createWLipSyncLegacyController(MIC_LIPSYNC_TUNING)
  micLip = ctrl
  registerLipSync(PLAYER_AVATAR_LIPSYNC_ID, ctrl)
  void resumeLipSyncContext().then(() => { if (micLip === ctrl) ctrl.attachStream(stream) }).catch(() => {})
}

function onEvent(my: number, agentId: string, event: RealtimeCallEvent): void {
  if (seq !== my) return
  switch (event.type) {
    case 'state':
      publish({ state: event.state, ...(event.detail ? { detail: event.detail } : {}) })
      if (event.state === 'live') setMazedCallStatus(agentId)
      break
    case 'listening':
      publish({ listening: event.on })
      break
    case 'speaking':
      publish({ speaking: event.on })
      break
    case 'interrupted':
      publish({ speaking: false })
      break
    case 'caption':
      setLines(agentId, applyCaption(linesOf(agentId), event, Date.now()))
      break
    case 'error':
      if (event.message === 'Sharing stopped.') publish({ sight: null, sightStream: null })
      if (event.fatal) hangUpMazedCall(event.message)
      else pushLine(agentId, { id: `${Date.now()}-system`, role: 'system', text: event.message, final: true, at: Date.now() })
      break
    default:
      break
  }
}

async function run(resident: MazedResident, my: number): Promise<void> {
  stopHandle()
  detachVoice()
  detachMic()
  visit?.stop()
  const controller = new AbortController()
  abort = controller
  const current = watchCallVisit(useOasisStore, () => {
    if (seq === my) hangUpMazedCall('The call stopped because you left its world.')
  })
  visit = current
  void resumeLipSyncContext().catch(() => {})
  const pose = getPlayerAvatarPose()
  const settings: RealtimeCallSettings = {
    provider: 'mazed',
    mode: 'voice',
    model: 'default',
    voice: resident.voice,
    avatar: 'default',
    quality: 'auto',
    instructions: mazedInstructions(resident),
  }
  try {
    const started = await startRealtimeCall({
      source: 'mazed',
      settings,
      worldId: current.world,
      getWorldId: () => (seq === my ? current.toolWorld() : null),
      agentType: REALTIME_CALL_AGENT_TYPE,
      playerContext: pose ? { avatar: { position: pose.position } } : undefined,
      signal: controller.signal,
      onEvent: event => onEvent(my, resident.id, event),
      onStreams: streams => {
        if (seq !== my) return
        void attachVoice(streams.voice, resident.id)
      },
      onToolStart: call => {
        if (seq !== my) return
        toolsRunning += 1
        lastToolAt = Date.now()
          pushLine(resident.id, {
          id: `${Date.now()}-tool-${call.callId}`,
          role: 'tool',
          text: call.name,
          final: false,
          at: Date.now(),
          toolName: call.name,
          toolState: 'running',
        })
      },
      onToolDone: (call, result) => {
        if (seq !== my) return
        toolsRunning = Math.max(0, toolsRunning - 1)
        lastToolAt = Date.now()
          const id = `:tool-${call.callId}`
        setLines(resident.id, linesOf(resident.id).map(line => line.id.endsWith(id)
          ? { ...line, final: true, toolState: result.ok ? 'done' as const : 'failed' as const, text: `${call.name} · ${(result.durationMs / 1000).toFixed(1)} s${result.ok ? '' : ` · ${String(result.output.error || 'failed')}`}` }
          : line))
      },
    })
    if (seq !== my) {
      started.handle.stop()
      return
    }
    handle = started.handle
    attachMic(started.handle.micStream)
    if (snap.micMuted || snap.lingering) handle.setMicMuted(true)
    if (snap.sight && !snap.lingering) void applySight(snap.sight)
    setMazedCallStatus(resident.id)
  } catch (error) {
    if (seq !== my) return
    const message = error instanceof Error ? error.message : 'The call could not start.'
    setMazedCallStatus(null)
    publish({ state: 'error', detail: message })
    pushLine(resident.id, { id: `${Date.now()}-system`, role: 'system', text: message, final: true, at: Date.now() })
  }
}

/** Start or keep the call for this resident. A voice or role change dials again. An error stays until Try again. */
export function ensureMazedCall(resident: MazedResident): void {
  if (blocked === resident.id) return
  // Another resident: the ended call's block was for the one hung up, not for everybody.
  blocked = null
  if (snap.lingering && desired?.id === resident.id) {
    stopLinger()
    if (nodes) nodes.gain.gain.value = 1
    handle?.setMicMuted(snap.micMuted)
    if (snap.sight) void applySight(snap.sight)
    publish({ lingering: false })
  } else if (snap.lingering) {
    stopLinger()
    publish({ lingering: false })
  }
  const voice = resident.voice
  const role = resident.role || ''
  const same = desired?.id === resident.id && desired.voice === voice && desired.role === role
  if (!forceRestart && same && (snap.state === 'connecting' || snap.state === 'live' || snap.state === 'error')) return
  forceRestart = false
  desired = { id: resident.id, voice, role }
  // A tool still running on the previous call never reports to this one (its events are fenced by seq): counting it
  // would keep this call lingering after the owner leaves.
  toolsRunning = 0
  lastToolAt = 0
  const my = ++seq
  publish({
    activeId: resident.id,
    state: 'connecting',
    detail: '',
    listening: false,
    speaking: false,
    linesById: snap.linesById[resident.id] ? snap.linesById : { ...snap.linesById, [resident.id]: [] },
  })
  setMazedCallStatus(resident.id)
  void run(resident, my)
}

export function retryMazedCall(): void {
  const id = desired?.id || snap.activeId
  if (!id) return
  const resident = getMazedResidents().find(item => item.id === id)
  if (!resident) return
  blocked = null
  forceRestart = true
  ensureMazedCall(resident)
}

function stopLinger(): void {
  if (lingerTimer) window.clearInterval(lingerTimer)
  lingerTimer = 0
}

/**
 * The owner left the panel and the F screen. The microphone goes off at once (Mazed no longer listens), but the
 * call stays until Mazed has been quiet for a while with no tool running, so a tree asked for still gets made.
 */
export function leaveMazedCall(): void {
  if (!handle && snap.state !== 'connecting') { hangUpMazedCall(); return }
  // Dismissed: nobody to finish anything for.
  if (!desired || !getMazedResidents().some(item => item.id === desired?.id)) { hangUpMazedCall(); return }
  if (snap.lingering) return
  // Walked away with nothing asked (no tool running, none just now): the call ends at once.
  if (toolsRunning === 0 && Date.now() - lastToolAt > TASK_RECENT_MS) { hangUpMazedCall(); return }
  handle?.setMicMuted(true)
  // Still finishing a task, but no longer talking to the owner: its voice goes quiet.
  if (nodes) nodes.gain.gain.value = 0
  if (snap.sight) void handle?.setSight?.(null).catch(() => {})
  publish({ sightStream: null })
  lingerSince = Date.now()
  publish({ lingering: true, listening: false })
  stopLinger()
  lingerTimer = window.setInterval(() => {
    const now = Date.now()
    const quiet = toolsRunning === 0 && now - lastToolAt > LINGER_QUIET_MS
    if (quiet || now - lingerSince > LINGER_MAX_MS) hangUpMazedCall()
  }, 1000)
}

/** The owner pressed Hang up: the call ends now and does not dial again until Call (or the panel is opened again). */
export function endMazedCall(): void {
  const id = desired?.id || snap.activeId
  hangUpMazedCall()
  blocked = id
  publish({ activeId: id, state: 'idle', detail: 'ended' })
}

async function applySight(sight: MazedSight): Promise<void> {
  const h = handle
  if (!h?.setSight) return
  const op = ++sightOp
  publish({ sightBusy: true })
  try {
    await h.setSight(sight)
    if (handle === h) publish({ sightStream: sight ? h.videoStream : null })
  } catch (error) {
    const message = error instanceof Error && error.name === 'NotAllowedError' ? 'Sharing was not allowed.' : `Sharing failed: ${error instanceof Error ? error.message : String(error)}`
    if (handle !== h) return
    publish({ sight: null, sightStream: null })
    if (snap.activeId) pushLine(snap.activeId, { id: `${Date.now()}-system`, role: 'system', text: message, final: true, at: Date.now() })
  } finally {
    if (op === sightOp) publish({ sightBusy: false })
  }
}

/** Share the camera, the screen or the world with Mazed (Percept sees it), or stop sharing. Mid-call, no redial. */
export function setMazedSight(sight: MazedSight): void {
  if (sight === snap.sight) return
  publish({ sight })
  if (handle && !snap.lingering) void applySight(sight)
}

export function setMazedMicMuted(muted: boolean): void {
  publish({ micMuted: muted })
  if (!snap.lingering) handle?.setMicMuted(muted)
  if (muted) publish({ listening: false })
}

export function hangUpMazedCall(reason?: string): void {
  stopLinger()
  toolsRunning = 0
  lastToolAt = 0
  if (snap.sightStream) publish({ sightStream: null })
  if (snap.lingering) publish({ lingering: false })
  if (!desired && !handle && snap.state === 'idle' && !snap.activeId && !reason) return
  const keepId = reason ? (desired?.id || snap.activeId) : null
  desired = null
  seq += 1
  if (reason) blocked = keepId
  stopHandle()
  detachVoice()
  detachMic()
  stopPan()
  visit?.stop()
  visit = null
  setMazedCallStatus(null)
  publish({ activeId: keepId, state: reason ? 'error' : 'idle', detail: reason || '', listening: false, speaking: false })
  if (reason && keepId) pushLine(keepId, { id: `${Date.now()}-system`, role: 'system', text: reason, final: true, at: Date.now() })
}

export function sendMazedText(text: string): void {
  const value = text.trim()
  if (!value || !handle || !snap.activeId) return
  handle.sendText(value)
  pushLine(snap.activeId, { id: `${Date.now()}-typed`, role: 'user', text: value, final: true, at: Date.now() })
}

/** Focus left the resident. The next time one is focused, the call may start again. */
export function clearMazedCallBlock(): void {
  blocked = null
}
