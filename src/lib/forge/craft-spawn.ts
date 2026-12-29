// ░▒▓ WHERE A TEXT-TO-3D CRAFT STANDS: ahead of the player, never on him or round him ▓▒░
// The owner, 11 Dec 21:24 (demo playtest): "if the object that I conjure starts to get created like two meters in front
// of me and it's a fucking cathedral, then I spawn inside of it, and if there's physics, then I'm stuck inside... spawn
// it five or 10 meters in front of me"; and a campfire whose ring of stones he could not walk out of.
// For a stream we have to leave room up front. Once a piece has appeared it must stay put, even if a later
// piece would reach the player. A complete gallery copy can still be placed in one go.

import { getCameraSnapshot } from '../camera-bridge'
import type { CraftedPrimitive } from '../conjure/types'
import { RADIUS, craftedSolids } from './solids'

/** Starting distance for a complete copy whose footprint is already known, in metres. */
export const CRAFT_SPAWN_DISTANCE = 6
/** The least gap between his body and the nearest piece's footprint, metres. */
export const CRAFT_CLEARANCE = 1.5

type Vec3 = [number, number, number]
type PieceLike = Parameters<typeof craftedSolids>[0][number]['objects'][number]

/**
 * Where the scene must stand so that every solid piece's footprint starts at least `clearance` beyond the player's
 * body along `forward` (unit, flat). Returns `position` itself when it already does; otherwise a position further along
 * `forward`. `from` is where the player stood when he cast it (x, z).
 */
export function craftPositionClear(objects: readonly PieceLike[], position: Vec3, from: [number, number], forward: [number, number], clearance = CRAFT_CLEARANCE): Vec3 {
  const [fx, fz] = forward
  if (!(Math.hypot(fx, fz) > 0.5)) return position
  const solids = craftedSolids([{ id: 'craft', position, objects: objects as PieceLike[] }], {})
  let near = Infinity
  for (const s of solids) {
    // The footprint's half length along `forward` (its own x axis is (cos, -sin), its z axis (sin, cos)).
    const half = s.hx * Math.abs(s.cos * fx - s.sin * fz) + s.hz * Math.abs(s.sin * fx + s.cos * fz)
    near = Math.min(near, (s.cx - from[0]) * fx + (s.cz - from[1]) * fz - half)
  }
  const need = RADIUS + clearance
  if (!(near < need)) return position
  const push = need - near
  return [position[0] + fx * push, position[1], position[2] + fz * push]
}

/** The way the player faced and where he stood, from his cast point `at` and his own spot `stood` (both from
 *  derivePlayerCastSpawn, at the craft distance and at 0). */
export function craftFrame(at: Vec3, stood: Vec3): { from: [number, number]; forward: [number, number] } {
  const dx = at[0] - stood[0], dz = at[2] - stood[2]
  const l = Math.hypot(dx, dz)
  return { from: [stood[0], stood[2]], forward: l > 1e-6 ? [dx / l, dz / l] : [0, 0] }
}

/** Cast along the view without turning the camera. Leave room for steps, eaves and walls still to come. */
export const STREAM_DISTANCE = 10

export function streamStart(stood: Vec3, fallback: Vec3): Vec3 {
  const view = getCameraSnapshot()
  if (!view) return fallback
  const [x, , z] = view.forward
  const length = Math.hypot(x, z)
  if (length < 1e-4) return fallback
  return [stood[0] + STREAM_DISTANCE * x / length, stood[1], stood[2] + STREAM_DISTANCE * z / length]
}

function firstPosition(first: PieceLike, start: Vec3, stood: Vec3, [fx, fz]: [number, number]): Vec3 {
  const [solid] = craftedSolids([{ id: 'craft', position: [0, 0, 0], objects: [first] }], {})
  if (!solid) return start
  // Bound the footprint about the model origin, even for an off-centre or rotated first wall.
  const radius = Math.hypot(solid.cx, solid.cz) + Math.hypot(solid.hx, solid.hz)
  const extra = radius + RADIUS + CRAFT_CLEARANCE - Math.hypot(start[0] - stood[0], start[2] - stood[2])
  return extra > 0 ? [start[0] + fx * extra, start[1], start[2] + fz * extra] : start
}

/** The first piece fixes the origin. Later reads (including the final save) preserve the
 * model's local coordinates, regardless of where anybody walks while the answer arrives. */
export function craftPlacement<T extends PieceLike = CraftedPrimitive>(start: Vec3, stood: Vec3) {
  const { forward } = craftFrame(start, stood)
  let position: Vec3 | undefined
  return (objects: T[]) => {
    if (objects.length) position ??= firstPosition(objects[0], start, stood, forward)
    return { position: position ?? start, objects }
  }
}
