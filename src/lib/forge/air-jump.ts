// ░▒▓ SKY LEAP ▓▒░
// The owner, 16 Dec: fell off a high terrace in a many-level world? "You can jump right back up." With the Sky Leap in
// hand (the combat bar), a Space press while the body is already in the air gives a fresh take-off, a mana point each.
// On the ground Space is the plain jump (jump.ts) whatever is in hand; this module only decides the air press.
import { JUMP_SPEED, SNAP_DOWN, type Body } from './jump'

export const SKY_LEAP_SPELL_ID = 'sky-leap'
/** Mana per leap: one bolt's worth (the server's one-point spend, /api/profile/spells/firebolt). */
export const SKY_LEAP_MANA = 1

/** In the air the way bodyStep sees it: not standing (rising or falling, or more than a step above the ground). */
export const bodyInAir = (b: Body, ground: number): boolean => b.vy !== 0 || b.y - ground > SNAP_DOWN

export type SkyLeapVerdict = 'none' | 'leap' | 'fizzle'

/**
 * One frame's press. `mana`: what the client believes it has (null: unknown, the server corrects, as a bolt does).
 * 'none': not our press (not armed, no press, or on the ground: that is the ordinary jump).
 */
export function skyLeapVerdict(o: { armed: boolean; pressed: boolean; body: Body; ground: number; mana: number | null; cost?: number }): SkyLeapVerdict {
  if (!o.armed || !o.pressed) return 'none'
  if (!Number.isFinite(o.ground) || !bodyInAir(o.body, o.ground)) return 'none'
  if (o.mana !== null && o.mana < (o.cost ?? SKY_LEAP_MANA)) return 'fizzle'
  return 'leap'
}

/** The leap itself: the same take-off speed as a ground jump, from where the feet are (a falling body is caught). */
export const skyLeapBody = (b: Body): Body => ({ y: b.y, vy: JUMP_SPEED })
