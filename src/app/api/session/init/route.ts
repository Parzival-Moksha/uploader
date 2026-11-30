/**
 * GET /api/session/init
 *
 * Idempotent endpoint that ensures the caller has a valid `oasis_session`
 * cookie. If the request already carries one, the existing browserSessionId
 * is echoed back. If not, a new id is minted, the cookie is stamped, and
 * the new id is returned.
 *
 * Why a route instead of middleware:
 *   - Next 14 middleware runs on Edge runtime, which lacks `node:crypto`.
 *     A Node-runtime route lets us share `lib/relay/auth.ts` between Next
 *     and the relay sidecar without a Web-Crypto fork.
 *   - The browser calls this exactly once per session (on app boot),
 *     before any flow that needs identity (pairing, WS upgrade).
 */

import { NextRequest } from 'next/server'

import {
  SESSION_COOKIE_MAX_AGE_S,
  SESSION_COOKIE_NAME,
  getOasisMode,
  getOasisProfile,
  getOasisCapabilities,
  mintSessionCookieValue,
  readBrowserSession,
} from '@/lib/session'
import { recordOasisAnalyticsEvent } from '@/lib/oasis-analytics'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

function jsonWithCookie(payload: unknown, cookieValue?: string) {
  const headers = new Headers({ 'content-type': 'application/json' })
  if (cookieValue) {
    const attrs = [
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(cookieValue)}`,
      `Path=/`,
      `Max-Age=${SESSION_COOKIE_MAX_AGE_S}`,
      `SameSite=Lax`,
      `HttpOnly`,
    ]
    if (getOasisMode() === 'hosted') attrs.push('Secure')
    headers.set('set-cookie', attrs.join('; '))
  }
  return new Response(JSON.stringify(payload), { status: 200, headers })
}

export async function GET(request: NextRequest) {
  const existing = readBrowserSession(request)
  // The hosted Oasis records no visit rows here: they carried the real session id across days (Merge Goat, 29 Nov);
  // the page's session_start (day-only ids and a 'visit' word) counts visits there.
  const hosted = getOasisMode() === 'hosted'
  if (existing) {
    if (!hosted) await recordOasisAnalyticsEvent({
      request,
      eventType: 'return_visit',
      sessionId: existing.browserSessionId,
      source: 'session-init',
      metadata: {
        mode: getOasisMode(),
        profile: getOasisProfile(),
        minted: false,
      },
    })
    return jsonWithCookie({
      ok: true,
      browserSessionId: existing.browserSessionId,
      minted: false,
      mode: getOasisMode(),
      profile: getOasisProfile(),
      capabilities: getOasisCapabilities(request),
    })
  }
  const minted = mintSessionCookieValue()
  if (!hosted) await recordOasisAnalyticsEvent({
    request,
    eventType: 'new_visit',
    sessionId: minted.browserSessionId,
    userId: minted.browserSessionId,
    source: 'session-init',
    metadata: {
      mode: getOasisMode(),
      profile: getOasisProfile(),
      minted: true,
    },
  })
  return jsonWithCookie(
    {
      ok: true,
      browserSessionId: minted.browserSessionId,
      minted: true,
      mode: getOasisMode(),
      profile: getOasisProfile(),
      capabilities: getOasisCapabilities(request),
    },
    minted.cookieValue,
  )
}
