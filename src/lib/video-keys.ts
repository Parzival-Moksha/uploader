import { controlCode, keyShort, matchesControl } from '@/lib/controls/keybindings'
// ░▒▓ VIDEO KEYS — E plays and pauses a video in the world, the arrows step it ten seconds, no build mode ▓▒░
// The owner, 29 Nov: "I could just go literally to any video, and use E to play and pause... I need to switch to build
// mode if I want to interact with a video, and I think that sucks." Walking (play mode, no switch): the video he has
// selected, else the nearest within reach, holds the keys when it is nearer than any agent (the one rule for things in
// reach, browser-window-focus.ts windowBeatsAgent): E plays or pauses it, and a small hint says so. ArrowLeft /
// ArrowRight step it ten seconds only when it is selected or is the one he just used with E and still in reach (Hipster,
// 29 Nov: the arrows also walk, so walking past a video must not seek it; walk up, E, then the arrows). Pure.

export const VIDEO_KEYS_RADIUS = 6
export const VIDEO_STEP_S = 10

export type Vec3 = [number, number, number]
export interface VideoSpot { id: string; position: Vec3; scale: number }
export type PlayState = 'playing' | 'paused' | 'stopped'
export type VideoKeyAction = 'toggle' | 'back' | 'forward'

/**
 * The video the keys act on: the selected one wherever it is, else the nearest whose reach (6 m, or one and a half
 * times its size for a big screen) holds him, by distance on the ground.
 */
export function videoUnderKeys(videos: readonly VideoSpot[], actor: Vec3 | null, selectedId: string | null, radius = VIDEO_KEYS_RADIUS): { id: string; distance: number } | null {
  if (selectedId && videos.some(v => v.id === selectedId)) return { id: selectedId, distance: 0 }
  if (!actor) return null
  let best: { id: string; distance: number } | null = null
  for (const v of videos) {
    const distance = Math.hypot(v.position[0] - actor[0], v.position[2] - actor[2])
    if (distance > Math.max(radius, v.scale * 1.5)) continue
    if (!best || distance < best.distance) best = { id: v.id, distance }
  }
  return best
}

/** What a key does to the video holding the keys; null: not a video key (it goes on to the world). */
export function videoKeyAction(key: { code: string; repeat: boolean; ctrl: boolean; alt: boolean; meta: boolean; shift: boolean; typing: boolean }): VideoKeyAction | null {
  if (key.typing || key.ctrl || key.alt || key.meta) return null
  if (matchesControl(key.code, 'use') && !key.repeat && !key.shift) return 'toggle'
  if (matchesControl(key.code, 'video-back')) return 'back'
  if (matchesControl(key.code, 'video-forward')) return 'forward'
  return null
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

/** Ten seconds back or forward, never before the start or past the end. */
export function steppedTime(current: number, duration: number, delta: number): number {
  const end = Number.isFinite(duration) && duration > 0 ? duration : Infinity
  return Math.max(0, Math.min(end, current + delta))
}

/** The hint while a video holds the keys; the arrows are named only when they step it. */
export function videoKeysHint(state: PlayState | undefined, arrows = true): string {
  // The keys as Settings > Controls has them now, so a rebinding never leaves the hint saying the old key.
  const e = `${keyShort(controlCode('use'))} ${(state ?? 'playing') === 'playing' ? 'pause' : 'play'}`
  return arrows ? `${e} · ${keyShort(controlCode('video-back'))} ${keyShort(controlCode('video-forward'))} 10 s` : e
}
