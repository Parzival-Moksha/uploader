// GET /api/slides/img/<deck>/<NNN.jpg>: a slide picture from the slide shelf (slidesRoot(), outside public/).
// A deck nobody built a world from stops being served after 3 hours. Only a 16-hex deck and a NNN.jpg name are read, so no path can leave the shelf.

import { readFile } from 'fs/promises'
import { join } from 'path'

import { NextRequest } from 'next/server'

import { deckStatus, isDeckId, isSlideFile, slidesRoot } from '@/lib/slide-upload'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(_request: NextRequest, { params }: { params: { deck: string; file: string } }) {
  if (!isDeckId(params.deck) || !isSlideFile(params.file)) return new Response('Not found', { status: 404 })
  const status = await deckStatus(params.deck)
  if (status === 'gone') return new Response('Not found', { status: 404 })
  try {
    const bytes = await readFile(join(slidesRoot(), params.deck, params.file))
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        'content-type': 'image/jpeg',
        'content-length': String(bytes.length),
        // A picture whose world was never built must not outlive its 3 hours in a browser or CDN cache.
        'cache-control': status === 'used' ? 'public, max-age=3600' : 'no-store',
        'x-content-type-options': 'nosniff',
      },
    })
  } catch {
    return new Response('Not found', { status: 404 })
  }
}
