/** Any angle into -PI..PI, the same facing. The walker's facing grows without bound as it circles (PlayerAvatar adds
 *  every turn and never wraps), and the room once clamped it at +-4 PI: after a few circles everyone else saw that
 *  body frozen facing one way, running backwards (the owner and Yuri on the demo, 16 Dec). */
export function wrapYaw(yaw: number): number {
  return Math.atan2(Math.sin(yaw), Math.cos(yaw))
}
