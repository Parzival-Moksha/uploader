import { NextRequest, NextResponse } from 'next/server'

import { recordOasisAnalyticsEvent } from '@/lib/oasis-analytics'
import { keepHostedAnalytics } from '@/lib/hosted-analytics-allow'
import { isHostedOasis } from '@/lib/oasis-profile'
import { dailyPseudonym, visitAge } from '@/lib/hosted-analytics-identity'
import { getOasisUserId, readBrowserSession } from '@/lib/session'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}))
    const eventType = typeof body?.eventType === 'string' ? body.eventType.trim() : ''
    if (!eventType) {
      return NextResponse.json({ ok: false, error: 'eventType required' }, { status: 400 })
    }

    // The hosted Oasis keeps only listed events, fields and values (Anorak, Merge Goat, 29 Nov); the rest is dropped
    // quietly (the page has nothing to retry).
    if (isHostedOasis()) {
      const kept = keepHostedAnalytics(eventType, body?.worldId, body?.metadata)
      // Feedback is never dropped with an ok (Anorak, 1 Dec): it is not kept here, so say so; the page sends it to the
      // doorman's /api/demo/feedback instead (HelpPanel, the main menu's tile).
      if (!kept && eventType === 'user_feedback') return NextResponse.json({ ok: false, error: 'feedback goes to /api/demo/feedback here' }, { status: 409 })
      if (!kept) return NextResponse.json({ ok: true })
      // Ids for a day only, and one word for coming back (Anorak, 29 Nov).
      const browserSession = readBrowserSession(request)
      const realUser = (await getOasisUserId(request)) || browserSession?.browserSessionId || 'hosted-anonymous'
      const realSession = browserSession?.browserSessionId || realUser
      if (kept.eventType === 'session_start') kept.metadata.visit = visitAge(browserSession?.issuedAt)
      await recordOasisAnalyticsEvent({
        request,
        userId: dailyPseudonym(realUser),
        sessionId: dailyPseudonym(realSession),
        eventType: kept.eventType,
        worldId: kept.worldId,
        agentType: null,
        source: 'browser',
        durationMs: kept.eventType === 'session_end' && typeof body?.durationMs === 'number' && Number.isFinite(body.durationMs) ? Math.max(0, Math.min(86_400_000, Math.round(body.durationMs))) : null,
        costUsd: null,
        metadata: kept.metadata,
      })
      return NextResponse.json({ ok: true })
    }

    await recordOasisAnalyticsEvent({
      request,
      eventType,
      worldId: typeof body?.worldId === 'string' ? body.worldId : null,
      agentType: typeof body?.agentType === 'string' ? body.agentType : null,
      source: typeof body?.source === 'string' ? body.source : 'browser',
      durationMs: typeof body?.durationMs === 'number' ? body.durationMs : null,
      costUsd: typeof body?.costUsd === 'number' ? body.costUsd : null,
      metadata: body?.metadata,
    })

    return NextResponse.json({ ok: true })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[analytics/events] POST failed:', message)
    return NextResponse.json({ ok: false, error: 'internal' }, { status: 500 })
  }
}
