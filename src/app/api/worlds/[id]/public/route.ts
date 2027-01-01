import { NextResponse } from 'next/server'

import { FORMS_LOBBY_ID } from '@/lib/forms-front-door'
import { ensureFormsLobby } from '@/lib/forms-lobby-server'
import { latestWorldCommandRevision, loadPublicWorld, recordVisit } from '@/lib/forge/world-server'

type RouteContext = { params: Promise<{ id: string }> }

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params
    // Mirror GET /api/worlds/[id]: make the Forms front door's lobby on its first cold public visit too.
    if (id === FORMS_LOBBY_ID) await ensureFormsLobby().catch(err => console.error('[Worlds] forms lobby:', err instanceof Error ? err.message : err))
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
