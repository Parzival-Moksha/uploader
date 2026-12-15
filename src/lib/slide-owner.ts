// Who owns a slide deck: the browser session when there is one (hosted), else the client address (local, no session).
import type { NextRequest } from 'next/server'

import { clientKeyFromRequest } from '@/lib/relay/rate-limit'
import { readBrowserSession } from '@/lib/session'

export function slideOwner(request: NextRequest): string {
  const session = readBrowserSession(request)
  return session ? `session:${session.browserSessionId}` : `client:${clientKeyFromRequest(request.headers)}`
}
