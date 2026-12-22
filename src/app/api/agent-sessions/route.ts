import { NextRequest, NextResponse } from 'next/server'

import { getAgentSessionCache, listAgentSessionCaches } from '@/lib/agent-session-cache'
import { guardAgentRoute } from '@/lib/local-request-guard'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// One Oasis (19 Dec): read-only, and only Hermes's old saved chats. Nothing writes here any more, but a chat whose only
// copy went into this cache before the writes stopped must stay readable (Merge Kid).
const READABLE_AGENT_TYPES = new Set(['hermes-native'])

function clean(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

export async function GET(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  try {
    const agentType = clean(request.nextUrl.searchParams.get('agentType')).toLowerCase()
    const sessionId = clean(request.nextUrl.searchParams.get('sessionId'))
    const limitParam = Number(request.nextUrl.searchParams.get('limit') || 100)
    const limit = Number.isFinite(limitParam) ? Math.max(1, Math.min(100, Math.floor(limitParam))) : 100

    if (!READABLE_AGENT_TYPES.has(agentType)) {
      return NextResponse.json({ error: 'unknown agentType' }, { status: 400 })
    }

    if (sessionId) {
      const record = await getAgentSessionCache({ agentType, sessionId })
      return NextResponse.json({ record })
    }

    const records = await listAgentSessionCaches({ agentType, limit })
    return NextResponse.json({ records })
  } catch (error) {
    console.error('[agent-sessions] GET error:', error)
    return NextResponse.json({ error: 'internal' }, { status: 500 })
  }
}
