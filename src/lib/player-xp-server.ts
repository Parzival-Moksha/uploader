import 'server-only'

import { prisma } from '@/lib/db'
import { DEFAULT_XP_AWARDS, levelFromXp, type XpAction } from '@/lib/xp'
import { profileFollowsMindcraft, profileXp } from '@/lib/profile-xp'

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
      try {
        await prisma.profile.create({ data: { userId, lastLoginDate: today } })
      } catch {
        const created = await prisma.profile.findUnique({ where: { userId } })
        return unpaid(created?.totalXp ?? 0)
      }
    }
  }
  const safeXp = Math.max(0, Math.floor(Number.isFinite(xpGained) ? xpGained : 0))
  const profile = await prisma.profile.upsert({
    where: { userId },
    create: { userId, totalXp: safeXp },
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
