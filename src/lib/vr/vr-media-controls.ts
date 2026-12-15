// ░▒▓ WHERE THE FLOATING MEDIA BUTTONS STAND IN VR, AND WHAT THEY SAY — the pure half of
// components/vr/VRMediaControls.tsx. Anorak for the owner, 14 Dec: loudspeakers and anything with an MP3 play exactly
// like videos, and in VR "big, easy-to-hit floating 3D buttons right above the object: -5s, Play / Pause, +15s".
// The same reach and choice as the desktop keys (lib/video-keys.ts): the nearest video or music within 6 m on the
// ground (or its own reach when it is big); nothing selected holds them from afar.

import { questWorldIdOf, questWorldLoaded, type QuestWorldStore } from '../first-quests/quiet-worlds'
import { VIDEO_BACK_S, VIDEO_FORWARD_S, videoUnderKeys, type PlayState, type Vec3, type VideoKeyAction, type VideoSpot } from '../video-keys'

/** Above the object's top. */
export const VR_MEDIA_ABOVE_M = 0.3
/** Above this much over the head the buttons stand in front of the object instead (a tall screen). */
export const VR_MEDIA_HIGHEST_OVER_HEAD_M = 1.4
/** Out from a tall object's side, toward the player. */
export const VR_MEDIA_IN_FRONT_M = 0.35
/** Size at arm's length; they grow with distance so they stay as easy to hit. */
export const VR_MEDIA_NEAR_M = 2.5
export const VR_MEDIA_MAX_GROW = 2.4

export interface Box { min: Vec3; max: Vec3 }

/** The video or music the buttons serve: the nearest in reach of the head. */
export function vrMediaTarget(spots: readonly VideoSpot[], head: Vec3 | null): { id: string; distance: number } | null {
  return videoUnderKeys(spots, head, null)
}

/** The object's bounds, or a stand-in from its spot when it has no mesh yet (a 1 m box per unit of scale). */
export function mediaBox(box: Box | null, spot: VideoSpot): Box {
  if (box && box.max.every((v, i) => Number.isFinite(v) && Number.isFinite(box.min[i]) && v >= box.min[i])) return box
  const [x, y, z] = spot.position
  const h = spot.scale
  return { min: [x - h / 2, y, z - h / 2], max: [x + h / 2, y + h, z + h / 2] }
}

export interface ButtonsPose {
  position: Vec3
  /** Turn about up so the buttons' front (+Z) faces the head. */
  yaw: number
  /** How much bigger than at arm's length. */
  grow: number
}

/**
 * Right above the object, facing the head. When that would be far over the head (a tall screen), they stand in front
 * of the object on the player's side, at head height within its height.
 */
export function vrMediaButtonsPose(box: Box, head: Vec3): ButtonsPose {
  const cx = (box.min[0] + box.max[0]) / 2
  const cz = (box.min[2] + box.max[2]) / 2
  const top = box.max[1]
  let position: Vec3
  if (top + VR_MEDIA_ABOVE_M <= head[1] + VR_MEDIA_HIGHEST_OVER_HEAD_M) {
    position = [cx, top + VR_MEDIA_ABOVE_M, cz]
  } else {
    const dx = head[0] - cx
    const dz = head[2] - cz
    const len = Math.hypot(dx, dz)
    const ux = len > 1e-6 ? dx / len : 0
    const uz = len > 1e-6 ? dz / len : 1
    const half = Math.hypot(box.max[0] - box.min[0], box.max[2] - box.min[2]) / 2
    const out = Math.min(half + VR_MEDIA_IN_FRONT_M, Math.max(len - 0.5, 0))
    const y = Math.min(Math.max(head[1] - 0.2, box.min[1] + 0.3), top)
    position = [cx + ux * out, y, cz + uz * out]
  }
  const yaw = Math.atan2(head[0] - position[0], head[2] - position[2])
  const distance = Math.hypot(head[0] - position[0], head[1] - position[1], head[2] - position[2])
  const grow = Math.min(VR_MEDIA_MAX_GROW, Math.max(1, distance / VR_MEDIA_NEAR_M))
  return { position, yaw, grow }
}

/**
 * The world whose media rows are on screen and settled, or null while one is arriving. A public world opened in view
 * mode changes viewingWorldId at once while activeWorldId stays home and the old rows stay until the load answers
 * (Merge Kid, 14 Dec): no row read in that gap may be taken for the incoming world, at sampling or at a press.
 */
export function mediaWorldNow(s: QuestWorldStore): string | null {
  return questWorldLoaded(s) ? questWorldIdOf(s) : null
}

/**
 * What the buttons act on, with a generation that moves on every change of target (to another object, to none, or
 * back): a press bound to one generation never runs on the next (lib/vr/vr-world-buttons.ts `bound`).
 */
export function createMediaTargetBinding() {
  let id: string | null = null
  let world: string | null = null
  let generation = 0
  return {
    get id() { return id },
    /** The world the target was chosen in. */
    get world() { return world },
    /** True when the target changed (another object, none, or the same id in another world). */
    set(next: string | null, inWorld: string | null = null): boolean {
      const nextWorld = next ? inWorld : null
      if (next === id && nextWorld === world) return false
      id = next
      world = nextWorld
      generation += 1
      return true
    },
    token(): string { return `${generation}:${world ?? ''}:${id ?? ''}` },
  }
}

/**
 * The object a press may act on at the moment it runs, or null. The buttons re-read their target four times a second,
 * so between two reads the object can be deleted, or the world left: the press is then dropped (Merge Kid, 14 Dec),
 * never sent to an object that is gone or to another world.
 */
export function liveMediaTarget(bound: { id: string | null; world: string | null }, liveIds: readonly string[], worldNow: string | null): string | null {
  if (!bound.id || !bound.world || bound.world !== worldNow) return null
  return liveIds.includes(bound.id) ? bound.id : null
}

/** A media button's press as it runs: sent for the live target only (true), dropped otherwise (false). */
export function pressMediaButton(
  bound: { id: string | null; world: string | null },
  action: VideoKeyAction,
  now: () => { liveIds: readonly string[]; world: string | null },
  send: (id: string, action: VideoKeyAction) => void,
): boolean {
  const { liveIds, world } = now()
  const id = liveMediaTarget(bound, liveIds, world)
  if (!id) return false
  send(id, action)
  return true
}

/** The three buttons' words. No keys in VR, so no key letters. Nothing set yet means it plays (as a video starts). */
export function vrMediaWords(state: PlayState | undefined): { back: string; play: string; forward: string } {
  return { back: `-${VIDEO_BACK_S}s`, play: (state ?? 'playing') === 'playing' ? 'Pause' : 'Play', forward: `+${VIDEO_FORWARD_S}s` }
}
