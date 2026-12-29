// GET /api/claude-usage — tokens Claude Code spent on this machine (today, 7 days, all time, by model),
// from its transcripts (lib/claude-usage-index.ts), and every other agent's from its own record (lib/agent-usage-reader.ts). Local requests only: this is the owner's own usage.

import { NextRequest, NextResponse } from 'next/server'

import { getUsageSummary } from '@/lib/claude-usage-index'
import { claudeRuntime } from '@/lib/agent-usage'
import { otherRuntimesUsage } from '@/lib/agent-usage-reader'
import { guardAgentRoute } from '@/lib/local-request-guard'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  // Every agent on this machine, each from its own record (the owner, 2 Dec: "the Oasis considers all the agents").
  const [summary, others] = await Promise.all([getUsageSummary(), otherRuntimesUsage().catch(() => [])])
  return NextResponse.json({ ...summary, runtimes: [claudeRuntime(summary), ...others] })
}
