import { NextRequest, NextResponse } from 'next/server'
import { apiCredits } from '@/lib/api-credits.server'
import { guardAgentRoute } from '@/lib/local-request-guard'
import { isHostedOasis } from '@/lib/oasis-profile'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(request: NextRequest) {
  if (isHostedOasis()) return new NextResponse(null, { status: 404 })
  const denied = guardAgentRoute(request)
  if (denied) return denied
  return NextResponse.json(await apiCredits(), { headers: { 'Cache-Control': 'private, no-store' } })
}
