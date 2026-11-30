// GET /api/local/codex-sessions — the newest past Codex sessions on this machine, for the summon menu's "Continue
// session" on the Codex tile: id, folder, start, last change and a one-line title each, nothing of their contents
// (src/lib/village/codex-sessions.ts). Local requests only (the same guard as the agent routes); read-only.

import { NextRequest, NextResponse } from 'next/server'

import { guardAgentRoute } from '@/lib/local-request-guard'
import { listCodexSessions } from '@/lib/village/codex-sessions'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  const limit = Math.min(100, Math.max(1, Number(request.nextUrl.searchParams.get('limit')) || 40))
  try {
    return NextResponse.json({ sessions: listCodexSessions(limit) })
  } catch (error) {
    return NextResponse.json({ sessions: [], error: error instanceof Error ? error.message : String(error) })
  }
}
