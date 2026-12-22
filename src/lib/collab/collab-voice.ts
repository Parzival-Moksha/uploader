'use client'

/**
 * 8B voice, the page's side (Hacker's spec, 19 Dec, and his two conditions on the hub's side, 3ccf71d1).
 *
 * The room server hands this seat a LiveKit token over the room socket ({t:'voice'}, cleaned in collab-client) and the
 * seats that may hear its mic ({t:'voice-allow'}). This module joins that LiveKit room with the mic and nothing else.
 *
 * - Publisher, closed before open (condition A): the mic's subscribe permission is set to nobody before the room is
 *   joined and again once it is joined, before the mic is published; only after the publish does voice-allow open it,
 *   and then only to seats the room server named that are also current seats here. LiveKit's default lets everyone in
 *   the room subscribe; that default never holds for a moment here.
 * - Receiver, its own switch (condition B): the room is joined with autoSubscribe off. A track is subscribed only when
 *   its sender is a current seat in the room server's latest players list, not a ghost, and allowed by THIS seat's
 *   "who can talk to me" (all, host only, nobody); every change of seats or switch is checked again at once and a
 *   track that no longer passes is unsubscribed. A sender's own permissions are never trusted: a changed page can skip
 *   condition A, and a seat that left still holds a token for up to 2 minutes.
 * - Tokens (2 minutes) are only for joining: LiveKit refreshes a connected seat's own token, so there is no renewal.
 *   A token that waited past COLLAB_VOICE_TOKEN_FRESH_MS for the mic grant is not used: the page asks for a fresh one.
 * - Only the microphone is published (echoCancellation on): never an agent's voice, never another track.
 * - Each remote mic plays through its own hidden <audio> element and nowhere else: no AudioContext, MediaRecorder or
 *   AudioWorklet here (Room is made with webAudioMix off), nothing written anywhere, nothing handed to an agent.
 * - A peer never gets here (the room server offers no voice to a peer, and collab-client drops voice lines for one).
 *
 * Every outside piece comes in through deps, so the tests run it with a fake LiveKit.
 */
import { loadLivekitClient } from '../realtime/livekit-loader'
import type { CollabTalk, CollabVoiceOffWhy, CollabVoiceToken } from '../../../packages/oasis-room-server/src/collab-sanitize'

/** A seat as the voice module needs it (collab-client's CollabSeat has these and more).
 *  `voiceIdentity` is `sid.nonce` while the seat is in voice, `null` when out of voice, or `undefined` on legacy M2 servers. */
export interface CollabVoiceSeat { sid: string; host: boolean; ghost: boolean; voiceIdentity?: string | null }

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
  if (!seat || seat.ghost) return false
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
export interface CollabVoiceLocalTrack { mediaStreamTrack: MediaStreamTrack; stop(): void }
export interface CollabVoiceLocalParticipant {
  setTrackSubscriptionPermissions(allParticipantsAllowed: boolean, participantTrackPermissions?: CollabVoiceTrackPermission[]): void
  publishTrack(track: CollabVoiceLocalTrack, options?: Record<string, unknown>): Promise<unknown>
}
export interface CollabVoiceRoom {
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

export interface CollabVoiceDeps {
  load: () => Promise<CollabVoiceLib>
  /** The one getUserMedia of this module: the mic, audio only. */
  getMic: (constraints: MediaStreamConstraints) => Promise<MediaStream>
  /** Plays one remote mic; returns what stops it. */
  play: (track: MediaStreamTrack) => () => void
  setTimer: (run: () => void, ms: number) => unknown
  clearTimer: (timer: unknown) => void
  /** This page's clock, for a token's age since it came (never compared with the room server's clock). */
  now: () => number
}

export interface CollabVoiceOptions {
  /** The room server's latest seats (the players list), besides this page. */
  seats: () => readonly CollabVoiceSeat[]
  /** This seat's "who can talk to me". */
  talk: () => CollabTalk
  /** Asks the room server for a token (on) or leaves voice (off). */
  ask: (on: boolean) => void
  onState: (state: CollabVoiceState, line: string | null) => void
}

/** Tokens last 2 minutes and are only for joining: one that waited longer than this (a slow mic grant) is not used. */
export const COLLAB_VOICE_TOKEN_FRESH_MS = 90_000
/** After LiveKit drops, ask again only past the room server's 5 s token gap. */
export const COLLAB_VOICE_RETRY_MS = 6_000
export const COLLAB_VOICE_MIC: MediaStreamConstraints = {
  audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  video: false,
}
/** Room options: remote audio plays through elements, never a Web Audio graph of ours. */
export const COLLAB_VOICE_ROOM_OPTIONS: Readonly<Record<string, unknown>> = Object.freeze({
  webAudioMix: false,
  adaptiveStream: false,
  dynacast: false,
  stopLocalTrackOnUnpublish: true,
  disconnectOnPageLeave: true,
})

function playInElement(track: MediaStreamTrack): () => void {
  const element = document.createElement('audio')
  element.autoplay = true
  element.dataset.oasisCollabVoice = '1'
  element.style.display = 'none'
  element.srcObject = new MediaStream([track])
  document.body.appendChild(element)
  void element.play?.()?.catch?.(() => { /* the browser waits for a gesture; the Voice press was one */ })
  return () => {
    try { element.pause() } catch { /* gone */ }
    element.srcObject = null
    element.remove()
  }
}

export function defaultCollabVoiceDeps(): CollabVoiceDeps {
  return {
    load: () => loadLivekitClient() as unknown as Promise<CollabVoiceLib>,
    getMic: constraints => navigator.mediaDevices.getUserMedia(constraints),
    play: playInElement,
    setTimer: (run, ms) => window.setTimeout(run, ms),
    clearTimer: timer => window.clearTimeout(timer as number),
    now: () => Date.now(),
  }
}

export interface CollabVoiceCall {
  /** The person pressed Voice on or off. */
  want(on: boolean): void
  /** A cleaned {t:'voice'}: join, rejoin, or move to the room's new LiveKit room. */
  token(token: CollabVoiceToken): void
  /** A cleaned {t:'voice-allow'}. */
  allow(sids: string[]): void
  /** The room server took this seat out of voice (or this page turned ghost). */
  off(why: CollabVoiceOffWhy): void
  /** Seats or this seat's talk switch changed: check every subscription and the mic's permission again. */
  refresh(): void
  dispose(): void
}

export function createCollabVoiceCall(options: CollabVoiceOptions, deps: CollabVoiceDeps = defaultCollabVoiceDeps()): CollabVoiceCall {
  let wanted = false
  let disposed = false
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
  /** Remote mic tracks this page subscribed to, and what stops each one's element. */
  const subscribed = new Set<string>()
  const playing = new Map<string, () => void>()
  let retryTimer: unknown = null

  const state = (next: CollabVoiceState, line: string | null = null) => { if (!disposed) options.onState(next, line) }

  const mayHear = (identity: string) => collabMayHear(identity, options.seats(), options.talk())

  /** Condition A's open step (Hacker option a): only after publish, only current non-ghost seats in allowSids.
   *  Supports both exact `sid.nonce` entries and bare `sid` entries mapped onto active voiceIdentity / remote participants. */
  const applyAllow = () => {
    if (!room || !published) return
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

  const stopPlaying = (trackSid: string) => {
    const stop = playing.get(trackSid)
    playing.delete(trackSid)
    stop?.()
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

  const refreshAll = () => {
    if (!room) return
    applyAllow()
    for (const participant of room.remoteParticipants.values()) {
      for (const publication of participant.trackPublications.values()) decide(participant, publication)
    }
  }

  const clearRetry = () => {
    if (retryTimer !== null) deps.clearTimer(retryTimer)
    retryTimer = null
  }

  /** Out of the LiveKit room: every element stopped, the mic stopped, the room left. */
  const leave = () => {
    gen += 1
    joining = false
    published = false
    for (const trackSid of [...playing.keys()]) stopPlaying(trackSid)
    subscribed.clear()
    try { mic?.stop() } catch { /* stopped */ }
    for (const track of micStream?.getTracks() ?? []) { try { track.stop() } catch { /* stopped */ } }
    mic = null
    micStream = null
    const was = room
    room = null
    roomName = null
    if (was) void was.disconnect(true).catch(() => { /* gone already */ })
  }

  const join = async (token: CollabVoiceToken) => {
    leave()
    const my = gen
    const cameAt = deps.now()
    joining = true
    roomName = token.room
    const stale = () => my !== gen || disposed || !wanted
    let phase: 'load' | 'mic' | 'join' = 'load'
    let joined: CollabVoiceRoom | null = null
    try {
      lib = await deps.load()
      if (stale()) return
      phase = 'mic'
      const stream = await deps.getMic(COLLAB_VOICE_MIC)
      if (stale()) { for (const track of stream.getTracks()) track.stop(); return }
      if (deps.now() - cameAt > COLLAB_VOICE_TOKEN_FRESH_MS) {
        // The mic grant took so long the token may have run out: let it go and join with a fresh one (the browser
        // remembers the grant, so the next mic ask is at once).
        for (const track of stream.getTracks()) track.stop()
        leave()
        state('joining')
        options.ask(true)
        return
      }
      phase = 'join'
      micStream = stream
      const micTrack = stream.getAudioTracks()[0]
      if (!micTrack) throw new Error('no microphone track')

      joined = new lib.Room({ ...COLLAB_VOICE_ROOM_OPTIONS })
      // Condition A: nobody may subscribe, from before the join.
      joined.localParticipant.setTrackSubscriptionPermissions(false, [])
      room = joined
      const r = joined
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
        if (track.kind !== 'audio' || !subscribed.has(publication.trackSid) || !mayHear(participant.identity)) {
          subscribed.delete(publication.trackSid)
          publication.setSubscribed(false)
          stopPlaying(publication.trackSid)
          return
        }
        if (!playing.has(publication.trackSid)) playing.set(publication.trackSid, deps.play(track.mediaStreamTrack))
      }) as never)
      r.on('trackUnsubscribed', ((_track: CollabVoiceRemoteTrack, publication: CollabVoiceRemotePublication) => {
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
      }) as never)
      r.on('disconnected', (() => {
        if (room !== r) return
        // Removed by the room server (a kick moved voice, ghost, leave) or the network: out at once; ask again past
        // the token gap unless a new room's token already came.
        leave()
        if (!wanted || disposed) return
        state('joining', 'Voice dropped, joining again...')
        if (retryTimer !== null) deps.clearTimer(retryTimer)
        retryTimer = deps.setTimer(() => {
          retryTimer = null
          if (wanted && !disposed && !room && !joining) options.ask(true)
        }, COLLAB_VOICE_RETRY_MS)
      }) as never)

      await r.connect(token.url, token.token, { autoSubscribe: false })
      if (stale()) { if (room === r) leave(); else void r.disconnect(true).catch(() => {}); return }
      // Condition A again now that it reaches the server (LiveKit sends it on its own only after a reconnect).
      r.localParticipant.setTrackSubscriptionPermissions(false, [])
      mic = new lib.LocalAudioTrack(micTrack, undefined, true)
      await r.localParticipant.publishTrack(mic, { source: lib.Track.Source.Microphone, name: 'mic', dtx: true })
      if (stale()) { if (room === r) leave(); return }
      published = true
      joining = false
      refreshAll()
      state('on')
    } catch {
      if (my !== gen) return
      leave()
      wanted = false
      clearRetry()
      options.ask(false)
      state('error', phase === 'mic' ? 'The browser kept the microphone closed.' : phase === 'load' ? 'Voice could not load.' : 'Voice could not join the room.')
    }
  }

  return {
    want(on) {
      if (disposed) return
      if (on) {
        if (wanted) return
        wanted = true
        state('joining')
        options.ask(true)
        return
      }
      if (!wanted && !room) return
      wanted = false
      clearRetry()
      leave()
      options.ask(false)
      state('off')
    },
    token(token) {
      if (disposed || !wanted) return
      // The same LiveKit room while joined or joining: a late duplicate (LiveKit keeps a joined seat's own token fresh);
      // a new one: the room moved.
      if (token.room === roomName && (room || joining)) return
      void join(token)
    },
    allow(sids) {
      allowSids = sids.slice()
      applyAllow()
    },
    off(why) {
      if (disposed) return
      const was = wanted || room !== null
      wanted = false
      clearRetry()
      leave()
      if (!was && why === 'off') return
      state('off', why === 'ghost' ? 'Voice is off while you are a ghost.' : why === 'unavailable' ? 'Voice is not available right now.' : null)
    },
    refresh() {
      refreshAll()
    },
    dispose() {
      if (disposed) return
      wanted = false
      clearRetry()
      leave()
      disposed = true
    },
  }
}
