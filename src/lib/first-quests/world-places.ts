// ░▒▓ FIRST QUESTS — where the world side stands (Wizard's; the chain and its state are Battlemage's) ▓▒░
// Anorak, 30 Nov (C:/7c_oasis/docs/missions/onboarding.md, "First quests"): a fresh install lands in its first world
// (scripts/slim/cut.config.mjs: Oasis Dusk) at the village spawn, (0, 0, 3) facing +z. In front of it: a lit ring for
// quest 1 (walk to the light), the straw dummy for quest 2, and the summon circle for quest 4 on the spot where the
// first agent will stand (village seat 0), so summoning makes someone appear inside it.
// The ring stands ON the line a newcomer walks when he presses W: 7 m straight ahead, 1.8 m wide, so plain W ticks
// quest 1 even with the facing up to about 15 degrees off (Anorak 3 Dec 12:42: Hustler's plain-W walk ticked it in one
// try of three when it stood 2.5 m aside with 1.4 m). Behind it the summon circle (faint while quest 1 is current), the
// dummy a little to the left on screen. All are in the landing camera's view without turning, and none overlaps another
// on the ground. (Facing +z the avatar camera's right is -x: +x is on screen-left. Hustler, 2 Dec.) Pure numbers.

import { VILLAGE_SPAWN, villageSeatStation, type Vec3 } from '../village/village-layout'

export interface QuestPlaces {
  /** Quest 1: the lit ring on the ground; standing within `ringRadius` of its centre ticks the quest. */
  ring: Vec3
  ringRadius: number
  /** Quest 2: startFirstMinute(dummyFrom, forward) stands the dummy 5.5 m ahead of dummyFrom, facing back at it. */
  dummyFrom: Vec3
  forward: Vec3
  /** Quest 4: the summon circle, where the first agent's desk stands (village seat 0). */
  summon: Vec3
  summonRadius: number
}

export function firstQuestPlaces(): QuestPlaces {
  const { x, z, yaw } = VILLAGE_SPAWN
  const fx = Math.sin(yaw)
  const fz = Math.cos(yaw)
  // The world +x side when facing +z (which is on screen-LEFT: the avatar camera's right is -x).
  const rx = fz
  const rz = -fx
  const at = (ahead: number, right: number): Vec3 => [x + fx * ahead + rx * right, 0, z + fz * ahead + rz * right]
  const seat0 = villageSeatStation(0).position
  return {
    ring: at(7, 0),
    ringRadius: 1.8,
    dummyFrom: at(0, 2.5),
    forward: [fx, 0, fz],
    summon: [seat0[0], 0, seat0[2]],
    summonRadius: 1.6,
  }
}

/** The dummy's spot, as startFirstMinute will put it (DUMMY_DISTANCE_M ahead of dummyFrom). */
export function dummySpot(places: QuestPlaces, distance: number): Vec3 {
  return [places.dummyFrom[0] + places.forward[0] * distance, 0, places.dummyFrom[2] + places.forward[2] * distance]
}

/**
 * The bearing of a point from a camera, in degrees off its facing (0 = dead ahead): for the check that all three are in
 * view from the landing camera without turning.
 */
export function bearingFrom(camera: Vec3, facingYaw: number, point: Vec3): number {
  const dx = point[0] - camera[0]
  const dz = point[2] - camera[2]
  const angle = Math.atan2(dx, dz) - facingYaw
  return (Math.atan2(Math.sin(angle), Math.cos(angle)) * 180) / Math.PI
}
