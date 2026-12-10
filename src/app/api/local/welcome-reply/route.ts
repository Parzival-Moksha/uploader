// POST /api/local/welcome-reply { id } — the welcome's one reply, and only from the Use this press.
// Claude runs one tool-free turn. Any other harness returns sent: false and starts nothing.

import { NextRequest, NextResponse } from 'next/server'

import { guardAgentRoute } from '@/lib/local-request-guard'
import { profileFollowsMindcraft } from '@/lib/profile-xp'
import { replyAction, replyXpBook } from '@/lib/welcome/connections'
import { awardQuestXp } from '@/lib/work-vow-server'
import { claudeReply } from '@/lib/welcome/reply-claude'
import { isHarnessId, runReplyCheck } from '@/lib/welcome/reply-plan'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function POST(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  const body = await request.json().catch(() => null) as { id?: unknown } | null
  if (!isHarnessId(body?.id)) return NextResponse.json({ sent: false }, { status: 400 })
  try {
    const run = await runReplyCheck(body.id, claudeReply)
    if (!run.sent || !run.outcome) return NextResponse.json({ sent: false })
    const book = replyXpBook(run.outcome, body.id)
    let xp = 0
    if (book && profileFollowsMindcraft()) {
      const booked = await awardQuestXp(book)
      xp = booked.awarded ? book.xp : 0
    }
    return NextResponse.json({ sent: true, outcome: run.outcome, action: replyAction(run.outcome, xp), xp })
  } catch (err) {
    if ((err as { code?: string }).code === 'BUSY') return NextResponse.json({ sent: false }, { status: 409 })
    throw err
  }
}
