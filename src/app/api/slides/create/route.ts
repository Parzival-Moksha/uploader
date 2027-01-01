// /powerpoint stranger-facing door, part 2 (Architect, 13 Dec 2026).
// POST /api/slides/create { deck, count, style: 'boards' | 'stars', name? } -> { ok, worldUrl, qrUrl, worldName, slideCount }
// Exists so the public /powerpoint page never needs /api/oasis-tools (which exposes every tool). It can do one thing:
// turn the slide pictures already uploaded under the slide shelf (this caller's deck) into an unlisted gallery world.

import { NextRequest, NextResponse } from 'next/server'

import { prisma } from '@/lib/db'
import { worldQrImage } from '@/lib/collab/qr'
import { callTool } from '@/lib/mcp/oasis-tools'
import { clientKeyFromRequest, consumeRateLimit } from '@/lib/relay/rate-limit'
import { getOasisMode, readBrowserSession } from '@/lib/session'
import { isSlideLayoutKind, isSlideStyle, type SlideLayoutKind } from '@/lib/slide-gallery'
import { sanitizeSlideStudio, type AppliedSlideStudio, type NormalizedSlideStudio } from '@/lib/powerpoint-studio-contract'
import { slideOwner } from '@/lib/slide-owner'
import { SLIDE_WEB_MAX, deckResult, isDeckId, markDeckUsed, maybeSweepSlides, readDeck, type DeckResult } from '@/lib/slide-upload'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const PER_CLIENT = { limit: 8, windowMs: 10 * 60_000 }
const WORLDS_PER_VISITOR = 8
const GLOBAL = { limit: 60, windowMs: 60 * 60_000 }

const KNOWN_OASIS_HOSTS = new Set([
  '04515.xyz',
  'www.04515.xyz',
  'demo.04515.xyz',
  'forms.04515.xyz',
  'powerpoint.04515.xyz',
  'slides.04515.xyz',
  'collab.04515.xyz',
  '3d.04515.xyz',
])

function validatedOasisOrigin(request: NextRequest): string | null {
  const rawForwarded = (request.headers.get('x-forwarded-host') || '').split(',')[0]?.trim().toLowerCase() ?? ''
  const allowedForwarded = rawForwarded.replace(/:443$/, '').replace(/\.+$/, '')
  if (allowedForwarded && KNOWN_OASIS_HOSTS.has(allowedForwarded)) {
    return `https://${allowedForwarded}`
  }
  return null
}

function publicBaseUrl(request: NextRequest): string {
  const allowed = validatedOasisOrigin(request)
  if (allowed) return allowed
  const configured = process.env.NEXT_PUBLIC_OASIS_URL?.trim()
  if (configured) return configured.replace(/\/+$/, '')
  const proto = (request.headers.get('x-forwarded-proto') || '').split(',')[0]?.trim()
  const host = (request.headers.get('x-forwarded-host') || request.headers.get('host') || '').split(',')[0]?.trim()
  if (!host) return ''
  const loopback = host.startsWith('127.0.0.1') || host.startsWith('localhost') || host.startsWith('[::1]')
  return `${proto === 'http' && !loopback ? 'https' : proto || (loopback ? 'http' : 'https')}://${host}`
}

function worldUrlForOrigin(storedWorldUrl: string, targetOrigin: string | null): string {
  if (!targetOrigin) return storedWorldUrl
  try {
    const parsed = new URL(storedWorldUrl)
    const host = parsed.hostname.toLowerCase().replace(/\.+$/, '')
    if (!KNOWN_OASIS_HOSTS.has(host)) return storedWorldUrl
    return `${targetOrigin}${parsed.pathname}${parsed.search}${parsed.hash}`
  } catch {
    return storedWorldUrl
  }
}

export async function POST(request: NextRequest) {
  const mode = getOasisMode()
  const session = readBrowserSession(request)
  if (mode === 'hosted' && !session) {
    return NextResponse.json({ ok: false, message: 'Open the page again to start a session.' }, { status: 401 })
  }

  const client = consumeRateLimit({ key: `slides-create:${clientKeyFromRequest(request.headers)}`, ...PER_CLIENT })
  const everyone = client.allowed ? consumeRateLimit({ key: 'slides-create:global', ...GLOBAL }) : client
  if (!client.allowed || !everyone.allowed) {
    const retry = Math.max(client.retryAfterSeconds, everyone.retryAfterSeconds, 1)
    return NextResponse.json({ ok: false, message: 'Lots of presentations being built right now. Try again in a few minutes.' }, { status: 429, headers: { 'Retry-After': String(retry) } })
  }

  const body = await request.json().catch(() => null) as { deck?: unknown; count?: unknown; style?: unknown; layout?: unknown; name?: unknown; studio?: unknown } | null
  const count = Number(body?.count)
  if (!isDeckId(body?.deck) || !Number.isInteger(count) || count < 1 || count > SLIDE_WEB_MAX) {
    return NextResponse.json({ ok: false, message: 'Upload your slides first.' }, { status: 400 })
  }
  const style = isSlideStyle(body?.style) ? body.style : 'boards'
  const layout = isSlideLayoutKind(body?.layout) ? body.layout : 'circle'
  const name = typeof body?.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 80) : 'Presentation'
  const studio = sanitizeSlideStudio(body?.studio, count)

  const owner = slideOwner(request)
  const allowedOrigin = validatedOasisOrigin(request)
  // A retry for a deck that already became a world (the first answer was lost) gets the same link, not a second world.
  const earlier = await deckResult(body.deck as string, owner)
  if (earlier) return respond(galleryResult(earlier, allowedOrigin))

  // One build per deck at a time: a retry that arrives while the first Create is still building (the page gave up on it)
  // waits for that build and gets its answer, instead of building a second world.
  const key = `${owner}|${body.deck}`
  const running = building.get(key)
  if (running) return respond(outcomeForOrigin(await running, allowedOrigin))
  const work = buildWorld({ deck: body.deck as string, count, style, layout, name, studio, owner, session, mode, base: publicBaseUrl(request), allowedOrigin })
  building.set(key, work)
  try {
    return respond(await work)
  } finally {
    building.delete(key)
  }
}

type Outcome = { status: number; body: Record<string, unknown> }
const building = new Map<string, Promise<Outcome>>()

// A retry can find the deck at either lookup. Never forward a QR address from an old record,
// and keep cached Oasis links aligned with the caller's validated Oasis host.
function galleryResult({ worldUrl, worldName, slideCount, appliedStudio }: DeckResult, targetOrigin: string | null = null): Outcome {
  const resolvedUrl = worldUrlForOrigin(worldUrl, targetOrigin)
  return {
    status: 200,
    body: {
      ok: true,
      worldUrl: resolvedUrl,
      worldName,
      slideCount,
      qrUrl: worldQrImage(resolvedUrl),
      ...(appliedStudio ? { appliedStudio } : {}),
    },
  }
}

function outcomeForOrigin(outcome: Outcome, targetOrigin: string | null): Outcome {
  if (outcome.status !== 200 || typeof outcome.body.worldUrl !== 'string' || !targetOrigin) return outcome
  const resolvedUrl = worldUrlForOrigin(outcome.body.worldUrl, targetOrigin)
  if (resolvedUrl === outcome.body.worldUrl) return outcome
  return {
    status: outcome.status,
    body: { ...outcome.body, worldUrl: resolvedUrl, qrUrl: worldQrImage(resolvedUrl) },
  }
}

function respond(outcome: Outcome) {
  return NextResponse.json(outcome.body, { status: outcome.status })
}

async function buildWorld(input: {
  deck: string
  count: number
  style: 'boards' | 'stars'
  layout: SlideLayoutKind
  name: string
  studio: NormalizedSlideStudio | null
  owner: string
  session: ReturnType<typeof readBrowserSession>
  mode: ReturnType<typeof getOasisMode>
  base: string
  allowedOrigin: string | null
}): Promise<Outcome> {
  const { deck, count, style, layout, name, studio, owner, session, mode } = input
  try {
    // The first Create may have finished while this one waited its turn at the door.
    const finished = await deckResult(deck, owner)
    if (finished) return galleryResult(finished, input.allowedOrigin)
    await maybeSweepSlides()

    if (mode === 'hosted' && session) {
      const owned = await prisma.world.count({ where: { userId: session.browserSessionId } }).catch(() => 0)
      if (owned >= WORLDS_PER_VISITOR) {
        return { status: 429, body: { ok: false, message: `You already have ${WORLDS_PER_VISITOR} worlds. Reuse one of your links.` } }
      }
    }

    const read = await readDeck(deck, count, owner)
    if (!read.ok) {
      return read.reason === 'incomplete'
        ? { status: 422, body: { ok: false, code: 'incomplete', message: 'Some slides did not arrive. Press Build to send them again.' } }
        : { status: 410, body: { ok: false, code: 'invalid', message: 'That upload is no longer available. Press Build to start again.' } }
    }
    const slides = read.slides

    const result = await callTool(
      'create_world_from_slides',
      { slides, style, layout, name, publicBaseUrl: input.base, ...(studio ? { studio } : {}) },
      {
        source: 'api',
        userId: session?.browserSessionId || 'local-user',
        requireExplicitWorld: false,
      },
    )
    const data = (result.data || {}) as Partial<DeckResult> & { appliedStudio?: AppliedSlideStudio; worldId?: string }
    if (!result.ok || !data.worldUrl) {
      // The builder failed; the pictures are fine, so the page keeps the deck and retries Create only.
      return { status: 502, body: { ok: false, code: 'build', message: result.message || 'Could not build the gallery. Try again.' } }
    }
    const made: DeckResult = {
      ...(typeof data.worldId === 'string' && data.worldId ? { worldId: data.worldId } : {}),
      worldUrl: data.worldUrl,
      worldName: data.worldName || name,
      slideCount: data.slideCount ?? slides.length,
      ...(data.appliedStudio ? { appliedStudio: data.appliedStudio } : {}),
    }
    await markDeckUsed(deck, made)
    return galleryResult(made)
  } catch (error) {
    console.error('[slides/create] crashed', error)
    return { status: 500, body: { ok: false, message: 'Could not build the gallery. Try again.' } }
  }
}
