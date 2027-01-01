// Presenter-only storage for authored 2way.space audience plans (containing quiz correct answers).
// Kept completely OUTSIDE prisma.world.data so public/unlisted GET /api/worlds/[id] never leaks quiz keys
// and ordinary oasisStore world saves never overwrite or drop the presenter's cards.

import type { Dirent } from 'node:fs'
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { isDeckId, slidesRoot } from './slide-paths'
import { usedMaxAgeMs } from './slide-retention'
import { extractPlanAnchors, sanitizeAudiencePlan, type AudiencePlan } from './powerpoint-studio-contract'

const SAFE_WORLD_ID = /^[a-zA-Z0-9_-]{1,120}$/

export interface StoredAudiencePlan {
  ownerUserId: string
  plan: AudiencePlan
  /** Stable per-slide key (`slideKey`) for each insert in `plan.inserts`, surviving renumbering and duplicate-image copies. */
  anchors?: Array<string | null>
  /** Epoch ms when the plan was saved; used alongside usedMaxAgeMs() for temporary demo retention. */
  savedAt?: number
  /** Optional 16-hex uploaded deck id when created from temporary /api/slides/img/<deck>/... slides. */
  deckId?: string
}

export interface SaveWorldAudiencePlanOptions {
  deckId?: string
  now?: number
}

export interface SweepAudiencePlanOptions {
  now?: number
  activeWorldIds?: ReadonlySet<string>
  activeDeckIds?: ReadonlySet<string>
  expiredWorldIds?: ReadonlySet<string>
  expiredDeckIds?: ReadonlySet<string>
}

function planPath(worldId: string): string | null {
  if (!SAFE_WORLD_ID.test(worldId)) return null
  return join(slidesRoot(), 'plans', `${worldId}.json`)
}

function isStoredAudiencePlanShape(raw: unknown): raw is Partial<StoredAudiencePlan> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false
  const obj = raw as Record<string, unknown>
  if (typeof obj.ownerUserId !== 'string' || !obj.ownerUserId) return false
  if (!obj.plan || typeof obj.plan !== 'object' || Array.isArray(obj.plan)) return false
  return sanitizeAudiencePlan(obj.plan) !== null
}

/** Reads the authoritative expiry clock for a linked built deck when its meta.json is still on disk. */
async function linkedDeckTimestamp(deckId: string): Promise<number | null> {
  if (!isDeckId(deckId)) return null
  try {
    const meta = JSON.parse(await readFile(join(slidesRoot(), deckId, 'meta.json'), 'utf8')) as {
      used?: unknown
      usedAt?: unknown
      created?: unknown
    }
    if (meta.used === true) {
      if (typeof meta.usedAt === 'number' && Number.isFinite(meta.usedAt)) return meta.usedAt
      if (typeof meta.created === 'number' && Number.isFinite(meta.created)) return meta.created
    }
    return null
  } catch {
    return null
  }
}

async function resolvePlanTimestamp(file: string, raw: Partial<StoredAudiencePlan>): Promise<number | null> {
  if (typeof raw.deckId === 'string' && isDeckId(raw.deckId)) {
    const deckTs = await linkedDeckTimestamp(raw.deckId)
    if (deckTs !== null) return deckTs
  }
  if (typeof raw.savedAt === 'number' && Number.isFinite(raw.savedAt)) return raw.savedAt
  return stat(file).then(s => s.mtimeMs).catch(() => null)
}

export async function saveWorldAudiencePlan(
  worldId: string,
  ownerUserId: string,
  rawPlan: unknown,
  slideKeys?: readonly string[],
  options?: SaveWorldAudiencePlanOptions,
): Promise<AudiencePlan | null> {
  const file = planPath(worldId)
  if (!file) return null
  const plan = sanitizeAudiencePlan(rawPlan)
  if (!plan) return null
  await mkdir(join(slidesRoot(), 'plans'), { recursive: true })
  const anchors = slideKeys && slideKeys.length > 0 ? extractPlanAnchors(plan, slideKeys) : undefined
  const savedAt = typeof options?.now === 'number' && Number.isFinite(options.now) ? options.now : Date.now()
  const deckId = typeof options?.deckId === 'string' && isDeckId(options.deckId) ? options.deckId : undefined
  const record: StoredAudiencePlan = {
    ownerUserId: ownerUserId || 'local-user',
    plan,
    savedAt,
    ...(deckId ? { deckId } : {}),
    ...(anchors ? { anchors } : {}),
  }
  await writeFile(file, JSON.stringify(record), 'utf8')
  return plan
}

export async function loadWorldAudiencePlan(worldId: string, now = Date.now()): Promise<StoredAudiencePlan | null> {
  const file = planPath(worldId)
  if (!file) return null
  try {
    const raw = JSON.parse(await readFile(file, 'utf8')) as Partial<StoredAudiencePlan>
    const plan = sanitizeAudiencePlan(raw?.plan)
    if (!plan) return null
    const max = usedMaxAgeMs()
    if (max > 0) {
      const ts = await resolvePlanTimestamp(file, raw)
      if (ts !== null && now - ts > max) return null
    }
    const ownerUserId = typeof raw?.ownerUserId === 'string' && raw.ownerUserId ? raw.ownerUserId : 'local-user'
    const anchors = Array.isArray(raw?.anchors) && raw.anchors.length === plan.inserts.length
      ? raw.anchors.map(a => (typeof a === 'string' && a.length > 0 ? a : null))
      : undefined
    const savedAt = typeof raw?.savedAt === 'number' && Number.isFinite(raw.savedAt) ? raw.savedAt : undefined
    const deckId = typeof raw?.deckId === 'string' && isDeckId(raw.deckId) ? raw.deckId : undefined
    return {
      ownerUserId,
      plan,
      ...(savedAt !== undefined ? { savedAt } : {}),
      ...(deckId ? { deckId } : {}),
      ...(anchors ? { anchors } : {}),
    }
  } catch {
    return null
  }
}

export async function deleteWorldAudiencePlan(worldId: string): Promise<void> {
  const file = planPath(worldId)
  if (!file) return
  await rm(file, { force: true }).catch(() => {})
}

/**
 * Removes saved presenter audience plans past the configured temporary slide keep limit (OASIS_SLIDES_USED_MAX_AGE_HOURS).
 * No-ops when usedMaxAgeMs() === 0, never removes plans belonging to active decks, and ignores non-plan files.
 */
export async function sweepWorldAudiencePlans(options: SweepAudiencePlanOptions = {}): Promise<number> {
  const max = usedMaxAgeMs()
  if (max <= 0) return 0
  const now = options.now ?? Date.now()
  const plansDir = join(slidesRoot(), 'plans')
  let entries: Dirent[]
  try {
    entries = await readdir(plansDir, { withFileTypes: true })
  } catch {
    return 0
  }

  let removed = 0
  for (const entry of entries) {
    if (!entry.isFile()) continue
    if (!entry.name.endsWith('.json')) continue
    const worldId = entry.name.slice(0, -'.json'.length)
    if (!SAFE_WORLD_ID.test(worldId)) continue

    const file = join(plansDir, entry.name)
    let raw: Partial<StoredAudiencePlan> | null = null
    try {
      raw = JSON.parse(await readFile(file, 'utf8')) as Partial<StoredAudiencePlan>
    } catch {
      continue
    }
    if (!isStoredAudiencePlanShape(raw)) continue

    const deckId = typeof raw.deckId === 'string' && isDeckId(raw.deckId) ? raw.deckId : null

    // Never sweep a plan while its deck is still active.
    if (options.activeWorldIds?.has(worldId) || (deckId && options.activeDeckIds?.has(deckId))) {
      continue
    }

    let expired = Boolean(
      options.expiredWorldIds?.has(worldId)
      || (deckId && options.expiredDeckIds?.has(deckId)),
    )
    if (!expired) {
      const ts = await resolvePlanTimestamp(file, raw)
      if (ts !== null && now - ts > max) {
        expired = true
      }
    }

    if (expired) {
      await rm(file, { force: true }).catch(() => {})
      removed += 1
    }
  }
  return removed
}
