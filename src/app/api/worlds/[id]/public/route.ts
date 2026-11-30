import { NextResponse } from 'next/server'

import { latestWorldCommandRevision, loadPublicWorld, recordVisit } from '@/lib/forge/world-server'

type RouteContext = { params: Promise<{ id: string }> }

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params
    // The revision this copy is at, as GET /api/worlds/[id] gives it: a visitor who opened the world this way joins the
    // room with it and gets no second copy (Perf, 28 Nov: deep links and portal visits came this way). Read before the
    // world, so a save in between can only make it too low (a copy too many), never too high (a change missed).
    const revision = await latestWorldCommandRevision(id).catch(() => undefined)
    const result = await loadPublicWorld(id)
    if (!result) {
      return NextResponse.json({ error: 'World not found' }, { status: 404 })
    }

    recordVisit(id).catch(() => {})
    return NextResponse.json(result, {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        ...(revision !== undefined ? { 'x-oasis-world-revision': String(revision) } : {}),
      },
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error('[Worlds] GET public error:', msg)
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
