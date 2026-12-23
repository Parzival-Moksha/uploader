// Where the player stood in their own world when they set off for an online one. Go Local puts them back there, not at
// the world's spawn. Taken at the last moment before the trip: the reload's own note (lib/reload-resume.ts) is up to a
// second old, and its height counts for nothing at or below 0.
import { getPlayerAvatarPose, getPlayerCameraOrbit, type PlayerAvatarPose } from '../player-avatar-runtime'
import { placeIsSane } from '../reload-resume'

let left: { worldId: string; pose: PlayerAvatarPose } | null = null

/** Null when the place on screen is not theirs to come back to (somebody else's world on view). */
export function noteLeftHome(worldId: string | null): void {
  const pose = worldId ? getPlayerAvatarPose() : null
  const camera = getPlayerCameraOrbit()
  left = worldId && pose && placeIsSane(pose.position)
    // They stood there, so it is a floor, whatever its height.
    ? { worldId, pose: { position: pose.position, yaw: pose.yaw, forward: pose.forward, onFloor: true, ...(camera ? { camera } : {}) } }
    : null
}

/** Once: the way back. Null for another world. */
export function takeLeftHome(worldId: string): PlayerAvatarPose | null {
  const pose = left?.worldId === worldId ? left.pose : null
  left = null
  return pose
}
