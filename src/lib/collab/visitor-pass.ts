'use client'

/**
 * A link visitor's pass (packages/oasis-room-server/COLLAB.md, POST /visit-pass): the link names one world, the browser's
 * key signs, and the room server gives a pass for that world for 30 minutes.
 *
 * What the link carries (a code or an invite) goes into the body of that one request and nowhere else: no address, no
 * header, no log. This tab keeps it beside the pass (sessionStorage) until the visit ends, so that a phone that slept or a
 * reload gets back in when the pass has run out. The password is never kept. Once a visit is forgotten, an answer still
 * on its way brings nothing back.
 */
import { signVisitorAssertion, visitorKey, type VisitorKey } from './visitor-key'

export type VisitLink = { world: string } | { code: string } | { invite: string }

const ID = /^[A-Za-z0-9_-]{22}$/
const CODE = /^[A-HJ-NP-Z2-9]{6}$/i
/** `#world=<id>`, `#code=<code>` or `#invite=<invite>`. A link names exactly one thing. */
export function parseVisitLink(hash: string): VisitLink | null {
  const found: VisitLink[] = []
  for (const part of hash.replace(/^#/, '').split('&')) {
    const [key, value = ''] = part.split('=')
    if (key === 'world' && ID.test(value)) found.push({ world: value })
    else if (key === 'code' && CODE.test(value)) found.push({ code: value.toUpperCase() })
    else if (key === 'invite' && ID.test(value)) found.push({ invite: value })
  }
  return found.length === 1 ? found[0] : null
}

const KEPT = 'oasis-collab-visit'
const PASS_MS = 30 * 60_000
const RENEW_AFTER_MS = 20 * 60_000
/** After a renewal that did not come through. */
const RENEW_AGAIN_MS = 60_000
/** A pass is not used in its last seconds. */
const MARGIN_MS = 15_000

interface Kept { worldId: string; session: string; at: number; link: VisitLink | null }

/** 'denied': the link opens nothing. Every reason after it is only ever said about a link that is good. */
export type VisitRefusal = 'no-key' | 'off' | 'denied' | 'password' | 'wrong' | 'removed' | 'blocked' | 'crowd' | 'slow' | 'busy' | 'network'
export type VisitAnswer = { ok: true; worldId: string; session: string } | VisitRefused
interface VisitRefused { ok: false; why: VisitRefusal; retryAfterSec?: number }

export interface VisitorPassDeps {
  fetch: typeof fetch
  key: () => Promise<VisitorKey | null>
  now: () => number
  origin: () => string
  storage: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
}

const REFUSED: Record<number, VisitRefusal> = { 401: 'denied', 403: 'denied', 404: 'off', 429: 'slow', 503: 'busy' }
const REASONS: Record<number, readonly string[]> = { 403: ['password', 'wrong', 'removed', 'blocked'], 429: ['crowd'] }

function refusal(status: number, body: unknown): VisitRefused {
  const { why, retryAfterSec: sec } = (body && typeof body === 'object' ? body : {}) as { why?: unknown; retryAfterSec?: unknown }
  return {
    ok: false,
    why: typeof why === 'string' && REASONS[status]?.includes(why) ? why as VisitRefusal : REFUSED[status] ?? 'network',
    ...(typeof sec === 'number' && sec > 0 && sec <= 24 * 3600 ? { retryAfterSec: Math.ceil(sec) } : {}),
  }
}

/** A stored link: checked like one in an address. */
function keptLink(raw: unknown): VisitLink | null {
  if (!raw || typeof raw !== 'object') return null
  const all = Object.entries(raw)
  return all.length === 1 && typeof all[0][1] === 'string' ? parseVisitLink(`#${all[0][0]}=${all[0][1]}`) : null
}

export function createVisitorPass(custom: Partial<VisitorPassDeps> = {}) {
  const deps: VisitorPassDeps = {
    fetch: (input, init) => globalThis.fetch(input, init),
    key: visitorKey,
    now: () => Date.now(),
    origin: () => window.location.origin,
    storage: () => { try { return window.sessionStorage } catch { return null } },
    ...custom,
  }
  let kept: Kept | null | undefined
  let asking: Promise<VisitAnswer> | null = null
  /** Goes up when the visit is forgotten: an answer to a question from before it is not this visit's any more. */
  let visit = 0
  /** A renewed pass counts once the room server has seen it used. */
  let unconfirmed = false
  let renewing = false
  let renewNotBefore = 0

  const read = (): Kept | null => {
    if (kept !== undefined) return kept
    kept = null
    try {
      const raw = JSON.parse(deps.storage()?.getItem(KEPT) || 'null') as Partial<Kept> | null
      if (raw && typeof raw.worldId === 'string' && ID.test(raw.worldId) && typeof raw.session === 'string' && typeof raw.at === 'number') {
        kept = { worldId: raw.worldId, session: raw.session, at: raw.at, link: keptLink(raw.link) }
      }
    } catch { /* nothing kept */ }
    return kept
  }
  const write = (next: Kept | null): void => {
    kept = next
    try {
      if (next) deps.storage()?.setItem(KEPT, JSON.stringify(next))
      else deps.storage()?.removeItem(KEPT)
    } catch { /* this tab only forgets on reload */ }
  }
  const age = (p: Kept) => Math.abs(deps.now() - p.at)

  const post = (path: string, body: Record<string, unknown>, headers: Record<string, string> = {}) =>
    deps.fetch(`${deps.origin()}/rooms/collab${path}`, {
      method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
      credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store',
    })

  /** Signs for one request. The room server's own clock says until when. */
  const prove = async (): Promise<{ assertion: string } | VisitRefused> => {
    const key = await deps.key()
    if (!key) return { ok: false, why: 'no-key' }
    const res = await post('/nonce', {})
    const said = await res.json().catch(() => null) as { nonce?: unknown; exp?: unknown } | null
    if (!res.ok || typeof said?.nonce !== 'string') return refusal(res.status, said)
    const exp = typeof said.exp === 'number' ? said.exp : deps.now() + 60_000
    return { assertion: await signVisitorAssertion(key, { nonce: said.nonce, origin: deps.origin(), exp }) }
  }

  const giveBack = (session: string): void => {
    void deps.fetch(`${deps.origin()}/rooms/collab/session`, {
      method: 'DELETE', headers: { 'x-collab-session': session }, credentials: 'omit', redirect: 'error',
      referrerPolicy: 'no-referrer', cache: 'no-store', keepalive: true,
    }).catch(() => {})
  }

  const ask = async (link: VisitLink, password?: string): Promise<VisitAnswer> => {
    const mine = visit
    const over: VisitRefused = { ok: false, why: 'denied' }
    try {
      const proof = await prove()
      if ('why' in proof) return proof
      if (mine !== visit) return over
      const at = deps.now()
      const res = await post('/visit-pass', { assertion: proof.assertion, ...link, ...(password ? { password } : {}) })
      const said = await res.json().catch(() => null) as { session?: unknown; worldId?: unknown } | null
      if (!res.ok || typeof said?.session !== 'string' || typeof said.worldId !== 'string' || !ID.test(said.worldId)) {
        return refusal(res.status, said)
      }
      if (mine !== visit) { giveBack(said.session); return over }
      write({ worldId: said.worldId, session: said.session, at, link })
      unconfirmed = false
      renewNotBefore = 0
      return { ok: true, worldId: said.worldId, session: said.session }
    } catch { return { ok: false, why: 'network' } }
  }

  return {
    /** The pass as long as it can still open its world. */
    current(): { worldId: string; session: string } | null {
      const p = read()
      return p && age(p) < PASS_MS - MARGIN_MS ? { worldId: p.worldId, session: p.session } : null
    },
    /** The world this tab was in, also when its pass is over. */
    worldId: (): string | null => read()?.worldId ?? null,
    /** The link this visit came by. */
    link: (): VisitLink | null => read()?.link ?? null,
    /** One question at a time: a page that starts its connection twice asks once. */
    get(link: VisitLink, password?: string): Promise<VisitAnswer> {
      if (asking) return asking
      const mine: Promise<VisitAnswer> = ask(link, password).finally(() => { if (asking === mine) asking = null })
      return asking = mine
    },
    /** To do every half minute while in the world. Gives the token the socket has to be told, or null. */
    async tend(): Promise<string | null> {
      const p = read()
      if (!p || renewing) return null
      if (unconfirmed) return p.session
      if (age(p) < RENEW_AFTER_MS || deps.now() < renewNotBefore) return null
      renewing = true
      renewNotBefore = deps.now() + RENEW_AGAIN_MS
      try {
        const proof = await prove()
        if ('why' in proof) return null
        const at = deps.now()
        const res = await post('/visit-pass/renew', { assertion: proof.assertion }, { 'x-collab-session': p.session })
        const said = await res.json().catch(() => null) as { session?: unknown } | null
        if (read() !== p) return null
        if (res.status === 401 || res.status === 403) { renewNotBefore = Infinity; return null }
        if (!res.ok || typeof said?.session !== 'string') return null
        write({ ...p, session: said.session, at })
        unconfirmed = true
        return said.session
      } catch { return null } finally { renewing = false }
    },
    /** The room server has seen the newest token used. */
    confirmed(): void { unconfirmed = false },
    /** The pass is no good any more; the world stays known, to ask for a new one. */
    spend(): void { const p = read(); if (p) write({ ...p, at: 0 }) },
    /** The visit is over: pass, world and link go, and what is still being asked comes to nothing. */
    forget(): void { visit += 1; asking = null; write(null); unconfirmed = false },
    /** Leaving: the seat is given back at once. Also with a pass this page's clock calls old: the server's clock
     *  decides, and may still take it (Hacker 1669). */
    signOut(): void {
      const p = read()
      this.forget()
      if (p) giveBack(p.session)
    },
  }
}

export const visitorPass = createVisitorPass()
