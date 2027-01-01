// Local profile XP includes work, verified Academy skills and online missions.
// The work book already holds Academy awards. Split them out for display only.
// Since 2026-11-26 (the owner: "XP starts at zero... all the XP that I earned before I started earning XP for time spent
// in the Oasis, that's just old stuff"): only the time-based XP counts, from the work book's first day (16 Nov). The old
// Profile XP stays in the book (profileFold), shown nowhere.
// The owner, 2026-11-19 ("fold in"): one XP. His old Profile XP (building, quests, logins) becomes a
// starting balance, taken once; from then on his XP is what Mindcraft counts (1 XP a minute of
// counted work, the commitment included). The old Profile row keeps its history and stops growing.
// Hosted Oasis (many players, no work counter): unchanged, the database's XP as before.

import 'server-only'

import { isHostedOasis } from './oasis-profile'
import { verifiedAcademySkills } from './academy-server'
import { foldedOwnerXp, prepareFirstXpBook } from './work-vow-server'

export interface ProfileXp {
  /** The XP to show and to level from. */
  xp: number
  /** Where it comes from (local only). */
  sources?: {
    oldBalance: number
    mindcraft: number
    academy: number
    academyPending?: boolean
    onlineMissions: number
    onlineMissionCount: number
    foldedAt: number
    since?: string
  }
}

/** Does this machine's Profile follow Mindcraft? Local Oasis only, and only while the work book can be read. */
export function profileFollowsMindcraft(): boolean {
  return !isHostedOasis(process.env) && process.env.OASIS_PROFILE_XP !== 'database'
}

export async function profileXp(databaseXp: number): Promise<ProfileXp> {
  if (!profileFollowsMindcraft()) return { xp: databaseXp }
  try {
    // A damaged Academy file must not hide the rest of the profile or its booked awards.
    await prepareFirstXpBook()
    const verified = await verifiedAcademySkills().catch(() => [])
    const folded = await foldedOwnerXp(databaseXp, Date.now(), verified)
    return {
      xp: Math.max(0, Math.round(folded.mindcraftXp + folded.academyXp + folded.onlineMissionXp)),
      sources: {
        oldBalance: 0,
        mindcraft: folded.mindcraftXp,
        academy: folded.academyXp,
        ...(folded.academyPending ? { academyPending: true } : {}),
        onlineMissions: folded.onlineMissionXp,
        onlineMissionCount: folded.onlineMissionCount,
        foldedAt: folded.foldedAt,
        since: folded.since,
      },
    }
  } catch {
    // The work book can't be read: show the database's XP rather than nothing.
    return { xp: databaseXp }
  }
}
