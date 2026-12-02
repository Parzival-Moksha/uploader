// /api/academy/needs — does this machine have what each skill needs? (src/lib/academy-needs-server.ts)
//   GET  { checkedAt, tools: { ffmpeg, transcriber }, skills: { <id>: { met, missing, setup } } }
// Names and yes/no only, never a key's value. Local requests only, like the other Academy routes.

import { NextRequest, NextResponse } from 'next/server'

import { machineNeeds } from '@/lib/academy-needs-server'
import { guardAgentRoute } from '@/lib/local-request-guard'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  try {
    return NextResponse.json(await machineNeeds())
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 })
  }
}
