'use client'

// livekit-client, loaded only when a LiveKit call starts. It is not a package dependency: its UMD build is
// vendored byte for byte from the npm tarball (integrity checked against the registry) into public/vendor/,
// with its Apache-2.0 licence beside it. The script sets window.LivekitClient; the types below are the small
// part of its API the call uses, written here so nothing imports the package.

export const LIVEKIT_CLIENT_VERSION = '2.26.3'
export const LIVEKIT_CLIENT_SRC = `/vendor/livekit-client-${LIVEKIT_CLIENT_VERSION}.umd.js`

export interface LkMediaTrack {
  sid?: string
  kind: 'audio' | 'video' | string
  source?: string
  mediaStreamTrack: MediaStreamTrack
}

export interface LkLocalTrack extends LkMediaTrack {
  mute(): Promise<unknown>
  unmute(): Promise<unknown>
  stop(): void
}

export interface LkTrackPublication {
  trackSid: string
  kind: string
  source?: string
  track?: LkMediaTrack
}

export interface LkLocalTrackPublication extends LkTrackPublication {
  track?: LkLocalTrack
}

export interface LkParticipant {
  identity: string
  name?: string
  isAgent?: boolean
  isLocal?: boolean
  attributes?: Record<string, string>
  trackPublications: Map<string, LkTrackPublication>
}

export interface LkLocalParticipant extends LkParticipant {
  setMicrophoneEnabled(enabled: boolean, options?: Record<string, unknown>): Promise<LkLocalTrackPublication | undefined>
  setCameraEnabled(enabled: boolean, options?: Record<string, unknown>): Promise<LkLocalTrackPublication | undefined>
  publishTrack(track: LkLocalTrack, options?: Record<string, unknown>): Promise<LkLocalTrackPublication>
  unpublishTrack(track: LkLocalTrack, stopOnUnpublish?: boolean): Promise<unknown>
  sendText(text: string, options?: { topic?: string }): Promise<unknown>
}

export interface LkTextStreamReader extends AsyncIterable<string> {
  info: { id: string; topic: string; attributes?: Record<string, string> }
}

export type LkTextStreamHandler = (reader: LkTextStreamReader, participantInfo: { identity: string }) => void

export interface LkRoom {
  name: string
  localParticipant: LkLocalParticipant
  remoteParticipants: Map<string, LkParticipant>
  connect(url: string, token: string, options?: Record<string, unknown>): Promise<void>
  disconnect(stopTracks?: boolean): Promise<void>
  on(event: string, listener: (...args: never[]) => void): LkRoom
  off(event: string, listener: (...args: never[]) => void): LkRoom
  registerTextStreamHandler(topic: string, handler: LkTextStreamHandler): void
  unregisterTextStreamHandler(topic: string): void
  registerRpcMethod(method: string, handler: (data: LkRpcInvocation) => Promise<string>): void
}

/** One RPC call to this page (livekit-client's RpcInvocationData). */
export interface LkRpcInvocation {
  requestId: string
  callerIdentity: string
  payload: string
  responseTimeout: number
}

export interface LivekitClientGlobal {
  version?: string
  Room: new (options?: Record<string, unknown>) => LkRoom
  createLocalAudioTrack(options?: Record<string, unknown>): Promise<LkLocalTrack>
  /** Wrap a track the page already holds (constraints undefined, userProvidedTrack true). */
  LocalAudioTrack: new (track: MediaStreamTrack, constraints?: undefined, userProvidedTrack?: boolean) => LkLocalTrack
  LocalVideoTrack: new (track: MediaStreamTrack, constraints?: undefined, userProvidedTrack?: boolean) => LkLocalTrack
  RoomEvent: Record<'TrackSubscribed' | 'ActiveSpeakersChanged' | 'ParticipantDisconnected' | 'Disconnected', string>
  Track: { Kind: { Audio: string; Video: string }; Source: { Microphone: string; Camera: string; ScreenShare: string } }
}

declare global {
  interface Window {
    LivekitClient?: LivekitClientGlobal
  }
}

let pending: Promise<LivekitClientGlobal> | null = null

/** Load the vendored livekit-client once (later calls share the same script and promise). */
export function loadLivekitClient(): Promise<LivekitClientGlobal> {
  if (typeof window === 'undefined') return Promise.reject(new Error('LiveKit only runs in the browser.'))
  if (window.LivekitClient?.Room) return Promise.resolve(window.LivekitClient)
  if (pending) return pending
  pending = new Promise<LivekitClientGlobal>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = LIVEKIT_CLIENT_SRC
    script.async = true
    script.dataset.oasisVendor = 'livekit-client'
    script.onload = () => {
      const lib = window.LivekitClient
      if (lib?.Room) resolve(lib)
      else reject(new Error('The LiveKit client script loaded but did not set window.LivekitClient.'))
    }
    script.onerror = () => reject(new Error(`Could not load the LiveKit client (${LIVEKIT_CLIENT_SRC}).`))
    document.head.appendChild(script)
  }).catch(error => {
    // A failed load can be tried again on the next call.
    pending = null
    document.querySelectorAll('script[data-oasis-vendor="livekit-client"]').forEach(node => node.remove())
    throw error
  })
  return pending
}
