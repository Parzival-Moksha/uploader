import { controlCode, keyShort, matchesControl } from '@/lib/controls/keybindings'
// ░▒▓ MEDIA KEYS — F plays and pauses a video or eligible music in reach, E steps 5 s back, G 15 s forward ▓▒░
// The same three keys hold a video, or a placed or behavior track that is inside its reach. A selected video holds
// them wherever it is. Selected music does not. Talk, an interaction, and a functional object beat music
// (BrowserWindowFocus). The arrows use the same steps once it is selected or was just used; they also walk. Pure.

export const VIDEO_KEYS_RADIUS = 6
/** Five seconds back (E, and ArrowLeft once the clip is selected or used). */
export const VIDEO_BACK_S = 5
/** Fifteen seconds forward (G, and ArrowRight once the clip is selected or used). */
export const VIDEO_FORWARD_S = 15
/** The back step. Forward is VIDEO_FORWARD_S. */
export const VIDEO_STEP_S = VIDEO_BACK_S

export function mediaStepDelta(action: 'back' | 'forward'): number {
  return action === 'back' ? -VIDEO_BACK_S : VIDEO_FORWARD_S
}

export type Vec3 = [number, number, number]
export interface VideoSpot { id: string; position: Vec3; scale: number; kind?: 'video' | 'music' }
export type PlayState = 'playing' | 'paused' | 'stopped'
export type VideoKeyAction = 'toggle' | 'back' | 'forward'

/** One object that might hold the media keys. `player` means its track is actually mounted. */
export interface MediaObject {
  id: string
  position?: Vec3 | null
  scale?: number
  videoUrl?: string | null
  /** Catalog placement audio, the loudspeaker track. */
  placedAudioUrl?: string | null
  /** Behavior audio on that object. */
  behaviorAudioUrl?: string | null
  /** Catalog placement, or a ready conjured asset in this world. */
  player?: boolean
}

function hasUrl(url: string | null | undefined): boolean {
  return typeof url === 'string' && url.length > 0
}

/**
 * Videos, placed music, and behavior music that may hold the keys. A video wins on its own id. Music needs a
 * mounted player. Studio previews stay out (their station owns F). The nearest in reach is chosen later.
 */
export function mediaSpots(objects: readonly MediaObject[], previewPrefix = 'studio-preview-'): VideoSpot[] {
  const spots: VideoSpot[] = []
  const seen = new Set<string>()
  for (const object of objects) {
    if (!object.id || !object.position || seen.has(object.id) || object.id.startsWith(previewPrefix)) continue
    const video = hasUrl(object.videoUrl)
    const music = object.player === true && (hasUrl(object.placedAudioUrl) || hasUrl(object.behaviorAudioUrl))
    if (!video && !music) continue
    seen.add(object.id)
    const scale = typeof object.scale === 'number' && Number.isFinite(object.scale) && object.scale > 0 ? object.scale : 1
    spots.push({ id: object.id, position: object.position, scale, kind: video ? 'video' : 'music' })
  }
  return spots
}

/** Who is already using the keys. Music steps aside for any of them. A video does not use this. */
export interface MusicRivals {
  talk: boolean
  interaction: boolean
  functional: boolean
  /** E opens the browser window he is aiming at. */
  browser: boolean
  /** F exports Portal Zero while he stands at that button. */
  exportButton: boolean
}

/** Music holds F, E, and G only when none of these already wants them. */
export function musicYieldsTo(rivals: MusicRivals): boolean {
  return rivals.talk || rivals.interaction || rivals.functional || rivals.browser || rivals.exportButton
}

function groundDistance(spot: VideoSpot, actor: Vec3): number {
  return Math.hypot(spot.position[0] - actor[0], spot.position[2] - actor[2])
}

function insideReach(spot: VideoSpot, distance: number, radius: number): boolean {
  return distance <= Math.max(radius, spot.scale * 1.5)
}

/**
 * The clip the keys act on. A selected video holds them wherever it is. Music never does that: a selected
 * track holds them only inside its reach, otherwise the nearest in reach does. Distance is on the ground.
 */
export function videoUnderKeys(videos: readonly VideoSpot[], actor: Vec3 | null, selectedId: string | null, radius = VIDEO_KEYS_RADIUS): { id: string; distance: number } | null {
  const selected = selectedId ? videos.find(v => v.id === selectedId) : undefined
  if (selected && selected.kind !== 'music') return { id: selected.id, distance: 0 }
  if (!actor) return null
  if (selected?.kind === 'music') {
    const distance = groundDistance(selected, actor)
    if (insideReach(selected, distance, radius)) return { id: selected.id, distance }
  }
  let best: { id: string; distance: number } | null = null
  for (const v of videos) {
    if (selected?.kind === 'music' && v.id === selected.id) continue
    const distance = groundDistance(v, actor)
    if (!insideReach(v, distance, radius)) continue
    if (!best || distance < best.distance) best = { id: v.id, distance }
  }
  return best
}

/** What a key does to the video holding the keys; null: not a video key (it goes on to the world). */
export function videoKeyAction(key: { code: string; repeat: boolean; ctrl: boolean; alt: boolean; meta: boolean; shift: boolean; typing: boolean }): VideoKeyAction | null {
  if (key.typing || key.ctrl || key.alt || key.meta) return null
  if (matchesControl(key.code, 'video-play') && !key.repeat && !key.shift) return 'toggle'
  if (key.shift) return null
  if (matchesControl(key.code, 'video-back')) return 'back'
  if (matchesControl(key.code, 'video-forward')) return 'forward'
  return null
}

/** The arrows walk too, so they step a video only once it is selected or used (arrowsStepVideo); E and G always step. */
export function isWalkingKey(code: string): boolean {
  return code.startsWith('Arrow')
}

/**
 * Whether the arrows step this video (the one holding the keys): it is selected, or it is the one he last used with E
 * (and it is still the one in reach). Otherwise the arrows walk.
 */
export function arrowsStepVideo(underKeys: string | null, selectedId: string | null, lastUsedId: string | null): boolean {
  if (!underKeys) return false
  return underKeys === selectedId || underKeys === lastUsedId
}

/** E: a playing video pauses, a paused or stopped one plays. No state yet means playing (how a video starts). */
export function nextPlayState(current: PlayState | undefined): PlayState {
  return (current ?? 'playing') === 'playing' ? 'paused' : 'playing'
}

/** A step back or forward, never before the start or past the end. */
export function steppedTime(current: number, duration: number, delta: number): number {
  const end = Number.isFinite(duration) && duration > 0 ? duration : Infinity
  return Math.max(0, Math.min(end, current + delta))
}

/** The hint while a video or a piece of music holds the keys: F play or pause, E back 5 s, G forward 15 s. */
export function videoKeysHint(state: PlayState | undefined, blocked: BlockedMediaKeys = {}): string {
  // The keys as Settings > Controls has them now, so a rebinding never leaves the hint saying the old key.
  // A blocked key (E in free flight, where it flies down) is left out: the hint never promises a key that does nothing.
  const play = `${keyShort(controlCode('video-play'))} ${(state ?? 'playing') === 'playing' ? 'pause' : 'play'}`
  return [
    blocked.play ? '' : play,
    blocked.back ? '' : `${keyShort(controlCode('video-back'))} back ${VIDEO_BACK_S} s`,
    blocked.forward ? '' : `${keyShort(controlCode('video-forward'))} forward ${VIDEO_FORWARD_S} s`,
  ].filter(Boolean).join(' · ')
}

/** What the video's three buttons and keys say (the buttons under its frame; one source with the hint). */
export function videoButtonWords(state: PlayState | undefined): { back: string; play: string; forward: string } {
  return {
    back: `${keyShort(controlCode('video-back'))}  -${VIDEO_BACK_S} s`,
    play: `${keyShort(controlCode('video-play'))}  ${(state ?? 'playing') === 'playing' ? 'pause' : 'play'}`,
    forward: `${keyShort(controlCode('video-forward'))}  +${VIDEO_FORWARD_S} s`,
  }
}

/** A video an agent placed for him to review: framed (gilded unless it names one), titled, with its three buttons. */
export const REVIEW_VIDEO_FRAME = 'gilded'

/** A button under a review video was clicked: { id, action } (BrowserWindowFocus does what the key does). */
export const VIDEO_BUTTON_EVENT = 'oasis:video-button'

/**
 * A loudspeaker takes the keys from an agent only when it is clearly the nearer of the two: by more than this many metres.
 * (The owner, 16 Dec: standing at a placed loudspeaker, F, E and G did nothing because an agent was in talk reach too.)
 * A video needs no margin (it beats an agent when nearer); music keeps talk first when it is a near call.
 */
export const MUSIC_BEATS_AGENT_BY_M = 1

export function musicBeatsAgent(musicDistance: number | null, agentDistance: number | null): boolean {
  if (musicDistance === null) return false
  return agentDistance === null || musicDistance + MUSIC_BEATS_AGENT_BY_M < agentDistance
}

/** Which of the three media keys cannot act now. */
export interface BlockedMediaKeys { back?: boolean; play?: boolean; forward?: boolean }

/**
 * In free flight (noclip) a key that is also 'fly down' flies down: the key handler (BrowserWindowFocus) lets the media key
 * through only when the pressed key is not fly-down, so by default E (back) is not a media key while flying.
 */
export function mediaKeysBlockedByFlight(inputState: string): BlockedMediaKeys {
  if (inputState !== 'noclip') return {}
  const down = (id: 'video-back' | 'video-play' | 'video-forward') => matchesControl(controlCode(id), 'fly-down')
  return { back: down('video-back'), play: down('video-play'), forward: down('video-forward') }
}

/**
 * The keys over a loudspeaker, as the words floating above it: 'E  -5 s    F  pause    G  +15 s' (plain letters: no font to
 * fetch). Only the keys that will act: a blocked key is left out, and no key at all is ''.
 */
export function loudspeakerPromptText(state: PlayState | undefined, blocked: BlockedMediaKeys = {}): string {
  const words = videoButtonWords(state)
  return [blocked.back ? '' : words.back, blocked.play ? '' : words.play, blocked.forward ? '' : words.forward].filter(Boolean).join('      ')
}

/** Where that text floats: above the speaker's head, never lower than a standing player's eyes. */
export function loudspeakerPromptHeight(scale: number): number {
  return Math.max(1.8, 0.9 * (Number.isFinite(scale) && scale > 0 ? scale : 1) + 0.6)
}
