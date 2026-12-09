// /api/village/shipped — what the agents did today, in a player's words (the engine's GET /shipped, passed on to Mindcraft).
// Agents write a line with `me.mjs shipped "<line>" [--area X]`; the engine keeps one file a day. Local requests only.

import { NextRequest, NextResponse } from 'next/server'

import { guardAgentRoute } from '@/lib/local-request-guard'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  const day = request.nextUrl.searchParams.get('day') || ''
  if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) return NextResponse.json({ error: 'day must be YYYY-MM-DD' }, { status: 400 })
  const base = (process.env.OASIS_ENGINE_URL || process.env.OASIS_ENGINE_HTTP_URL || 'http://127.0.0.1:4530').replace(/\/+$/, '')
  try {
    const response = await fetch(`${base}/shipped${day ? `?day=${day}` : ''}`, { cache: 'no-store', signal: AbortSignal.timeout(4000) })
    if (!response.ok) return NextResponse.json({ entries: [] }) // an engine from before this feature: nothing shown, not an error
    const json = await response.json() as { entries?: unknown }
    return NextResponse.json({ entries: Array.isArray(json.entries) ? json.entries : [] })
  } catch {
    return NextResponse.json({ entries: [] })
  }
}
