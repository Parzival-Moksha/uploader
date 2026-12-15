// /powerpoint stranger-facing door, part 1 (Architect, 13 Dec 2026).
// POST /api/slides/upload?deck=<16 hex from /api/slides/start>&n=<1..40>   body: one JPEG (image/jpeg), at most 1.9 MB.
// One picture per request so each fits nginx's 2 MB body limit. The server decodes and re-encodes it (sharp), so only
// a real, bounded JPEG is ever written, to the slide shelf (see slide-upload.ts), and only into a deck /api/slides/start issued to this caller. It never opens a PDF or a PowerPoint.

import { NextRequest, NextResponse } from 'next/server'

import { clientKeyFromRequest, consumeRateLimit } from '@/lib/relay/rate-limit'
import { getOasisMode, readBrowserSession } from '@/lib/session'
import { slideOwner } from '@/lib/slide-owner'
import { SLIDE_UPLOAD_MAX_BYTES, isDeckId, maybeSweepSlides, storeSlideJpeg } from '@/lib/slide-upload'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const PER_CLIENT = { limit: 150, windowMs: 10 * 60_000 }
const GLOBAL = { limit: 1500, windowMs: 60 * 60_000 }

async function readCapped(request: NextRequest, max: number): Promise<Uint8Array | null> {
  const reader = request.body?.getReader()
  if (!reader) return new Uint8Array(0)
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > max) { await reader.cancel().catch(() => undefined); return null }
      chunks.push(value)
    }
  } catch {
    return new Uint8Array(0)
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) { out.set(chunk, at); at += chunk.length }
  return out
}

export async function POST(request: NextRequest) {
  if (getOasisMode() === 'hosted' && !readBrowserSession(request)) {
    return NextResponse.json({ ok: false, message: 'Open the page again to start a session.' }, { status: 401 })
  }
  const client = consumeRateLimit({ key: `slides-upload:${clientKeyFromRequest(request.headers)}`, ...PER_CLIENT })
  const everyone = client.allowed ? consumeRateLimit({ key: 'slides-upload:global', ...GLOBAL }) : client
  if (!client.allowed || !everyone.allowed) {
    const retry = Math.max(client.retryAfterSeconds, everyone.retryAfterSeconds, 1)
    return NextResponse.json({ ok: false, message: 'Lots of slides coming in right now. Try again in a few minutes.' }, { status: 429, headers: { 'Retry-After': String(retry) } })
  }

  await maybeSweepSlides()
  const deck = request.nextUrl.searchParams.get('deck')
  const n = Number(request.nextUrl.searchParams.get('n'))
  if (!isDeckId(deck)) return NextResponse.json({ ok: false, message: 'Bad deck id.' }, { status: 400 })

  const declared = Number(request.headers.get('content-length') || 0)
  if (declared > SLIDE_UPLOAD_MAX_BYTES) return NextResponse.json({ ok: false, message: 'That slide picture is too big.' }, { status: 413 })
  // No content-length (chunked) must not mean an unbounded read: stop reading once the cap is passed.
  const bytes = await readCapped(request, SLIDE_UPLOAD_MAX_BYTES)
  if (!bytes) return NextResponse.json({ ok: false, message: 'That slide picture is too big.' }, { status: 413 })

  const stored = await storeSlideJpeg(deck, n, bytes, slideOwner(request))
  if (!stored.ok) return NextResponse.json({ ok: false, message: stored.message }, { status: stored.status || 400 })
  return NextResponse.json({ ok: true, n, width: stored.width, height: stored.height })
}
