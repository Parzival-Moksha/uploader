// ░▒▓ AIM FROM THE BODY, NOT THE LENS — third person ▓▒░
// The owner, 21 Nov (Help → Feedback): "the crosshair is pointing one way, and it's not selecting the thing that it's
// pointing at... it tends to select the fern... and not the agent... the fern that gets selected is not even there
// where my crosshair was." In third person the camera sits a few metres behind his avatar; a click's ray starts at the
// lens, so whatever lies between the lens and his body takes the click first. The stylized-nature fern is up to 13 m
// across at the scale it is placed in Zen Workshop (1.3-1.6), so near one the camera stands inside its leaves: a leaf
// beside the lens (or closer than the camera's near plane, so not drawn at all) wins over the agent he aims at.
// Third-person games start the aim at the player: hits nearer than his body along the ray do not count.

export type Vec3 = readonly [number, number, number]

/** How far before his body (along the ray) a hit still counts: an agent standing at his side is still his to click. */
export const AIM_BODY_MARGIN_M = 1.0
/** Where along his body the ray is measured: about chest height above his feet. */
export const AIM_BODY_HEIGHT_M = 1.0

/**
 * The raycaster's `near` for a click in third person: the distance along the ray to just before his body, never less
 * than the camera's own near plane. `dir` is the ray's unit direction; `feet` his avatar's position (null: no body, as
 * in noclip, so only the near plane). Pure: tested.
 */
export function thirdPersonAimNear(origin: Vec3, dir: Vec3, feet: Vec3 | null, cameraNear: number): number {
  const floor = Number.isFinite(cameraNear) && cameraNear > 0 ? cameraNear : 0
  if (!feet) return floor
  const dx = feet[0] - origin[0]
  const dy = feet[1] + AIM_BODY_HEIGHT_M - origin[1]
  const dz = feet[2] - origin[2]
  const along = dx * dir[0] + dy * dir[1] + dz * dir[2]
  if (!Number.isFinite(along)) return floor
  return Math.max(floor, along - AIM_BODY_MARGIN_M)
}
