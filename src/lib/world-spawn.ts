// ░▒▓ A WORLD'S OWN SPAWN — Anorak, 2 Dec 15:02 (from Wizard): worlds had no spawn setting; only Rookie Wizard and Quest
// Zero placed a newcomer, so anyone opening the Studio directly landed at (0, 0, 3) among the stations, not at the
// arrival the room was composed for. Now a world may carry `spawn` ({ position, yaw }; yaw 0 faces +z, as a teleport's).
// It places him when the world is ready and nothing else has placed him: a portal's arrival, a World-menu travel and a
// reload's resume all come later and win (a World-menu travel lands at this same spawn since 19 Dec, world-travel.ts); a reload whose resume is still to come skips it (no flash at the spawn first).
// The camera lands behind his facing at the landing height (lib/landing-camera.ts). A world without it: as before. ▓▒░

export interface WorldSpawn { position: [number, number, number]; yaw: number }

export interface ZoneStart extends WorldSpawn { zone?: number; name?: string }

/** Optional authored jump checkpoints. Omit the field entirely in ordinary worlds. */
export function readZoneStarts(raw: unknown): ZoneStart[] | undefined {
  if (!Array.isArray(raw)) return
  const starts: ZoneStart[] = []
  for (const entry of raw.slice(0, 256)) {
    const pose = readWorldSpawn(entry)
    if (!pose) continue
    const start: ZoneStart = pose
    if (Number.isSafeInteger(entry.zone)) start.zone = entry.zone
    if (typeof entry.name === 'string') start.name = entry.name
    starts.push(start)
  }
  return starts.length ? starts : undefined
}

/** A spawn from world data, or null (anything malformed or absurd is no spawn: the world behaves as before). */
export function readWorldSpawn(raw: unknown): WorldSpawn | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as { position?: unknown; yaw?: unknown }
  const p = r.position
  if (!Array.isArray(p) || p.length !== 3 || !p.every(n => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 10_000)) return null
  const yaw = typeof r.yaw === 'number' && Number.isFinite(r.yaw) ? r.yaw : 0
  return { position: [p[0], p[1], p[2]], yaw: Math.atan2(Math.sin(yaw), Math.cos(yaw)) }
}

/** The teleport a spawn asks for: its place, its facing, and the landing camera behind it. */
export function spawnPose(spawn: WorldSpawn): { position: [number, number, number]; yaw: number; forward: [number, number, number]; landing: true } {
  return {
    position: [spawn.position[0], spawn.position[1], spawn.position[2]],
    yaw: spawn.yaw,
    forward: [Math.sin(spawn.yaw), 0, Math.cos(spawn.yaw)],
    landing: true,
  }
}

/** Whether this world's spawn places him now: the world is ready, has one, it has not placed him in this arrival yet,
 *  no reload's resume is still to come here, and none has already put him back here (resumedHere: the resume won this
 *  arrival; a second load of the same world, its ready flag going off and on, must not move him to the door after it:
 *  the rig proof, 3 Dec, a reload in the Studio landed at its spawn 25 m from where he stood). */
export function spawnApplies(s: { worldReady: boolean; worldId: string | null; spawn: WorldSpawn | null; appliedFor: string | null; resumePending: boolean; resumedHere?: boolean }): boolean {
  return Boolean(s.worldReady && s.worldId && s.spawn && s.appliedFor !== s.worldId && !s.resumePending && !s.resumedHere)
}

/** The world whose spawn may place him now: a settled preview (its meta arrived: the pending placeholder has no id, so a matching id is the gate, whatever the world is named; its own spawn read:
 *  also while a home world stays "ready" under an editable preview), else the active world once it is ready, else none.
 *  The resume checks use this same id, so a home resume never speaks for a preview. */
export function spawnWorldIdFor(s: {
  isViewMode: boolean
  viewingWorldId: string | null
  viewingMeta: { id?: string; name?: string } | null
  spawn: WorldSpawn | null
  worldReady: boolean
  activeWorldId: string | null
}): string | null {
  if (s.isViewMode && s.viewingWorldId) {
    const settled = Boolean(s.spawn && s.viewingMeta && s.viewingMeta.id === s.viewingWorldId)
    return settled ? s.viewingWorldId : null
  }
  return s.worldReady ? s.activeWorldId : null
}

/** Build a clean saved WorldSpawn from the player's current avatar pose (rounded to centimetres). */
export function spawnFromAvatarPose(
  pose: { position: readonly [number, number, number]; yaw: number } | null | undefined,
): WorldSpawn | null {
  if (!pose) return null
  const r2 = (n: number) => {
    const v = Math.round(n * 100) / 100
    return Object.is(v, -0) ? 0 : v
  }
  const rawYaw = typeof pose.yaw === 'number' && Number.isFinite(pose.yaw)
    ? Math.round(Math.atan2(Math.sin(pose.yaw), Math.cos(pose.yaw)) * 1000) / 1000
    : 0
  const yaw = Object.is(rawYaw, -0) ? 0 : rawYaw
  return readWorldSpawn({
    position: [r2(pose.position[0]), r2(pose.position[1]), r2(pose.position[2])],
    yaw,
  })
}

/** Value equality for two optional WorldSpawn entries (used by undo/redo to avoid clobbering unrelated changes). */
export function sameWorldSpawn(a: WorldSpawn | null | undefined, b: WorldSpawn | null | undefined): boolean {
  if (!a && !b) return true
  if (!a || !b) return false
  const yawDiff = Math.abs(Math.atan2(Math.sin(a.yaw - b.yaw), Math.cos(a.yaw - b.yaw)))
  return (
    Math.abs(a.position[0] - b.position[0]) < 1e-4
    && Math.abs(a.position[1] - b.position[1]) < 1e-4
    && Math.abs(a.position[2] - b.position[2]) < 1e-4
    && yawDiff < 1e-3
  )
}

/** Short human label of a world's arrival spot for WorldMenu (plain words, no raw coordinates). */
export function formatWorldSpawn(spawn: WorldSpawn | null | undefined): string {
  return spawn ? 'Your own spot' : 'Default'
}

/** Whether the player is actually standing on solid ground/floor and may save this spot as the world's arrival.
 *  Rejects flying/noclip/orbit (`avatarFrame === 'terrain'`), jumping, falling, rolling, sky-leap, or hanging over a hole. */
export function canStandForArrival(s: {
  avatarFrame: 'walk' | 'hold' | 'terrain'
  bodyY: number
  bodyVy: number
  groundY: number
  supported: boolean
  rolling?: boolean
  powerjumpAirborne?: boolean
}): boolean {
  if (s.avatarFrame === 'terrain') return false
  if (s.rolling || s.powerjumpAirborne) return false
  if (!s.supported) return false
  if (!Number.isFinite(s.bodyY) || !Number.isFinite(s.bodyVy) || !Number.isFinite(s.groundY)) return false
  if (Math.abs(s.bodyVy) > 1e-4) return false
  if (Math.abs(s.bodyY - s.groundY) > 0.05) return false
  return true
}

/** Validate the player's current pose and submit it as the world's arrival spot.
 *  When accepted immediately (local world) or via room ack, the store emits "Visitors now arrive where you stand.". */
export function applyArrivalSpotFromPose(
  pose: { position: readonly [number, number, number]; yaw: number; grounded?: boolean } | null | undefined,
  save: (spawn: WorldSpawn) => boolean,
): { ok: true } | { ok: false; notice: string; tone: 'warn' } {
  if (!pose || pose.grounded !== true) {
    return { ok: false, notice: 'Stand on the ground first.', tone: 'warn' }
  }
  const next = spawnFromAvatarPose(pose)
  if (!next) {
    return { ok: false, notice: 'Stand on the ground first.', tone: 'warn' }
  }
  if (!save(next)) {
    return { ok: false, notice: 'Could not set arrival spot here.', tone: 'warn' }
  }
  return { ok: true }
}

// When the player sets or resets the arrival spot while already standing inside a world, do not
// immediately re-run the initial-arrival teleport and jerk the camera. Cleared as soon as they
// leave that world (or reload), so returning lands cleanly at the new spot.
let suppressedSpawnWorldId: string | null = null

export function suppressSpawnTeleportForWorld(worldId: string | null | undefined): void {
  suppressedSpawnWorldId = worldId || null
}

export function isSpawnTeleportSuppressed(worldId: string | null | undefined): boolean {
  return Boolean(worldId && suppressedSpawnWorldId === worldId)
}

export function clearSuppressedSpawnTeleport(worldId?: string): void {
  if (!worldId || suppressedSpawnWorldId === worldId) suppressedSpawnWorldId = null
}
