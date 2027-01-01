// One receipt: correct it, remove it ({ removed: true }) or bring it back ({ removed: false }).
import { NextResponse } from 'next/server'
import { guardAgentRoute } from '@/lib/local-request-guard'
import { changeEntry, PICTURE_MAX_BYTES } from '@/lib/books/books-server'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  if (Number(request.headers.get('content-length') || 0) > PICTURE_MAX_BYTES * 4 / 3 + 10_000) return NextResponse.json({ error: 'The picture is larger than 8 MB.' }, { status: 413 })
  try {
    const answer = await changeEntry((await context.params).id, await request.json().catch(() => null))
    return NextResponse.json(answer, { status: answer.ok ? 200 : answer.status })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'The book could not be read.' }, { status: 500 })
  }
}
