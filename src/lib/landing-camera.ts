// ░▒▓ THE FIRST LANDING'S CAMERA — Anorak, 2 Dec 06:21, from Hustler's walk on the 0.7.4 archive: a fresh install's
// first page landed at the village spawn (0, 0, 3) with the camera facing (-0.70, -0.48, -0.53), down at the floor and
// toward the Studio door, the first quest's ring of light 109 degrees behind. The cause: on its first frame in third
// person the avatar's camera took its angle from wherever the camera stood (PlayerAvatar's re-anchor, right after a
// menu or another mode), and on a fresh page that is the canvas's start position (12, 10, 12), set before any avatar
// exists. A camera still standing there was never placed by anyone: it goes behind the avatar's own facing instead,
// so the spawn's view (lib/first-quests/world-places.ts: the ring a little left, the dummy a little right, the rune
// circle ahead) is what a newcomer sees. Pure numbers, no three.js. ▓▒░

/** Where the canvas puts its camera before anything places it (Scene.tsx reads it from here). */
export const CANVAS_START_CAMERA_POSITION: readonly [number, number, number] = [12, 10, 12]

/** The third-person camera's height angle on a first landing: slightly above the head, the ground ahead in view. */
export const LANDING_TPS_CAMERA_ELEVATION = 0.3

/** True while the camera still stands exactly where the canvas started it: nothing has placed it yet. */
export function cameraNeverPlaced(position: { x: number; y: number; z: number }, epsilon = 1e-3): boolean {
  const [x, y, z] = CANVAS_START_CAMERA_POSITION
  return Math.abs(position.x - x) < epsilon && Math.abs(position.y - y) < epsilon && Math.abs(position.z - z) < epsilon
}

/** A camera that nothing moves right now (a menu is open), after the avatar it stood behind was put somewhere else and
 *  turned: as far from the avatar as before and at the same angle to it. `turn` is what the camera itself has to turn by. */
export function cameraMovedAlong(camera: readonly [number, number, number], from: { at: readonly [number, number, number]; yaw: number }, to: { at: readonly [number, number, number]; yaw: number }): { position: [number, number, number]; turn: number } {
  const turn = to.yaw - from.yaw
  const dx = camera[0] - from.at[0], dz = camera[2] - from.at[2]
  return {
    position: [to.at[0] + dx * Math.cos(turn) + dz * Math.sin(turn), to.at[1] + camera[1] - from.at[1], to.at[2] - dx * Math.sin(turn) + dz * Math.cos(turn)],
    turn,
  }
}

/** Behind the avatar, looking where it faces (`facingYaw`, 0 = +z): the first landing's camera angles. */
export function landingCameraOrbit(facingYaw: number): { azimuth: number; elevation: number } {
  const a = facingYaw + Math.PI
  return { azimuth: Math.atan2(Math.sin(a), Math.cos(a)), elevation: LANDING_TPS_CAMERA_ELEVATION }
}
