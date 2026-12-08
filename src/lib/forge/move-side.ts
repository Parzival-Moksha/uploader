// ░▒▓ WHICH WAY THE LEGS GO ▓▒░
// The owner, 30 Nov (the demo's preview lands him with Firebolt in hand): "If I hold S, it's supposed to come towards
// me. But it's walking left instead, even though it's actually coming towards the camera." Armed, two turns fought
// every frame: the walk turned the body toward where it went, the aim toward where the camera looks; holding S those
// are opposite, and the body settled about 80 degrees off, feet walking sideways. Now, armed, the body keeps facing
// the aim and the legs play the clip for the way it really moves: backwards, sideways, or a diagonal (UAL1 Pro's
// directional jogs, CC0). Unarmed (or without those clips) the body simply turns to where it walks.

export type MoveSide = 'fwdLeft' | 'left' | 'backLeft' | 'back' | 'backRight' | 'right' | 'fwdRight'

/** The directional clips (UAL1 Pro), by the way the body moves relative to where it faces. Forward: the normal gait. */
export const MOVE_CLIPS: Record<MoveSide, string> = {
  fwdLeft: 'ualpro-1-Jog_Fwd_L_Loop',
  left: 'ualpro-1-Jog_Left_Loop',
  backLeft: 'ualpro-1-Jog_Bwd_L_Loop',
  back: 'ualpro-1-Jog_Bwd_Loop',
  backRight: 'ualpro-1-Jog_Bwd_R_Loop',
  right: 'ualpro-1-Jog_Right_Loop',
  fwdRight: 'ualpro-1-Jog_Fwd_R_Loop',
}

export const MOVE_CLIP_IDS = new Set(Object.values(MOVE_CLIPS))

/**
 * The way a body moves relative to where it faces. Angles are yaws as the avatar uses them (atan2(x, z): a growing
 * yaw turns it to its left). Null: forward (within 22.5 degrees), the normal walk or run.
 */
export function moveSideFor(moveYaw: number, facingYaw: number): MoveSide | null {
  let a = moveYaw - facingYaw
  while (a > Math.PI) a -= Math.PI * 2
  while (a < -Math.PI) a += Math.PI * 2
  const d = Math.abs(a) * 180 / Math.PI
  const left = a > 0
  if (d < 22.5) return null
  if (d < 67.5) return left ? 'fwdLeft' : 'fwdRight'
  if (d < 112.5) return left ? 'left' : 'right'
  if (d < 157.5) return left ? 'backLeft' : 'backRight'
  return 'back'
}

/**
 * Camera forward and the world move for axes at a camera azimuth (PlayerAvatar's basis: yaw atan2(x, z),
 * forward (-sin, -cos), right perpendicular). moveX is to the camera's right, moveZ along its forward.
 */
export function stickWorldMove(moveX: number, moveZ: number, cameraAzimuth: number): { x: number; z: number; fx: number; fz: number } {
  const fx = -Math.sin(cameraAzimuth)
  const fz = -Math.cos(cameraAzimuth)
  return { fx, fz, x: fx * moveZ - fz * moveX, z: fz * moveZ + fx * moveX }
}

/**
 * Which directional clip a stick asks for. The owner's iPhone: pulling the stick back played "run left".
 * A pull back (moveZ negative), even with a small sideways bias, is the backward jog, never the left or
 * right strafe. Null: no move, or forward (the normal gait).
 */
export function clipSideForStick(moveX: number, moveZ: number, cameraAzimuth: number): MoveSide | null {
  const m = stickWorldMove(moveX, moveZ, cameraAzimuth)
  if (m.x * m.x + m.z * m.z <= 1e-8) return null
  return moveSideFor(Math.atan2(m.x, m.z), Math.atan2(m.fx, m.fz))
}
