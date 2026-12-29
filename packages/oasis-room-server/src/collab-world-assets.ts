/**
 * Slice 3A: World GLB Asset Store — two-step prepare+grant owner upload, live same-world seat download,
 * atomic logical + physical byte reservations, content-addressed disk storage (0600, outside webroot),
 * transactional SQLite metadata, grant expiry sweeps, and startup orphan reconciliation.
 *
 * Implements 100% of Hacker Step 0 sign-off bindings (C:/oasis-scratch/hacker/slice3-step0-signoff.md).
 */
import { createHash, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { COLLAB_WORLD_GLB_LIMITS, type WorldGlbLimits, type WorldGlbStats } from './collab-world-glb.js'
import { WorldGlbWorkerPool, type WorkerPoolOptions } from './collab-world-glb-pool.js'
import { COLLAB_SHIPPED_CATALOG_PATHS, COLLAB_SHIPPED_STAND_INS } from './collab-shipped-catalog.generated.js'
import { RateWindow, ipBucket } from './collab-rate.js'
import type { CollabStore, SqlStatement } from './collab-worlds-db.js'

const HOUR = 3_600_000
const MINUTE = 60_000
const SHA256_RE = /^[0-9a-f]{64}$/
export const WORLD_ASSET_ID_RE = /^[A-Za-z0-9_-]{22}$/
const GRANT_TOKEN_RE = /^[A-Za-z0-9_-]{22,64}$/
/**
 * Exact membership check against the standalone shipped catalog allowlist generated from the public package cut
 * (scripts/slim/generate-collab-shipped-catalog.mjs). Never a regex pattern.
 */
export function isShippedCatalogGlbPath(value: unknown): value is string {
  return typeof value === 'string' && COLLAB_SHIPPED_CATALOG_PATHS.has(value)
}

/**
 * Resolve a placement's `glbPath` against the shipped catalog allowlist and approved stand-in substitutes:
 * - Exact shipped path -> kept verbatim (spaces included).
 * - Left-out path with an approved stand-in in scripts/slim/stand-ins.json -> replaced with its shipped stand-in.
 * - Anything else (local /conjured/, /models/imported/, absent paths, unapproved paths) -> null (inert placeholder).
 */
export function resolveShippedCatalogGlbPath(value: unknown): string | null {
  if (typeof value !== 'string') return null
  if (COLLAB_SHIPPED_CATALOG_PATHS.has(value)) return value
  if (Object.prototype.hasOwnProperty.call(COLLAB_SHIPPED_STAND_INS, value)) {
    const sub = COLLAB_SHIPPED_STAND_INS[value]
    return COLLAB_SHIPPED_CATALOG_PATHS.has(sub) ? sub : null
  }
  return null
}

/**
 * Single canonical placement shape across create, import, attach, live patches, saves, and restores:
 * keeps EITHER a same-world published `onlineAssetId` (stripping `glbPath`),
 * OR a shipped catalog `glbPath` (or its approved shipped stand-in, stripping invalid `onlineAssetId`),
 * OR an inert placeholder (stripping both invalid `onlineAssetId` and non-shipped `glbPath`, preserving id/position/name).
 */
export function canonicalizeOnlinePlacement(
  rec: Record<string, unknown>,
  isPublishedAsset: (assetId: unknown) => boolean,
): void {
  if ('onlineAssetId' in rec && isPublishedAsset(rec.onlineAssetId)) {
    delete rec.glbPath
    return
  }
  delete rec.onlineAssetId
  if ('glbPath' in rec) {
    const resolved = resolveShippedCatalogGlbPath(rec.glbPath)
    if (resolved !== null) rec.glbPath = resolved
    else delete rec.glbPath
  }
}

export function canonicalizeOnlineWorldSnapshot(
  worldObj: Record<string, unknown>,
  isPublishedAsset: (assetId: unknown) => boolean,
): void {
  const placements = worldObj.catalogPlacements
  if (!Array.isArray(placements)) return
  for (const item of placements) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    canonicalizeOnlinePlacement(item as Record<string, unknown>, isPublishedAsset)
  }
}

export const WORLD_ASSET_LIMITS = Object.freeze({
  maxFileBytes: COLLAB_WORLD_GLB_LIMITS.maxFileBytes,
  maxAssetsPerWorld: 48,
  maxBytesPerWorld: 64 * 1024 * 1024,
  maxBytesPerOwner: 256 * 1024 * 1024,
  maxPhysicalBytes: 2 * 1024 * 1024 * 1024,
  grantTtlMs: 60_000,
  /** An admitted upload's body: this long plus its size at this speed, and never longer than the last. */
  uploadBaseMs: 60_000,
  uploadBytesPerSec: 50_000,
  uploadMaxMs: 8 * MINUTE,
  draftGraceMs: 10 * MINUTE,
  rebuiltOverheadBytes: 4 * 1024,
  uploadStreamBufferBytes: 256 * 1024,
  uploadsPerOwnerHour: 30,
  uploadsPerIpHour: 60,
  uploadBytesPerOwnerHour: 128 * 1024 * 1024,
  uploadBytesPerIpHour: 256 * 1024 * 1024,
  maxConcurrentUploadsPerOwner: 2,
  maxConcurrentUploads: 8,
  /** How long a file that has arrived waits for the memory its check takes. */
  checkMemoryWaitMs: 30_000,
  downloadsPerIpMinute: 60,
  downloadBytesPerIpMinute: 192 * 1024 * 1024,
  maxConcurrentDownloadsPerSeat: 4,
  maxConcurrentDownloadsGlobal: 16,
})

export type WorldAssetLimits = Readonly<Record<keyof typeof WORLD_ASSET_LIMITS, number>>

export interface WorldAssetRow {
  worldId: string
  assetId: string
  sha256: string
  inboundSha256: string
  bytes: number
  triangles: number
  expandedTriangles: number
  decodedBytes: number
  gpuTextureBytes: number
  morphTextureBytes: number
  status: 'draft' | 'published' | 'history'
  createdAt: number
}

interface PendingGrant {
  grantHash: string
  sessionHash: string
  ownerHash: string
  worldId: string
  expectedSha256: string
  exactBytes: number
  maxOutBytes: number
  reservedLogicalBytes: number
  reservedPhysicalBytes: number
  expiresAt: number
  /** Takes its bytes out of the hour's allowance again. Only when this server was full; the attempt still counts. */
  uncharge: () => void
}

export interface ActiveUpload {
  id: string
  sessionHash: string
  ownerHash: string
  worldId: string
  expectedSha256: string
  exactBytes: number
  maxOutBytes: number
  reservedLogicalBytes: number
  reservedPhysicalBytes: number
  /** What it holds now: the stream buffer, and the memory for its check once it has arrived. */
  externalBytes: number
  /** What its check takes: the inbound file, the rebuilt one and the JSON. */
  checkBytes: number
  uncharge: () => void
  inPath: string
  outPath: string
  abort: AbortController
  released: boolean
  /** Resolves only after the upload's incoming stream has closed AND any worker job has exited & released. */
  done: Promise<void>
  markDone: () => void
}

export interface WorldAssetStoreOptions {
  dir: string
  store: CollabStore
  isSessionLive: (sessionHash: string) => boolean
  now?: () => number
  log?: (line: string) => void
  limits?: Partial<WorldAssetLimits>
  glbLimits?: WorldGlbLimits
  pool?: WorkerPoolOptions
}

export type PrepareResult =
  | { status: 200; alreadyPublished: true; assetId: string }
  | { status: 200; alreadyPublished: false; grant: string; exp: number; maxBytes: number }
  | { status: 400 | 403 | 409 | 413 | 429 | 503; error: string; field?: string; retryAfterSec?: number }

export type AdmitUploadResult =
  | { status: 200; upload: ActiveUpload }
  | { status: 403 | 429 | 503; error: string; retryAfterSec?: number }

export type CommitUploadResult =
  | { status: 200; assetId: string; sha256: string; bytes: number; stats: WorldGlbStats }
  | { status: 400 | 403 | 409 | 413 | 422 | 503; error: string; retryAfterSec?: number }

export type DownloadAuthResult =
  | { status: 200; filePath: string; bytes: number; release: () => void }
  | { status: 403 | 404 | 429 | 503; error: string; retryAfterSec?: number }

const sha256Hex = (value: string) => createHash('sha256').update(value).digest('hex')

/** Sliding byte-budget window (tracks { at, bytes } entries over windowMs). */
class ByteRateWindow {
  private readonly entries = new Map<string, Array<{ at: number; bytes: number }>>()
  constructor(private readonly windowMs: number, private readonly maxBytes: number, private readonly now: () => number) {}

  private prune(key: string): Array<{ at: number; bytes: number }> {
    const cutoff = this.now() - this.windowMs
    const list = (this.entries.get(key) || []).filter(e => e.at > cutoff)
    if (list.length) this.entries.set(key, list)
    else this.entries.delete(key)
    return list
  }

  wouldExceed(key: string, bytes: number): boolean {
    const list = this.prune(key)
    let sum = 0
    for (const e of list) sum += e.bytes
    return sum + bytes > this.maxBytes
  }

  /** Counts them; the answer takes exactly these back, once. */
  note(key: string, bytes: number): () => void {
    const list = this.prune(key)
    const entry = { at: this.now(), bytes }
    list.push(entry)
    this.entries.set(key, list)
    return () => {
      const at = this.entries.get(key)?.indexOf(entry) ?? -1
      if (at >= 0) this.entries.get(key)!.splice(at, 1)
    }
  }

  retryAfterSec(key: string): number {
    const list = this.prune(key)
    if (!list.length) return 1
    return Math.max(1, Math.ceil((list[0].at + this.windowMs - this.now()) / 1000))
  }
}

/** Who is downloading: the seat, the hash of its key (for a kick, which outlives the seat), and a visitor's pass. */
export interface DownloadOf { worldId: string; seatSid: string; owner: string | null; visit?: object | null }

export class CollabWorldAssetStore {
  readonly assetsDir: string
  readonly tmpDir: string
  readonly limits: WorldAssetLimits
  readonly glbLimits: WorldGlbLimits
  readonly pool: WorldGlbWorkerPool
  private readonly store: CollabStore
  private readonly isSessionLive: (sessionHash: string) => boolean
  private readonly now: () => number
  private readonly log: (line: string) => void
  private readonly q: Record<string, SqlStatement>

  private readonly grants = new Map<string, PendingGrant>()
  private readonly activeUploads = new Map<string, ActiveUpload>()
  private readonly logicalReservedWorldFiles = new Map<string, number>()
  private readonly logicalReservedWorldBytes = new Map<string, number>()
  private readonly logicalReservedOwnerBytes = new Map<string, number>()
  private physicalReservedBytes = 0
  private physicalStoredBytes = 0
  private readonly activeUploadsByOwner = new Map<string, number>()

  private readonly uploadsOwner: RateWindow
  private readonly uploadsIp: RateWindow
  private readonly uploadBytesOwner: ByteRateWindow
  private readonly uploadBytesIp: ByteRateWindow
  private readonly downloadsIp: RateWindow
  private readonly downloadBytesIp: ByteRateWindow
  private readonly downloadsBySeat = new Map<string, number>()
  private readonly activeDownloads = new Set<DownloadOf & { destroy: () => void; done: Promise<void> }>()
  private readonly deletingWorlds = new Set<string>()
  private activeDownloadsGlobal = 0
  private stopped = false
  private readonly sweepTimer: ReturnType<typeof setInterval>

  constructor(options: WorldAssetStoreOptions) {
    this.store = options.store
    this.isSessionLive = options.isSessionLive
    this.now = options.now ?? Date.now
    this.log = options.log ?? (line => console.log(line))
    this.limits = Object.freeze({ ...WORLD_ASSET_LIMITS, ...options.limits })
    this.glbLimits = options.glbLimits ?? COLLAB_WORLD_GLB_LIMITS
    this.assetsDir = path.join(options.dir, 'world-assets')
    this.tmpDir = path.join(this.assetsDir, '.tmp')
    fs.mkdirSync(this.tmpDir, { recursive: true, mode: 0o700 })
    try { fs.chmodSync(this.assetsDir, 0o700); fs.chmodSync(this.tmpDir, 0o700) } catch { /* Windows */ }

    this.pool = new WorldGlbWorkerPool(options.pool)
    this.uploadsOwner = new RateWindow(HOUR, this.limits.uploadsPerOwnerHour, this.now)
    this.uploadsIp = new RateWindow(HOUR, this.limits.uploadsPerIpHour, this.now)
    this.uploadBytesOwner = new ByteRateWindow(HOUR, this.limits.uploadBytesPerOwnerHour, this.now)
    this.uploadBytesIp = new ByteRateWindow(HOUR, this.limits.uploadBytesPerIpHour, this.now)
    this.downloadsIp = new RateWindow(MINUTE, this.limits.downloadsPerIpMinute, this.now)
    this.downloadBytesIp = new ByteRateWindow(MINUTE, this.limits.downloadBytesPerIpMinute, this.now)

    const p = (sql: string) => this.store.db.prepare(sql)
    this.q = {
      worldStats: p('SELECT COUNT(*) AS cnt, COALESCE(SUM(bytes), 0) AS total FROM world_assets WHERE world_id = ?'),
      ownerBytes: p(`SELECT COALESCE(SUM(wa.bytes), 0) AS total
                     FROM world_assets wa JOIN worlds w ON w.id = wa.world_id WHERE w.owner = ?`),
      findOwnerAssetByHash: p(`SELECT asset_id, status FROM world_assets
                               WHERE world_id = ? AND status IN ('draft', 'published') AND (inbound_sha256 = ? OR sha256 = ?)
                               ORDER BY CASE status WHEN 'published' THEN 0 ELSE 1 END LIMIT 1`),
      findPublished: p(`SELECT world_id, asset_id, sha256, inbound_sha256, bytes, triangles, expanded_triangles,
                        decoded_bytes, gpu_texture_bytes, morph_texture_bytes, status, created_at
                        FROM world_assets WHERE world_id = ? AND asset_id = ? AND status = 'published'`),
      findAttachable: p(`SELECT asset_id, status FROM world_assets
                         WHERE world_id = ? AND asset_id = ? AND status IN ('draft', 'published')`),
      allWorldAssets: p('SELECT asset_id, sha256, status, created_at FROM world_assets WHERE world_id = ?'),
      allAssetWorldIds: p('SELECT DISTINCT world_id FROM world_assets'),
      staleDrafts: p(`SELECT world_id, asset_id, sha256 FROM world_assets WHERE status = 'draft' AND created_at <= ?`),
      insertAsset: p(`INSERT INTO world_assets
                      (world_id, asset_id, sha256, inbound_sha256, bytes, triangles, expanded_triangles,
                       decoded_bytes, gpu_texture_bytes, morph_texture_bytes, status, created_at)
                      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?)`),
      setStatus: p('UPDATE world_assets SET status = ? WHERE world_id = ? AND asset_id = ?'),
      setStatusAndTime: p('UPDATE world_assets SET status = ?, created_at = ? WHERE world_id = ? AND asset_id = ?'),
      deleteAsset: p('DELETE FROM world_assets WHERE world_id = ? AND asset_id = ?'),
      deleteWorldAssets: p('DELETE FROM world_assets WHERE world_id = ?'),
      shaRefs: p('SELECT COUNT(*) AS cnt FROM world_assets WHERE sha256 = ?'),
      allShas: p('SELECT DISTINCT sha256 FROM world_assets'),
    }

    this.reconcileOnStartup()
    this.sweepTimer = setInterval(() => {
      this.sweepExpiredGrants()
      this.sweepStaleDrafts()
    }, 10_000)
    this.sweepTimer.unref?.()
    this.store.closeSignal.addEventListener('abort', this.beginShutdown, { once: true })
  }

  private readonly beginShutdown = () => {
    this.stopped = true
    clearInterval(this.sweepTimer)
  }

  /**
   * Startup reconciliation: clear stale temp files, reconcile every world's asset statuses against
   * real world snapshots & revisions, drop orphaned/stale drafts, sweep unreferenced blobs, and measure stored bytes.
   */
  reconcileOnStartup(): void {
    try {
      for (const name of fs.readdirSync(this.tmpDir)) {
        fs.rmSync(path.join(this.tmpDir, name), { force: true })
      }
    } catch { /* empty */ }

    const worldSnapshots = this.store.allWorldSnapshots()
    const liveWorlds = new Set(worldSnapshots.map(w => w.id))
    const maybeUnlink = new Set<string>()
    this.store.runInTransaction(() => {
      // Remove rows for worlds that no longer exist.
      for (const row of this.q.allAssetWorldIds.all()) {
        const wid = String(row.world_id)
        if (!liveWorlds.has(wid)) {
          for (const a of this.q.allWorldAssets.all(wid)) maybeUnlink.add(String(a.sha256))
          this.q.deleteWorldAssets.run(wid)
        }
      }
      // Reconcile every existing world from its real current snapshot and retained revisions.
      for (const w of worldSnapshots) {
        const revSnaps = this.store.revisionSnapshots(w.id)
        for (const sha of this.syncWorldReferencesInTx(w.id, w.snapshot, revSnaps)) maybeUnlink.add(sha)
      }
    })
    this.unlinkUnreferencedShas(maybeUnlink)

    const referenced = new Set<string>()
    for (const row of this.q.allShas.all()) {
      if (typeof row.sha256 === 'string' && SHA256_RE.test(row.sha256)) referenced.add(row.sha256)
    }
    let stored = 0
    try {
      for (const name of fs.readdirSync(this.assetsDir)) {
        if (name === '.tmp') continue
        const full = path.join(this.assetsDir, name)
        if (!SHA256_RE.test(name) || !referenced.has(name)) {
          fs.rmSync(full, { force: true })
          continue
        }
        try {
          const st = fs.statSync(full)
          if (st.isFile()) stored += st.size
        } catch { /* gone */ }
      }
    } catch { /* ignore */ }
    this.physicalStoredBytes = stored
  }

  /** Sweep stale unattached drafts past draftGraceMs, deleting DB rows atomically and unlinking blobs after commit. */
  sweepStaleDrafts(graceMs = this.limits.draftGraceMs): number {
    const cutoff = this.now() - graceMs
    const maybeUnlink = new Set<string>()
    let removed = 0
    this.store.runInTransaction(() => {
      for (const row of this.q.staleDrafts.all(cutoff)) {
        const wid = String(row.world_id)
        const aid = String(row.asset_id)
        const sha = String(row.sha256)
        this.q.deleteAsset.run(wid, aid)
        maybeUnlink.add(sha)
        removed += 1
      }
    })
    if (maybeUnlink.size > 0) this.unlinkUnreferencedShas(maybeUnlink)
    return removed
  }

  get reservedBytes(): { physical: number; stored: number; grants: number; activeUploads: number } {
    return {
      physical: this.physicalReservedBytes,
      stored: this.physicalStoredBytes,
      grants: this.grants.size,
      activeUploads: this.activeUploads.size,
    }
  }

  /** Expire unused grants and release their logical + physical reservations even if upload never arrives (Binding 4). */
  sweepExpiredGrants(): number {
    const now = this.now()
    let expired = 0
    for (const [hash, g] of this.grants) {
      if (g.expiresAt <= now || !this.isSessionLive(g.sessionHash)) {
        this.grants.delete(hash)
        this.releaseReservation(g.worldId, g.ownerHash, g.reservedLogicalBytes, g.reservedPhysicalBytes)
        expired += 1
      }
    }
    return expired
  }

  private addReservation(worldId: string, ownerHash: string, logicalBytes: number, physicalBytes: number): void {
    this.logicalReservedWorldFiles.set(worldId, (this.logicalReservedWorldFiles.get(worldId) || 0) + 1)
    this.logicalReservedWorldBytes.set(worldId, (this.logicalReservedWorldBytes.get(worldId) || 0) + logicalBytes)
    this.logicalReservedOwnerBytes.set(ownerHash, (this.logicalReservedOwnerBytes.get(ownerHash) || 0) + logicalBytes)
    this.physicalReservedBytes += physicalBytes
  }

  private releaseReservation(worldId: string, ownerHash: string, logicalBytes: number, physicalBytes: number): void {
    const wf = (this.logicalReservedWorldFiles.get(worldId) || 0) - 1
    if (wf > 0) this.logicalReservedWorldFiles.set(worldId, wf)
    else this.logicalReservedWorldFiles.delete(worldId)

    const wb = (this.logicalReservedWorldBytes.get(worldId) || 0) - logicalBytes
    if (wb > 0) this.logicalReservedWorldBytes.set(worldId, wb)
    else this.logicalReservedWorldBytes.delete(worldId)

    const ob = (this.logicalReservedOwnerBytes.get(ownerHash) || 0) - logicalBytes
    if (ob > 0) this.logicalReservedOwnerBytes.set(ownerHash, ob)
    else this.logicalReservedOwnerBytes.delete(ownerHash)

    this.physicalReservedBytes = Math.max(0, this.physicalReservedBytes - physicalBytes)
  }

  isWorldDeleting(worldId: string): boolean {
    return this.deletingWorlds.has(worldId)
  }

  /** Synchronously fence a world at the start of DELETE before awaiting abortWorldUploads. Returns false if already deleting. */
  beginWorldDelete(worldId: string): boolean {
    if (this.deletingWorlds.has(worldId)) return false
    this.deletingWorlds.add(worldId)
    return true
  }

  endWorldDelete(worldId: string): void {
    this.deletingWorlds.delete(worldId)
  }

  /** Step 1 (JSON Prepare): verify owner/session/rates/quotas, reserve bytes atomically, issue 60 s single-use grant. */
  prepareUpload(args: {
    sessionHash: string
    ownerHash: string
    worldId: string
    sha256: unknown
    bytes: unknown
    ip: string
  }): PrepareResult {
    if (this.stopped) return { status: 503, error: 'busy', retryAfterSec: 5 }
    if (this.deletingWorlds.has(args.worldId)) return { status: 403, error: 'denied' }
    this.sweepExpiredGrants()
    this.sweepStaleDrafts()
    const world = this.store.world(args.worldId)
    if (!world || world.owner !== args.ownerHash) return { status: 403, error: 'denied' }
    if (!this.isSessionLive(args.sessionHash)) return { status: 403, error: 'denied' }
    if (typeof args.sha256 !== 'string' || !SHA256_RE.test(args.sha256)) {
      return { status: 400, error: 'bad request', field: 'sha256' }
    }
    if (typeof args.bytes !== 'number' || !Number.isInteger(args.bytes) || args.bytes < 1) {
      return { status: 400, error: 'bad request', field: 'bytes' }
    }
    if (args.bytes > this.limits.maxFileBytes) {
      return { status: 413, error: 'too big' }
    }

    // Idempotent import resume: find owner's existing draft OR published asset in this world so resumed imports never double-upload.
    const existing = this.q.findOwnerAssetByHash.get(args.worldId, args.sha256, args.sha256)
    if (existing && typeof existing.asset_id === 'string') {
      return { status: 200, alreadyPublished: true, assetId: existing.asset_id }
    }

    const bucket = ipBucket(args.ip)
    if (this.uploadsOwner.full(args.ownerHash) || this.uploadsIp.full(bucket)) {
      return { status: 429, error: 'slow down', retryAfterSec: 60 }
    }
    if (this.uploadBytesOwner.wouldExceed(args.ownerHash, args.bytes)) {
      return { status: 429, error: 'slow down', retryAfterSec: this.uploadBytesOwner.retryAfterSec(args.ownerHash) }
    }
    if (this.uploadBytesIp.wouldExceed(bucket, args.bytes)) {
      return { status: 429, error: 'slow down', retryAfterSec: this.uploadBytesIp.retryAfterSec(bucket) }
    }
    if ((this.activeUploadsByOwner.get(args.ownerHash) || 0) >= this.limits.maxConcurrentUploadsPerOwner) {
      return { status: 429, error: 'busy', retryAfterSec: 5 } // their own two places are taken; 'slow down' is the hour's allowance
    }
    if (this.activeUploads.size >= this.limits.maxConcurrentUploads || !this.pool.hasQueueCapacity()) {
      return { status: 503, error: 'busy', retryAfterSec: 5 }
    }

    // Check logical world/owner caps AND physical disk cap atomically (including in-flight reservations & temp files).
    const maxOutBytes = Math.min(this.limits.maxFileBytes, args.bytes + this.limits.rebuiltOverheadBytes)
    const logicalNeed = maxOutBytes
    const physicalNeed = args.bytes + maxOutBytes // inbound temp + rebuilt output temp/blob
    const wStats = this.q.worldStats.get(args.worldId)
    const worldFiles = Number(wStats?.cnt ?? 0) + (this.logicalReservedWorldFiles.get(args.worldId) || 0)
    const worldBytes = Number(wStats?.total ?? 0) + (this.logicalReservedWorldBytes.get(args.worldId) || 0)
    const ownerBytes = Number(this.q.ownerBytes.get(args.ownerHash)?.total ?? 0) + (this.logicalReservedOwnerBytes.get(args.ownerHash) || 0)

    if (worldFiles + 1 > this.limits.maxAssetsPerWorld) return { status: 409, error: 'full' }
    if (worldBytes + logicalNeed > this.limits.maxBytesPerWorld) return { status: 413, error: 'too big' }
    if (ownerBytes + logicalNeed > this.limits.maxBytesPerOwner) return { status: 413, error: 'too big' }
    if (this.physicalStoredBytes + this.physicalReservedBytes + physicalNeed > this.limits.maxPhysicalBytes) {
      return { status: 413, error: 'too big' }
    }

    this.uploadsOwner.note(args.ownerHash)
    this.uploadsIp.note(bucket)
    const unchargeOwner = this.uploadBytesOwner.note(args.ownerHash, args.bytes)
    const unchargeIp = this.uploadBytesIp.note(bucket, args.bytes)
    this.addReservation(args.worldId, args.ownerHash, logicalNeed, physicalNeed)

    const grant = randomBytes(24).toString('base64url')
    const grantHash = sha256Hex(grant)
    const exp = this.now() + this.limits.grantTtlMs
    this.grants.set(grantHash, {
      grantHash,
      sessionHash: args.sessionHash,
      ownerHash: args.ownerHash,
      worldId: args.worldId,
      expectedSha256: args.sha256,
      exactBytes: args.bytes,
      maxOutBytes,
      reservedLogicalBytes: logicalNeed,
      reservedPhysicalBytes: physicalNeed,
      expiresAt: exp,
      uncharge: () => { unchargeOwner(); unchargeIp() },
    })
    return { status: 200, alreadyPublished: false, grant, exp, maxBytes: args.bytes }
  }

  /** How long an admitted upload's body may take. By size, so that a small stalled one does not hold its place for long. */
  uploadMs(upload: ActiveUpload): number {
    return Math.min(this.limits.uploadMaxMs, this.limits.uploadBaseMs + Math.ceil(upload.exactBytes / this.limits.uploadBytesPerSec * 1000))
  }

  /** Step 2A (Admit binary upload): atomically consume single-use grant, verify live session & owner, reserve the stream buffer. */
  admitUpload(grantToken: unknown, worldId: string): AdmitUploadResult {
    if (this.stopped) return { status: 503, error: 'busy', retryAfterSec: 5 }
    this.sweepExpiredGrants()
    if (typeof grantToken !== 'string' || !GRANT_TOKEN_RE.test(grantToken)) {
      return { status: 403, error: 'denied' }
    }
    const grantHash = sha256Hex(grantToken)
    const grant = this.grants.get(grantHash)
    if (!grant) return { status: 403, error: 'denied' }
    // Atomically consume grant at admission regardless of outcome (Binding 4).
    this.grants.delete(grantHash)

    const fail = (status: 403 | 429 | 503, error: string, retryAfterSec?: number): AdmitUploadResult => {
      this.releaseReservation(grant.worldId, grant.ownerHash, grant.reservedLogicalBytes, grant.reservedPhysicalBytes)
      return { status, error, ...(retryAfterSec ? { retryAfterSec } : {}) }
    }

    if (grant.expiresAt <= this.now()) return fail(403, 'denied')
    if (grant.worldId !== worldId) return fail(403, 'denied')
    if (this.deletingWorlds.has(worldId)) return fail(403, 'denied')
    if (!this.isSessionLive(grant.sessionHash)) return fail(403, 'denied')
    const world = this.store.world(worldId)
    if (!world || world.owner !== grant.ownerHash) return fail(403, 'denied')
    if ((this.activeUploadsByOwner.get(grant.ownerHash) || 0) >= this.limits.maxConcurrentUploadsPerOwner) {
      return fail(429, 'busy', 5)
    }
    const full = () => { grant.uncharge(); return fail(503, 'busy', 5) }
    if (this.activeUploads.size >= this.limits.maxConcurrentUploads || !this.pool.hasQueueCapacity()) return full()

    // Reserve explicit external memory BEFORE allocating. While the body arrives (up to 8 minutes) that is its stream
    // buffer only; the memory of its check is reserved in finalizeUpload, or one stalled upload would keep others out
    // (Merge Goat 4826): inbound worker read + rebuilt output + JSON encode/decode scratch (two-pass zero-concat
    // rebuilder allocates zero repacked accessor slices and zero image scratch copies).
    const jsonScratch = Math.min(this.glbLimits.maxJsonChunkBytes, grant.maxOutBytes)
    const streamBuffer = Math.min(this.limits.uploadStreamBufferBytes, grant.exactBytes + 64 * 1024)
    if (!this.pool.reserveExternal(streamBuffer)) return full()

    const id = randomBytes(12).toString('base64url')
    let markDone!: () => void
    const done = new Promise<void>(resolve => { markDone = resolve })
    const upload: ActiveUpload = {
      id,
      sessionHash: grant.sessionHash,
      ownerHash: grant.ownerHash,
      worldId: grant.worldId,
      expectedSha256: grant.expectedSha256,
      exactBytes: grant.exactBytes,
      maxOutBytes: grant.maxOutBytes,
      reservedLogicalBytes: grant.reservedLogicalBytes,
      reservedPhysicalBytes: grant.reservedPhysicalBytes,
      externalBytes: streamBuffer,
      checkBytes: grant.exactBytes + grant.maxOutBytes + jsonScratch,
      uncharge: grant.uncharge,
      inPath: path.join(this.tmpDir, `${id}.in`),
      outPath: path.join(this.tmpDir, `${id}.out`),
      abort: new AbortController(),
      released: false,
      done,
      markDone,
    }
    this.activeUploads.set(id, upload)
    this.activeUploadsByOwner.set(grant.ownerHash, (this.activeUploadsByOwner.get(grant.ownerHash) || 0) + 1)
    return { status: 200, upload }
  }

  /** Clean up temp files and return all reservations/slots for an upload (idempotent & exception-safe). */
  releaseUpload(upload: ActiveUpload): void {
    if (upload.released) return
    upload.released = true
    try {
      this.activeUploads.delete(upload.id)
      const cur = (this.activeUploadsByOwner.get(upload.ownerHash) || 0) - 1
      if (cur > 0) this.activeUploadsByOwner.set(upload.ownerHash, cur)
      else this.activeUploadsByOwner.delete(upload.ownerHash)
    } finally {
      try { fs.rmSync(upload.inPath, { force: true }) } catch { /* ignore */ }
      try { fs.rmSync(upload.outPath, { force: true }) } catch { /* ignore */ }
      try {
        this.releaseReservation(upload.worldId, upload.ownerHash, upload.reservedLogicalBytes, upload.reservedPhysicalBytes)
      } finally {
        try {
          this.pool.releaseExternal(upload.externalBytes)
        } finally {
          upload.markDone()
        }
      }
    }
  }

  /** Step 2B (Validate in bounded worker & publish transactionally). Always releases temp files & reservations. */
  async finalizeUpload(upload: ActiveUpload): Promise<CommitUploadResult> {
    try {
      const full = (): CommitUploadResult => { upload.uncharge(); return { status: 503, error: 'busy', retryAfterSec: 5 } }
      if (!await this.pool.reserveExternalWithin(upload.checkBytes, this.limits.checkMemoryWaitMs, upload.abort.signal)) {
        return upload.abort.signal.aborted ? { status: 403, error: 'denied' } : full()
      }
      upload.externalBytes += upload.checkBytes
      const queued = this.pool.submit({
        inPath: upload.inPath,
        outPath: upload.outPath,
        expectedSha256: upload.expectedSha256,
        exactBytes: upload.exactBytes,
        maxOutBytes: upload.maxOutBytes,
        limits: this.glbLimits,
      }, upload.abort.signal)
      if (queued === 'busy') return full()
      const res = await queued
      if (!res.ok) return { status: res.status, error: res.why }
      if (upload.abort.signal.aborted) return { status: 403, error: 'denied' }

      // Revalidate live session, active owner, and world existence right before publication (Binding 4).
      if (!this.isSessionLive(upload.sessionHash)) return { status: 403, error: 'denied' }
      const world = this.store.world(upload.worldId)
      if (!world || world.owner !== upload.ownerHash) return { status: 403, error: 'denied' }
      if (res.bytes > upload.maxOutBytes) return { status: 413, error: 'too big' }

      // Atomically place content-addressed blob on disk (0600) outside webroot.
      const finalPath = path.join(this.assetsDir, res.rebuiltSha256)
      let addedPhysical = false
      if (!fs.existsSync(finalPath)) {
        fs.renameSync(upload.outPath, finalPath)
        try { fs.chmodSync(finalPath, 0o600) } catch { /* Windows */ }
        addedPhysical = true
      } else {
        fs.rmSync(upload.outPath, { force: true })
      }

      const assetId = randomBytes(16).toString('base64url')
      try {
        this.store.db.exec('BEGIN IMMEDIATE')
        try {
          const stillWorld = this.store.world(upload.worldId)
          if (!stillWorld || stillWorld.owner !== upload.ownerHash || !this.isSessionLive(upload.sessionHash)) {
            this.store.db.exec('ROLLBACK')
            if (addedPhysical && Number(this.q.shaRefs.get(res.rebuiltSha256)?.cnt ?? 0) === 0) {
              fs.rmSync(finalPath, { force: true })
            }
            return { status: 403, error: 'denied' }
          }
          this.q.insertAsset.run(
            upload.worldId,
            assetId,
            res.rebuiltSha256,
            upload.expectedSha256,
            res.bytes,
            res.stats.triangles,
            res.stats.expandedTriangles,
            res.stats.decodedGeometryBytes,
            res.stats.gpuTextureBytes,
            res.stats.morphTextureBytes,
            this.now(),
          )
          this.store.db.exec('COMMIT')
        } catch (err) {
          try { this.store.db.exec('ROLLBACK') } catch { /* rolled back */ }
          if (addedPhysical && Number(this.q.shaRefs.get(res.rebuiltSha256)?.cnt ?? 0) === 0) {
            fs.rmSync(finalPath, { force: true })
          }
          throw err
        }
      } catch {
        return { status: 503, error: 'busy' }
      }
      if (addedPhysical) this.physicalStoredBytes += res.bytes
      return { status: 200, assetId, sha256: res.rebuiltSha256, bytes: res.bytes, stats: res.stats }
    } finally {
      this.releaseUpload(upload)
    }
  }

  /** Authorize a live same-world seat to read a published asset. Seat verification runs BEFORE any blob lookup. */
  authorizeDownload(args: {
    seatSid: string
    worldId: string
    assetId: string
    ip: string
  }): DownloadAuthResult {
    if (this.stopped) return { status: 503, error: 'busy', retryAfterSec: 2 }
    if (this.deletingWorlds.has(args.worldId)) return { status: 404, error: 'not found' }
    if (!WORLD_ASSET_ID_RE.test(args.assetId)) return { status: 404, error: 'not found' }
    const bucket = ipBucket(args.ip)
    if (this.downloadsIp.full(bucket)) return { status: 429, error: 'slow down', retryAfterSec: 15 }
    if ((this.downloadsBySeat.get(args.seatSid) || 0) >= this.limits.maxConcurrentDownloadsPerSeat) {
      return { status: 429, error: 'slow down', retryAfterSec: 2 }
    }
    if (this.activeDownloadsGlobal >= this.limits.maxConcurrentDownloadsGlobal) {
      return { status: 503, error: 'busy', retryAfterSec: 2 }
    }
    const row = this.q.findPublished.get(args.worldId, args.assetId)
    if (!row || typeof row.sha256 !== 'string' || !SHA256_RE.test(row.sha256)) {
      return { status: 404, error: 'not found' }
    }
    const bytes = Number(row.bytes)
    if (this.downloadBytesIp.wouldExceed(bucket, bytes)) {
      return { status: 429, error: 'slow down', retryAfterSec: this.downloadBytesIp.retryAfterSec(bucket) }
    }
    const filePath = path.join(this.assetsDir, row.sha256)
    if (!fs.existsSync(filePath)) return { status: 404, error: 'not found' }

    this.downloadsIp.note(bucket)
    this.downloadBytesIp.note(bucket, bytes)
    this.activeDownloadsGlobal += 1
    this.downloadsBySeat.set(args.seatSid, (this.downloadsBySeat.get(args.seatSid) || 0) + 1)
    let done = false
    const release = () => {
      if (done) return
      done = true
      this.activeDownloadsGlobal = Math.max(0, this.activeDownloadsGlobal - 1)
      const n = (this.downloadsBySeat.get(args.seatSid) || 0) - 1
      if (n > 0) this.downloadsBySeat.set(args.seatSid, n)
      else this.downloadsBySeat.delete(args.seatSid)
    }
    return { status: 200, filePath, bytes, release }
  }

  /**
   * Register an open guest download ReadStream so stop() stops admitting new downloads, destroys every open
   * stream, and awaits its 'close' event (and slot release) before shutdown resolves.
   */
  registerDownload(of: DownloadOf, destroy: () => void): () => void {
    let markClosed!: () => void
    const done = new Promise<void>(resolve => { markClosed = resolve })
    const entry = { ...of, destroy, done }
    this.activeDownloads.add(entry)
    let finished = false
    const finish = () => {
      if (finished) return
      finished = true
      this.activeDownloads.delete(entry)
      markClosed()
    }
    if (this.stopped || this.deletingWorlds.has(of.worldId)) {
      try { destroy() } catch { /* ignore */ }
    }
    return finish
  }

  /** A person was removed: what they are still downloading stops here. */
  cutDownloads(match: (download: DownloadOf) => boolean): void {
    for (const d of [...this.activeDownloads]) {
      if (!match(d)) continue
      try { d.destroy() } catch { /* it ends by itself */ }
    }
  }

  /** True iff `assetId` is currently published for `worldId` (false for drafts, history-only, deleted, or foreign worlds). */
  isPublished(worldId: string, assetId: unknown): boolean {
    if (typeof assetId !== 'string' || !WORLD_ASSET_ID_RE.test(assetId)) return false
    return Boolean(this.q.findPublished.get(worldId, assetId))
  }

  /** True iff `assetId` belongs to `worldId` and is attachable by the owner ('draft' or 'published', never foreign or 'history'). */
  isAttachable(worldId: string, assetId: unknown): boolean {
    if (typeof assetId !== 'string' || !WORLD_ASSET_ID_RE.test(assetId)) return false
    return Boolean(this.q.findAttachable.get(worldId, assetId))
  }

  /** Promote an attachable asset to 'published' inside an open transaction (only called while saving its placement ref). */
  markPublishedInTx(worldId: string, assetId: string): void {
    this.q.setStatus.run('published', worldId, assetId)
  }

  /** Canonicalize every placement in a world snapshot using the single canonical placement shape. */
  canonicalizeWorld(worldId: string, worldObj: Record<string, unknown>): void {
    canonicalizeOnlineWorldSnapshot(worldObj, id => Boolean(worldId) && this.isPublished(worldId, id))
  }

  /**
   * Reconcile draft/published/history status INSIDE an already-open SQLite transaction.
   * Returns candidate sha256s to unlink strictly AFTER COMMIT via `unlinkUnreferencedShas()`.
   *
   * Rules (Hacker rd-e290 #1 & Anorakdev #1):
   * - Referenced in `currentSnapshot` -> `'published'` (promotes drafts on attach, restores history on restore).
   * - Referenced only in retained `revisionSnapshots` -> `'history'` (private immediately, blob kept for restore).
   * - Previously `'published'` and removed from BOTH current & revisions -> revoked IMMEDIATELY to `'draft'`
   *   with a fresh grace timestamp (`created_at = now`) so access is revoked in the same transaction while the
   *   blob stays for draftGraceMs and is swept automatically by `sweepStaleDrafts()` (or deleted immediately if strict).
   * - Previously `'history'` and no longer in any retained revision -> deleted immediately.
   * - Existing `'draft'` -> stays private `'draft'` until strict or `created_at <= now - graceMs`, then deleted.
   */
  syncWorldReferencesInTx(
    worldId: string,
    currentSnapshot: string,
    revisionSnapshots: readonly string[],
    options: { strict?: boolean; graceMs?: number } = {},
  ): Set<string> {
    const extractIds = (json: string): Set<string> => {
      const out = new Set<string>()
      try {
        const parsed = JSON.parse(json) as { catalogPlacements?: unknown }
        if (Array.isArray(parsed?.catalogPlacements)) {
          for (const p of parsed.catalogPlacements) {
            if (p && typeof p === 'object' && typeof (p as Record<string, unknown>).onlineAssetId === 'string') {
              const id = (p as Record<string, unknown>).onlineAssetId as string
              if (WORLD_ASSET_ID_RE.test(id)) out.add(id)
            }
          }
        }
      } catch { /* ignore */ }
      return out
    }
    const liveIds = extractIds(currentSnapshot)
    const revIds = new Set<string>()
    for (const snap of revisionSnapshots) for (const id of extractIds(snap)) revIds.add(id)
    const rows = this.q.allWorldAssets.all(worldId)
    const maybeUnlink = new Set<string>()
    const strict = options.strict === true
    const now = this.now()
    const graceCutoff = now - (options.graceMs ?? this.limits.draftGraceMs)
    for (const row of rows) {
      const assetId = String(row.asset_id)
      const sha = String(row.sha256)
      const status = String(row.status)
      const createdAt = Number(row.created_at || 0)
      if (liveIds.has(assetId)) {
        if (status !== 'published') this.q.setStatus.run('published', worldId, assetId)
      } else if (revIds.has(assetId)) {
        if (status !== 'history') this.q.setStatus.run('history', worldId, assetId)
      } else if (status === 'published') {
        if (strict) {
          this.q.deleteAsset.run(worldId, assetId)
          maybeUnlink.add(sha)
        } else {
          // Revoke publication IMMEDIATELY in this transaction; keep file privately as a draft for draftGraceMs.
          this.q.setStatusAndTime.run('draft', now, worldId, assetId)
        }
      } else if (status === 'history') {
        this.q.deleteAsset.run(worldId, assetId)
        maybeUnlink.add(sha)
      } else if (strict || createdAt <= graceCutoff) {
        this.q.deleteAsset.run(worldId, assetId)
        maybeUnlink.add(sha)
      }
    }
    return maybeUnlink
  }

  /**
   * Standalone transactional wrapper around `syncWorldReferencesInTx` + post-commit blob unlink.
   */
  syncWorldReferences(
    worldId: string,
    currentSnapshot: string,
    revisionSnapshots: readonly string[],
    options: { strict?: boolean; graceMs?: number } = {},
  ): void {
    const maybeUnlink = this.store.runInTransaction(() =>
      this.syncWorldReferencesInTx(worldId, currentSnapshot, revisionSnapshots, options),
    )
    this.unlinkUnreferencedShas(maybeUnlink)
  }

  /**
   * Abort all grants & active uploads for a deleted world, await every stream close & worker exit,
   * delete world_assets rows inside a caller-provided or internal transaction, and unlink blobs after commit.
   */
  async abortWorldUploads(worldId: string): Promise<void> {
    for (const [hash, g] of this.grants) {
      if (g.worldId === worldId) {
        this.grants.delete(hash)
        this.releaseReservation(g.worldId, g.ownerHash, g.reservedLogicalBytes, g.reservedPhysicalBytes)
      }
    }
    const active = [...this.activeUploads.values()].filter(u => u.worldId === worldId)
    for (const upload of active) upload.abort.abort()
    const downloads = [...this.activeDownloads].filter(d => d.worldId === worldId)
    for (const dl of downloads) {
      try { dl.destroy() } catch { /* ignore */ }
    }
    const waits: Promise<void>[] = []
    for (const u of active) waits.push(u.done)
    for (const d of downloads) waits.push(d.done)
    if (waits.length > 0) {
      await Promise.allSettled(waits)
    }
    for (const upload of active) this.releaseUpload(upload)
  }

  /** Delete world_assets rows inside an already-open transaction; returns candidate sha256s for post-commit unlink. */
  deleteWorldRowsInTx(worldId: string): Set<string> {
    const rows = this.q.allWorldAssets.all(worldId)
    const shas = new Set(rows.map(r => String(r.sha256)))
    this.q.deleteWorldAssets.run(worldId)
    return shas
  }

  /** Full async world asset deletion (abort + await streams/workers -> delete rows -> unlink blobs). */
  async deleteWorld(worldId: string): Promise<void> {
    await this.abortWorldUploads(worldId)
    const shas = this.store.runInTransaction(() => this.deleteWorldRowsInTx(worldId))
    this.unlinkUnreferencedShas(shas)
  }

  /** Unlink content-addressed blobs that have zero remaining SQLite references (call ONLY after COMMIT). */
  unlinkUnreferencedShas(shas: Iterable<string>): void {
    for (const sha of shas) {
      if (!SHA256_RE.test(sha)) continue
      if (Number(this.q.shaRefs.get(sha)?.cnt ?? 0) > 0) continue
      const full = path.join(this.assetsDir, sha)
      try {
        const st = fs.statSync(full)
        fs.rmSync(full, { force: true })
        this.physicalStoredBytes = Math.max(0, this.physicalStoredBytes - st.size)
      } catch { /* already gone */ }
    }
  }

  /**
   * Async clean shutdown (Hacker rd-e290 #4, rd-c615 fileclose & Anorakdev #4):
   * 1. Stop admitting new uploads/downloads, stop periodic sweeper, abort all active uploads and destroy open download streams.
   * 2. Await every active worker completion, every upload stream close, AND every download ReadStream close (including failure paths).
   * 3. Only THEN release reservations, delete temp files, and clear grants (exception-safe).
   */
  async stop(): Promise<void> {
    this.store.closeSignal.removeEventListener('abort', this.beginShutdown)
    this.beginShutdown()
    const uploads = [...this.activeUploads.values()]
    for (const upload of uploads) upload.abort.abort()
    const downloads = [...this.activeDownloads]
    for (const dl of downloads) {
      try { dl.destroy() } catch { /* ignore */ }
    }
    try {
      await this.pool.stop()
    } finally {
      try {
        const waits: Promise<void>[] = []
        for (const u of uploads) waits.push(u.done)
        for (const d of downloads) waits.push(d.done)
        if (waits.length > 0) await Promise.allSettled(waits)
      } finally {
        for (const upload of uploads) this.releaseUpload(upload)
        for (const [hash, g] of this.grants) {
          this.grants.delete(hash)
          this.releaseReservation(g.worldId, g.ownerHash, g.reservedLogicalBytes, g.reservedPhysicalBytes)
        }
      }
    }
  }
}
