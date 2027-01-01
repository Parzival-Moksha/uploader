// Authorized presenter-only read route for a deck's saved 2way.space audience plan.
// Quiz answers stay off public/unlisted GET /api/worlds/[id]; only the world's owner (or local owner/admin)
// can read this endpoint.

import { NextRequest, NextResponse } from 'next/server'

import { prisma } from '@/lib/db'
import { getOasisMode } from '@/lib/oasis-profile'
import { getOasisUserId, readBrowserSession } from '@/lib/session'
import { assertCanEditWorldSettings, WorldAccessError } from '@/lib/forge/world-access'
import { loadWorldAudiencePlan } from '@/lib/slide-audience-plan'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(request: NextRequest) {
  const worldId = (request.nextUrl.searchParams.get('worldId') || request.nextUrl.searchParams.get('world') || '').trim()
  if (!worldId) {
    return NextResponse.json({ ok: false, message: 'Missing worldId.' }, { status: 400 })
  }

  const mode = getOasisMode()
  let userId: string
  if (mode === 'hosted') {
    const session = readBrowserSession(request)
    if (!session) {
      return NextResponse.json({ ok: false, message: 'Presenter session required.' }, { status: 401 })
    }
    // Match POST /api/slides/create, which assigns hosted deck ownership to the verified browser session ID
    // even when the same browser also holds an admin cookie.
    userId = session.browserSessionId
  } else {
    userId = await getOasisUserId(request)
  }

  const world = await prisma.world.findFirst({
    where: { id: worldId },
    select: { id: true, userId: true, visibility: true },
  })
  if (!world) {
    return NextResponse.json({ ok: false, message: 'World not found.' }, { status: 404 })
  }

  try {
    assertCanEditWorldSettings({ userId, mode }, world)
  } catch (err) {
    const status = err instanceof WorldAccessError ? err.status : 403
    return NextResponse.json({ ok: false, message: 'Only the presenter who owns this deck can read its audience plan.' }, { status })
  }

  const stored = await loadWorldAudiencePlan(worldId)
  return NextResponse.json(
    { ok: true, plan: stored?.plan ?? null, ...(stored?.anchors ? { anchors: stored.anchors } : {}) },
    { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate' } },
  )
}
