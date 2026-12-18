// ░▒▓ POST /api/xp/first-step { step } — a first-quests control step's XP, once ever per visitor and step ▓▒░
// The claim and the XP are one write (awardFirstStepXp), so the page may retry a lost answer and two tabs pay once
// (Merge Kid, 13 Dec). Under /api/xp so the doorman counts and routes it like the other XP posts.
import { NextRequest, NextResponse } from 'next/server'

import { BASIC_STEPS, type BasicStep } from '@/lib/first-quests/basics'
import { awardFirstStepXp } from '@/lib/player-xp-server'
import { PROFILE_CHANGE_STEPS, type ProfileChangeStep } from '@/lib/xp'
import { getRequiredOasisUserId } from '@/lib/session'

export async function POST(request: NextRequest) {
  const userId = getRequiredOasisUserId(request)
  if (!userId) return NextResponse.json({ success: false, error: 'oasis_session cookie required' }, { status: 401 })
  const body = await request.json().catch(() => null) as { step?: unknown } | null
  const step = body?.step
  if (typeof step !== 'string' || !(BASIC_STEPS.includes(step as BasicStep) || PROFILE_CHANGE_STEPS.includes(step as ProfileChangeStep))) {
    return NextResponse.json({ success: false, error: 'Unknown step' }, { status: 400 })
  }
  try {
    return NextResponse.json(await awardFirstStepXp(userId, step))
  } catch (err) {
    console.error('[xp/first-step]', err)
    return NextResponse.json({ success: false, error: 'XP award failed' }, { status: 500 })
  }
}
