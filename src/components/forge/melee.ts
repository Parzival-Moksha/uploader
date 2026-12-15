import type { ActorTarget, Vec3 } from './bolts/flight'

// Reach is measured to the surface of an actor, not its centre.
export const MELEE = {
  punch: { reach: 1.0, impactMs: 145, recoveryMs: 430, damage: 12 },
  kick: { reach: 1.4, impactMs: 285, recoveryMs: 760, damage: 20 },
}
export type MeleeSpell = keyof typeof MELEE

/** At contact time, choose the closest visible actor within 45 degrees of the player's facing. */
export function meleeContact(
  spell: MeleeSpell, origin: Vec3, facing: Vec3, actors: ActorTarget[],
  blocked: (direction: Vec3, distance: number) => boolean,
): { id: string; point: Vec3 } | null {
  const [x, y, z] = origin
  const [fx, fy, fz] = facing
  const minDot = Math.hypot(fx, fy, fz) * Math.SQRT1_2
  if (!minDot) return null
  let closest = MELEE[spell].reach
  let hit = null
  for (const { id, center, radius } of actors) {
    const dx = center[0] - x, dy = center[1] - y, dz = center[2] - z
    const length = Math.hypot(dx, dy, dz)
    if (!length || dx * fx + dy * fy + dz * fz < minDot * length) continue
    const distance = Math.max(0, length - radius)
    if (distance > closest) continue
    const direction: Vec3 = [dx / length, dy / length, dz / length]
    // Reach ends at the near side. Visibility must extend to the actor's centre,
    // including when the origin is already inside the actor's contact sphere.
    if (blocked(direction, length)) continue
    const point: Vec3 = [x + direction[0] * distance, y + direction[1] * distance, z + direction[2] * distance]
    closest = distance
    hit = { id, point }
  }
  return hit
}
