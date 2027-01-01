// /api/village/voice-credits — the month's ElevenLabs credits, for Settings > Sound > Voice out (the owner, 2026-11-23:
// "so he sees the fuel where he sets the burn").
//   GET  -> { used, limit, resetAt (ms), tier }   read from ElevenLabs (/v1/user/subscription), kept for a minute.
// Local requests only; the key never leaves the page server.

import { NextRequest, NextResponse } from 'next/server'

import { elevenLabsSubscription } from '@/lib/api-credits.server'
import { guardAgentRoute } from '@/lib/local-request-guard'
import { isHostedOasis } from '@/lib/oasis-profile'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(request: NextRequest) {
  if (isHostedOasis()) return new NextResponse(null, { status: 404 })
  const denied = guardAgentRoute(request)
  if (denied) return denied
  const result = await elevenLabsSubscription()
  if (result.state === 'no-key') return NextResponse.json({ error: 'no ElevenLabs key on this machine' }, { status: 404 })
  if (result.state !== 'ok') return NextResponse.json({ error: result.state === 'denied' ? 'ElevenLabs denied access' : 'ElevenLabs unavailable' }, { status: 502 })
  return NextResponse.json(result.value, { headers: { 'Cache-Control': 'private, no-store' } })
}
