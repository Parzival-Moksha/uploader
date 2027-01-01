import 'server-only'

import { prisma } from '@/lib/db'
import { DEFAULT_XP_AWARDS, PROFILE_CHANGE_STEPS, levelFromXp, type XpAction } from '@/lib/xp'
import { profileFollowsMindcraft, profileXp } from '@/lib/profile-xp'
import { awardQuestXp } from '@/lib/work-vow-server'
import { canClaimWelcomeStepOnLocal, ensureWelcomeMissionsIfFresh, markWelcomeMissionDone, welcomeStepTitle } from '@/lib/first-quests/welcome-missions-server'
import { isHostedProfileDefaults, starterAvatar3dUrl, starterDisplayName } from '@/lib/profile-defaults'

export interface ServerXpResult {
  success: true
  awarded: string
  xp: number
  xpGained: number
  totalXp: number
  level: number
  oldLevel: number
  leveledUp: boolean
  levelUp: boolean
}

/** A new hosted visitor's dealt name and body, for whichever write creates their Profile row first (Merge Goat, 13 Dec). */
function hostedStarterFor(userId: string): { displayName?: string; avatar3dUrl?: string } {
  return isHostedProfileDefaults() ? { displayName: starterDisplayName(userId), avatar3dUrl: starterAvatar3dUrl(userId) } : {}
}

export async function awardXpToUser(userId: string, xpGained: number, awarded = 'custom'): Promise<ServerXpResult> {
  // On this machine XP comes from Mindcraft (counted work), not from actions: the minutes spent building
  // are already counted, so an award per action would pay twice. Nothing is added; the answer carries
  // the Mindcraft-backed total. The daily login is still noted so its prompt doesn't come back.
  if (profileFollowsMindcraft()) {
    const existing = await prisma.profile.findUnique({ where: { userId } })
    if (awarded === 'DAILY_LOGIN' && existing) {
      await prisma.profile.update({ where: { userId }, data: { lastLoginDate: new Date().toISOString().split('T')[0] } })
    }
    const { xp } = await profileXp(existing?.totalXp ?? 0)
    const level = levelFromXp(xp)
    return { success: true, awarded, xp: 0, xpGained: 0, totalXp: xp, level, oldLevel: level, leveledUp: false, levelUp: false }
  }
  // One daily login a day, however many ask at once (Perf, 28 Nov: three DAILY_LOGIN posts in the same 10 ms on one
  // visit): the day is claimed in one conditional write, and only the request that claims it is paid.
  if (awarded === 'DAILY_LOGIN') {
    const today = new Date().toISOString().split('T')[0]
    const claimed = await prisma.profile.updateMany({
      where: { userId, OR: [{ lastLoginDate: null }, { lastLoginDate: { not: today } }] },
      data: { lastLoginDate: today },
    })
    if (claimed.count === 0) {
      const unpaid = (totalXp: number) => {
        const level = levelFromXp(totalXp)
        return { success: true as const, awarded, xp: 0, xpGained: 0, totalXp, level, oldLevel: level, leveledUp: false, levelUp: false }
      }
      const existing = await prisma.profile.findUnique({ where: { userId } })
      if (existing) return unpaid(existing.totalXp)
      // A brand-new visitor has no row to claim on: creating it with today's date is the claim, and of several
      // simultaneous first posts only one can create it (Merge Goat, 28 Nov); the others are not paid.
      const hostedStarter = hostedStarterFor(userId)
      try {
        await prisma.profile.create({ data: { userId, lastLoginDate: today, ...hostedStarter } })
      } catch {
        const created = await prisma.profile.findUnique({ where: { userId } })
        return unpaid(created?.totalXp ?? 0)
      }
    }
  }
  const safeXp = Math.max(0, Math.floor(Number.isFinite(xpGained) ? xpGained : 0))
  const hostedStarter = hostedStarterFor(userId)
  const profile = await prisma.profile.upsert({
    where: { userId },
    create: { userId, totalXp: safeXp, ...hostedStarter },
    update: { totalXp: { increment: safeXp } },
  })

  const newLevel = levelFromXp(profile.totalXp)
  const oldLevel = Math.max(1, profile.level || 1)
  const updates: Record<string, unknown> = {}
  if (newLevel !== profile.level) {
    updates.level = newLevel
    if (newLevel > oldLevel) {
      updates.unspentSkillPoints = { increment: newLevel - oldLevel }
    }
  }
  if (awarded === 'DAILY_LOGIN') {
    updates.lastLoginDate = new Date().toISOString().split('T')[0]
  }

  if (Object.keys(updates).length > 0) {
    await prisma.profile.update({ where: { userId }, data: updates })
  }

  return {
    success: true,
    awarded,
    xp: safeXp,
    xpGained: safeXp,
    totalXp: profile.totalXp,
    level: newLevel,
    oldLevel,
    leveledUp: newLevel > oldLevel,
    levelUp: newLevel > oldLevel,
  }
}

export async function awardXpActionToUser(userId: string, action: XpAction | string | undefined): Promise<ServerXpResult> {
  const awarded = action || 'unknown'
  const xpGained = action ? (DEFAULT_XP_AWARDS[action as XpAction] ?? 10) : 10
  return awardXpToUser(userId, xpGained, awarded)
}

/**
 * A first-quests control step's XP (move, look, pinch): once ever per visitor and step, the claim and the XP written in
 * one transaction (Merge Kid, 13 Dec: two tabs paid Look twice, and a lost answer could not be retried safely). The
 * claim is a PlayerAchievement row `first-step:<step>`; its unique (userId, achievementId) refuses a second one, so any
 * number of retries or tabs book it once. `claimed` says whether this request was the one that paid.
 */
export async function awardFirstStepXp(userId: string, step: string): Promise<ServerXpResult & { claimed: boolean }> {
  const awarded = `FIRST_STEP:${step}`
  const xpGained = (PROFILE_CHANGE_STEPS as readonly string[]).includes(step) ? DEFAULT_XP_AWARDS.PROFILE_CHANGE : DEFAULT_XP_AWARDS.QUEST_STEP_COMPLETE
  // The local Oasis: book each newcomer step once ever into Mindcraft's one ledger (same 25 XP as online)
  // and mark the matching default welcome mission done in Mindcraft if seeded for this fresh install.
  // Existing players (the owner included) never receive welcome missions or extra welcome XP.
  if (profileFollowsMindcraft()) {
    await ensureWelcomeMissionsIfFresh().catch(() => {})
    const eligible = await canClaimWelcomeStepOnLocal(step)
    if (!eligible) {
      const { xp: total } = await profileXp(0)
      const level = levelFromXp(total)
      return { success: true, awarded, xp: 0, xpGained: 0, totalXp: total, level, oldLevel: level, leveledUp: false, levelUp: false, claimed: false }
    }
    const { awarded: claimed, total } = await awardQuestXp({ id: `first-step:${step}`, title: welcomeStepTitle(step), xp: xpGained })
    await markWelcomeMissionDone(step).catch(() => {})
    const paid = claimed ? xpGained : 0
    const level = levelFromXp(total)
    const oldLevel = claimed ? levelFromXp(Math.max(0, total - paid)) : level
    const up = claimed && level > oldLevel
    return { success: true, awarded, xp: paid, xpGained: paid, totalXp: total, level, oldLevel, leveledUp: up, levelUp: up, claimed }
  }
  try {
    const { profile, oldLevel, newLevel } = await prisma.$transaction(async tx => {
      await tx.playerAchievement.create({ data: { userId, achievementId: `first-step:${step}`, source: 'first-quests' } })
      const row = await tx.profile.upsert({ where: { userId }, create: { userId, totalXp: xpGained, ...hostedStarterFor(userId) }, update: { totalXp: { increment: xpGained } } })
      const before = Math.max(1, row.level || 1)
      const after = levelFromXp(row.totalXp)
      if (after !== row.level) {
        await tx.profile.update({ where: { userId }, data: { level: after, ...(after > before ? { unspentSkillPoints: { increment: after - before } } : {}) } })
      }
      return { profile: row, oldLevel: before, newLevel: after }
    })
    const up = newLevel > oldLevel
    return { success: true, awarded, xp: xpGained, xpGained, totalXp: profile.totalXp, level: newLevel, oldLevel, leveledUp: up, levelUp: up, claimed: true }
  } catch (err) {
    if ((err as { code?: unknown })?.code !== 'P2002') throw err
    // Already paid (another tab, or the answer to an earlier try was lost): nothing more.
    const existing = await prisma.profile.findUnique({ where: { userId } })
    const totalXp = existing?.totalXp ?? 0
    const level = levelFromXp(totalXp)
    return { success: true, awarded, xp: 0, xpGained: 0, totalXp, level, oldLevel: level, leveledUp: false, levelUp: false, claimed: false }
  }
}
