/**
 * Online Oasis v1, the store (Hacker's spec 2, 3, 5 and 8): <data dir>/collab-worlds.db on node:sqlite.
 *
 * - The folder is 0700, the file 0600, WAL, prepared statements only (no SQL is ever built from a value).
 * - Schema versions in PRAGMA user_version. Migrations run at start in one transaction; before a version change the
 *   file is copied to collab-worlds.db.pre-v<N> (0600, the newest 3 kept). A failed migration throws: the start stops
 *   and the file is left as it was (never deleted or made again).
 * - Caps: 25 worlds per owner, 5000 in all, the file (page_count x page_size, revisions included) at most 256 MiB: past
 *   90 % no new world, at 100 % no write at all and the admin is told in the log (once an hour). Nobody's data is
 *   dropped to make room.
 * - A world's snapshot is stored as the JSON the caller already cleaned (sanitizeCollabWorld) and measured (<= 1.5 MiB).
 *   Revisions: the last 5 per world. One is kept at a save when the newest is 10 min old or there is none, and one of the
 *   state before every restore.
 * Rates (creates per hour, saves per hour, guesses) are the callers' (collab-online.ts, the hub): this file holds data.
 */
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { legacyVoiceRule, voiceRuleFromOlderPage, ONLINE_CODE_ALPHABET, ONLINE_LIMITS, ONLINE_VOICE, type OnlineSpeak, type OnlineVisibility, type OnlineVoice, type OnlineWorldMeta, type OnlineWorldPublicCard, type OnlineWorldRevision } from './collab-online-types.js'

// ─── node:sqlite, loaded when a store opens (Node 22.13+; its ExperimentalWarning is not printed) ──────────────────────

export interface SqlStatement {
  run(...params: unknown[]): { changes: number | bigint }
  get(...params: unknown[]): Record<string, unknown> | undefined
  all(...params: unknown[]): Record<string, unknown>[]
}
export interface SqlDatabase {
  exec(sql: string): void
  prepare(sql: string): SqlStatement
  close(): void
}

function openSqlite(file: string): SqlDatabase {
  const require = createRequire(import.meta.url)
  const emit = process.emitWarning
  process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
    const text = typeof warning === 'string' ? warning : warning?.message
    if (/SQLite/i.test(String(text))) return
    return (emit as (...a: unknown[]) => void).call(process, warning, ...rest)
  }) as typeof process.emitWarning
  try {
    const { DatabaseSync } = require('node:sqlite') as { DatabaseSync: new (file: string) => SqlDatabase }
    return new DatabaseSync(file)
  } finally {
    process.emitWarning = emit
  }
}

// ─── Schema ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** MIGRATIONS[i] takes the file from version i to i + 1. Append only; never edit a shipped one. */
const MIGRATIONS: readonly string[] = [
  `CREATE TABLE worlds (
     id TEXT PRIMARY KEY,
     owner TEXT NOT NULL,
     name TEXT NOT NULL,
     icon TEXT NOT NULL,
     visibility TEXT NOT NULL CHECK (visibility IN ('private', 'unlisted', 'public')),
     any_edit INTEGER NOT NULL,
     pvp INTEGER NOT NULL,
     password TEXT,
     code TEXT NOT NULL,
     snapshot TEXT NOT NULL,
     bytes INTEGER NOT NULL,
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL,
     locked_until INTEGER NOT NULL DEFAULT 0
   );
   CREATE UNIQUE INDEX worlds_code ON worlds (code);
   CREATE INDEX worlds_owner ON worlds (owner);
   CREATE INDEX worlds_public ON worlds (visibility, updated_at);
   CREATE TABLE revisions (
     world TEXT NOT NULL,
     rev INTEGER NOT NULL,
     at INTEGER NOT NULL,
     bytes INTEGER NOT NULL,
     snapshot TEXT NOT NULL,
     PRIMARY KEY (world, rev)
   );
   CREATE TABLE missions (
     id TEXT PRIMARY KEY,
     title TEXT NOT NULL,
     notes TEXT NOT NULL,
     status TEXT NOT NULL CHECK (status IN ('open', 'in-progress', 'done')),
     assignee_name TEXT,
     assignee_hash TEXT,
     created_by_name TEXT NOT NULL,
     created_by_hash TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL
   );
   CREATE INDEX missions_status ON missions (status, updated_at);
   CREATE INDEX missions_creator ON missions (created_by_hash, status);`,
  `ALTER TABLE missions ADD COLUMN num INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE missions ADD COLUMN claim_code TEXT;
   ALTER TABLE missions ADD COLUMN pr_number INTEGER;
   ALTER TABLE missions ADD COLUMN landed_by_github TEXT;
   ALTER TABLE missions ADD COLUMN xp_awarded INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE missions ADD COLUMN xp_awarded_at INTEGER;
   CREATE UNIQUE INDEX missions_num ON missions (num) WHERE num > 0;
   CREATE TABLE mission_seq (id INTEGER PRIMARY KEY CHECK (id = 1), next_num INTEGER NOT NULL);
   INSERT INTO mission_seq (id, next_num) VALUES (1, 1);`,
  `CREATE TABLE world_assets (
     world_id TEXT NOT NULL,
     asset_id TEXT NOT NULL,
     sha256 TEXT NOT NULL,
     inbound_sha256 TEXT NOT NULL,
     bytes INTEGER NOT NULL,
     triangles INTEGER NOT NULL,
     expanded_triangles INTEGER NOT NULL,
     decoded_bytes INTEGER NOT NULL,
     gpu_texture_bytes INTEGER NOT NULL,
     morph_texture_bytes INTEGER NOT NULL,
     status TEXT NOT NULL CHECK (status IN ('draft', 'published', 'history')),
     created_at INTEGER NOT NULL,
     PRIMARY KEY (world_id, asset_id)
   );
   CREATE INDEX world_assets_sha ON world_assets (sha256);
   CREATE INDEX world_assets_world_status ON world_assets (world_id, status);`,
  `ALTER TABLE worlds ADD COLUMN access_rev INTEGER NOT NULL DEFAULT 1;
   ALTER TABLE worlds ADD COLUMN speak TEXT NOT NULL DEFAULT 'everyone' CHECK (speak IN ('everyone', 'owner', 'nobody'));`,
  `ALTER TABLE worlds ADD COLUMN visitor_voice INTEGER NOT NULL DEFAULT 0 CHECK (visitor_voice IN (0, 1));
   ALTER TABLE worlds ADD COLUMN guest_models INTEGER NOT NULL DEFAULT 1;
   ALTER TABLE world_assets ADD COLUMN brought_by TEXT;`,
  `ALTER TABLE worlds ADD COLUMN voice TEXT NOT NULL DEFAULT 'installed' CHECK (voice IN ('everyone', 'installed', 'owner', 'nobody'));
   UPDATE worlds SET voice = CASE
     WHEN speak = 'nobody' THEN 'nobody'
     WHEN speak = 'owner' THEN 'owner'
     WHEN visitor_voice = 1 THEN 'everyone'
     ELSE 'installed'
   END;`,
  // A table of its own and no column: the number of a deleted copy has to stay known.
  `CREATE TABLE import_tries (
     owner TEXT NOT NULL,
     try_id TEXT NOT NULL,
     world TEXT NOT NULL,
     at INTEGER NOT NULL,
     PRIMARY KEY (owner, try_id)
   );
   ALTER TABLE worlds ADD COLUMN settings_rev INTEGER NOT NULL DEFAULT 0;`,
]
export const SCHEMA_VERSION = MIGRATIONS.length
const BACKUPS_KEPT = 3

export const STORE_LIMITS = {
  worldsPerOwner: ONLINE_LIMITS.worldsPerOwner,
  worldsTotal: 5000,
  dbBytes: 256 * 1024 * 1024,
  newWorldsBelow: 0.9,
  revisionsKept: 5,
  revisionEveryMs: 10 * 60_000,
  guessLockMs: 15 * 60_000,
  /** Numbers of imports whose world is deleted, per owner. The ones of worlds that stand are always kept. */
  deadTriesKept: 200,
} as const

export type StoreFull = 'owner-worlds' | 'server' | 'storage' | 'missions'
export class StoreError extends Error {
  constructor(readonly what: StoreFull) { super(`full: ${what}`) }
}

export interface WorldRow {
  id: string
  owner: string
  name: string
  icon: string
  visibility: OnlineVisibility
  anyoneCanEdit: boolean
  pvp: boolean
  password: string | null
  code: string
  bytes: number
  createdAt: number
  updatedAt: number
  lockedUntil: number
  /** Goes up with every change of visibility, code or password: whoever was let in under an older one asks again. */
  accessRev: number
  /** Goes up with every saving of the settings, also one that changes nothing. A saving says which one it is based on. */
  settingsRev: number
  speak: OnlineSpeak
  voice: OnlineVoice
  visitorVoice: boolean
}

const WORLD_COLUMNS = 'id, owner, name, icon, visibility, any_edit, pvp, password, code, bytes, created_at, updated_at, locked_until, access_rev, settings_rev, speak, voice, visitor_voice'

function toWorld(r: Record<string, unknown> | undefined): WorldRow | null {
  if (!r) return null
  const speak = String(r.speak) as OnlineSpeak
  const visitorVoice = Number(r.visitor_voice) === 1
  const rawVoice = typeof r.voice === 'string' && (ONLINE_VOICE as readonly string[]).includes(r.voice)
    ? (r.voice as OnlineVoice)
    : legacyVoiceRule(speak, visitorVoice)
  return {
    id: String(r.id), owner: String(r.owner), name: String(r.name), icon: String(r.icon),
    visibility: String(r.visibility) as OnlineVisibility, anyoneCanEdit: Number(r.any_edit) === 1, pvp: Number(r.pvp) === 1,
    password: typeof r.password === 'string' ? r.password : null, code: String(r.code), bytes: Number(r.bytes),
    createdAt: Number(r.created_at), updatedAt: Number(r.updated_at), lockedUntil: Number(r.locked_until),
    accessRev: Number(r.access_rev), settingsRev: Number(r.settings_rev), speak, voice: rawVoice, visitorVoice,
  }
}

export function newOnlineId(): string { return randomBytes(16).toString('base64url') }

/** 6 characters of the 32-letter alphabet: 30 random bits (a byte's low 5 bits each, so every letter is as likely). */
export function newOnlineCode(): string {
  const bytes = randomBytes(6)
  let out = ''
  for (const b of bytes) out += ONLINE_CODE_ALPHABET[b & 31]
  return out
}

const openness = (v: OnlineVisibility) => ['private', 'unlisted', 'public'].indexOf(v)

/** This saving takes an open world back to Private. */
const takesBack = (w: Pick<WorldRow, 'visibility'>, patch: WorldSettingsPatch) => patch.visibility === 'private' && w.visibility !== 'private'

/**
 * The rule for a page from before savings said what they are based on (Anorakdev, orders 1964 and 1965): it can always take
 * a world back, to Private or by deleting it; everything else about who gets in it cannot change until it is updated. So it
 * makes no world more visible and sets, replaces or removes no password: held up on the way, that would let in again whoever
 * its owner just shut out (Sol). A password that comes along with a switch to Private is left out, see `updateSettings`.
 * A new code and a step from Public to With link let nobody in and stay. What people may do once they are in (anyoneCanEdit,
 * pvp, speak, voice, visitorVoice) is not asked here.
 */
export function oldPageMayNot(w: Pick<WorldRow, 'visibility'>, patch: WorldSettingsPatch): boolean {
  return !takesBack(w, patch) && (openness(patch.visibility ?? w.visibility) > openness(w.visibility) || patch.password !== undefined)
}

/** What a page may see of a world. The code, size and guessing lock are the owner's alone; ownerHash never. */
export function worldMeta(w: WorldRow, o: { mine: boolean; live: number; now?: number }): OnlineWorldMeta {
  const now = o.now ?? Date.now()
  return {
    id: w.id, name: w.name, icon: w.icon, visibility: w.visibility, anyoneCanEdit: w.anyoneCanEdit, pvp: w.pvp, speak: w.speak, voice: w.voice, visitorVoice: w.visitorVoice,
    hasPassword: Boolean(w.password), mine: o.mine, code: o.mine ? w.code : null, live: o.live,
    createdAt: w.createdAt, updatedAt: w.updatedAt, bytes: o.mine ? w.bytes : 0,
    guessingLocked: o.mine ? w.lockedUntil > now : false,
    ...(o.mine ? { settingsRev: w.settingsRev } : {}),
  }
}

export function publicCard(w: WorldRow, o: { mine: boolean; live: number }): OnlineWorldPublicCard {
  return { id: w.id, name: w.name, icon: w.icon, anyoneCanEdit: w.anyoneCanEdit, pvp: w.pvp, hasPassword: Boolean(w.password), live: o.live, updatedAt: w.updatedAt, mine: o.mine }
}

export interface NewWorld {
  owner: string
  name: string
  icon: string
  visibility: OnlineVisibility
  anyoneCanEdit: boolean
  pvp: boolean
  /** The stored scrypt form (collab-password.ts), or null. */
  password: string | null
  /** Cleaned and measured JSON of the world. */
  snapshot: string
  /** The page's number for this try of an import: the same owner and number never make a second world. */
  tryId?: string
}

export interface WorldSettingsPatch {
  name?: string
  icon?: string
  visibility?: OnlineVisibility
  anyoneCanEdit?: boolean
  pvp?: boolean
  speak?: OnlineSpeak
  voice?: OnlineVoice
  visitorVoice?: boolean
  password?: string | null
  rotateCode?: boolean
}

export interface StoreOptions {
  dir: string
  now?: () => number
  log?: (line: string) => void
  /** Tests: a smaller file cap. */
  dbBytes?: number
  worldsTotal?: number
}

export class CollabStore {
  readonly db: SqlDatabase
  readonly dir: string
  readonly file: string
  private readonly lifetime = new AbortController()
  readonly closeSignal = this.lifetime.signal
  private readonly now: () => number
  private readonly log: (line: string) => void
  private readonly dbBytes: number
  private readonly worldsTotal: number
  private fullToldAt = -Infinity
  private readonly q: Record<string, SqlStatement>

  constructor(o: StoreOptions) {
    this.now = o.now || Date.now
    this.log = o.log || (line => console.log(line))
    this.dbBytes = o.dbBytes ?? STORE_LIMITS.dbBytes
    this.worldsTotal = o.worldsTotal ?? STORE_LIMITS.worldsTotal
    this.dir = o.dir
    fs.mkdirSync(o.dir, { recursive: true, mode: 0o700 })
    try { fs.chmodSync(o.dir, 0o700) } catch { /* Windows: no modes */ }
    this.file = path.join(o.dir, 'collab-worlds.db')
    const existed = fs.existsSync(this.file)
    if (!existed) fs.closeSync(fs.openSync(this.file, 'wx', 0o600))
    try { fs.chmodSync(this.file, 0o600) } catch { /* Windows */ }
    this.db = openSqlite(this.file)
    try {
      this.db.exec('PRAGMA journal_mode = WAL')
      this.db.exec('PRAGMA foreign_keys = ON')
      this.db.exec('PRAGMA busy_timeout = 2000')
      this.migrate(existed)
    } catch (e) {
      this.db.close()
      throw e
    }
    this.q = this.statements()
  }

  private migrate(existed: boolean): void {
    const version = Number(this.db.prepare('PRAGMA user_version').get()?.user_version ?? 0)
    if (version > SCHEMA_VERSION) throw new Error(`collab store: the file is schema ${version}, this server knows ${SCHEMA_VERSION}`)
    if (version === SCHEMA_VERSION) return
    if (existed && version > 0) this.backup(version)
    this.db.exec('BEGIN IMMEDIATE')
    try {
      for (let v = version; v < SCHEMA_VERSION; v++) this.db.exec(MIGRATIONS[v])
      // user_version takes no bound parameter; the number is ours, never a value from outside.
      this.db.exec(`PRAGMA user_version = ${Number(SCHEMA_VERSION) | 0}`)
      this.db.exec('COMMIT')
    } catch (e) {
      try { this.db.exec('ROLLBACK') } catch { /* already rolled back */ }
      throw new Error(`collab store: migration from ${version} to ${SCHEMA_VERSION} failed, nothing changed (${(e as Error).message})`)
    }
    this.log(`collab store: schema ${version} -> ${SCHEMA_VERSION}`)
  }

  /** collab-worlds.db.pre-v<N>: the file as it was, 0600, the newest 3 kept. */
  private backup(version: number): void {
    this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    const target = `${this.file}.pre-v${version}`
    fs.copyFileSync(this.file, target)
    try { fs.chmodSync(target, 0o600) } catch { /* Windows */ }
    const dir = path.dirname(this.file)
    const base = path.basename(this.file) + '.pre-v'
    const olds = fs.readdirSync(dir)
      .filter(name => name.startsWith(base) && /^\d+$/.test(name.slice(base.length)))
      .sort((a, b) => Number(b.slice(base.length)) - Number(a.slice(base.length)))
    for (const name of olds.slice(BACKUPS_KEPT)) fs.rmSync(path.join(dir, name), { force: true })
  }

  private statements(): Record<string, SqlStatement> {
    const p = (sql: string) => this.db.prepare(sql)
    return {
      pageCount: p('PRAGMA page_count'),
      pageSize: p('PRAGMA page_size'),
      countOwner: p('SELECT COUNT(*) AS n FROM worlds WHERE owner = ?'),
      countAll: p('SELECT COUNT(*) AS n FROM worlds'),
      codeTaken: p('SELECT 1 AS x FROM worlds WHERE code = ?'),
      insert: p(`INSERT INTO worlds (id, owner, name, icon, visibility, any_edit, pvp, password, code, snapshot, bytes, created_at, updated_at, locked_until)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`),
      byId: p(`SELECT ${WORLD_COLUMNS} FROM worlds WHERE id = ?`),
      byCode: p(`SELECT ${WORLD_COLUMNS} FROM worlds WHERE code = ?`),
      allIds: p('SELECT id, snapshot FROM worlds'),
      mine: p(`SELECT ${WORLD_COLUMNS} FROM worlds WHERE owner = ? ORDER BY updated_at DESC`),
      publicPage: p(`SELECT ${WORLD_COLUMNS} FROM worlds WHERE visibility = 'public' ORDER BY updated_at DESC, id LIMIT ? OFFSET ?`),
      snapshot: p('SELECT snapshot FROM worlds WHERE id = ?'),
      settings: p(`UPDATE worlds SET name = ?, icon = ?, visibility = ?, any_edit = ?, pvp = ?, password = ?, code = ?, speak = ?, voice = ?, visitor_voice = ?, access_rev = ?, updated_at = ?, settings_rev = settings_rev + 1 WHERE id = ?`),
      save: p('UPDATE worlds SET snapshot = ?, bytes = ?, updated_at = ? WHERE id = ?'),
      lock: p('UPDATE worlds SET locked_until = ? WHERE id = ?'),
      deleteWorld: p('DELETE FROM worlds WHERE id = ?'),
      deleteRevisions: p('DELETE FROM revisions WHERE world = ?'),
      revisions: p('SELECT rev, at, bytes FROM revisions WHERE world = ? ORDER BY rev DESC'),
      revisionSnapshots: p('SELECT snapshot FROM revisions WHERE world = ? ORDER BY rev DESC'),
      revision: p('SELECT rev, at, bytes, snapshot FROM revisions WHERE world = ? AND rev = ?'),
      lastRevision: p('SELECT rev, at FROM revisions WHERE world = ? ORDER BY rev DESC LIMIT 1'),
      addRevision: p('INSERT INTO revisions (world, rev, at, bytes, snapshot) VALUES (?, ?, ?, ?, ?)'),
      trimRevisions: p('DELETE FROM revisions WHERE world = ? AND rev <= ?'),
      tryOf: p('SELECT world FROM import_tries WHERE owner = ? AND try_id = ?'),
      triesOf: p('SELECT t.world, t.try_id FROM import_tries t JOIN worlds w ON w.id = t.world WHERE t.owner = ?'),
      addTry: p('INSERT INTO import_tries (owner, try_id, world, at) VALUES (?, ?, ?, ?)'),
      trimTries: p(`DELETE FROM import_tries WHERE rowid IN (
                      SELECT rowid FROM import_tries WHERE owner = ? AND world NOT IN (SELECT id FROM worlds) ORDER BY at DESC, rowid DESC LIMIT -1 OFFSET ?)`),
    }
  }

  // ─── Room ────────────────────────────────────────────────────────────────────────────────────────────────────────

  /** The file's size as SQLite counts it (revisions included). */
  sizeBytes(): number {
    return Number(this.q.pageCount.get()?.page_count ?? 0) * Number(this.q.pageSize.get()?.page_size ?? 0)
  }

  /** Throws StoreError('storage') when the file is at its cap (every write) or, for a new world, past 90 %. */
  assertRoom(newWorld = false): void {
    const size = this.sizeBytes()
    if (size >= this.dbBytes) {
      const now = this.now()
      if (now - this.fullToldAt >= 3_600_000) {
        this.fullToldAt = now
        this.log(`collab store: ADMIN the store is full (${Math.round(size / 1048576)} MiB of ${Math.round(this.dbBytes / 1048576)}): every write is refused until there is room`)
      }
      throw new StoreError('storage')
    }
    if (newWorld && size >= this.dbBytes * STORE_LIMITS.newWorldsBelow) throw new StoreError('storage')
  }

  private tx<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const out = work()
      this.db.exec('COMMIT')
      return out
    } catch (e) {
      try { this.db.exec('ROLLBACK') } catch { /* nothing open */ }
      throw e
    }
  }

  /** Run work inside a single BEGIN IMMEDIATE ... COMMIT transaction (for atomic world + asset commits). */
  runInTransaction<T>(work: () => T): T {
    return this.tx(work)
  }

  /** All stored world IDs and their current snapshots (for startup asset reconciliation). */
  allWorldSnapshots(): Array<{ id: string; snapshot: string }> {
    return this.q.allIds.all().map(r => ({ id: String(r.id), snapshot: String(r.snapshot || '') }))
  }

  // ─── Worlds ──────────────────────────────────────────────────────────────────────────────────────────────────────

  private freeCode(): string {
    for (let i = 0; i < 20; i++) {
      const code = newOnlineCode()
      if (!this.q.codeTaken.get(code)) return code
    }
    throw new StoreError('server')
  }

  createWorld(w: NewWorld): WorldRow {
    this.assertRoom(true)
    return this.tx(() => {
      if (Number(this.q.countOwner.get(w.owner)?.n ?? 0) >= STORE_LIMITS.worldsPerOwner) throw new StoreError('owner-worlds')
      if (Number(this.q.countAll.get()?.n ?? 0) >= this.worldsTotal) throw new StoreError('server')
      const id = newOnlineId()
      const now = this.now()
      this.q.insert.run(id, w.owner, w.name, w.icon, w.visibility, w.anyoneCanEdit ? 1 : 0, w.pvp ? 1 : 0, w.password, this.freeCode(), w.snapshot, Buffer.byteLength(w.snapshot), now, now)
      if (w.tryId) {
        this.q.addTry.run(w.owner, w.tryId, id, now)
        this.q.trimTries.run(w.owner, STORE_LIMITS.deadTriesKept)
      }
      return toWorld(this.q.byId.get(id))!
    })
  }

  /** The world this try made, null when it made none. The world itself may be deleted since. */
  worldIdOfTry(owner: string, tryId: string): string | null {
    const r = this.q.tryOf.get(owner, tryId)
    return typeof r?.world === 'string' ? r.world : null
  }

  /** World id -> the number of the try that made it, for the worlds of this owner that stand. */
  triesOf(owner: string): Map<string, string> {
    return new Map(this.q.triesOf.all(owner).map(r => [String(r.world), String(r.try_id)]))
  }

  world(id: unknown): WorldRow | null {
    return typeof id === 'string' && /^[A-Za-z0-9_-]{22}$/.test(id) ? toWorld(this.q.byId.get(id)) : null
  }

  worldByCode(code: string): WorldRow | null {
    return toWorld(this.q.byCode.get(code))
  }

  worldsOf(owner: string): WorldRow[] {
    return this.q.mine.all(owner).map(r => toWorld(r)!)
  }

  /** Public worlds, newest change first: one page and whether there is another. */
  publicWorlds(page: number): { worlds: WorldRow[]; next: number | null } {
    const size = ONLINE_LIMITS.publicPage
    const at = Math.max(0, Math.min(1000, Math.floor(page) || 0))
    const rows = this.q.publicPage.all(size + 1, at * size).map(r => toWorld(r)!)
    return { worlds: rows.slice(0, size), next: rows.length > size ? at + 1 : null }
  }

  snapshotOf(id: string): string | null {
    const r = this.q.snapshot.get(id)
    return typeof r?.snapshot === 'string' ? r.snapshot : null
  }

  /** Owner checks are the caller's. A new password (or none) and rotateCode change the code too. */
  /**
   * `base`: the `settingsRev` this saving is based on. 'changed': somebody saved since, and nothing is written.
   * Null, from a page before the rule: 'old page' when it may not (`oldPageMayNot`), and nothing is written. Taking the world
   * back it always may; a password that comes along is not taken, or the next Public would open to an older one.
   */
  updateSettings(id: string, patch: WorldSettingsPatch): WorldRow | null
  updateSettings(id: string, patch: WorldSettingsPatch, base: number | null): WorldRow | null | 'changed' | 'old page'
  updateSettings(id: string, patch: WorldSettingsPatch, base?: number | null): WorldRow | null | 'changed' | 'old page' {
    this.assertRoom()
    return this.tx(() => {
      const w = toWorld(this.q.byId.get(id))
      if (!w) return null
      if (base === null && oldPageMayNot(w, patch)) return 'old page'
      if (base === null && takesBack(w, patch)) patch = { ...patch, password: undefined }
      if (typeof base === 'number' && base !== w.settingsRev) return 'changed'
      const code = patch.rotateCode || patch.password !== undefined ? this.freeCode() : w.code
      const visibility = patch.visibility ?? w.visibility
      const accessRev = w.accessRev + (code !== w.code || visibility !== w.visibility ? 1 : 0)
      const nextSpeak = patch.speak ?? w.speak
      const nextVoice: OnlineVoice = patch.voice ?? voiceRuleFromOlderPage(w, patch)
      const nextVisitorVoice = nextVoice === w.voice && patch.voice === undefined ? w.visitorVoice : nextVoice === 'everyone'
      this.q.settings.run(
        patch.name ?? w.name, patch.icon ?? w.icon, visibility,
        (patch.anyoneCanEdit ?? w.anyoneCanEdit) ? 1 : 0, (patch.pvp ?? w.pvp) ? 1 : 0,
        patch.password !== undefined ? patch.password : w.password, code, nextSpeak, nextVoice, nextVisitorVoice ? 1 : 0, accessRev, this.now(), id,
      )
      return toWorld(this.q.byId.get(id))
    })
  }

  /** Really gone: the row and every revision (with optional in-transaction cleanup hook, e.g. world_assets). */
  deleteWorld(id: string, beforeDeleteInTx?: () => void): boolean {
    return this.tx(() => {
      beforeDeleteInTx?.()
      this.q.deleteRevisions.run(id)
      return Number(this.q.deleteWorld.run(id).changes) > 0
    })
  }

  private keepRevision(id: string, snapshot: string, at: number): void {
    const last = this.q.lastRevision.get(id)
    const rev = last ? Number(last.rev) + 1 : 1
    this.q.addRevision.run(id, rev, at, Buffer.byteLength(snapshot), snapshot)
    this.q.trimRevisions.run(id, rev - STORE_LIMITS.revisionsKept)
  }

  /** Save a snapshot inside an already-open transaction (caller must have checked assertRoom()). */
  saveSnapshotInTx(id: string, snapshot: string): WorldRow | null {
    const now = this.now()
    if (Number(this.q.save.run(snapshot, Buffer.byteLength(snapshot), now, id).changes) === 0) return null
    const last = this.q.lastRevision.get(id)
    if (!last || now - Number(last.at) >= STORE_LIMITS.revisionEveryMs) this.keepRevision(id, snapshot, now)
    return toWorld(this.q.byId.get(id))
  }

  /** A live room's state written down (the hub debounces it). A revision is kept when the newest is 10 min old. */
  saveSnapshot(
    id: string,
    snapshot: string,
    afterInTx?: (ctx: { world: WorldRow; snapshot: string; revisionSnapshots: string[] }) => void,
  ): WorldRow | null {
    this.assertRoom()
    return this.tx(() => {
      const world = this.saveSnapshotInTx(id, snapshot)
      if (!world) return null
      if (afterInTx) afterInTx({ world, snapshot, revisionSnapshots: this.revisionSnapshots(id) })
      return world
    })
  }

  revisions(id: string): OnlineWorldRevision[] {
    return this.q.revisions.all(id).map(r => ({ rev: Number(r.rev), at: Number(r.at), bytes: Number(r.bytes) }))
  }

  revisionSnapshots(id: string): string[] {
    return this.q.revisionSnapshots.all(id).map(r => String(r.snapshot || ''))
  }

  /** The world goes back to revision `rev`; the state it had is kept as a revision first. -> the new snapshot, or null. */
  restore(
    id: string,
    rev: number,
    prepareInTx?: (ctx: { worldId: string; rawSnapshot: string; revisionSnapshots: string[] }) => string,
  ): { world: WorldRow; snapshot: string } | null {
    this.assertRoom()
    return this.tx(() => {
      const r = Number.isInteger(rev) ? this.q.revision.get(id, rev) : undefined
      const current = this.q.snapshot.get(id)
      if (!r || typeof current?.snapshot !== 'string') return null
      const now = this.now()
      this.keepRevision(id, current.snapshot, now)
      const rawSnapshot = String(r.snapshot)
      const snapshot = prepareInTx
        ? prepareInTx({ worldId: id, rawSnapshot, revisionSnapshots: this.revisionSnapshots(id) })
        : rawSnapshot
      this.q.save.run(snapshot, Buffer.byteLength(snapshot), now, id)
      return { world: toWorld(this.q.byId.get(id))!, snapshot }
    })
  }

  /** Password entry for this world is shut until `until` (someone is guessing). */
  lockGuessing(id: string, until: number): void {
    this.q.lock.run(until, id)
  }

  close(): void {
    // Cancel periodic work synchronously, before SQLite invalidates its statements.
    this.lifetime.abort()
    this.db.close()
  }
}
