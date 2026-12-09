// /api/village/agent-missions — GET: the mission each agent works on now, as the engine keeps it, and every Silicon
// mission's verdict by the engine's waking rules (done, active, waits and on what, other). Read-only; Mindcraft's
// Silicon tab. Agents change theirs through the engine (say.mjs --mission, me.mjs mission), never here.
import { NextRequest, NextResponse } from 'next/server'
import { guardAgentRoute } from '@/lib/local-request-guard'
import { readAgentMissions, readMissionStatuses } from '@/lib/agent-missions-server'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  const [current, status] = await Promise.all([readAgentMissions(), readMissionStatuses()])
  return NextResponse.json({ current, status })
}
