// The player's speed, one formula for the desktop and VR (the owner, 6 Dec: "let VR match desktop"): the plain walk
// (locomotion-set's pace), times Shift's SPRINT_MULT when running, times the Speed stat (Character menu: 7% a point,
// read from the profile, at most 2x). PlayerAvatar reads the stat through speedStatFrom; VR runs at playerSprintSpeed().
import { getCachedJson, loadCachedJson } from '../cached-json'
import { playerBaseSpeed } from './locomotion-set'
import { SPRINT_MULT } from './move-speeds'

export const PROFILE_JSON_URL = '/api/profile'

/** The Speed stat from a profile answer: its moveSpeedMultiplier, at most 2; 1 when absent or not a positive number. */
export function speedStatFrom(profile: unknown): number {
  const m = (profile as { playerStats?: { moveSpeedMultiplier?: unknown } } | null | undefined)?.playerStats?.moveSpeedMultiplier
  return typeof m === 'number' && Number.isFinite(m) && m > 0 ? Math.min(2, m) : 1
}

/** The Speed stat as the page knows it now (1 until the profile has been read: call loadPlayerSpeedStat once). */
export function playerSpeedStat(): number {
  return speedStatFrom(getCachedJson(PROFILE_JSON_URL))
}

/** Reads the profile into the shared cache (the desktop avatar does this too; harmless to call again). */
export function loadPlayerSpeedStat(): Promise<unknown> {
  return loadCachedJson(PROFILE_JSON_URL)
}

/** Desktop Shift's speed for this player, metres a second: plain walk x SPRINT_MULT x Speed stat. */
export function playerSprintSpeed(): number {
  return playerBaseSpeed() * SPRINT_MULT * playerSpeedStat()
}
