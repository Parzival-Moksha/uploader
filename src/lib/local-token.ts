// The local key, in the browser. When the Oasis runs with a key (scripts/oasis.mjs starts it that way in the
// slim edition), the page is opened with ?key=…; the page server turns that into the `oasis_token` cookie
// (src/middleware.ts), which rides along on every request to the page server. The agent engine listens on
// another address, where the cookie does not go, so links to it carry the key as ?token=.
export const LOCAL_TOKEN_COOKIE = 'oasis_token'

/** The key from the cookie; '' when the Oasis runs without one. */
export function localToken(cookie: string | undefined = typeof document === 'undefined' ? '' : document.cookie): string {
  for (const part of (cookie || '').split(';')) {
    const [name, ...rest] = part.trim().split('=')
    if (name === LOCAL_TOKEN_COOKIE) return decodeURIComponent(rest.join('='))
  }
  return ''
}

/** The same address with the key added, when there is one. */
export function withLocalToken(url: string, token: string = localToken()): string {
  if (!token) return url
  try {
    const parsed = new URL(url)
    parsed.searchParams.set('token', token)
    return parsed.toString()
  } catch {
    return url
  }
}

/** Constant-time comparison for two short strings. */
export function sameToken(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

export function isLoopbackHost(host: string | null | undefined): boolean {
  if (!host) return false
  const name = host.startsWith('[') ? host.slice(0, host.indexOf(']') + 1) : host.split(':')[0]
  return LOOPBACK_HOSTS.has(name.toLowerCase())
}

/**
 * A page opened on 127.0.0.1 has no key: the key's cookie lives on localhost (`oasis.mjs open` opens localhost,
 * and the two names keep separate cookies). A page visit there without a key and without the cookie goes to the
 * same address on localhost, instead of the "no key" message (Anorak, 28 Nov: the trap a person met). The address
 * to go to, or null.
 */
export function localhostRedirect(req: { host: string | null; pathname: string; search: string; key: string | null; cookieToken: string | null; isDocument: boolean }): string | null {
  if (!req.isDocument || req.key || req.cookieToken || req.pathname.startsWith('/api/')) return null
  const host = req.host || ''
  if (!/^127\.0\.0\.1(:\d+)?$/.test(host)) return null
  return `http://localhost${host.slice('127.0.0.1'.length)}${req.pathname}${req.search}`
}

export interface LocalGateRequest {
  host: string | null
  origin: string | null
  secFetchSite: string | null
  pathname: string
  /** ?key= on the address */
  key: string | null
  cookieToken: string | null
  headerToken: string | null
}

function plainPath(pathname: string): string {
  let path = pathname
  try { path = decodeURIComponent(pathname) } catch { /* a broken escape: judge it as written */ }
  return path.replace(/\\/g, '/')
}

/** Is this address under /api, however it is spelled? */
export function isApiPath(pathname: string): boolean {
  return /^\/+api(\/|$)/i.test(plainPath(pathname))
}

/** /demo makes a world when it is visited (src/app/demo/route.ts): a visit another site sends is refused too. */
export function changesOnVisit(pathname: string): boolean {
  return /^\/+demo(\/|$)/i.test(plainPath(pathname))
}

/** OASIS_PAGE_ORIGINS: the exact addresses, besides this machine's own names, this page is opened at (a party, dev:lan). */
export function pageOrigins(list: string | undefined = process.env.OASIS_PAGE_ORIGINS): string[] {
  return (list || '').split(',').flatMap(entry => {
    try {
      const url = new URL(entry.trim())
      return url.protocol === 'http:' || url.protocol === 'https:' ? [url.origin] : []
    } catch {
      return []
    }
  })
}

/**
 * Where an /api request comes from: null when it is this Oasis's own page, or a program that names no page (agents,
 * scripts, the engine); else why it is refused. `pages` are the named addresses of pageOrigins().
 */
export function otherSiteRefusal(req: { host: string | null; origin: string | null; secFetchSite: string | null }, pages: readonly string[] = []): string | null {
  const host = (req.host || '').toLowerCase()
  if (!isLoopbackHost(host) && !pages.some(page => new URL(page).host === host)) return 'The Oasis answers on this machine only.'
  const site = (req.secFetchSite || '').toLowerCase()
  if (site === 'cross-site') return 'Requests from other sites are refused.'
  if (req.origin && pages.includes(req.origin)) return null
  // Another port of this machine counts as the same site, and a plain look names no origin.
  if (site === 'same-site') return 'Requests from other origins are refused.'
  if (!req.origin) return null
  try {
    if (new URL(req.origin).host === host) return null
  } catch { /* "null", or no address at all */ }
  return 'Requests from other origins are refused.'
}

export type LocalGateVerdict =
  | { action: 'pass' }
  | { action: 'set-cookie' }
  | { action: 'deny'; status: number; error: string }

/**
 * What the page server does with a request when it runs with a local key.
 * Pages and static files load without it (the page has to load before it can be given the key); everything
 * under /api needs it, from a loopback address, and not from another site.
 */
export function localGate(req: LocalGateRequest, required: string): LocalGateVerdict {
  if (!required) return { action: 'pass' }
  if (!isLoopbackHost(req.host)) return { action: 'deny', status: 403, error: 'The Oasis answers on this machine only.' }
  if (changesOnVisit(req.pathname)) {
    const refused = otherSiteRefusal(req)
    if (refused) return { action: 'deny', status: 403, error: refused }
  }
  if (!isApiPath(req.pathname)) return req.key && sameToken(req.key, required) ? { action: 'set-cookie' } : { action: 'pass' }
  const refusal = otherSiteRefusal(req)
  if (refusal) return { action: 'deny', status: 403, error: refusal }
  const given = req.headerToken || req.cookieToken || ''
  if (!sameToken(given, required)) return { action: 'deny', status: 401, error: 'This Oasis asks for its local key. Open it with `node scripts/oasis.mjs open` in its folder (or /oasis with the Claude Code plugin).' }
  return { action: 'pass' }
}
