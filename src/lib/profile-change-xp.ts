// ░▒▓ XP for changing your picture or your body: the claim, and the words the page says about it ▓▒░
// The owner, 15 Dec (his live playtest on the demo): "I changed the profile picture and the avatar and I couldn't tell if
// I got XP." The first new picture and the first new body each pay once ever per visitor (PROFILE_CHANGE, booked by
// POST /api/xp/first-step like a first-quest step), so changing them again is never farmed. Whatever the answer, the
// page says it in a banner (ProfileChangeToast): what was paid, or why nothing was. Owned by Hipster.

import { claimStepXp } from '@/hooks/useXp'
import type { ProfileChangeStep } from '@/lib/xp'

export const PROFILE_CHANGE_EVENT = 'oasis:profile-change-xp'

export interface ProfileChangeOutcome {
  step: ProfileChangeStep
  /** The deployed Oasis books XP per visitor; an install's XP is Mindcraft's. */
  hosted: boolean
  /** What the server said: paid by this change, booked by an earlier one, or no usable answer (refused, down, offline). */
  verdict: 'paid' | 'already' | 'failed'
  /** XP paid by THIS change (0 unless the verdict is paid). */
  xp: number
}

export interface ProfileChangeWords { title: string; line: string; paid: boolean }

const WHAT: Record<ProfileChangeStep, { thing: string; first: string }> = {
  'profile-picture': { thing: 'profile picture', first: 'New profile picture' },
  'avatar-body': { thing: 'body', first: 'New body' },
}

/** What the banner says: always something, and never a "+XP" that was not paid. */
export function profileChangeWords(outcome: ProfileChangeOutcome): ProfileChangeWords {
  const what = WHAT[outcome.step]
  if (outcome.verdict === 'paid' && outcome.xp > 0) return { title: `+${outcome.xp} XP`, line: `${what.first}! Your first one pays.`, paid: true }
  if (!outcome.hosted) return { title: `Saved: your ${what.thing}`, line: 'On this Oasis your XP is kept in Mindcraft.', paid: false }
  if (outcome.verdict === 'failed') return { title: `Saved: your ${what.thing}`, line: 'The XP could not be booked just now.', paid: false }
  return { title: `Saved: your ${what.thing}`, line: `No XP this time: a new ${what.thing} pays once, and you already had it.`, paid: false }
}

/** Claim the XP for a finished change and tell the page (the banner listens). Never throws. */
export async function claimProfileChangeXp(step: ProfileChangeStep, hosted: boolean): Promise<ProfileChangeOutcome> {
  const claim = await claimStepXp(step).catch((): { verdict: 'failed' } => ({ verdict: 'failed' }))
  const outcome: ProfileChangeOutcome = { step, hosted, verdict: claim.verdict, xp: claim.verdict === 'paid' ? claim.xp : 0 }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(PROFILE_CHANGE_EVENT, { detail: outcome }))
  return outcome
}
