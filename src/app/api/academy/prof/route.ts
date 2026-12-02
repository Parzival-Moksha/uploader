// /api/academy/prof — Prof, the Academy's trainer, checks a skill after "I'm ready" (src/lib/academy-prof-server.ts).
//   POST { trainee, skill, name }       start a check (a running one is joined); answers the job
//   GET  ?trainee&skill                 the job: state (checking | passed | not-yet | error), steps, verdict
// Local requests only, like the other Academy routes.

import { NextRequest, NextResponse } from 'next/server'

import { profJob, startProfCheck } from '@/lib/academy-prof-server'
import { guardAgentRoute } from '@/lib/local-request-guard'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const str = (value: unknown, max = 400) => (typeof value === 'string' ? value.trim().slice(0, max) : '')

export async function GET(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  const query = request.nextUrl.searchParams
  return NextResponse.json({ job: profJob(str(query.get('trainee')), str(query.get('skill'))) })
}

export async function POST(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  const body = await request.json().catch(() => null) as Record<string, unknown> | null
  const trainee = str(body?.trainee, 200)
  const skill = str(body?.skill, 80)
  if (!trainee || !skill) return NextResponse.json({ error: 'trainee and skill are needed' }, { status: 400 })
  // The agent's folder comes from the engine's roster on the server, never from the page (Merge Goat, 1 Dec).
  const result = await startProfCheck({ trainee, skill, agentName: str(body?.name, 80) || 'your agent' })
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })
  return NextResponse.json({ job: result.job })
}
