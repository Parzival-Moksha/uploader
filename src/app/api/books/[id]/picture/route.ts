import { NextResponse } from 'next/server'
import { guardAgentRoute } from '@/lib/local-request-guard'
import { readPicture } from '@/lib/books/books-server'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  const picture = await readPicture((await context.params).id).catch(() => null)
  if (!picture) return NextResponse.json({ error: 'No picture' }, { status: 404 })
  return new NextResponse(new Uint8Array(picture.bytes), {
    headers: { 'content-type': picture.ext === 'jpg' ? 'image/jpeg' : `image/${picture.ext}`, 'cache-control': 'private, no-cache', 'x-content-type-options': 'nosniff' },
  })
}
