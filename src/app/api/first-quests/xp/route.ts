// ░▒▓ POST /api/first-quests/xp — a first quest's XP, booked once into Mindcraft's one total ▓▒░
// Anorak 19:07, 30 Nov, from the owner: "they would get XP for these quests... about two quests required to go to level
// two". 60 a quest (level 2 is 100 XP: the second finished quest reaches it), only for a quest done (the page sends
// none for a skipped one), each once ever. Local Oasis only: the deployed one has no Mindcraft (409).
import { NextResponse } from 'next/server'

import { QUESTS, QUEST_XP, type QuestId } from '@/lib/first-quests/state'
import { profileFollowsMindcraft } from '@/lib/profile-xp'
import { awardQuestXp } from '@/lib/work-vow-server'
import { levelFromXp } from '@/lib/xp'

export async function POST(request: Request) {
  if (!profileFollowsMindcraft()) return NextResponse.json({ error: 'No quest XP here' }, { status: 409 })
  const body = await request.json().catch(() => ({})) as { id?: unknown }
  const quest = QUESTS.find(q => q.id === body.id as QuestId)
  if (!quest) return NextResponse.json({ error: 'Unknown quest' }, { status: 400 })
  try {
    const { awarded, total } = await awardQuestXp({ id: quest.id, title: quest.title, xp: QUEST_XP })
    const level = levelFromXp(total)
    const before = awarded ? levelFromXp(total - QUEST_XP) : level
    return NextResponse.json({ id: quest.id, awarded, xp: awarded ? QUEST_XP : 0, total, level, leveledUp: awarded && level > before })
  } catch (err) {
    console.error('[first-quests/xp]', err)
    return NextResponse.json({ error: 'Could not book the XP' }, { status: 500 })
  }
}
