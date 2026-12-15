// ░▒▓ WHERE A TEXT-TO-3D CRAFT STANDS: ahead of the player, never on him or round him ▓▒░
// The owner, 11 Dec 21:24 (demo playtest): "if the object that I conjure starts to get created like two meters in front
// of me and it's a fucking cathedral, then I spawn inside of it, and if there's physics, then I'm stuck inside... spawn
// it five or 10 meters in front of me"; and a campfire whose ring of stones he could not walk out of.
// A craft starts CRAFT_SPAWN_DISTANCE ahead. As its pieces stream in, the whole scene is pushed further along the way
// he faced whenever a piece's footprint comes nearer than CRAFT_CLEARANCE to his body: he ends up outside everything
// it built (behind its nearest edge), so no ring or set of walls can close round him. It is only ever pushed away.

import { RADIUS, craftedSolids } from './solids'

/** How far ahead of the player a craft starts, metres (was 4: a cathedral stood on him). */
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

/**
 * One craft's place as its pieces stream in. Each call pushes it (never pulls it) clear of where the player stood when
 * he cast it AND of where his feet are now, along the way he faced then: a caster who walks forward while a hall streams
 * in stays outside its near wall (Merge Kid on 8b691fdd). `feetNow` gives null when he is no longer in the craft's world.
 */
export function craftPlacement(start: Vec3, stood: Vec3, feetNow: () => Vec3 | null): { place: (objects: readonly PieceLike[]) => Vec3 } {
  const frame = craftFrame(start, stood)
  let at = start
  return {
    place(objects) {
      at = craftPositionClear(objects, at, frame.from, frame.forward)
      const now = feetNow()
      if (now) at = craftPositionClear(objects, at, [now[0], now[2]], frame.forward)
      return at
    },
  }
}
