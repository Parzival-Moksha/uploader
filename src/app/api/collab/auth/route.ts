// POST /api/collab/auth — this Oasis signs one Online Oasis server nonce with its own identity key
// (src/lib/collab/collab-identity-key.ts), so the page can open a session there without the key ever reaching it.
// Body { nonce, origin } (origin = the Online server's own origin) -> 200 { assertion, publicKey }.
//
// Only this machine's own page may ask (Hacker's online-v1 spec §1): checkAgentRequest (loopback Host/Origin, 404 on a
// hosted Oasis), POST with content-type application/json, an Origin header equal to this page's own origin,
// Sec-Fetch-Site same-origin when sent, no CORS headers. 30 a minute, 300 an hour. The deployed Oasis never carries
// this route (scripts/demo/make-tree.mjs keeps only KEEP_API). Errors: 400 bad request, 403 origin, 404, 429.

import { NextRequest, NextResponse } from 'next/server'
import { checkAgentRequest } from '@/lib/local-request-guard'
import { AuthRate, NONCE_SHAPE, loadOrCreateIdentityKey, serverOriginAllowed, signCollabAssertion } from '@/lib/collab/collab-identity-key'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const rate = new AuthRate()
const NO_STORE = { 'cache-control': 'no-store' }
const answer = (status: number, body: Record<string, unknown>) => NextResponse.json(body, { status, headers: NO_STORE })

/** The page's own origin: an Origin header whose host is exactly this request's Host. */
function fromOwnPage(request: NextRequest): boolean {
  const origin = request.headers.get('origin')
  const host = request.headers.get('host')
  if (!origin || !host) return false
  try {
    const url = new URL(origin)
    return url.origin === origin && url.host === host && (url.protocol === 'http:' || url.protocol === 'https:')
  } catch {
    return false
  }
}

export async function POST(request: NextRequest) {
  const denial = checkAgentRequest(request)
  if (denial) return answer(denial.status, { error: denial.status === 404 ? 'Not found' : 'forbidden' })
  if (!fromOwnPage(request)) return answer(403, { error: 'forbidden' })
  const fetchSite = request.headers.get('sec-fetch-site')
  if (fetchSite && fetchSite.toLowerCase() !== 'same-origin') return answer(403, { error: 'forbidden' })
  const type = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
  if (type !== 'application/json') return answer(400, { error: 'bad request' })
  if (!rate.take()) return answer(429, { error: 'slow down' })

  let body: unknown
  try {
    const text = await request.text()
    if (text.length > 2048) return answer(400, { error: 'bad request' })
    body = JSON.parse(text)
  } catch {
    return answer(400, { error: 'bad request' })
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return answer(400, { error: 'bad request' })
  const { nonce, origin } = body as { nonce?: unknown; origin?: unknown }
  if (typeof nonce !== 'string' || !NONCE_SHAPE.test(nonce) || typeof origin !== 'string') return answer(400, { error: 'bad request' })
  if (!serverOriginAllowed(origin)) return answer(403, { error: 'origin' })

  let identity
  try {
    identity = loadOrCreateIdentityKey()
  } catch {
    console.error('[collab-auth] identity key unreadable')
    return answer(500, { error: 'identity key unavailable' })
  }
  return answer(200, signCollabAssertion({ nonce, origin }, identity))
}
