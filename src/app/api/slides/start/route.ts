// /powerpoint stranger-facing door, part 0 (Architect, 13 Dec 2026).
// POST /api/slides/start -> { ok, deck }. The SERVER issues the deck id and ties it to the caller (browser session when
// hosted, else client address); only that caller may upload into it, and only until a world is built from it.

import { NextRequest, NextResponse } from 'next/server'

import { clientKeyFromRequest, consumeRateLimit } from '@/lib/relay/rate-limit'
import { getOasisMode, readBrowserSession } from '@/lib/session'
import { startDeck } from '@/lib/slide-upload'
import { slideOwner } from '@/lib/slide-owner'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const PER_CLIENT = { limit: 12, windowMs: 60 * 60_000 }
const GLOBAL = { limit: 120, windowMs: 60 * 60_000 }

export async function POST(request: NextRequest) {
  if (getOasisMode() === 'hosted' && !readBrowserSession(request)) {
    return NextResponse.json({ ok: false, message: 'Open the page again to start a session.' }, { status: 401 })
  }
  const client = consumeRateLimit({ key: `slides-start:${clientKeyFromRequest(request.headers)}`, ...PER_CLIENT })
  const everyone = client.allowed ? consumeRateLimit({ key: 'slides-start:global', ...GLOBAL }) : client
  if (!client.allowed || !everyone.allowed) {
    const retry = Math.max(client.retryAfterSeconds, everyone.retryAfterSeconds, 1)
    return NextResponse.json({ ok: false, message: 'Lots of presentations being started right now. Try again in a few minutes.' }, { status: 429, headers: { 'Retry-After': String(retry) } })
  }
  try {
    const started = await startDeck(slideOwner(request))
    if (!started.ok) return NextResponse.json({ ok: false, message: started.message }, { status: started.status })
    return NextResponse.json({ ok: true, deck: started.deck })
  } catch (error) {
    console.error('[slides/start] failed', error)
    return NextResponse.json({ ok: false, message: 'Could not start. Try again.' }, { status: 500 })
  }
}
