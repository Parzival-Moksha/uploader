// GET /api/claude-usage — tokens Claude Code spent on this machine (today, 7 days, all time, by model),
// from its transcripts (lib/claude-usage-index.ts), and every other agent's from its own record (lib/agent-usage.ts). Local requests only: this is the owner's own usage.

import { NextRequest, NextResponse } from 'next/server'

import { getUsageSummary } from '@/lib/claude-usage-index'
import { claudeRuntime, otherRuntimesUsage } from '@/lib/agent-usage'
import { guardAgentRoute } from '@/lib/local-request-guard'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  const summary = await getUsageSummary()
  // Every agent on this machine, each from its own record (lib/agent-usage.ts; the owner, 2 Dec: "the Oasis considers all the agents").
  const others = await otherRuntimesUsage().catch(() => [])
  return NextResponse.json({ ...summary, runtimes: [claudeRuntime(summary), ...others] })
}
