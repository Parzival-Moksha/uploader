// Forms v2 stranger-facing door (Architect, 13 Dec 2026).
// POST /api/forms/create { formUrl } -> { ok, worldUrl, qrUrl, worldName, fieldCount }
// Exists so the public /forms page never needs /api/oasis-tools (which exposes EVERY tool). This route can do one
// thing: turn a public Google Form URL into an unlisted hall world. Rate-limited per client and globally.

import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { callTool } from '@/lib/mcp/oasis-tools'
import { getOasisMode, readBrowserSession } from '@/lib/session'
import { isPublicGoogleFormUrl } from '@/lib/forms-url'
import { isFormsTemplateId } from '@/lib/forms-templates'
import { isFormHallLayout } from '@/lib/google-form-hall'
import { clientKeyFromRequest, consumeRateLimit } from '@/lib/relay/rate-limit'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const PER_CLIENT = { limit: 6, windowMs: 10 * 60_000 }
const WORLDS_PER_VISITOR = 8
const GLOBAL = { limit: 120, windowMs: 60 * 60_000 }

function publicBaseUrl(request: NextRequest): string {
  const proto = (request.headers.get('x-forwarded-proto') || '').split(',')[0]?.trim()
  const host = (request.headers.get('x-forwarded-host') || request.headers.get('host') || '').split(',')[0]?.trim()
  if (!host) return ''
  const loopback = host.startsWith('127.0.0.1') || host.startsWith('localhost') || host.startsWith('[::1]')
  return `${proto === 'http' && !loopback ? 'https' : proto || (loopback ? 'http' : 'https')}://${host}`
}

export async function POST(request: NextRequest) {
  const mode = getOasisMode()
  const session = readBrowserSession(request)
  if (mode === 'hosted' && !session) {
    return NextResponse.json({ ok: false, message: 'Open the page again to start a session.' }, { status: 401 })
  }

  const client = consumeRateLimit({ key: `forms-create:${clientKeyFromRequest(request.headers)}`, ...PER_CLIENT })
  const everyone = client.allowed ? consumeRateLimit({ key: 'forms-create:global', ...GLOBAL }) : client
  if (!client.allowed || !everyone.allowed) {
    const retry = Math.max(client.retryAfterSeconds, everyone.retryAfterSeconds, 1)
    return NextResponse.json({ ok: false, message: 'Lots of forms being built right now. Try again in a few minutes.' }, { status: 429, headers: { 'Retry-After': String(retry) } })
  }

  const body = await request.json().catch(() => null) as { formUrl?: unknown; showcase?: unknown; template?: unknown; layout?: unknown } | null
  // "Try a showcase form": the built-in question list, no Google involved (lib/forms-showcase.ts).
  const showcase = body?.showcase === true
  // A sample template (lib/forms-templates.ts): a fixed form in its own look; only the three known ids are accepted.
  const template = isFormsTemplateId(body?.template) ? body.template : null
  const layout = isFormHallLayout(body?.layout) ? body.layout : undefined
  const formUrl = typeof body?.formUrl === 'string' ? body.formUrl.trim() : ''
  if (!showcase && !template && !isPublicGoogleFormUrl(formUrl)) {
    return NextResponse.json({ ok: false, message: 'Paste a public Google Forms link (docs.google.com/forms/... or forms.gle/...).' }, { status: 400 })
  }

  // A stranger cannot fill the database: a visitor session keeps at most WORLDS_PER_VISITOR worlds.
  if (mode === 'hosted' && session) {
    const owned = await prisma.world.count({ where: { userId: session.browserSessionId } }).catch(() => 0)
    if (owned >= WORLDS_PER_VISITOR) {
      return NextResponse.json({ ok: false, message: `You already have ${WORLDS_PER_VISITOR} form worlds. Reuse one of your links.` }, { status: 429 })
    }
  }

  try {
    const baseArgs = { publicBaseUrl: publicBaseUrl(request), ...(layout ? { layout } : {}) }
    const result = await callTool('create_world_from_google_form', template ? { template, ...baseArgs } : showcase ? { showcase: true, ...baseArgs } : { formUrl, ...baseArgs }, {
      source: 'api',
      userId: session?.browserSessionId || 'local-user',
      requireExplicitWorld: false,
    })
    const data = (result.data || {}) as { worldUrl?: string; qrUrl?: string; worldName?: string; fields?: unknown[]; layout?: string }
    if (!result.ok || !data.worldUrl) {
      return NextResponse.json({ ok: false, message: result.message || 'Could not build the hall. Is the form public?' }, { status: 422 })
    }
    return NextResponse.json({
      ok: true,
      worldUrl: data.worldUrl,
      qrUrl: data.qrUrl,
      worldName: data.worldName || 'Your form',
      fieldCount: data.fields?.length ?? 0,
      ...(data.layout ? { layout: data.layout } : {}),
    })
  } catch (error) {
    console.error('[forms/create] crashed', error)
    return NextResponse.json({ ok: false, message: 'Could not build the hall. Try again.' }, { status: 500 })
  }
}
