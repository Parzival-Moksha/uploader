// The Studio's show files (show worlds, step 2; lib/studio/shows-server.ts). POST { name }: a new show (a copy of
// default; the name is lowercase letters and dashes and is its file's name). GET: every show at once, so the switch
// at the door is a state change on the page with no loading (Tyler, 14:25). PUT { show, station, value }: one station of
// one show. His own Oasis only: never on the deployed Oasis, from this machine only, the folder from this machine's
// settings, no path from the caller.
import { NextRequest, NextResponse } from 'next/server'
import { guardAgentRoute } from '@/lib/local-request-guard'
import { isHostedOasis } from '@/lib/oasis-profile'
import { createShow, readAllShows, writeShowStation } from '@/lib/studio/shows-server'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })

function refused(request: NextRequest): Response | null {
  if (isHostedOasis()) return fail(404, 'Not found')
  return guardAgentRoute(request)
}

export async function GET(request: NextRequest) {
  const denied = refused(request)
  if (denied) return denied
  return NextResponse.json({ ok: true, shows: readAllShows() }, { headers: { 'cache-control': 'no-store' } })
}

export async function PUT(request: NextRequest) {
  const denied = refused(request)
  if (denied) return denied
  const raw = await request.text().catch(() => '')
  if (raw.length > 2048) return fail(413, 'Too much for one station.')
  let body: Record<string, unknown> = {}
  try { body = JSON.parse(raw || '{}') as Record<string, unknown> } catch { return fail(400, 'Not JSON.') }
  try {
    const result = writeShowStation(body.show, body.station, body.value, 'owner (the Studio)')
    if (!result.ok) return fail(result.status, result.error)
    return NextResponse.json({ ok: true, from: result.from, to: result.to })
  } catch (error) {
    return fail(500, `The show file could not be written: ${error instanceof Error ? error.message : 'unknown'}`)
  }
}

export async function POST(request: NextRequest) {
  const denied = refused(request)
  if (denied) return denied
  const raw = await request.text().catch(() => '')
  if (raw.length > 512) return fail(413, 'Too much for a show name.')
  let body: Record<string, unknown> = {}
  try { body = JSON.parse(raw || '{}') as Record<string, unknown> } catch { return fail(400, 'Not JSON.') }
  try {
    const result = createShow(body.name, 'owner (the Studio)')
    if (!result.ok) return fail(result.status, result.error)
    return NextResponse.json({ ok: true, show: result.show, shows: readAllShows() })
  } catch (error) {
    return fail(500, `The show could not be made: ${error instanceof Error ? error.message : 'unknown'}`)
  }
}
