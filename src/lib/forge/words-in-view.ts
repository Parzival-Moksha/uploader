import type { CameraSnapshot } from '../camera-bridge'

type Point = [number, number, number]

/** Free cameras measure from the lens. With a chase camera, skip the part of
 * the view ray behind the player before measuring the three metres. */
export function wordsInView(camera: CameraSnapshot | null, feet: Point | null): { position: Point; rotation: Point; floorLimited?: boolean } {
  if (!camera) return { position: [0, 1.5, -3], rotation: [0, 0, 0] }
  const [x, y, z] = camera.position
  const [fx, fy, fz] = camera.forward // unit direction from getWorldDirection
  const behind = feet ? (feet[0] - x) * fx + (feet[1] + 1.5 - y) * fy + (feet[2] - z) * fz : 0
  const distance = 3 + Math.max(0, behind)
  const height = y + fy * distance
  if (feet && height < feet[1] + 0.6) {
    // Clamping just Y leaves a near-vertical shot at the player's toes. Keep
    // the heading and place upright text three metres ahead at reading height.
    const horizontal = Math.hypot(fx, fz)
    const dx = horizontal > 1e-6 ? fx / horizontal : 0
    const dz = horizontal > 1e-6 ? fz / horizontal : -1
    const ahead = 3 + Math.max(0, (x - feet[0]) * dx + (z - feet[2]) * dz)
    return {
      position: [feet[0] + dx * ahead, feet[1] + 1.5, feet[2] + dz * ahead],
      rotation: [0, Math.atan2(-dx, -dz), 0],
      floorLimited: true,
    }
  }
  return {
    position: [x + fx * distance, height, z + fz * distance],
    rotation: [0, Math.atan2(-fx, -fz), 0],
  }
}
