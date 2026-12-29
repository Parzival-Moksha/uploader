// Where a follower measures "him". On the desktop that is the avatar: its feet, and the way its body faces.
// In the headset the feet are the tracked head (he has no body on screen) and the facing is the rig, the way he
// walks. The head look is not that facing: a glance would count as him turning, and a follower in front of the
// look would set off through him to get behind, then do it again when he looks at them. Turning his body in the
// room moves that same head yaw, and the rig does not, so followers keep the last stick or snap facing.

export interface OwnerStand {
  x: number
  z: number
  forwardX: number
  forwardZ: number
  gaze?: string | null
  pointed?: string | null
}

/**
 * The rig's facing on the ground. Three turns an Object3D's local -Z by rotation.y to (-sin yaw, -cos yaw):
 * yaw 0 looks toward -Z, yaw π/2 toward -X, yaw π toward +Z. OasisVR stores that yaw (atan2 of the negated look).
 */
export function rigForward(yaw: number): { x: number; z: number } {
  return { x: -Math.sin(yaw), z: -Math.cos(yaw) }
}

/** The headset stand while one is published, otherwise the desktop avatar. Never a camera left behind him. */
export function ownerStand(tracked: OwnerStand | null, avatar: OwnerStand | null): OwnerStand | null {
  return tracked ?? avatar
}

let walks = false

/** He is trying to walk right now, by keys, touch or stick, also when a body or a wall stops him. */
export function setOwnerWalks(on: boolean): void {
  walks = on
}

export function ownerWalks(): boolean {
  return walks
}

let tracked: OwnerStand | null = null
const slot: OwnerStand = { x: 0, z: 0, forwardX: 0, forwardZ: 1 }

export function setTrackedOwnerStand(stand: OwnerStand | null): void {
  if (!stand) {
    tracked = null
    return
  }
  slot.x = stand.x
  slot.z = stand.z
  slot.forwardX = stand.forwardX
  slot.forwardZ = stand.forwardZ
  slot.gaze = stand.gaze
  slot.pointed = stand.pointed
  tracked = slot
}

export function getTrackedOwnerStand(): OwnerStand | null {
  return tracked
}
