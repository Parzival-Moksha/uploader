/**
 * Online Oasis v1, the REST side and the entry check (contract sections 1 and 3; Hacker's spec 2, 3, 5 and 9).
 *
 * Routes live under /collab/... and /rooms/collab/... (the doorman's public path). JSON in and out; a POST must say
 * application/json. CORS as the avatar routes: an allowed Origin gets exactly itself back, any other Origin gets 403, no
 * credentials, the only extra header is x-collab-session. Every route but nonce and session needs a live session.
 * Answers never carry a token, a nonce, an assertion or an ownerHash; logs carry an ownerHash cut to 8 hex at most.
 *
 * The room side (collab-hub.ts) asks admit() whether an 'enter' may take a seat. Every refusal there costs one scrypt
 * (a real check or a dummy) and gives the same answer, so a refusal never says whether a world exists. Two exceptions,
 * so one address cannot fill the scrypt pool for everyone (Hacker's hold on 20f885d3, 22 Dec): an address already over
 * its password or code limits is refused before any lookup and without scrypt; and an address runs at most one scrypt
 * at a time, so a second enter needing one while its first is queued or running gets 'busy' at once (the same answer
 * whatever the world, and the page may retry; 'denied' would tell a guest on a shared venue address their password was
 * wrong).
 */
import type http from 'node:http'
import { sanitizeCollabWorld } from './collab-sanitize.js'
import { NonceBook, SessionBook, CreatorList, verifyAssertion, shortOwner } from './collab-identity.js'
import { PasswordBusy, ScryptPool } from './collab-password.js'
import { CollabStore, StoreError, publicCard, worldMeta, type WorldRow, type WorldSettingsPatch } from './collab-worlds-db.js'
import { CollabMissions } from './collab-missions.js'
import { Lockouts, RateWindow, ipBucket } from './collab-rate.js'
import { ONLINE_LIMITS, ONLINE_VISIBILITIES, cleanOnlineText, normalizeOnlineCode, normalizeOnlinePassword, type OnlineVisibility } from './collab-online-types.js'

export const COLLAB_REST_BASES = ['/collab', '/rooms/collab'] as const
const HOUR = 3_600_000
const SMALL_BODY = 16 * 1024
/** A world's JSON before cleaning may run a little over the cap the cleaned one must meet. */
const WORLD_BODY = 2 * 1024 * 1024
const WORLD_ROUTE = /^\/worlds\/([A-Za-z0-9_-]{22})\/(settings|delete|revisions|restore)$/
const MISSION_ROUTE = /^\/missions\/([A-Za-z0-9_-]{22})$/

/** The REST path under a base, or null when the path is none of ours (the WS paths themselves are not REST). */
export function onlineRoute(path: string): string | null {
  for (const base of COLLAB_REST_BASES) {
    if (path.startsWith(base + '/')) {
      const rest = path.slice(base.length)
      if (/^\/(nonce|session|worlds|missions)(\/|$)/.test(rest)) return rest
    }
  }
  return null
}

/** A world's snapshot as stored: cleaned, then measured. 'too big' past 1.5 MiB. */
export function cleanSnapshot(raw: unknown): { json: string } | 'bad' | 'too big' {
  const world = raw === undefined ? {} : sanitizeCollabWorld(raw)
  if (!world) return 'bad'
  const json = JSON.stringify(world)
  return Buffer.byteLength(json) > ONLINE_LIMITS.snapshotBytes ? 'too big' : { json }
}

export interface OnlineHooks {
  /** People in a world's room now. */
  live(worldId: string): number
  /**
   * Settings changed: the open room re-reads them and tells every seat. `rotated` when the password or the code
   * changed: the room's invite is replaced too (seats already in stay).
   */
  settingsChanged(world: WorldRow, rotated: boolean, doorsClosed: boolean): void
  /** Deleted: the open room ends ({t:'ended', why:'deleted'}). */
  deleted(worldId: string): void
  /** Before a restore: the open room saves what it has not saved yet, so that becomes a revision and is not lost. */
  flush(worldId: string): void
  /** A revision restored: the open room takes the snapshot and sends it again. */
  restored(worldId: string, snapshot: string): void
  /** The mission list changed. */
  missionsChanged(rev: number): void
}

export interface OnlineOptions {
  store: CollabStore
  /** This server's own origins, for assertions: COLLAB_PUBLIC_ORIGIN and COLLAB_SELF_ORIGIN. */
  selfOrigins: string[]
  creators: CreatorList
  /** CORS: whether a page origin may call (the same rule as the avatar routes). */
  originAllowed(origin: string): boolean
  hooks?: Partial<OnlineHooks>
  now?: () => number
  log?: (line: string) => void
  pool?: ScryptPool
}

type Json = Record<string, unknown>
type Reply = { status: number; body: Json }
const ok = (body: Json): Reply => ({ status: 200, body })
const BAD = (field?: string): Reply => ({ status: 400, body: field ? { error: 'bad request', field } : { error: 'bad request' } })
const SESSION: Reply = { status: 401, body: { error: 'session' } }
const DENIED: Reply = { status: 403, body: { error: 'denied' } }
const NOT_CREATOR: Reply = { status: 403, body: { error: 'not a creator' } }
const TOO_BIG: Reply = { status: 413, body: { error: 'too big' } }
const SLOW: Reply = { status: 429, body: { error: 'slow down' } }
const BUSY: Reply = { status: 503, body: { error: 'busy' } }
const full = (what: string): Reply => ({ status: 409, body: { error: 'full', what } })

export type AdmitResult = { ok: true; world: WorldRow; mine: boolean } | { ok: false; why: 'denied' | 'busy' }

export class CollabOnline {
  readonly store: CollabStore
  readonly missions: CollabMissions
  readonly nonces: NonceBook
  readonly sessions: SessionBook
  readonly creators: CreatorList
  readonly pool: ScryptPool
  private readonly origins: Set<string>
  private readonly now: () => number
  private readonly log: (line: string) => void
  private readonly hooks: OnlineHooks

  // Hacker's spec 9 and 2-5: every rate here.
  private readonly sessionTries: RateWindow
  private readonly sessionFails: RateWindow
  private readonly sessionLock: Lockouts
  private readonly createsOwner: RateWindow
  private readonly createsIp: RateWindow
  private readonly missionCreatesOwner: RateWindow
  private readonly missionCreatesIp: RateWindow
  private readonly missionEdits: RateWindow
  private readonly codeFails10: RateWindow
  private readonly codeFailsDay: RateWindow
  private readonly codeFailsAll: RateWindow
  private codeAlertAt = -Infinity
  private readonly pwFailsWorldIp: RateWindow
  private readonly pwFailsIp: RateWindow
  private readonly pwFailsWorld: RateWindow
  /** Address buckets with a scrypt queued or running: at most one each. */
  private readonly scryptBusy = new Set<string>()

  constructor(private readonly o: OnlineOptions) {
    this.store = o.store
    this.now = o.now || Date.now
    this.log = o.log || (line => console.log(line))
    this.origins = new Set(o.selfOrigins.filter(Boolean).map(x => x.replace(/\/+$/, '')))
    this.creators = o.creators
    this.pool = o.pool || new ScryptPool()
    const noop = () => {}
    this.hooks = { live: () => 0, settingsChanged: noop, flush: noop, deleted: noop, restored: noop, missionsChanged: noop, ...o.hooks }
    this.nonces = new NonceBook(this.now)
    this.sessions = new SessionBook(this.now)
    this.missions = new CollabMissions(this.store, this.now, rev => this.hooks.missionsChanged(rev))
    const w = (ms: number, max: number) => new RateWindow(ms, max, this.now)
    this.sessionTries = w(60_000, 10)
    this.sessionFails = w(HOUR, 20)
    this.sessionLock = new Lockouts(this.now)
    this.createsOwner = w(HOUR, 10)
    this.createsIp = w(HOUR, 20)
    this.missionCreatesOwner = w(HOUR, 20)
    this.missionCreatesIp = w(HOUR, 60)
    this.missionEdits = w(HOUR, 120)
    this.codeFails10 = w(10 * 60_000, 10)
    this.codeFailsDay = w(24 * HOUR, 50)
    this.codeFailsAll = w(HOUR, 1_000_000)
    this.pwFailsWorldIp = w(15 * 60_000, 5)
    this.pwFailsIp = w(HOUR, 20)
    this.pwFailsWorld = w(HOUR, 50)
  }

  /** Hooks the server fills in once the hub exists. */
  setHooks(hooks: Partial<OnlineHooks>): void { Object.assign(this.hooks, hooks) }

  // ─── Sessions ───────────────────────────────────────────────────────────────────────────────────────────────────

  /** The key behind an x-collab-session value (or a WS hello's session), or null. */
  ownerOf(session: unknown): string | null {
    return this.sessions.get(session)?.ownerHash ?? null
  }

  /** A fresh assertion for the same key as the session (step-up). */
  private stepUp(owner: string, assertion: unknown): boolean {
    const proved = verifyAssertion(assertion, { origins: this.origins, nonces: this.nonces, now: this.now })
    return proved !== null && proved.ownerHash === owner
  }

  // ─── The entry check (the hub's 'enter') ─────────────────────────────────────────────────────────────────────────

  /**
   * May this key take a seat in a world? Exactly one of worldId, code or inviteWorldId (the hub resolves a room's invite
   * to its world). A code never opens a Private world; a world id opens only mine or Public ones; an invite opens any.
   * A password is asked unless the world is mine. Every refusal runs one scrypt.
   */
  async admit(o: { owner: string; ip: string; worldId?: unknown; code?: unknown; inviteWorldId?: string | null; password?: unknown }): Promise<AdmitResult> {
    const ip = ipBucket(o.ip)
    // Over its limits already: every refusal for this address is quick, before any lookup, so none is told apart.
    // (A world id or an invite names its world before the lookup, so its own 5-in-15-min cap counts here too.)
    const named = typeof o.worldId === 'string' ? o.worldId : o.inviteWorldId || null
    const quiet = this.pwFailsIp.full(ip)
      || (named !== null && this.pwFailsWorldIp.full(`${named} ${ip}`))
      || (o.code !== undefined && (this.codeFails10.full(ip) || this.codeFailsDay.full(ip)))
    const deny = async (): Promise<AdmitResult> => {
      if (quiet) return { ok: false, why: 'denied' }
      const ran = await this.oneScrypt(ip, () => this.pool.dummyCheck(o.password))
      return { ok: false, why: ran === 'busy' ? 'busy' : 'denied' }
    }
    const given = [o.worldId !== undefined, o.code !== undefined, Boolean(o.inviteWorldId)].filter(Boolean).length
    if (given !== 1) return deny()
    let world: WorldRow | null = null
    if (o.code !== undefined) {
      if (quiet) return deny()
      const code = normalizeOnlineCode(o.code)
      world = code ? this.store.worldByCode(code) : null
      if (!world || world.visibility === 'private') {
        this.codeMissed(ip)
        return deny()
      }
    } else if (o.inviteWorldId) {
      world = this.store.world(o.inviteWorldId)
      if (!world) return deny()
    } else {
      world = this.store.world(o.worldId)
      if (!world || (world.owner !== o.owner && world.visibility !== 'public')) return deny()
    }
    const mine = world.owner === o.owner
    if (mine || !world.password) return { ok: true, world, mine }
    const now = this.now()
    if (quiet || world.lockedUntil > now) return deny()
    const found = world
    const pair = `${found.id} ${ip}`
    // The address's one slot first, then its limits, then the scrypt, then the count, all inside the slot (Merge Goat's
    // R, 22 Dec): parallel guesses from one address can never pass 5 a world in 15 min, and over a limit runs nothing.
    const right = await this.oneScrypt(ip, async () => {
      if (this.pwFailsWorldIp.full(pair) || this.pwFailsIp.full(ip)) return false
      const good = await this.pool.check(o.password, found.password)
      if (!good) {
        this.pwFailsWorldIp.note(pair)
        this.pwFailsIp.note(ip)
        this.pwFailsWorld.note(found.id)
        if (this.pwFailsWorld.full(found.id)) {
          this.store.lockGuessing(found.id, this.now() + 15 * 60_000)
          this.pwFailsWorld.clear(found.id)
          this.log(`[collab] online: password entry locked 15 min on a world of ${shortOwner(found.owner)} (50 wrong in an hour)`)
        }
      }
      return good
    })
    if (right === 'busy') return { ok: false, why: 'busy' }
    if (right) return { ok: true, world, mine }
    return { ok: false, why: 'denied' }
  }

  /** One scrypt for this address, or 'busy' when it already has one queued or running (or the pool is full). */
  private async oneScrypt<T>(ip: string, work: () => Promise<T>): Promise<T | 'busy'> {
    if (this.scryptBusy.has(ip)) return 'busy'
    this.scryptBusy.add(ip)
    try {
      return await work()
    } catch (e) {
      if (e instanceof PasswordBusy) return 'busy'
      throw e
    } finally {
      this.scryptBusy.delete(ip)
    }
  }

  private codeMissed(ip: string): void {
    this.codeFails10.note(ip)
    this.codeFailsDay.note(ip)
    this.codeFailsAll.note('all')
    const now = this.now()
    if (this.codeFailsAll.count('all') > 1000 && now - this.codeAlertAt >= HOUR) {
      this.codeAlertAt = now
      this.log('[collab] online: ALERT Innkeeper: over 1000 failed code lookups in the last hour (joins stay open)')
    }
  }

  /** A world is open to edits by this key: the owner always, anyone seated while anyoneCanEdit (read fresh). */
  canEdit(worldId: string, owner: string): boolean {
    const w = this.store.world(worldId)
    return Boolean(w && (w.owner === owner || w.anyoneCanEdit))
  }

  // ─── HTTP ───────────────────────────────────────────────────────────────────────────────────────────────────────

  /** Answers a request whose path onlineRoute() named. Never throws. */
  handle(req: http.IncomingMessage, res: http.ServerResponse, route: string, ip: string): void {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined
    const cors: Record<string, string> = {}
    if (origin !== undefined) {
      if (!this.o.originAllowed(origin)) { send(res, 403, {}, { error: 'denied' }, true); req.resume(); return }
      cors['access-control-allow-origin'] = origin
      cors.vary = 'origin'
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { ...cors, 'access-control-allow-methods': 'GET, POST, DELETE', 'access-control-allow-headers': 'content-type, x-collab-session', 'access-control-max-age': '600', 'cache-control': 'no-store' })
      res.end()
      return
    }
    const limit = req.method === 'POST' && (route === '/worlds' || route === '/worlds/import') ? WORLD_BODY : SMALL_BODY
    readJson(req, limit).then(async body => {
      if (body === 'too big') { send(res, 413, cors, TOO_BIG.body, true); return }
      if (body === 'bad') { send(res, 400, cors, BAD().body); return }
      let reply: Reply
      try {
        reply = await this.route(req.method || 'GET', route, (req.url || '').split('?')[1] || '', body, req, ip)
      } catch (e) {
        if (e instanceof StoreError) reply = full(e.what)
        else if (e instanceof PasswordBusy) reply = BUSY
        else {
          this.log(`[collab] online: ${req.method} ${route.replace(/[A-Za-z0-9_-]{22}/g, ':id')} threw (${(e as Error)?.name || 'error'})`)
          reply = { status: 500, body: { error: 'server' } }
        }
      }
      send(res, reply.status, cors, reply.body)
    }, () => { send(res, 400, cors, BAD().body, true) })
  }

  private async route(method: string, route: string, query: string, body: Json, req: http.IncomingMessage, ip: string): Promise<Reply> {
    if (method === 'POST' && route === '/nonce') {
      const got = this.nonces.issue(ip)
      return got ? ok({ nonce: got.nonce, exp: got.exp }) : SLOW
    }
    if (route === '/session' && method === 'POST') return this.openSession(body, ip)
    const header = req.headers['x-collab-session']
    const session = typeof header === 'string' ? header : undefined
    if (route === '/session' && method === 'DELETE') {
      this.sessions.revoke(session)
      return ok({ ok: true })
    }
    const owner = this.ownerOf(session)
    if (!owner) return SESSION

    if (method === 'GET' && route === '/worlds/mine') {
      return ok({ worlds: this.store.worldsOf(owner).map(w => worldMeta(w, { mine: true, live: this.hooks.live(w.id), now: this.now() })) })
    }
    if (method === 'GET' && route === '/worlds/public') {
      const page = Number(new URLSearchParams(query).get('page') || 0)
      if (!Number.isInteger(page) || page < 0) return BAD('page')
      const got = this.store.publicWorlds(page)
      return ok({ worlds: got.worlds.map(w => publicCard(w, { mine: w.owner === owner, live: this.hooks.live(w.id) })), next: got.next })
    }
    if (method === 'POST' && (route === '/worlds' || route === '/worlds/import')) return this.create(owner, ip, body, route === '/worlds/import')
    const wm = WORLD_ROUTE.exec(route)
    if (wm) {
      const [, id, what] = wm
      const world = this.store.world(id)
      if (!world || world.owner !== owner) return DENIED
      if (what === 'revisions' && method === 'GET') return ok({ revisions: this.store.revisions(id) })
      if (method !== 'POST') return DENIED
      if (what === 'settings') return this.settings(owner, world, body)
      if (what === 'delete') {
        if (!this.stepUp(owner, body.assertion)) return DENIED
        this.store.deleteWorld(id)
        this.hooks.deleted(id)
        return ok({ ok: true })
      }
      if (what === 'restore') {
        if (!Number.isInteger(body.rev)) return BAD('rev')
        if (!this.stepUp(owner, body.assertion)) return DENIED
        this.hooks.flush(id)
        const back = this.store.restore(id, body.rev as number)
        if (!back) return DENIED
        this.hooks.restored(id, back.snapshot)
        return ok({ world: worldMeta(back.world, { mine: true, live: this.hooks.live(id), now: this.now() }) })
      }
    }
    if (route === '/missions' && method === 'GET') return ok(this.missions.list(owner))
    if (route === '/missions' && method === 'POST') {
      const bucket = ipBucket(ip)
      if (this.missionCreatesOwner.full(owner) || this.missionCreatesIp.full(bucket)) return SLOW
      const made = this.missions.create(owner, body)
      if (!made.ok) return made.error === 'bad request' ? BAD(made.field) : DENIED
      this.missionCreatesOwner.note(owner)
      this.missionCreatesIp.note(bucket)
      return ok({ mission: made.mission })
    }
    const mm = MISSION_ROUTE.exec(route)
    if (mm && method === 'POST') {
      if (!this.missionEdits.take(owner)) return SLOW
      const done = this.missions.update(owner, mm[1], body, this.creators.isAdmin(owner))
      if (!done.ok) return done.error === 'bad request' ? BAD(done.field) : DENIED
      return ok(done.deleted ? { ok: true } : { mission: done.mission })
    }
    return { status: 404, body: { error: 'not found' } }
  }

  private openSession(body: Json, ip: string): Reply {
    const bucket = ipBucket(ip)
    if (this.sessionLock.locked(bucket) || !this.sessionTries.take(bucket)) return SLOW
    const proved = verifyAssertion(body.assertion, { origins: this.origins, nonces: this.nonces, now: this.now })
    if (!proved) {
      this.sessionFails.note(bucket)
      if (this.sessionFails.full(bucket)) {
        this.sessionLock.lock(bucket, 15 * 60_000)
        this.sessionFails.clear(bucket)
      }
      return DENIED
    }
    const s = this.sessions.issue(proved.ownerHash, ip)
    return ok({ session: s.session, exp: s.exp, creator: this.creators.isCreator(proved.ownerHash) })
  }

  private async create(owner: string, ip: string, body: Json, imported: boolean): Promise<Reply> {
    if (!this.creators.isCreator(owner)) return NOT_CREATOR
    const bucket = ipBucket(ip)
    if (this.createsOwner.full(owner) || this.createsIp.full(bucket)) return SLOW
    const name = cleanOnlineText(body.name, ONLINE_LIMITS.name)
    if (!name) return BAD('name')
    const icon = body.icon === undefined ? '' : cleanOnlineText(body.icon, ONLINE_LIMITS.icon)
    if (icon === null) return BAD('icon')
    let visibility: OnlineVisibility = 'private'
    let anyoneCanEdit = false
    let pvp = false
    let password: string | null = null
    if (imported) {
      if (body.snapshot === undefined) return BAD('snapshot')
    } else {
      if (!(ONLINE_VISIBILITIES as readonly unknown[]).includes(body.visibility)) return BAD('visibility')
      visibility = body.visibility as OnlineVisibility
      if (body.anyoneCanEdit !== undefined && typeof body.anyoneCanEdit !== 'boolean') return BAD('anyoneCanEdit')
      if (body.pvp !== undefined && typeof body.pvp !== 'boolean') return BAD('pvp')
      anyoneCanEdit = body.anyoneCanEdit === true
      pvp = body.pvp === true
      if (body.password !== undefined && body.password !== null) {
        if (normalizeOnlinePassword(body.password) === null) return BAD('password')
      }
    }
    const snap = cleanSnapshot(body.snapshot)
    if (snap === 'bad') return BAD('snapshot')
    if (snap === 'too big') return TOO_BIG
    this.store.assertRoom(true)
    if (!imported && typeof body.password === 'string') password = await this.pool.hash(body.password)
    const world = this.store.createWorld({ owner, name, icon, visibility, anyoneCanEdit, pvp, password, snapshot: snap.json })
    this.createsOwner.note(owner)
    this.createsIp.note(bucket)
    return ok({ world: worldMeta(world, { mine: true, live: 0, now: this.now() }) })
  }

  private async settings(owner: string, world: WorldRow, body: Json): Promise<Reply> {
    const patch: WorldSettingsPatch = {}
    if (body.name !== undefined) {
      const name = cleanOnlineText(body.name, ONLINE_LIMITS.name)
      if (!name) return BAD('name')
      patch.name = name
    }
    if (body.icon !== undefined) {
      const icon = cleanOnlineText(body.icon, ONLINE_LIMITS.icon)
      if (icon === null) return BAD('icon')
      patch.icon = icon
    }
    if (body.visibility !== undefined) {
      if (!(ONLINE_VISIBILITIES as readonly unknown[]).includes(body.visibility)) return BAD('visibility')
      patch.visibility = body.visibility as OnlineVisibility
    }
    for (const key of ['anyoneCanEdit', 'pvp'] as const) {
      if (body[key] === undefined) continue
      if (typeof body[key] !== 'boolean') return BAD(key)
      patch[key] = body[key] as boolean
    }
    if (body.rotateCode !== undefined) {
      if (body.rotateCode !== true) return BAD('rotateCode')
      patch.rotateCode = true
    }
    if (body.password !== undefined && body.password !== null && normalizeOnlinePassword(body.password) === null) return BAD('password')
    const sensitive = body.password !== undefined || patch.visibility !== undefined || patch.rotateCode
    if (sensitive && !this.stepUp(owner, body.assertion)) return DENIED
    if (body.password !== undefined) patch.password = body.password === null ? null : await this.pool.hash(body.password)
    const after = this.store.updateSettings(world.id, patch)
    if (!after) return DENIED
    const rotated = body.password !== undefined || patch.rotateCode === true
    // Hacker's n3 MUST (22 Dec): a new password, a new code or a switch to Private also closes departed seats' way back.
    this.hooks.settingsChanged(after, rotated, rotated || (after.visibility === 'private' && world.visibility !== 'private'))
    return ok({ world: worldMeta(after, { mine: true, live: this.hooks.live(after.id), now: this.now() }) })
  }
}

function send(res: http.ServerResponse, status: number, cors: Record<string, string>, body: Json, close = false): void {
  if (res.headersSent) return
  res.writeHead(status, { ...cors, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...(close ? { connection: 'close' } : {}) })
  res.end(JSON.stringify(body))
}

/** The body as a JSON object ({} for none on GET/DELETE). A POST must say application/json. */
function readJson(req: http.IncomingMessage, limit: number): Promise<Json | 'bad' | 'too big'> {
  return new Promise((resolve, reject) => {
    const method = req.method || 'GET'
    const declared = Number(req.headers['content-length'] || 0)
    if (declared > limit) { req.resume(); resolve('too big'); return }
    if (method === 'POST' && !/^application\/json(\s*;|$)/i.test(String(req.headers['content-type'] || ''))) { req.resume(); resolve('bad'); return }
    const chunks: Buffer[] = []
    let size = 0
    let over = false
    req.on('data', (chunk: Buffer) => {
      if (over) return
      size += chunk.length
      if (size > limit) { over = true; resolve('too big'); req.pause(); return }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (over) return
      if (method !== 'POST' && size === 0) { resolve({}); return }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        resolve(parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : 'bad')
      } catch { resolve('bad') }
    })
    req.on('error', reject)
  })
}
