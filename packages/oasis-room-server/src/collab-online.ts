/**
 * Online Oasis v1, the REST side and the entry check (contract sections 1 and 3; Hacker's spec 2, 3, 5 and 9).
 *
 * Routes live under /collab/... and /rooms/collab/... (the doorman's public path). JSON in and out; a POST must say
 * application/json. CORS as the avatar routes: an allowed Origin gets exactly itself back, any other Origin gets 403, no
 * credentials, the only extra header is x-collab-session. Every route but nonce, session, visit-pass and visit-worlds
 * needs a live session.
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
import fs from 'node:fs'
import type http from 'node:http'
import { sanitizeCollabWorld } from './collab-sanitize.js'
import { NonceBook, SessionBook, CreatorList, verifyAssertion, shortOwner, type Visit, type VisitEnd } from './collab-identity.js'
import { may, capabilitiesOf, routeAction } from './collab-capabilities.js'
import { PasswordBusy, ScryptPool } from './collab-password.js'
import { CollabStore, StoreError, publicCard, worldMeta, type WorldRow, type WorldSettingsPatch } from './collab-worlds-db.js'
import { CollabMissions } from './collab-missions.js'
import { Lockouts, RateWindow, ipBucket } from './collab-rate.js'
import { ONLINE_LIMITS, ONLINE_SPEAK, ONLINE_VISIBILITIES, ONLINE_VOICE, cleanOnlineText, normalizeOnlineCode, normalizeOnlinePassword, type OnlineSpeak, type OnlineVisibility, type OnlineVoice } from './collab-online-types.js'
import { bodyWithin } from './collab-body-clock.js'
import { CollabWorldAssetStore, WORLD_ASSET_ID_RE, canonicalizeOnlineWorldSnapshot, type WorldAssetLimits } from './collab-world-assets.js'
import type { WorldGlbLimits } from './collab-world-glb.js'
import type { WorkerPoolOptions } from './collab-world-glb-pool.js'

export const COLLAB_REST_BASES = ['/collab', '/rooms/collab'] as const
const HOUR = 3_600_000
const SMALL_BODY = 16 * 1024
/** A world's JSON before cleaning may run a little over the cap the cleaned one must meet. */
const WORLD_BODY = 2 * 1024 * 1024
const WORLD_ROUTE = /^\/worlds\/([A-Za-z0-9_-]{22})\/(settings|delete|revisions|restore)$/
const WORLD_ASSET_PREPARE_ROUTE = /^\/worlds\/([A-Za-z0-9_-]{22})\/assets\/prepare$/
const WORLD_ASSET_ATTACH_ROUTE = /^\/worlds\/([A-Za-z0-9_-]{22})\/assets\/attach$/
const WORLD_ASSET_UPLOAD_ROUTE = /^\/worlds\/([A-Za-z0-9_-]{22})\/assets$/
const WORLD_ASSET_DOWNLOAD_ROUTE = /^\/worlds\/([A-Za-z0-9_-]{22})\/assets\/([A-Za-z0-9_-]{22})$/
const MISSION_ROUTE = /^\/missions\/([A-Za-z0-9_-]{22})$/
const MISSION_AWARD_ROUTE = /^\/missions\/([A-Za-z0-9_-]{22})\/award$/

/** The REST path under a base, or null when the path is none of ours (the WS paths themselves are not REST). */
export function onlineRoute(path: string): string | null {
  for (const base of COLLAB_REST_BASES) {
    if (path.startsWith(base + '/')) {
      const rest = path.slice(base.length)
      if (/^\/(nonce|session|visit-pass|visit-worlds|worlds|missions)(\/|$)/.test(rest)) return rest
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
  /** Slice 3A: live same-world seat check (run BEFORE any asset DB or disk lookup). */
  liveSeatInWorld(token: unknown, worldId: string): { sid: string; owner: string | null; visit?: object | null } | null
  /**
   * Settings changed: the open room re-reads them and tells every seat. `doorsClosed` when the password or the code
   * changed or the world became Private: the invite is replaced and departed seats cannot rejoin (seats still in stay).
   */
  settingsChanged(world: WorldRow, doorsClosed: boolean): void
  /** Deleted: the open room ends ({t:'ended', why:'deleted'}). */
  deleted(worldId: string): void
  /** A world delete attempt ended without committing (failed/rolled back): release any deferred room end / reschedule saves. */
  deleteEnded(worldId: string): void
  /** Before a restore: the open room saves what it has not saved yet, so that becomes a revision and is not lost. */
  flush(worldId: string): void
  /** A revision restored: the open room takes the snapshot and sends it again. */
  restored(worldId: string, snapshot: string): void
  /** A way in as only the hub knows it: the live room an invite names, whether the key was removed, and whether both still hold. */
  door(owner: string, invite: unknown): OnlineDoor
  /** Why a visitor whose link is good may still not come in: its key was removed, or its address waits after a kick. */
  visitBar(worldId: string, owner: string, ip: string): { why: 'removed' | 'blocked'; retryAfterSec?: number } | null
  /** Is this pass's key still welcome in the room, and an invite's room still the live one? */
  visitStands(visit: Visit): boolean
  /** A visitor's pass ended: its seat, its rejoin token and its downloads go at once. */
  visitEnded(visit: Visit, why: VisitEnd): void
  /** The mission list changed. */
  missionsChanged(rev: number): void
}

/** `worldId` and `room`: the live room the invite names, or null. `link`: does the link itself still hold; `stands`: and was this key not removed? */
export interface OnlineDoor { worldId: string | null; room: object | null; link: (worldId: string) => boolean; stands: (worldId: string) => boolean }

export interface OnlineOptions {
  store: CollabStore
  /** The visitor link (POST /visit-pass). Off unless asked for: then no such route exists. */
  visitorLink?: boolean
  /** This server's own origins, for assertions: COLLAB_PUBLIC_ORIGIN and COLLAB_SELF_ORIGIN. */
  selfOrigins: string[]
  creators: CreatorList
  /** CORS: whether a page origin may call (the same rule as the avatar routes). */
  originAllowed(origin: string): boolean
  hooks?: Partial<OnlineHooks>
  now?: () => number
  log?: (line: string) => void
  pool?: ScryptPool
  assetLimits?: Partial<WorldAssetLimits>
  glbLimits?: WorldGlbLimits
  workerPool?: WorkerPoolOptions
}

type Json = Record<string, unknown>
type Reply = { status: number; body: Json; headers?: Record<string, string> }
const ok = (body: Json): Reply => ({ status: 200, body })
const BAD = (field?: string): Reply => ({ status: 400, body: field ? { error: 'bad request', field } : { error: 'bad request' } })
const SESSION: Reply = { status: 401, body: { error: 'session' } }
const DENIED: Reply = { status: 403, body: { error: 'denied' } }
const CHANGED: Reply = { status: 409, body: { error: 'changed' } }
const OLD_PAGE: Reply = { status: 403, body: { error: 'old page' } }
const NOT_CREATOR: Reply = { status: 403, body: { error: 'not a creator' } }
/** This try made a world and its owner deleted it since. Not made again unasked. */
const COPY_DELETED: Reply = { status: 410, body: { error: 'copy deleted' } }
const TOO_BIG: Reply = { status: 413, body: { error: 'too big' } }
const NOT_FOUND: Reply = { status: 404, body: { error: 'not found' } }
const SLOW: Reply = { status: 429, body: { error: 'slow down' } }
const slowFor = (retryAfterSec?: number): Reply => retryAfterSec ? { status: 429, body: { ...SLOW.body, retryAfterSec } } : SLOW
const inSec = (ms: number): number => Math.max(1, Math.ceil(ms / 1000))
const BUSY: Reply = { status: 503, body: { error: 'busy' } }
const full = (what: string): Reply => ({ status: 409, body: { error: 'full', what } })

/** `stands`: does everything the answer rests on still hold? To ask again at the moment the seat is made. */
export type AdmitResult = { ok: true; world: WorldRow; mine: boolean; stands: () => boolean } | { ok: false; why: 'denied' | 'busy'; tell?: DoorTold }
/**
 * What the link door may say beside "denied" (Hacker 1715). 'password' and 'wrong' only once the link itself was found
 * good; 'slow' for every link alike while the address is over its limits, or about a world whose link was found good.
 */
export interface DoorTold { why: 'password' | 'wrong' | 'slow'; retryAfterSec?: number }

export class CollabOnline {
  readonly store: CollabStore
  readonly assets: CollabWorldAssetStore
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
  private readonly visitLists: RateWindow
  /** Address buckets with a scrypt queued or running: at most one each. */
  private readonly scryptBusy = new Set<string>()
  private stopping = false
  private readonly pendingDeletes = new Set<Promise<unknown>>()

  constructor(private readonly o: OnlineOptions) {
    this.store = o.store
    this.now = o.now || Date.now
    this.log = o.log || (line => console.log(line))
    this.origins = new Set(o.selfOrigins.filter(Boolean).map(x => x.replace(/\/+$/, '')))
    this.creators = o.creators
    this.pool = o.pool || new ScryptPool()
    const noop = () => {}
    this.hooks = { live: () => 0, liveSeatInWorld: () => null, settingsChanged: noop, flush: noop, deleted: noop, deleteEnded: noop, restored: noop, missionsChanged: noop, door: () => ({ worldId: null, room: null, link: () => true, stands: () => true }), visitBar: () => null, visitStands: () => true, visitEnded: noop, ...o.hooks }
    this.nonces = new NonceBook(this.now)
    this.sessions = new SessionBook(this.now)
    this.sessions.onVisitEnd = (visit, why) => this.hooks.visitEnded(visit, why)
    this.assets = new CollabWorldAssetStore({
      dir: o.store.dir,
      store: o.store,
      isSessionLive: sessionHash => this.sessions.hasHash(sessionHash),
      now: this.now,
      log: this.log,
      limits: o.assetLimits,
      glbLimits: o.glbLimits,
      pool: o.workerPool,
    })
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
    this.visitLists = w(60_000, 120)
  }

  /** Hooks the server fills in once the hub exists. */
  setHooks(hooks: Partial<OnlineHooks>): void { Object.assign(this.hooks, hooks) }

  async stop(): Promise<void> {
    this.stopping = true
    await this.assets.stop()
    while (this.pendingDeletes.size > 0) {
      await Promise.allSettled([...this.pendingDeletes])
    }
  }

  // ─── Sessions ───────────────────────────────────────────────────────────────────────────────────────────────────

  /** The key behind an x-collab-session value (or a WS hello's session), or null. */
  ownerOf(session: unknown): string | null {
    return this.sessions.get(session)?.ownerHash ?? null
  }

  get visitorLink(): boolean { return this.o.visitorLink === true }

  /** The live pass behind a session value, or null. (The first use of a renewed one confirms it.) */
  visitOf(session: unknown): Visit | null { return this.sessions.visit(session) }

  /** Everything the pass rests on, asked again: before a seat, a rejoin and a renewal. */
  visitStands(visit: Visit): boolean {
    return this.sessions.isLive(visit) && !this.assets.isWorldDeleting(visit.worldId)
      && this.store.world(visit.worldId)?.accessRev === visit.accessRev && this.hooks.visitStands(visit)
  }

  /** A fresh assertion for the same key as the session (step-up). */
  private stepUp(owner: string, assertion: unknown): boolean {
    const proved = verifyAssertion(assertion, { origins: this.origins, nonces: this.nonces, now: this.now })
    return proved !== null && proved.ownerHash === owner
  }

  // ─── The entry check (the hub's 'enter') ─────────────────────────────────────────────────────────────────────────

  /**
   * May this key take a seat in a world? Through the link door nobody is the world's owner, whatever the key: the world
   * must be public to be named by its id, and the password is asked.
   * Exactly one of worldId, code or inviteWorldId (the hub resolves a room's invite
   * to its world). A code never opens a Private world; a world id opens only mine or Public ones; an invite opens any.
   * A password is asked unless the world is mine. Every refusal runs one scrypt.
   * While somebody waits here the owner may change the doors, delete the world or remove the key: `access_rev` is read
   * before the wait and again after it, together with what only the hub knows (`o.stands`: kicked, the same invite).
   * The link door also says why (`tell`), but a link that opens nothing gets one and the same answer: no such world,
   * private, a code nobody has, an invite of a room that closed.
   */
  async admit(o: { door?: 'link' | 'installed'; owner: string; ip: string; worldId?: unknown; code?: unknown; inviteWorldId?: string | null; password?: unknown; stands?: (worldId: string) => boolean }): Promise<AdmitResult> {
    const ip = ipBucket(o.ip)
    // Over its limits already: every refusal for this address is quick, before any lookup, so none is told apart.
    // Its limit for one world counts only once the link was found good: before that it would say that the world is there.
    const named = typeof o.worldId === 'string' ? o.worldId : o.inviteWorldId || null
    const quiet = this.pwFailsIp.full(ip)
      || (o.code !== undefined && (this.codeFails10.full(ip) || this.codeFailsDay.full(ip)))
    const told = (tell: DoorTold): AdmitResult => ({ ok: false, why: 'denied', ...(o.door === 'link' ? { tell } : {}) })
    const slow = (...waits: number[]) => told({ why: 'slow', retryAfterSec: inSec(Math.max(...waits)) })
    const deny = async (): Promise<AdmitResult> => {
      if (quiet) return slow(this.pwFailsIp.waitMs(ip), ...(o.code === undefined ? [] : [this.codeFails10.waitMs(ip), this.codeFailsDay.waitMs(ip)]))
      const ran = await this.oneScrypt(ip, () => this.pool.dummyCheck(o.password))
      return { ok: false, why: ran === 'busy' ? 'busy' : 'denied' }
    }
    const given = [o.worldId !== undefined, o.code !== undefined, Boolean(o.inviteWorldId)].filter(Boolean).length
    if (given !== 1) return deny()
    if (named !== null && this.assets.isWorldDeleting(named)) return deny()
    const mineOf = (w: WorldRow) => o.door !== 'link' && w.owner === o.owner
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
      if (!world || (!mineOf(world) && world.visibility !== 'public')) return deny()
    }
    if (this.assets.isWorldDeleting(world.id)) return deny()
    const mine = mineOf(world)
    const { id, accessRev } = world
    const stands = () => !this.assets.isWorldDeleting(id) && this.store.world(id)?.accessRev === accessRev && (o.stands?.(id) ?? true)
    if (mine || !world.password) return { ok: true, world, mine, stands }
    const now = this.now()
    if (quiet) return deny()
    if (world.lockedUntil > now) return o.door === 'link' && stands() ? slow(world.lockedUntil - now) : deny()
    const found = world
    const pair = `${found.id} ${ip}`
    if (this.pwFailsWorldIp.full(pair)) return stands() ? slow(this.pwFailsWorldIp.waitMs(pair)) : deny()
    // No password yet is a question, not a guess: it costs and counts nothing.
    if (o.door === 'link' && (o.password === undefined || o.password === null || o.password === '')) return stands() ? told({ why: 'password' }) : deny()
    // The address's one slot first, then its limits, then the scrypt, then the count, all inside the slot (Merge Goat's
    // R, 22 Dec): parallel guesses from one address can never pass 5 a world in 15 min, and over a limit runs nothing.
    const right = await this.oneScrypt(ip, async () => {
      if (this.pwFailsWorldIp.full(pair) || this.pwFailsIp.full(ip)) return 'over'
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
    if (!stands()) return { ok: false, why: 'denied' }
    if (right === 'over') return slow(this.pwFailsWorldIp.waitMs(pair), this.pwFailsIp.waitMs(ip))
    return right ? { ok: true, world, mine, stands } : told({ why: 'wrong' })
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
    const uploadMatch = WORLD_ASSET_UPLOAD_ROUTE.exec(route)
    const downloadMatch = uploadMatch ? null : WORLD_ASSET_DOWNLOAD_ROUTE.exec(route)
    if (req.method === 'OPTIONS') {
      const methods = uploadMatch ? 'POST' : downloadMatch ? 'GET' : 'GET, POST, DELETE'
      const headers = uploadMatch
        ? 'content-type, x-collab-upload-grant'
        : downloadMatch
          ? 'x-collab-seat'
          : 'content-type, x-collab-session'
      res.writeHead(204, { ...cors, 'access-control-allow-methods': methods, 'access-control-allow-headers': headers, 'access-control-max-age': '600', 'cache-control': 'private, no-store' })
      res.end()
      return
    }
    if (uploadMatch) {
      this.handleAssetUpload(req, res, uploadMatch[1], cors)
      return
    }
    if (downloadMatch) {
      this.handleAssetDownload(req, res, downloadMatch[1], downloadMatch[2], ip, cors)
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
      send(res, reply.status, { ...cors, ...(reply.headers || {}) }, reply.body)
    }, () => { send(res, 400, cors, BAD().body, true) })
  }

  private handleAssetUpload(req: http.IncomingMessage, res: http.ServerResponse, worldId: string, cors: Record<string, string>): void {
    const fail = (status: number, body: Json, extra: Record<string, string> = {}, close = false) => {
      send(res, status, { ...cors, ...extra }, body, close)
      if (close) {
        req.pause()
        const tearDown = () => {
          req.socket?.end()
          const t = setTimeout(() => { if (!req.destroyed) req.destroy() }, 50)
          t.unref?.()
        }
        if (res.writableFinished) tearDown()
        else res.once('finish', tearDown)
      }
    }
    if (req.method !== 'POST') { fail(405, { error: 'method not allowed' }, { allow: 'POST' }, true); return }
    const ct = String(req.headers['content-type'] || '')
    if (!/^model\/gltf-binary(\s*;|$)/i.test(ct)) { fail(400, BAD('content-type').body, {}, true); return }
    const admitted = this.assets.admitUpload(req.headers['x-collab-upload-grant'], worldId)
    if (admitted.status !== 200) {
      fail(admitted.status, { error: admitted.error }, admitted.retryAfterSec ? { 'retry-after': String(admitted.retryAfterSec) } : {}, true)
      return
    }
    const upload = admitted.upload
    const declared = Number(req.headers['content-length'])
    if (Number.isFinite(declared) && declared !== upload.exactBytes) {
      this.assets.releaseUpload(upload)
      fail(declared > upload.exactBytes ? 413 : 400, { error: declared > upload.exactBytes ? 'too big' : 'bad request' }, {}, true)
      return
    }
    // More time than others get only from here on: the grant, its session and the size it was given for are checked.
    // 102 tells the doorman the same; without it the doorman keeps its short time. It is not passed on to the browser.
    if (declared === upload.exactBytes) {
      bodyWithin(req, res, this.assets.uploadMs(upload))
      res.writeProcessing()
    }
    const ws = fs.createWriteStream(upload.inPath, { mode: 0o600 })
    let received = 0
    let done = false
    let wsFinished = false
    let resolveStreamClosed!: () => void
    const streamClosedPromise = new Promise<void>(resolve => { resolveStreamClosed = resolve })
    ws.once('close', () => { resolveStreamClosed() })

    const abortEarly = (status: number, error: string, closeConn = true, sendReply = true) => {
      if (done) return
      done = true
      upload.abort.signal.removeEventListener('abort', onExternalAbort)
      upload.abort.abort()
      req.pause()
      ws.destroy()
      void streamClosedPromise.then(() => {
        this.assets.releaseUpload(upload)
        if (sendReply) fail(status, { error }, {}, closeConn)
        else if (closeConn && !req.destroyed) req.destroy()
      })
    }
    const onExternalAbort = () => abortEarly(400, 'aborted', true, true)
    upload.abort.signal.addEventListener('abort', onExternalAbort, { once: true })

    ws.on('error', () => abortEarly(500, 'server', true, true))
    req.on('aborted', () => {
      if (done) { upload.abort.abort(); return }
      abortEarly(400, 'aborted', false, false)
    })
    res.on('close', () => {
      if (!res.writableFinished) upload.abort.abort()
    })
    req.on('error', () => abortEarly(400, 'bad request', true, true))
    req.on('data', (chunk: Buffer) => {
      if (done) return
      received += chunk.length
      if (received > upload.exactBytes) { abortEarly(413, 'too big', true, true); return }
      if (!ws.write(chunk)) {
        req.pause()
        ws.once('drain', () => { if (!done) req.resume() })
      }
    })
    req.on('end', () => {
      if (done) return
      if (received !== upload.exactBytes) { abortEarly(400, 'bad request', true, true); return }
      done = true
      upload.abort.signal.removeEventListener('abort', onExternalAbort)
      ws.end(() => { wsFinished = true })
      void streamClosedPromise.then(() => {
        if (!wsFinished || upload.abort.signal.aborted) {
          this.assets.releaseUpload(upload)
          fail(400, { error: 'bad request' }, {}, true)
          return
        }
        void this.assets.finalizeUpload(upload).then(result => {
          if (result.status === 200) {
            send(res, 200, cors, { assetId: result.assetId, sha256: result.sha256, bytes: result.bytes, stats: result.stats })
          } else {
            fail(result.status, { error: result.error }, result.retryAfterSec ? { 'retry-after': String(result.retryAfterSec) } : {}, result.status === 413)
          }
        }, () => {
          this.assets.releaseUpload(upload)
          fail(500, { error: 'server' }, {}, true)
        })
      })
    })
  }

  private handleAssetDownload(req: http.IncomingMessage, res: http.ServerResponse, worldId: string, assetId: string, ip: string, cors: Record<string, string>): void {
    if (req.method !== 'GET') { send(res, 405, { ...cors, allow: 'GET' }, { error: 'method not allowed' }, true); return }
    // Authorize live same-world seat BEFORE any DB or blob lookup.
    const seat = this.hooks.liveSeatInWorld(req.headers['x-collab-seat'], worldId)
    if (!seat) { send(res, 403, cors, DENIED.body); return }
    const auth = this.assets.authorizeDownload({ seatSid: seat.sid, worldId, assetId, ip })
    if (auth.status !== 200) {
      send(res, auth.status, { ...cors, ...(auth.retryAfterSec ? { 'retry-after': String(auth.retryAfterSec) } : {}) }, { error: auth.error })
      return
    }
    res.writeHead(200, {
      ...cors,
      'content-type': 'model/gltf-binary',
      'content-length': String(auth.bytes),
      'content-disposition': 'attachment',
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, no-store',
    })
    const rs = fs.createReadStream(auth.filePath)
    const finishTracking = this.assets.registerDownload({ worldId, seatSid: seat.sid, owner: seat.owner, visit: seat.visit }, () => {
      if (!rs.destroyed) rs.destroy()
      if (!res.writableEnded) res.destroy()
    })
    let released = false
    const done = () => {
      if (released) return
      released = true
      try { auth.release() } finally { finishTracking() }
    }
    rs.on('error', () => { if (!rs.destroyed) rs.destroy(); if (!res.writableEnded) res.destroy() })
    rs.on('close', done)
    res.on('close', () => { if (!rs.destroyed) rs.destroy() })
    rs.pipe(res)
  }

  /**
   * The start page's list (Hacker's answer of 23 Dec): the public worlds for somebody without an Oasis or a sign-in, only
   * while visitors may come by link. The fewest fields that still say where one goes; an id is no secret here, and
   * whether the world is public is asked again at the door (openVisit). A hall is one address, so the limit is a hall's.
   */
  private visitWorlds(query: string, ip: string): Reply {
    if (!this.visitorLink) return NOT_FOUND
    const who = ipBucket(ip)
    if (this.visitLists.full(who)) return slowFor(inSec(this.visitLists.waitMs(who)))
    this.visitLists.note(who)
    const page = Number(new URLSearchParams(query).get('page') || 0)
    if (!Number.isInteger(page) || page < 0 || page > 1000) return BAD('page')
    const got = this.store.publicWorlds(page)
    return ok({ worlds: got.worlds.map(w => ({ id: w.id, name: w.name, icon: w.icon, hasPassword: Boolean(w.password), live: this.hooks.live(w.id) })), next: got.next })
  }

  private async route(method: string, route: string, query: string, body: Json, req: http.IncomingMessage, ip: string): Promise<Reply> {
    if (method === 'POST' && route === '/nonce') {
      const got = this.nonces.issue(ip)
      return got ? ok({ nonce: got.nonce, exp: got.exp }) : SLOW
    }
    if (route === '/session' && method === 'POST') return this.openSession(body, ip)
    const header = req.headers['x-collab-session']
    const session = typeof header === 'string' ? header : undefined
    if (route.startsWith('/visit-pass') && !this.visitorLink) return NOT_FOUND
    if (route === '/visit-pass' && method === 'POST') return this.openVisit(body, ip)
    if (route === '/visit-worlds' && method === 'GET') return this.visitWorlds(query, ip)
    if (route === '/session' && method === 'DELETE') {
      this.sessions.revoke(session)
      return ok({ ok: true })
    }
    const visit = this.visitOf(session)
    const owner = visit ? visit.ownerHash : this.ownerOf(session)
    if (!owner) return SESSION
    // The one table: what is not in it does not exist, what the role may not do is refused before anything is looked up.
    const action = routeAction(method, route)
    if (!action) return NOT_FOUND
    if (!may(visit ? 'visitor' : 'installed', action)) return DENIED
    if (visit) return action === 'renew' ? this.renewVisit(visit, body, ip) : DENIED

    if (method === 'GET' && route === '/worlds/mine') {
      const tries = this.store.triesOf(owner)
      return ok({ worlds: this.store.worldsOf(owner).map(w => ({ ...worldMeta(w, { mine: true, live: this.hooks.live(w.id), now: this.now() }), tryId: tries.get(w.id) ?? null })) })
    }
    if (method === 'GET' && route === '/worlds/public') {
      const page = Number(new URLSearchParams(query).get('page') || 0)
      if (!Number.isInteger(page) || page < 0) return BAD('page')
      const got = this.store.publicWorlds(page)
      return ok({ worlds: got.worlds.map(w => publicCard(w, { mine: w.owner === owner, live: this.hooks.live(w.id) })), next: got.next })
    }
    if (method === 'POST' && (route === '/worlds' || route === '/worlds/import')) return this.create(owner, ip, body, route === '/worlds/import')
    const ap = WORLD_ASSET_PREPARE_ROUTE.exec(route)
    if (ap && method === 'POST') {
      const worldId = ap[1]
      const sessionHash = this.sessions.hashOf(session)
      if (!sessionHash) return SESSION
      if (!this.creators.isCreator(owner)) return NOT_CREATOR
      if (this.assets.isWorldDeleting(worldId)) return DENIED
      const world = this.store.world(worldId)
      if (!world || world.owner !== owner) return DENIED
      if (!this.stepUp(owner, body.assertion)) return DENIED
      const prep = this.assets.prepareUpload({ sessionHash, ownerHash: owner, worldId, sha256: body.sha256, bytes: body.bytes, ip })
      if (prep.status === 200) {
        return prep.alreadyPublished
          ? ok({ alreadyPublished: true, assetId: prep.assetId })
          : ok({ alreadyPublished: false, grant: prep.grant, exp: prep.exp, maxBytes: prep.maxBytes })
      }
      return {
        status: prep.status,
        body: prep.field ? { error: prep.error, field: prep.field } : { error: prep.error },
        ...(prep.retryAfterSec ? { headers: { 'retry-after': String(prep.retryAfterSec) } } : {}),
      }
    }
    const aa = WORLD_ASSET_ATTACH_ROUTE.exec(route)
    if (aa && method === 'POST') {
      const worldId = aa[1]
      if (this.assets.isWorldDeleting(worldId)) return DENIED
      const world = this.store.world(worldId)
      if (!world || world.owner !== owner) return DENIED
      if (!this.stepUp(owner, body.assertion)) return DENIED
      if (!Array.isArray(body.attachments) || body.attachments.length === 0 || body.attachments.length > 200) return BAD('attachments')
      const map = new Map<string, string>()
      for (const item of body.attachments) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return BAD('attachments')
        const rec = item as Record<string, unknown>
        if (typeof rec.placementId !== 'string' || !rec.placementId || rec.placementId.length > 200) return BAD('attachments')
        if (typeof rec.assetId !== 'string' || !WORLD_ASSET_ID_RE.test(rec.assetId)) return BAD('attachments')
        map.set(rec.placementId, rec.assetId)
      }
      this.hooks.flush(worldId)
      this.store.assertRoom()
      let maybeUnlink: Set<string> = new Set()
      let savedJson: string | null = null
      class AttachAbort extends Error { constructor(readonly reply: Reply) { super('attach-abort') } }
      try {
        this.store.runInTransaction(() => {
          const freshWorld = this.store.world(worldId)
          if (!freshWorld || freshWorld.owner !== owner) throw new AttachAbort(DENIED)
          const currentJson = this.store.snapshotOf(worldId)
          if (currentJson === null) throw new AttachAbort(DENIED)
          let parsed: Record<string, unknown>
          try { parsed = JSON.parse(currentJson) as Record<string, unknown> } catch { throw new AttachAbort(BAD('snapshot')) }
          if (!Array.isArray(parsed.catalogPlacements)) {
            throw new AttachAbort({ status: 404, body: { error: 'not found', field: 'placementId' } })
          }
          const byPlacementId = new Map<string, Record<string, unknown>>()
          for (const p of parsed.catalogPlacements) {
            if (!p || typeof p !== 'object' || Array.isArray(p)) continue
            const rec = p as Record<string, unknown>
            if (typeof rec.id === 'string') byPlacementId.set(rec.id, rec)
          }
          // Verify every requested asset belongs to this world ('draft' or 'published') and every target placement exists.
          for (const [placementId, assetId] of map) {
            if (!this.assets.isAttachable(worldId, assetId)) throw new AttachAbort(DENIED)
            if (!byPlacementId.has(placementId)) {
              throw new AttachAbort({ status: 404, body: { error: 'not found', field: 'placementId' } })
            }
          }
          for (const [placementId, assetId] of map) {
            const rec = byPlacementId.get(placementId)!
            rec.onlineAssetId = assetId
            delete rec.glbPath
            this.assets.markPublishedInTx(worldId, assetId)
          }
          this.assets.canonicalizeWorld(worldId, parsed)
          const cleaned = cleanSnapshot(parsed)
          if (cleaned === 'bad') throw new AttachAbort(BAD('snapshot'))
          if (cleaned === 'too big') throw new AttachAbort(TOO_BIG)
          const updated = this.store.saveSnapshotInTx(worldId, cleaned.json)
          if (!updated) throw new AttachAbort(DENIED)
          maybeUnlink = this.assets.syncWorldReferencesInTx(worldId, cleaned.json, this.store.revisionSnapshots(worldId))
          savedJson = cleaned.json
        })
      } catch (err) {
        if (err instanceof AttachAbort) return err.reply
        throw err
      }
      this.assets.unlinkUnreferencedShas(maybeUnlink)
      if (savedJson !== null) this.hooks.restored(worldId, savedJson)
      return ok({ ok: true })
    }
    const wm = WORLD_ROUTE.exec(route)
    if (wm) {
      const [, id, what] = wm
      if (this.assets.isWorldDeleting(id)) return DENIED
      const world = this.store.world(id)
      if (!world || world.owner !== owner) return DENIED
      if (what === 'revisions' && method === 'GET') return ok({ revisions: this.store.revisions(id) })
      if (method !== 'POST') return DENIED
      if (what === 'settings') return this.settings(owner, world, body)
      if (what === 'delete') {
        if (this.stopping) return DENIED
        if (!this.stepUp(owner, body.assertion)) return DENIED
        if (!this.assets.beginWorldDelete(id)) return DENIED
        const work = (async () => {
          let committed = false
          try {
            await this.assets.abortWorldUploads(id)
            let shas: Set<string> = new Set()
            this.store.deleteWorld(id, () => { shas = this.assets.deleteWorldRowsInTx(id) })
            committed = true
            try {
              this.hooks.deleted(id)
              this.sessions.endVisits(v => v.worldId === id, 'deleted')
            } finally {
              this.assets.unlinkUnreferencedShas(shas)
            }
            return ok({ ok: true })
          } finally {
            this.assets.endWorldDelete(id)
            if (!committed) this.hooks.deleteEnded(id)
          }
        })()
        this.pendingDeletes.add(work)
        try {
          return await work
        } finally {
          this.pendingDeletes.delete(work)
        }
      }
      if (what === 'restore') {
        if (!Number.isInteger(body.rev)) return BAD('rev')
        if (!this.stepUp(owner, body.assertion)) return DENIED
        this.hooks.flush(id)
        let maybeUnlink: Set<string> = new Set()
        const back = this.store.restore(id, body.rev as number, ({ worldId, rawSnapshot, revisionSnapshots }) => {
          // Promote history assets referenced by the restored revision back to published in the SAME transaction,
          // and collect any unattached drafts / trimmed-revision history blobs deleted by the first pass too!
          const firstUnlink = this.assets.syncWorldReferencesInTx(worldId, rawSnapshot, revisionSnapshots, { strict: true })
          let finalJson = rawSnapshot
          try {
            const parsed = JSON.parse(rawSnapshot) as Record<string, unknown>
            this.assets.canonicalizeWorld(worldId, parsed)
            const cleaned = cleanSnapshot(parsed)
            if (cleaned !== 'bad' && cleaned !== 'too big') finalJson = cleaned.json
          } catch { /* keep raw if unparseable */ }
          const secondUnlink = this.assets.syncWorldReferencesInTx(worldId, finalJson, revisionSnapshots, { strict: true })
          maybeUnlink = new Set([...firstUnlink, ...secondUnlink])
          return finalJson
        })
        if (!back) return DENIED
        this.assets.unlinkUnreferencedShas(maybeUnlink)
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
    if (route === '/missions/verify-claim' && method === 'POST') {
      if (!this.creators.isAdmin(owner)) return DENIED
      if (!this.missionEdits.take(owner)) return SLOW
      const checked = this.missions.verifyClaim(body.num, body.claimCode)
      if (!checked.ok) return BAD(checked.field)
      return ok({ match: checked.match })
    }
    const ma = MISSION_AWARD_ROUTE.exec(route)
    if (ma && method === 'POST') {
      if (!this.creators.isAdmin(owner)) return DENIED
      if (!this.missionEdits.take(owner)) return SLOW
      if (!this.stepUp(owner, body.assertion)) return DENIED
      const awarded = this.missions.award(owner, ma[1], body)
      if (!awarded.ok) return awarded.error === 'bad request' ? BAD(awarded.field) : DENIED
      return ok({ mission: awarded.mission })
    }
    const mm = MISSION_ROUTE.exec(route)
    if (mm && method === 'POST') {
      if (!this.missionEdits.take(owner)) return SLOW
      const done = this.missions.update(owner, mm[1], body, this.creators.isAdmin(owner))
      if (!done.ok) return done.error === 'bad request' ? BAD(done.field) : DENIED
      return ok(done.deleted ? { ok: true } : { mission: done.mission })
    }
    return NOT_FOUND
  }

  /** The key behind an assertion, or the refusal. Every way in shares these limits. */
  private prove(body: Json, ip: string): { ownerHash: string } | { reply: Reply } {
    const bucket = ipBucket(ip)
    const wait = this.sessionLock.leftMs(bucket) || this.sessionTries.waitMs(bucket)
    if (wait > 0 || !this.sessionTries.take(bucket)) return { reply: slowFor(inSec(wait)) }
    const proved = verifyAssertion(body.assertion, { origins: this.origins, nonces: this.nonces, now: this.now })
    if (!proved) {
      this.sessionFails.note(bucket)
      if (this.sessionFails.full(bucket)) {
        this.sessionLock.lock(bucket, 15 * 60_000)
        this.sessionFails.clear(bucket)
      }
      return { reply: DENIED }
    }
    return proved
  }

  /**
   * The link door: a pass for one world. Whoever comes through it is a visitor, the world's owner included. A refusal says
   * more than "denied" only about a link that is good (`why`), and how long to wait where that is known.
   */
  private async openVisit(body: Json, ip: string): Promise<Reply> {
    const proved = this.prove(body, ip)
    if ('reply' in proved) return proved.reply
    const owner = proved.ownerHash
    const door = this.hooks.door(owner, body.invite)
    const given = ['world', 'code', 'invite'].filter(k => body[k] !== undefined).length
    // More or fewer than one: admit is asked with none, so it refuses after the same work.
    const got = await this.admit({ door: 'link', owner, ip, password: body.password, stands: door.link, ...(given === 1 ? { worldId: body.world, code: body.code, inviteWorldId: door.worldId } : {}) })
    if (!got.ok) {
      if (got.why === 'busy') return BUSY
      if (!got.tell) return DENIED
      return got.tell.why === 'slow' ? slowFor(got.tell.retryAfterSec) : { status: 403, body: { ...DENIED.body, why: got.tell.why } }
    }
    // Asked once more at the moment the pass is made; nothing below waits.
    if (this.stopping || !got.stands()) return DENIED
    const bar = this.hooks.visitBar(got.world.id, owner, ip)
    if (bar) return { status: 403, body: { ...DENIED.body, ...bar } }
    const made = this.sessions.issueVisit({ ownerHash: owner, ip, worldId: got.world.id, accessRev: got.world.accessRev, room: body.invite === undefined ? null : door.room })
    return made ? ok({ ...made, worldId: got.world.id, capabilities: capabilitiesOf('visitor') }) : { status: 429, body: { ...SLOW.body, why: 'crowd' } }
  }

  /** A new token for a pass. It counts from its first use; until then, and when this is refused, everything stays as it was. */
  private renewVisit(visit: Visit, body: Json, ip: string): Reply {
    const proved = this.prove(body, ip)
    if ('reply' in proved) return proved.reply
    if (proved.ownerHash !== visit.ownerHash || !this.visitStands(visit)) return DENIED
    const made = this.sessions.renew(visit)
    return made ? ok(made) : SESSION
  }

  private openSession(body: Json, ip: string): Reply {
    const proved = this.prove(body, ip)
    if ('reply' in proved) return proved.reply
    const s = this.sessions.issue(proved.ownerHash, ip)
    return ok({ session: s.session, exp: s.exp, creator: this.creators.isCreator(proved.ownerHash), voiceRule: true, importTries: true, ...(this.visitorLink ? { visitorLink: true } : {}) })
  }

  private async create(owner: string, ip: string, body: Json, imported: boolean): Promise<Reply> {
    if (!this.creators.isCreator(owner)) return NOT_CREATOR
    const tryId = imported ? body.tryId : undefined
    if (tryId !== undefined) {
      if (typeof tryId !== 'string' || !/^[A-Za-z0-9_-]{22}$/.test(tryId)) return BAD('tryId')
      // Before the limits: this try made its world already, only the answer got lost.
      const made = this.store.worldIdOfTry(owner, tryId)
      if (made) {
        if (this.assets.isWorldDeleting(made)) return BUSY
        const world = this.store.world(made)
        return world ? ok({ world: { ...worldMeta(world, { mine: true, live: this.hooks.live(made), now: this.now() }), tryId }, again: true }) : COPY_DELETED
      }
    }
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
    // Brand-new/imported world has zero published assets yet: canonicalize every placement
    // (keeps shipped catalog glbPath or inert placeholder; strips any onlineAssetId and local /conjured/ or /models/imported/ paths).
    const parsedSnap = JSON.parse(snap.json) as Record<string, unknown>
    canonicalizeOnlineWorldSnapshot(parsedSnap, () => false)
    const initialJson = JSON.stringify(parsedSnap)
    this.store.assertRoom(true)
    if (!imported && typeof body.password === 'string') password = await this.pool.hash(body.password)
    const world = this.store.createWorld({ owner, name, icon, visibility, anyoneCanEdit, pvp, password, snapshot: initialJson, ...(tryId ? { tryId } : {}) })
    this.createsOwner.note(owner)
    this.createsIp.note(bucket)
    return ok({ world: { ...worldMeta(world, { mine: true, live: 0, now: this.now() }), ...(tryId ? { tryId } : {}) } })
  }

  /**
   * Every saving says which state of the settings it is based on (`base`, the world's `settingsRev`). Was it saved since,
   * nothing is written: a request that was held up on the way can never undo what its owner said later (Sol, 1 Jan 2027).
   */
  private async settings(owner: string, world: WorldRow, body: Json): Promise<Reply> {
    // A page from before this rule says nothing. It can always take a world back, however old it is; everything else about
    // who gets in it cannot change, as nobody knows what it was looking at (`oldPageMayNot`).
    if (body.base !== undefined && !Number.isSafeInteger(body.base)) return BAD('base')
    const base = body.base === undefined ? null : body.base as number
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
    for (const key of ['anyoneCanEdit', 'pvp', 'visitorVoice'] as const) {
      if (body[key] === undefined) continue
      if (typeof body[key] !== 'boolean') return BAD(key)
      patch[key] = body[key] as boolean
    }
    if (body.speak !== undefined) {
      if (!(ONLINE_SPEAK as readonly unknown[]).includes(body.speak)) return BAD('speak')
      patch.speak = body.speak as OnlineSpeak
    }
    if (body.voice !== undefined) {
      if (!(ONLINE_VOICE as readonly unknown[]).includes(body.voice)) return BAD('voice')
      patch.voice = body.voice as OnlineVoice
    }
    if (body.rotateCode !== undefined) {
      if (body.rotateCode !== true) return BAD('rotateCode')
      patch.rotateCode = true
    }
    if (body.password !== undefined && body.password !== null && normalizeOnlinePassword(body.password) === null) return BAD('password')
    const sensitive = body.password !== undefined || patch.visibility !== undefined || patch.rotateCode
    if (sensitive && !this.stepUp(owner, body.assertion)) return DENIED
    if (base !== null && world.settingsRev !== base) return CHANGED
    if (body.password !== undefined) patch.password = body.password === null ? null : await this.pool.hash(body.password)
    if (this.assets.isWorldDeleting(world.id)) return DENIED
    const after = this.store.updateSettings(world.id, patch, base)
    if (after === 'changed') return CHANGED
    if (after === 'old page') return OLD_PAGE
    if (!after) return DENIED
    const rotated = body.password !== undefined || patch.rotateCode === true
    // Passes made under the doors before are over, before anybody is told anything.
    this.sessions.endVisits(v => v.worldId === after.id && v.accessRev !== after.accessRev, 'doors')
    // Hacker's n3 MUST (22 Dec): a new password, a new code or a switch to Private also closes departed seats' way back.
    this.hooks.settingsChanged(after, rotated || (after.visibility === 'private' && world.visibility !== 'private'))
    return ok({ world: worldMeta(after, { mine: true, live: this.hooks.live(after.id), now: this.now() }) })
  }
}

function send(res: http.ServerResponse, status: number, cors: Record<string, string>, body: Json, close = false): void {
  if (res.headersSent) return
  res.writeHead(status, { ...cors, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', ...(close ? { connection: 'close' } : {}) })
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
