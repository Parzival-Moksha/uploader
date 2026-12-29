// The local key at the page server's door (see src/lib/local-token.ts). Without OASIS_LOCAL_TOKEN in the server's
// environment no key is asked for, but /api still answers only this Oasis's own page and programs on this machine.
// The hosted Oasis has its own door (scripts/demo/demo-server.mjs) and is left as it was.
// Then "only what ships" (src/lib/only-what-ships-server.ts): in the owner's own Oasis a model, avatar,
// animation or sound the package leaves out gets its shipped stand-in or a 404, as in a stranger's.
import { NextResponse, type NextRequest } from 'next/server'

import { FRAME_FENCE_MESSAGE, refusedInFrame } from '@/lib/frame-fence'
import { changesOnVisit, isApiPath, LOCAL_TOKEN_COOKIE, localGate, localhostRedirect, otherSiteRefusal, pageOrigins } from '@/lib/local-token'
import { gateVerdict, isGatedPath, prepareGate, type GateList, type PreparedGate } from '@/lib/only-what-ships-gate'
import { isHostedBuild } from './lib/hosted-build'

// Nothing to switch in the package or the hosted Oasis (they serve all they have); the route says so too.
const GATE_POSSIBLE = !isHostedBuild() && process.env.NEXT_PUBLIC_OASIS_EDITION !== 'slim'
const GATE_TTL_MS = 3000
const gateCache = new Map<string, { at: number; gate: Promise<PreparedGate> }>()
/** A page being opened or reloaded, not something a page asks for. */
function isPageVisit(request: NextRequest): boolean {
  const dest = request.headers.get('sec-fetch-dest')
  return dest === 'document' || (!dest && (request.headers.get('accept') || '').includes('text/html'))
}

/** The list as the route gives it for this browser's choice ('on' forces it on; '' follows the switch). */
function shippedGate(request: NextRequest, token: string, choice: string): Promise<PreparedGate> {
  const hit = gateCache.get(choice)
  if (hit && Date.now() - hit.at < GATE_TTL_MS) return hit.gate
  const headers: Record<string, string> = {}
  if (token) headers['x-oasis-token'] = token
  if (choice) headers.cookie = `oasis-only-what-ships=${choice}`
  const gate = fetch(new URL('/api/oasis/shipped', request.nextUrl.origin), { headers, cache: 'no-store' })
    .then(r => (r.ok ? r.json() as Promise<GateList> : null))
    .then(prepareGate, () => prepareGate(null))
  gateCache.set(choice, { at: Date.now(), gate })
  return gate
}

// Folders that moved: saved worlds still name the old path. quaternius-fantasy left in May (3a6af551) while its
// pack lives on as fantasy-props (the same Quaternius models; 57 placements in his worlds, 2 Dec).
const MOVED_FOLDERS: ReadonlyArray<readonly [string, string]> = [['/models/quaternius-fantasy/', '/models/fantasy-props/']]

async function onlyWhatShips(request: NextRequest, token: string): Promise<NextResponse> {
  const { pathname } = request.nextUrl
  // Settings reloads the page once a switch is written: a page visit drops what was kept, or that reload shows the old view
  // (Merge Kid's holds 4737 and 4740; however long the write took, the visit comes after it).
  if (isPageVisit(request)) gateCache.clear()
  for (const [from, to] of MOVED_FOLDERS) {
    if (pathname.startsWith(from)) return NextResponse.rewrite(new URL(to + pathname.slice(from.length) + request.nextUrl.search, request.url))
  }
  const choice = request.cookies.get('oasis-only-what-ships')?.value === 'on' ? 'on' : request.cookies.get('oasis-only-what-ships')?.value === 'off' ? 'off' : ''
  if (!GATE_POSSIBLE || !isGatedPath(pathname)) return NextResponse.next()
  // One gallery address shows two bodies (and portraits), by the switch: the browser asks again each time (a 304 from this
  // machine) instead of keeping the first answer for a year (Merge Kid on fb1bbb33). The package and the hosted Oasis have
  // no switch and never come here: they keep next.config.mjs's immutable header.
  const gallery = pathname.startsWith('/avatars/gallery/') ? { headers: { 'Cache-Control': 'no-cache' } } : undefined
  if (choice === 'off') return NextResponse.next(gallery)
  const verdict = gateVerdict(pathname, await shippedGate(request, token, choice))
  if (verdict.action === 'stand-in') return NextResponse.rewrite(new URL(verdict.to, request.url), { headers: { 'Cache-Control': 'no-cache' } })
  // Never kept: next.config.mjs marks these folders immutable for a year, and a refusal kept that long would outlive the switch.
  if (verdict.action === 'missing') return new NextResponse('Not in the package (Settings > Misc > Only what ships)', { status: 404, headers: { 'Cache-Control': 'no-store' } })
  return NextResponse.next(gallery)
}

export const config = {
  // Not the build's own files; everything else, pages and /api alike.
  matcher: ['/((?!_next/static|_next/image).*)'],
}

export async function middleware(request: NextRequest) {
  // Never inside another site's frame: a browser window's own page sending its frame here (src/lib/frame-fence.ts).
  if (refusedInFrame({ dest: request.headers.get('sec-fetch-dest'), site: request.headers.get('sec-fetch-site') })) {
    return new NextResponse(FRAME_FENCE_MESSAGE, { status: 403, headers: { 'content-type': 'text/plain; charset=utf-8', 'x-frame-options': 'DENY' } })
  }
  const required = (process.env.OASIS_LOCAL_TOKEN || '').trim()
  if (!required) {
    // Everything that is not a plain look (a form sent to a page too), and every /api address.
    const looks = request.method === 'GET' || request.method === 'HEAD'
    if (!isHostedBuild() && process.env.OASIS_MODE !== 'hosted' && (!looks || isApiPath(request.nextUrl.pathname) || changesOnVisit(request.nextUrl.pathname))) {
      const refusal = otherSiteRefusal({
        host: request.headers.get('host'), origin: request.headers.get('origin'), secFetchSite: request.headers.get('sec-fetch-site'),
      }, pageOrigins())
      if (refusal) return NextResponse.json({ error: refusal }, { status: 403 })
    }
    return onlyWhatShips(request, '')
  }
  // 127.0.0.1 has no key cookie (it lives on localhost): a page visit there goes to localhost instead.
  const moveTo = localhostRedirect({
    host: request.headers.get('host'), pathname: request.nextUrl.pathname, search: request.nextUrl.search,
    key: request.nextUrl.searchParams.get('key'), cookieToken: request.cookies.get(LOCAL_TOKEN_COOKIE)?.value || null,
    isDocument: isPageVisit(request),
  })
  if (moveTo) return NextResponse.redirect(moveTo)
  const auth = request.headers.get('authorization') || ''
  const verdict = localGate({
    host: request.headers.get('host'),
    origin: request.headers.get('origin'),
    secFetchSite: request.headers.get('sec-fetch-site'),
    pathname: request.nextUrl.pathname,
    key: request.nextUrl.searchParams.get('key'),
    cookieToken: request.cookies.get(LOCAL_TOKEN_COOKIE)?.value || null,
    headerToken: request.headers.get('x-oasis-token') || (auth.startsWith('Bearer ') ? auth.slice(7).trim() : null),
  }, required)
  if (verdict.action === 'deny') return NextResponse.json({ error: verdict.error }, { status: verdict.status })
  if (verdict.action === 'set-cookie') {
    // Keep the key out of the address bar and the history: store it, then show the same page without it.
    // Back to the very address that was asked for (localhost and 127.0.0.1 keep separate cookies).
    const clean = new URL(`${request.nextUrl.pathname}${request.nextUrl.search}`, `http://${request.headers.get('host')}`)
    clean.searchParams.delete('key')
    const response = NextResponse.redirect(clean)
    response.cookies.set(LOCAL_TOKEN_COOKIE, required, { sameSite: 'strict', path: '/', maxAge: 60 * 60 * 24 * 365 })
    return response
  }
  return onlyWhatShips(request, required)
}
