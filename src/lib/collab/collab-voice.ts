'use client'

/**
 * A server wake starts listening only. Joining and retrying playback never open a device.
 * Subscription permissions stay closed until an explicit, separately authorised publication.
 * Remote microphone audio plays through removable audio elements and is tapped read-only for
 * lip-sync via lib/lip-sync.ts (analyser only, never routed to audio output).
 */
import { followRoomVolume } from './room-voice-volume'
import { loadLivekitClient } from '../realtime/livekit-loader'
import {
  createLipSyncController,
  lipSyncContextRunning,
  registerLipSync,
  resumeLipSyncContext,
  unregisterLipSync,
} from '../lip-sync'
import { onEachSoundGesture } from '../media/speaker-playback'
import { PLAYER_AVATAR_LIPSYNC_ID } from '../player-avatar-runtime'
import type { CollabTalk, CollabVoiceRefusedWhy, CollabVoiceOffWhy, CollabVoiceToken } from '../../../packages/oasis-room-server/src/collab-sanitize'

/** Lip-sync registry key for a remote collab seat (matches RemoteVRMAvatar `cacheKey = player.sessionId`). */
export function collabVoiceLipSyncId(sid: string): string {
  return `collab-voice:${sid}`
}

/** A seat as the voice module needs it (collab-client's CollabSeat has these and more).
 *  `voiceIdentity` is `sid.nonce` while the seat is in voice, `null` when out of voice, or `undefined` on legacy M2 servers. */
export interface CollabVoiceSeat { sid: string; host: boolean; ghost: boolean; name?: string; voiceReady?: boolean; muted?: boolean; listenOnly?: boolean; voiceIdentity?: string | null }

/** Extract the seat sid from a LiveKit participant identity (`sid` or `sid.nonce`). */
export function collabVoiceSidFromIdentity(identity: string): string {
  if (typeof identity !== 'string') return ''
  const dot = identity.indexOf('.')
  return dot >= 0 ? identity.slice(0, dot) : identity
}

/** Condition B: may this page hear `identity`? A current seat, not a ghost, matching its exact active voiceIdentity when reported (null = not in voice), and let through by MY talk switch. */
export function collabMayHear(identity: string, seats: readonly CollabVoiceSeat[], talk: CollabTalk): boolean {
  if (talk === 'none' || typeof identity !== 'string' || !identity) return false
  const sid = collabVoiceSidFromIdentity(identity)
  const seat = seats.find(entry => entry.sid === sid)
  if (!seat || seat.ghost || seat.listenOnly || seat.muted) return false
  if (seat.voiceIdentity === null) return false
  if (typeof seat.voiceIdentity === 'string' && seat.voiceIdentity !== identity) return false
  return talk === 'all' || (talk === 'host' && seat.host)
}

// The small part of livekit-client this module uses (it is loaded from public/vendor, never imported).
export interface CollabVoiceTrackPermission { participantIdentity: string; allowAll: boolean }
export interface CollabVoiceRemoteTrack { kind: string; mediaStreamTrack: MediaStreamTrack }
export interface CollabVoiceRemotePublication {
  trackSid: string
  kind: string
  source?: string
  setSubscribed(subscribed: boolean): void
}
export interface CollabVoiceRemoteParticipant { identity: string; trackPublications: Map<string, CollabVoiceRemotePublication> }
export interface CollabVoiceLocalTrack { mediaStreamTrack: MediaStreamTrack; replaceTrack(track: MediaStreamTrack, userProvided?: boolean): Promise<unknown>; stop(): void }
export interface CollabVoiceLocalParticipant {
  readonly isSpeaking?: boolean
  setTrackSubscriptionPermissions(allParticipantsAllowed: boolean, participantTrackPermissions?: CollabVoiceTrackPermission[]): void
  publishTrack(track: CollabVoiceLocalTrack, options?: Record<string, unknown>): Promise<unknown>
}
export interface CollabVoiceRoom {
  readonly canPlaybackAudio?: boolean
  startAudio?(): Promise<void>
  localParticipant: CollabVoiceLocalParticipant
  remoteParticipants: Map<string, CollabVoiceRemoteParticipant>
  connect(url: string, token: string, options?: Record<string, unknown>): Promise<void>
  disconnect(stopTracks?: boolean): Promise<void>
  on(event: string, listener: (...args: never[]) => void): unknown
}
export interface CollabVoiceLib {
  Room: new (options?: Record<string, unknown>) => CollabVoiceRoom
  LocalAudioTrack: new (track: MediaStreamTrack, constraints?: undefined, userProvidedTrack?: boolean) => CollabVoiceLocalTrack
  Track: { Source: { Microphone: string } }
}

export type CollabVoiceState = 'off' | 'joining' | 'on' | 'error'

export interface CollabVoiceLipTap {
  readonly active: boolean
  stop(): void
}

export interface CollabVoiceDeps {
  load: () => Promise<CollabVoiceLib>
  /** The one getUserMedia of this module: the mic, audio only. */
  getMic: (constraints: MediaStreamConstraints) => Promise<MediaStream>
  /** Keep each element for a direct, user-activated retry. */
  play: (track: MediaStreamTrack) => VoicePlayer
  /** Read-only lip-sync analyser tap (never routed to audio output); safe no-op for non-audio/mock tracks. */
  lipSync?: (registryId: string, track: MediaStreamTrack) => CollabVoiceLipTap
  probe: () => Promise<void>
  /** This page's clock, for a token's age since it came (never compared with the room server's clock). */
  now: () => number
}

export interface TalkStatus {
  phase: 'idle' | 'connecting' | 'live'
  locked: boolean
  waiting: number
  delayMs?: number
  line?: string
}

export interface CollabVoiceOptions {
  sendWake: () => void
  onSpeakers?: (names: string[]) => void
  onTalk?: (status: TalkStatus) => void
  /** The room server's latest seats (the players list), besides this page. */
  seats: () => readonly CollabVoiceSeat[]
  /** This seat's "who can talk to me". */
  talk: () => CollabTalk
  /** Asks the room server for a token (on) or leaves voice (off). */
  ask: (on: boolean) => void
  ready: () => void
  canTalk: () => boolean
  onState: (state: CollabVoiceState, line: string | null) => void
}

/** Tokens last 2 minutes and are only for joining: one that waited longer than this (a slow SDK load) is not used. */
export const COLLAB_VOICE_TOKEN_FRESH_MS = 90_000
export const TAP_TO_HEAR = 'Tap to hear'
export const COLLAB_VOICE_MIC: MediaStreamConstraints = {
  audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  video: false,
}
/** Room options: remote audio plays through elements with webAudioMix off (lip-sync uses a separate read-only analyser tap, never routed to output). */
export const COLLAB_VOICE_ROOM_OPTIONS: Readonly<Record<string, unknown>> = Object.freeze({
  reconnectPolicy: { nextRetryDelayInMs: () => null },
  webAudioMix: false,
  adaptiveStream: false,
  dynacast: false,
  stopLocalTrackOnUnpublish: true,
  disconnectOnPageLeave: true,
})

interface VoicePlayer { start(): Promise<void>; stop(): void }

// With no remote tracks yet, the SDK can report audio enabled before the browser
// has allowed even one unmuted play(). Try a few silent PCM samples first.
async function probePlayback(): Promise<void> {
  const audio = document.createElement('audio')
  audio.src = 'data:audio/wav;base64,UklGRiwAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQgAAACAgICAgICAgA=='
  try { await audio.play() } finally { audio.pause() }
}

function playInElement(track: MediaStreamTrack): VoicePlayer {
  const element = document.createElement('audio')
  const unfollow = followRoomVolume(element)
  element.dataset.oasisCollabVoice = '1'
  element.style.display = 'none'
  element.srcObject = new MediaStream([track])
  document.body.appendChild(element)
  return {
    start: () => element.play(),
    stop() {
      unfollow()
      element.pause()
      element.srcObject = null
      element.remove()
    },
  }
}

/** Read-only lip-sync tap on a live audio track (source -> analyser only, never output destination). */
function tapTrackLipSync(registryId: string, track: MediaStreamTrack): CollabVoiceLipTap {
  if (!registryId || !track || typeof track !== 'object' || track.kind !== 'audio' || typeof MediaStream === 'undefined') {
    return { active: false, stop() {} }
  }
  let stopped = false
  const ctrl = createLipSyncController()
  try {
    ctrl.attachStream(new MediaStream([track]))
  } catch {
    return { active: false, stop() {} }
  }
  if (!ctrl.isActive) return { active: false, stop() {} }
  registerLipSync(registryId, ctrl)

  const onEnded = () => { stop() }
  const stop = () => {
    if (stopped) return
    stopped = true
    try { track.removeEventListener?.('ended', onEnded) } catch { /* gone */ }
    unregisterLipSync(registryId, ctrl)
    if (ctrl.isActive) ctrl.detach()
  }
  try { track.addEventListener?.('ended', onEnded, { once: true }) } catch { /* mock track */ }
  if (track.readyState === 'ended') {
    stop()
    return { active: false, stop() {} }
  }
  return {
    get active() { return !stopped && ctrl.isActive },
    stop,
  }
}

export function defaultCollabVoiceDeps(): CollabVoiceDeps {
  return {
    load: () => loadLivekitClient() as unknown as Promise<CollabVoiceLib>,
    getMic: constraints => navigator.mediaDevices.getUserMedia(constraints),
    play: playInElement,
    lipSync: tapTrackLipSync,
    probe: probePlayback,
    now: () => Date.now(),
  }
}

export interface TalkHold {
  release(): void
  lockHeld(): void
  cancel(): void
}

export interface CollabVoiceCall {
  wake(): void
  retryPlayback(): void
  press(): TalkHold | undefined
  release(): void
  lock(): void
  cancel(): void
  /** Off leaves. On can only retry playback of an already awake room. */
  want(on: boolean): void
  /** A cleaned {t:'voice'}: join, rejoin, or move to the room's new LiveKit room. */
  token(token: CollabVoiceToken): void
  /** A cleaned {t:'voice-allow'}. */
  allow(sids: string[]): void
  /** The room server took this seat out of voice (or this page turned ghost). */
  refused(why: CollabVoiceRefusedWhy): void
  off(why: CollabVoiceOffWhy): void
  /** Seats or this seat's talk switch changed: check every subscription and the mic's permission again. */
  refresh(): void
  dispose(): void
}

const FAILED = "Voice can't connect right now."
function reasonLine(why: CollabVoiceOffWhy | CollabVoiceRefusedWhy) {
  switch (why) {
    case 'used-up': return 'Voice is used up for this month'
    case 'day-used': return 'Voice is used up in this world for today'
    case 'listen-only': return 'You can listen only.'
    case 'ghost': return 'Voice is off while you are a ghost.'
    case 'unavailable': return FAILED
    default: return null
  }
}

// SDK messages can contain URLs or credentials. Keep only the phase and numeric diagnostics.
function reportFailure(phase: string, error: unknown) {
  const x = (error && typeof error === 'object' ? error : {}) as Record<string, unknown>
  const number = (n: unknown) => typeof n === 'number' && Number.isFinite(n) ? n : undefined
  console.warn('[room voice]', phase, { status: number(x.status) ?? number(x.code),
    reason: number(error) ?? number(x.reason) })
}

/** The calls of this page that are joining or in a room, from the join until everything is torn down. */
const callsUp = new Set<object>()
/** Is room voice still in this page, whatever the session already says? (The agent mic fence asks.) */
export function collabVoiceCallUp(): boolean {
  return callsUp.size > 0
}

export function createCollabVoiceCall(options: CollabVoiceOptions, deps: CollabVoiceDeps = defaultCollabVoiceDeps()): CollabVoiceCall {
  let wanted = false
  let rejoin = false
  let connectionTimer: ReturnType<typeof setTimeout> | undefined
  let disposed = false
  const self = {}
  /** Bumped by every join and leave: an older join's awaits stop where they are. */
  let gen = 0
  let lib: CollabVoiceLib | null = null
  let room: CollabVoiceRoom | null = null
  let roomName: string | null = null
  let joining = false
  let published = false
  let mic: CollabVoiceLocalTrack | null = null
  let micStream: MediaStream | null = null
  let allowSids: string[] = []
  let receivedAllow = false
  /** Remote mic tracks this page subscribed to, and what stops each one's element and read-only lip-sync tap. */
  const subscribed = new Set<string>()
  const playing = new Map<string, VoicePlayer>()
  const remoteLip = new Map<string, { sid: string; tap: CollabVoiceLipTap }>()
  let localLip: CollabVoiceLipTap | null = null
  let stopLipGestureWait: (() => void) | null = null
  const tapLip = deps.lipSync ?? tapTrackLipSync
  const stopLipGestureResume = () => {
    stopLipGestureWait?.()
    stopLipGestureWait = null
  }
  const hasActiveLipTap = () => {
    if (localLip?.active) return true
    for (const entry of remoteLip.values()) if (entry.tap.active) return true
    return false
  }
  const resumeLipOnGesture = () => {
    void resumeLipSyncContext().then(() => {
      if (lipSyncContextRunning()) stopLipGestureResume()
    })
  }
  const ensureLipGestureResume = () => {
    if (typeof window === 'undefined' || lipSyncContextRunning() || stopLipGestureWait) return
    stopLipGestureWait = onEachSoundGesture(window, resumeLipOnGesture)
  }
  const pending = new Set<VoicePlayer>()
  const blocked = new Set<VoicePlayer>()
  let audio: 'checking' | 'blocked' | 'allowed' = 'checking'
  let readySent = false
  let speak = false
  let micEpoch = 0
  let publishing = false
  let active = false
  let held = false
  let locked = false
  let pressAt = 0
  let liveAt: number | undefined
  let lastWake = -Infinity
  let waitTimer: ReturnType<typeof setTimeout> | undefined
  let heartbeat: ReturnType<typeof setInterval> | undefined

  const updateTalk = (line?: string) => {
    if (!held && !locked) return
    const waiting = options.seats().filter(seat => !seat.ghost && !seat.voiceReady &&
      (!receivedAllow || !seat.voiceIdentity || allowSids.includes(seat.voiceIdentity) || allowSids.includes(seat.sid))).length
    const elapsed = deps.now() - pressAt
    if (active && published && liveAt === undefined && (!waiting || elapsed >= 8000)) liveAt = elapsed
    options.onTalk?.({ phase: liveAt === undefined ? 'connecting' : 'live', locked, waiting, delayMs: liveAt, line })
  }

  const sendWake = () => {
    const now = deps.now()
    if (now - lastWake < 60_000) return
    lastWake = now
    options.sendWake()
  }

  const state = (next: CollabVoiceState, line: string | null = null) => { if (!disposed) options.onState(next, line) }

  const mayHear = (identity: string) => collabMayHear(identity, options.seats(), options.talk())

  /** Condition A's open step (Hacker option a): only after publish, only current non-ghost seats in allowSids.
   *  Supports both exact `sid.nonce` entries and bare `sid` entries mapped onto active voiceIdentity / remote participants. */
  const applyAllow = () => {
    if (!room || !published || !active) return
    const seats = options.seats()
    const identities = new Set<string>()
    for (const raw of allowSids) {
      if (typeof raw !== 'string' || !raw) continue
      const sid = collabVoiceSidFromIdentity(raw)
      const seat = seats.find(entry => entry.sid === sid && !entry.ghost)
      if (!seat || seat.voiceIdentity === null) continue
      if (raw.includes('.')) {
        if (seat.voiceIdentity === undefined || seat.voiceIdentity === raw) identities.add(raw)
      } else if (typeof seat.voiceIdentity === 'string') {
        identities.add(seat.voiceIdentity)
      } else {
        let matchedRemote = false
        for (const remote of room.remoteParticipants.values()) {
          if (collabVoiceSidFromIdentity(remote.identity) === sid) {
            identities.add(remote.identity)
            matchedRemote = true
          }
        }
        if (!matchedRemote) identities.add(sid)
      }
    }
    room.localParticipant.setTrackSubscriptionPermissions(
      false,
      [...identities].map(participantIdentity => ({ participantIdentity, allowAll: true })),
    )
  }

  const checkReady = () => {
    if (!room || joining || disposed || !wanted) return
    if (audio === 'blocked' || blocked.size || room.canPlaybackAudio === false) {
      state('joining', TAP_TO_HEAR)
    } else if (audio === 'allowed' && !pending.size) {
      state('on')
      if (!readySent) {
        readySent = true
        options.ready()
      }
    }
  }

  const start = async (player: VoicePlayer) => {
    pending.add(player)
    blocked.delete(player)
    try { await player.start() } catch {
      if (pending.has(player)) blocked.add(player)
    }
    if (pending.delete(player)) checkReady()
  }

  const checkAudio = async (r: CollabVoiceRoom, retry = false) => {
    audio = 'checking'
    if (retry) for (const player of [...blocked]) void start(player)
    try {
      await Promise.all([deps.probe(), r.canPlaybackAudio === false ? r.startAudio?.() : undefined])
      if (room !== r) return
      audio = r.canPlaybackAudio === false ? 'blocked' : 'allowed'
    } catch {
      if (room !== r) return
      audio = 'blocked'
    }
    checkReady()
  }

  const retryPlayback = () => {
    if (hasActiveLipTap()) resumeLipOnGesture()
    if (room && !joining && audio !== 'checking') void checkAudio(room, true)
  }

  const stopPlaying = (trackSid: string) => {
    const lipEntry = remoteLip.get(trackSid)
    if (lipEntry) {
      remoteLip.delete(trackSid)
      lipEntry.tap.stop()
      if (!hasActiveLipTap()) stopLipGestureResume()
    }
    const player = playing.get(trackSid)
    if (!player) return
    playing.delete(trackSid)
    pending.delete(player)
    blocked.delete(player)
    player.stop()
    checkReady()
  }

  /** Condition B for one remote publication: subscribe only a current, allowed seat's mic; drop anything else. */
  const decide = (participant: CollabVoiceRemoteParticipant, publication: CollabVoiceRemotePublication) => {
    const ok = publication.kind === 'audio'
      && lib !== null && publication.source === lib.Track.Source.Microphone
      && mayHear(participant.identity)
    if (ok && !subscribed.has(publication.trackSid)) {
      subscribed.add(publication.trackSid)
      publication.setSubscribed(true)
    } else if (!ok && subscribed.has(publication.trackSid)) {
      subscribed.delete(publication.trackSid)
      publication.setSubscribed(false)
    }
    if (!ok) stopPlaying(publication.trackSid)
  }

  let speakers: string[] = []
  const reportSpeakers = () => {
    const names = speakers.filter(mayHear).map(identity =>
      options.seats().find(seat => seat.sid === collabVoiceSidFromIdentity(identity))?.name || 'Someone')
    options.onSpeakers?.(names)
  }

  const refreshAll = () => {
    if (speakers.length) reportSpeakers()
    if (!room) return
    applyAllow()
    for (const participant of room.remoteParticipants.values()) {
      for (const publication of participant.trackPublications.values()) decide(participant, publication)
    }
  }

  // The SDK wrapper stays published between presses. Only its user-provided
  // device track is stopped, so the next press can replace it without renegotiation.
  const cancel = (line?: string) => {
    micEpoch++
    held = locked = active = false
    clearTimeout(waitTimer)
    clearInterval(heartbeat)
    for (const track of micStream?.getTracks() ?? []) { try { track.stop() } catch { /* gone */ } }
    micStream = null
    if (published) {
      try { room?.localParticipant.setTrackSubscriptionPermissions(false, []) } catch { /* disconnected */ }
    }
    try { localLip?.stop() } catch { /* ignore */ }
    localLip = null
    if (!hasActiveLipTap()) stopLipGestureResume()
    options.onTalk?.({ phase: 'idle', locked: false, waiting: 0, line })
  }

  const publishMic = async () => {
    const r = room
    if (!r || joining || !lib || publishing || active || (!held && !locked)) return
    if (!speak || !options.canTalk()) { cancel('You can listen only.'); return }
    publishing = true
    const epoch = micEpoch
    try {
      const stream = await deps.getMic(COLLAB_VOICE_MIC)
      if (epoch !== micEpoch || !speak || !options.canTalk()) {
        for (const track of stream.getTracks()) track.stop()
        return
      }
      micStream = stream
      const track = stream.getAudioTracks()[0]
      if (!track || track.readyState === 'ended') throw new Error('no microphone track')
      track.addEventListener?.('ended', () => { if (epoch === micEpoch) cancel() }, { once: true })
      if (published && mic) {
        await mic.replaceTrack(track, true)
      } else {
        mic = new lib.LocalAudioTrack(track, undefined, true)
        await r.localParticipant.publishTrack(mic, {
          source: lib.Track.Source.Microphone, name: 'mic', dtx: true,
          audioPreset: { maxBitrate: 24_000, priority: 'high' },
        })
        if (room !== r) return
        published = true
      }
      if (epoch !== micEpoch) return
      if (!speak || !options.canTalk() || track.readyState !== 'live') { cancel(); return }
      active = true
      localLip?.stop()
      localLip = tapLip(PLAYER_AVATAR_LIPSYNC_ID, track)
      if (localLip.active) ensureLipGestureResume()
      applyAllow()
      updateTalk()
    } catch {
      if (epoch === micEpoch) cancel('The microphone could not start.')
    } finally {
      if (room === r) {
        publishing = false
        if (epoch !== micEpoch && (held || locked)) void publishMic()
      }
    }
  }

  const lockHeld = () => {
    if (held) { locked = true; held = false; updateTalk() }
  }

  const press = (): TalkHold | undefined => {
    if (disposed || held || locked) return
    if (!options.canTalk() || (room && !speak)) { cancel('You can listen only.'); return }
    resumeLipOnGesture()
    const epoch = micEpoch
    held = true
    pressAt = deps.now()
    liveAt = undefined
    updateTalk()
    waitTimer = setTimeout(() => updateTalk(), 8000)
    heartbeat = setInterval(() => {
      if (held || (locked && active && room?.localParticipant.isSpeaking)) sendWake()
    }, 1000)
    sendWake()
    if (rejoin && !wanted) {
      rejoin = false
      wanted = true
      options.ask(true)
    }
    if (!room && !joining) armTimeout()
    void publishMic()
    // Only the accepted gesture owns this hold. Late events after a refusal,
    // blur or room change must never act on the following press.
    return {
      release() { if (epoch === micEpoch && held) cancel() },
      lockHeld() { if (epoch === micEpoch) lockHeld() },
      cancel() { if (epoch === micEpoch) cancel() },
    }
  }

  const leave = (keepPress = false) => {
    clearTimeout(connectionTimer)
    gen += 1
    joining = false
    readySent = false
    speak = false
    audio = 'checking'
    receivedAllow = false
    allowSids = []
    if (!keepPress) cancel()
    else {
      localLip?.stop()
      localLip = null
    }
    publishing = published = false
    try { mic?.stop() } catch { /* stopped */ }
    mic = null
    const was = room
    room = null
    for (const trackSid of [...playing.keys()]) stopPlaying(trackSid)
    for (const entry of remoteLip.values()) entry.tap.stop()
    remoteLip.clear()
    stopLipGestureResume()
    // Only now is the room's sound gone: the agent microphones may open again (Hacker 1856).
    callsUp.delete(self)
    subscribed.clear()
    speakers = []
    reportSpeakers()
    roomName = null
    if (was) void was.disconnect(true).catch(() => { /* gone already */ })
  }

  const fail = (phase: string, error: unknown) => {
    reportFailure(phase, error)
    rejoin = wanted
    leave()
    wanted = false
    lastWake = -Infinity
    options.ask(false)
    state('error', FAILED)
    options.onTalk?.({ phase: 'idle', locked: false, waiting: 0, line: FAILED })
  }

  const armTimeout = () => {
    clearTimeout(connectionTimer)
    connectionTimer = setTimeout(() => fail('timeout', undefined), 15000)
  }

  const join = async (token: CollabVoiceToken) => {
    leave(!room && !joining)
    armTimeout()
    const my = gen
    const cameAt = deps.now()
    joining = true
    callsUp.add(self)
    speak = token.speak === true
    if (!speak && (held || locked)) cancel('You can listen only.')
    state('joining')
    roomName = token.room
    const stale = () => my !== gen || disposed || !wanted
    try {
      const loaded = await deps.load()
      if (stale()) return
      lib = loaded
      if (deps.now() - cameAt > COLLAB_VOICE_TOKEN_FRESH_MS) throw new Error('old token')
      const joined = new lib.Room({ ...COLLAB_VOICE_ROOM_OPTIONS })
      // Condition A: nobody may subscribe, from before the join.
      joined.localParticipant.setTrackSubscriptionPermissions(false, [])
      room = joined
      const r = joined
      r.on('activeSpeakersChanged', ((people: { identity: string }[]) => {
        if (room !== r) return
        speakers = people.map(person => person.identity)
        reportSpeakers()
      }) as never)
      r.on('trackPublished', ((publication: CollabVoiceRemotePublication, participant: CollabVoiceRemoteParticipant) => {
        if (room === r) decide(participant, publication)
      }) as never)
      r.on('participantConnected', ((participant: CollabVoiceRemoteParticipant) => {
        if (room !== r) return
        applyAllow()
        for (const publication of participant.trackPublications.values()) decide(participant, publication)
      }) as never)
      r.on('trackSubscribed', ((track: CollabVoiceRemoteTrack, publication: CollabVoiceRemotePublication, participant: CollabVoiceRemoteParticipant) => {
        if (room !== r) return
        // Second line of condition B: whatever LiveKit subscribed, only a current, allowed seat's mic plays.
        if (track.kind !== 'audio' || publication.source !== lib?.Track.Source.Microphone || !subscribed.has(publication.trackSid) || !mayHear(participant.identity)) {
          subscribed.delete(publication.trackSid)
          publication.setSubscribed(false)
          stopPlaying(publication.trackSid)
          return
        }
        if (!playing.has(publication.trackSid)) {
          const player = deps.play(track.mediaStreamTrack)
          playing.set(publication.trackSid, player)
          const sid = collabVoiceSidFromIdentity(participant.identity)
          if (sid) {
            const tap = tapLip(collabVoiceLipSyncId(sid), track.mediaStreamTrack)
            remoteLip.set(publication.trackSid, { sid, tap })
            if (tap.active) ensureLipGestureResume()
          }
          void start(player)
        }
      }) as never)
      r.on('trackUnsubscribed', ((_track: CollabVoiceRemoteTrack, publication: CollabVoiceRemotePublication) => {
        if (room !== r) return
        // A release can temporarily revoke permission for the same publication.
        // Keep local intent until mute, removal or unpublish. Every return still
        // checks the current seat and its permission before starting playback.
        stopPlaying(publication.trackSid)
      }) as never)
      r.on('trackUnpublished', ((publication: CollabVoiceRemotePublication) => {
        if (room !== r) return
        subscribed.delete(publication.trackSid)
        stopPlaying(publication.trackSid)
      }) as never)
      r.on('participantDisconnected', ((participant: CollabVoiceRemoteParticipant) => {
        if (room !== r) return
        for (const publication of participant.trackPublications.values()) {
          subscribed.delete(publication.trackSid)
          stopPlaying(publication.trackSid)
        }
        const sid = collabVoiceSidFromIdentity(participant.identity)
        if (sid) {
          for (const [trackSid, entry] of [...remoteLip.entries()]) {
            if (entry.sid === sid) stopPlaying(trackSid)
          }
        }
      }) as never)
      r.on('audioPlaybackChanged', (() => {
        if (room !== r || joining) return
        if (r.canPlaybackAudio === false) audio = 'blocked'
        checkReady()
      }) as never)
      r.on('disconnected', ((reason: unknown) => {
        if (room === r) fail('disconnected', reason)
      }) as never)

      await r.connect(token.url, token.token, { autoSubscribe: false })
      if (stale()) { if (room === r) leave(); else void r.disconnect(true).catch(() => {}); return }
      // Condition A again now that it reaches the server (LiveKit sends it on its own only after a reconnect).
      r.localParticipant.setTrackSubscriptionPermissions(false, [])
      clearTimeout(connectionTimer)
      joining = false
      refreshAll()
      void publishMic()
      await checkAudio(r)
    } catch (error) {
      if (my === gen) fail('join', error)
    }
  }

  return {
    wake() {
      if (disposed || wanted) return
      rejoin = false
      armTimeout()
      wanted = true
      state('joining')
      options.ask(true)
    },
    retryPlayback,
    press,
    release() {
      if (!held) return
      held = false
      if (!locked) cancel()
    },
    lock() {
      if (locked) { cancel(); return }
      press()?.lockHeld()
    },
    cancel,
    want(on) {
      if (disposed) return
      if (on) { retryPlayback(); return }
      if (!wanted && !room) return
      wanted = false
      leave()
      options.ask(false)
      state('off')
    },
    token(token) {
      if (disposed || !wanted) return
      // The same LiveKit room while joined or joining: a late duplicate (LiveKit keeps a joined seat's own token fresh);
      // a new one: the room moved.
      if (token.room === roomName && (room || joining)) {
        speak = token.speak === true
        if (!speak && (held || locked)) cancel('You can listen only.')
        return
      }
      void join(token)
    },
    allow(sids) {
      receivedAllow = true
      allowSids = sids.slice()
      updateTalk()
      applyAllow()
    },
    refused(why) {
      if (disposed) return
      console.warn('[room voice] refused', why)
      // Refused before a token: nothing was joined, so the page says so, or the agent microphones stay shut (Hacker 1856).
      if (!room && !joining) { clearTimeout(connectionTimer); wanted = false; rejoin = false; state('off', reasonLine(why)) }
      lastWake = -Infinity
      // An existing listener or a live publication is untouched by a refused wake.
      if (active || publishing) updateTalk(reasonLine(why)!)
      else cancel(reasonLine(why)!)
    },
    off(why) {
      if (disposed) return
      lastWake = -Infinity
      rejoin = false
      const was = wanted || room !== null
      wanted = false
      leave()
      if (!was && why === 'off') return
      const line = reasonLine(why)
      state('off', line)
      if (line) options.onTalk?.({ phase: 'idle', locked: false, waiting: 0, line })
    },
    refresh() {
      if (!options.canTalk() && (held || locked)) cancel('You can listen only.')
      updateTalk()
      refreshAll()
    },
    dispose() {
      if (disposed) return
      wanted = false
      leave()
      disposed = true
    },
  }
}

export function watchVoiceFocus(call: Pick<CollabVoiceCall, 'cancel'>) {
  const close = () => call.cancel()
  const visibility = () => { if (document.hidden) close() }
  window.addEventListener('blur', close)
  window.addEventListener('pagehide', close)
  document.addEventListener('visibilitychange', visibility)
  return () => {
    window.removeEventListener('blur', close)
    window.removeEventListener('pagehide', close)
    document.removeEventListener('visibilitychange', visibility)
  }
}
