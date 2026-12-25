/**
 * Backward-compatible anonymous -> signed-in progress claim for Oasis Unified Auth.
 *
 * Guarantees:
 * - ZERO localStorage reset or wipe on sign-in or sign-out.
 * - Collects anonymous local XP, unlocked quest/profile achievements, custom display name, and gallery avatar slug
 *   from localStorage + same-origin /api/profile without ever overwriting an already customized account profile.
 * - Stable per-browser claimId + per-account claimed-snapshot dedup prevents redundant POSTs and guarantees
 *   server-side idempotency across retries and multiple tabs.
 */
import {
  claimLocalProgressDetailed,
  type UnifiedAuthSignedIn,
  type UnifiedLocalClaimPayload,
} from './unified-auth'
import {
  DEFAULT_PROFILE_DISPLAY_NAME,
  HOSTED_PROFILE_AVATAR_3D_URL,
  LOCAL_PROFILE_AVATAR_3D_URL,
  starterAvatar3dUrl,
  starterDisplayName,
} from '@/lib/profile-defaults'

export const LOCAL_CLAIM_ID_KEY = 'oasis.auth.localClaimId'
export const LOCAL_CLAIMED_OWNER_KEY = 'oasis.auth.claimedOwner'
export const LOCAL_CLAIMED_SNAPSHOT_KEY = 'oasis.auth.claimedSnapshot'
export const LOCAL_PROFILE_STORAGE_KEY = 'oasis-local-profile'
export const QUEST_PROGRESS_STORAGE_KEY = 'oasis-quest-progress'

const CLAIM_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/
const RESERVED_CLAIM_IDS = new Set(['__proto__', 'constructor', 'prototype', 'tostring', 'valueof', 'hasownproperty'])
const CLAIM_OWNER_PENDING_PREFIX = 'pending:'
const ACHIEVEMENT_ID_RE = /^[a-zA-Z0-9:_-]{1,64}$/
const AVATAR_SLUG_RE = /^[a-zA-Z0-9_-]{1,64}$/
const CONTROL_BIDI_RE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g
const GENERIC_NAMES = new Set([
  DEFAULT_PROFILE_DISPLAY_NAME.toLowerCase(),
  'player1',
  'wanderer',
  'guest',
  'anonymous',
  'visitor',
])

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface AnonymousLocalSnapshot {
  readonly xp: number
  readonly achievements: readonly string[]
  readonly displayName: string | null
  readonly avatarId: string | null
}

function defaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function randomHex(bytes: number): string {
  const buf = new Uint8Array(bytes)
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(buf)
  } else {
    for (let i = 0; i < bytes; i++) buf[i] = Math.floor(Math.random() * 256)
  }
  return Array.from(buf, b => b.toString(16).padStart(2, '0')).join('')
}

/**
 * Returns a verified, persisted per-browser claimId (created once, never cleared on sign-in/sign-out).
 * Returns null if storage is unavailable, read-only, or full (Hacker 1960–1962: never mint ephemeral unpersisted claimIds).
 */
export function getOrCreateLocalClaimId(storage: StorageLike | null = defaultStorage()): string | null {
  if (!storage) return null
  try {
    const existing = storage.getItem(LOCAL_CLAIM_ID_KEY)
    if (existing && CLAIM_ID_RE.test(existing) && !RESERVED_CLAIM_IDS.has(existing.toLowerCase())) {
      return existing
    }
  } catch {
    return null
  }
  const fresh = `loc_${randomHex(12)}`
  try {
    storage.setItem(LOCAL_CLAIM_ID_KEY, fresh)
    if (storage.getItem(LOCAL_CLAIM_ID_KEY) !== fresh) return null
    return fresh
  } catch {
    return null
  }
}

function readClaimedOwner(storage: StorageLike | null): string | null {
  if (!storage) return null
  try {
    const raw = storage.getItem(LOCAL_CLAIMED_OWNER_KEY)
    if (!raw || !raw.trim()) return null
    return raw.trim()
  } catch {
    return null
  }
}

function isOwnedByDifferentAccount(ownerValue: string | null, accountId: string): boolean {
  if (!ownerValue) return false
  const normalized = ownerValue.startsWith(CLAIM_OWNER_PENDING_PREFIX)
    ? ownerValue.slice(CLAIM_OWNER_PENDING_PREFIX.length)
    : ownerValue
  return Boolean(normalized && normalized !== accountId)
}

function tryWriteStorageVerified(storage: StorageLike | null, key: string, value: string): boolean {
  if (!storage) return false
  try {
    storage.setItem(key, value)
    return storage.getItem(key) === value
  } catch {
    return false
  }
}

/** Extracts a safe shipped gallery avatar slug from a gallery URL or bare slug; rejects arbitrary remote URLs. */
export function extractGalleryAvatarSlug(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const clean = raw.trim().split(/[?#]/)[0]
  if (!clean) return null
  if (/^https?:\/\//i.test(clean) || clean.startsWith('//') || clean.includes('..')) return null
  const galleryMatch = clean.match(/^\/avatars\/gallery\/([a-zA-Z0-9_-]{1,64})\.(?:vrm|glb)$/i)
  if (galleryMatch) return galleryMatch[1]
  if (AVATAR_SLUG_RE.test(clean)) return clean
  return null
}

export function isGenericLocalDisplayName(raw: unknown, autoStarterName?: string | null): boolean {
  if (typeof raw !== 'string') return true
  const clean = raw.normalize('NFC').replace(CONTROL_BIDI_RE, '').replace(/\s+/g, ' ').trim()
  if (clean.length < 2 || clean.length > 24) return true
  const lower = clean.toLowerCase()
  if (GENERIC_NAMES.has(lower)) return true
  if (autoStarterName && lower === autoStarterName.trim().toLowerCase()) return true
  return false
}

function cleanCustomDisplayName(raw: unknown, autoStarterName?: string | null): string | null {
  if (isGenericLocalDisplayName(raw, autoStarterName)) return null
  return String(raw).normalize('NFC').replace(CONTROL_BIDI_RE, '').replace(/\s+/g, ' ').trim().slice(0, 24)
}

function readJsonFromStorage(storage: StorageLike | null, key: string): Record<string, unknown> | null {
  if (!storage) return null
  try {
    const raw = storage.getItem(key)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    return parsed as Record<string, unknown>
  } catch {
    return null
  }
}

/**
 * Collects anonymous progress from localStorage and (optionally) the same-origin Next /api/profile.
 * Strictly read-only: NEVER resets or mutates localStorage.
 */
export async function collectAnonymousLocalProgress(opts: {
  storage?: StorageLike | null
  fetchImpl?: typeof fetch
  includeLocalProfileApi?: boolean
  signal?: AbortSignal
} = {}): Promise<AnonymousLocalSnapshot | null> {
  const storage = opts.storage === undefined ? defaultStorage() : opts.storage
  const achSet = new Set<string>()
  const addAch = (id: unknown) => {
    if (typeof id !== 'string') return
    const trimmed = id.trim()
    if (ACHIEVEMENT_ID_RE.test(trimmed) && achSet.size < 128) achSet.add(trimmed)
  }

  let xp = 0
  let displayName: string | null = null
  let avatarId: string | null = null

  // 1. Onboarding quest completions stored in localStorage ('oasis-quest-progress')
  const quests = readJsonFromStorage(storage, QUEST_PROGRESS_STORAGE_KEY)
  if (quests) {
    for (const [questId, done] of Object.entries(quests)) {
      if (done === true) addAch(`quest:${questId}`)
    }
  }

  // 2. Direct anonymous localStorage profile snapshot ('oasis-local-profile') if present
  const defaultSeededSlugs = new Set<string>(
    [
      extractGalleryAvatarSlug(LOCAL_PROFILE_AVATAR_3D_URL),
      extractGalleryAvatarSlug(HOSTED_PROFILE_AVATAR_3D_URL),
    ].filter((s): s is string => Boolean(s)),
  )
  const localProfile = readJsonFromStorage(storage, LOCAL_PROFILE_STORAGE_KEY)
  if (localProfile) {
    const rawXp = Number(localProfile.xp ?? localProfile.totalXp ?? 0)
    if (Number.isFinite(rawXp) && rawXp > 0) xp = Math.max(xp, Math.floor(rawXp))
    const customName = cleanCustomDisplayName(localProfile.displayName ?? localProfile.handle)
    if (customName) displayName = customName
    if (Array.isArray(localProfile.achievements)) {
      for (const item of localProfile.achievements) {
        if (typeof item === 'string') addAch(item)
        else if (item && typeof item === 'object' && typeof (item as { achievementId?: unknown }).achievementId === 'string') {
          addAch((item as { achievementId: string }).achievementId)
        }
      }
    }
    const slug = extractGalleryAvatarSlug(localProfile.avatarId ?? localProfile.avatar_3d_url ?? localProfile.avatar3dUrl)
    // Skip untouched seeded gallery bodies from localStorage too unless explicitly chosen (Hacker 1965 / Merge Kid 5454).
    if (slug && (achSet.has('first-step:avatar-body') || !defaultSeededSlugs.has(slug))) {
      avatarId = slug
    }
  }

  // 3. Same-origin Next.js /api/profile (hosted/demo/collab anonymous session cookie progress)
  const doFetch = opts.fetchImpl ?? (typeof fetch === 'function' ? fetch : null)
  if (opts.includeLocalProfileApi !== false && doFetch && typeof window !== 'undefined') {
    const basePath = process.env.NEXT_PUBLIC_BASE_PATH || ''
    let viewerResolved = false
    let autoStarterName: string | null = null
    let autoStarterAvatarSlug: string | null = null
    try {
      const viewerRes = await doFetch(`${basePath}/api/viewer/me`, { method: 'GET', credentials: 'same-origin', cache: 'no-store', signal: opts.signal })
      if (viewerRes && viewerRes.ok) {
        const vj = (await viewerRes.json()) as { viewerId?: unknown }
        if (typeof vj?.viewerId === 'string' && vj.viewerId.trim()) {
          viewerResolved = true
          autoStarterName = starterDisplayName(vj.viewerId, true)
          autoStarterAvatarSlug = extractGalleryAvatarSlug(starterAvatar3dUrl(vj.viewerId, true))
        }
      }
    } catch {
      // Leave viewerResolved = false so we never adopt an unverified hosted starter name/avatar (Merge Goat #8).
    }

    const seededAvatarSlugs = new Set<string>(
      [
        extractGalleryAvatarSlug(LOCAL_PROFILE_AVATAR_3D_URL),
        extractGalleryAvatarSlug(HOSTED_PROFILE_AVATAR_3D_URL),
        autoStarterAvatarSlug,
      ].filter((s): s is string => Boolean(s)),
    )

    try {
      const profRes = await doFetch(`${basePath}/api/profile`, { method: 'GET', credentials: 'same-origin', cache: 'no-store', signal: opts.signal })
      if (profRes && profRes.ok) {
        const pj = (await profRes.json()) as Record<string, unknown>
        const apiXp = Number(pj?.xp ?? 0)
        if (Number.isFinite(apiXp) && apiXp > 0) xp = Math.max(xp, Math.floor(apiXp))
        if (Array.isArray(pj?.achievements)) {
          for (const item of pj.achievements) {
            if (typeof item === 'string') addAch(item)
            else if (item && typeof item === 'object') {
              const id = (item as { achievementId?: unknown; id?: unknown }).achievementId ?? (item as { id?: unknown }).id
              addAch(id)
            }
          }
        }
        // Only adopt /api/profile displayName when /api/viewer/me resolved, so an auto-dealt hosted starter name
        // can never slip through as custom when /api/viewer/me fails (Merge Goat #8).
        // starterName / starterAvatar: the server says that this name or body was dealt, not chosen (it deals by the
        // session, which no script can read; the viewer id above gives another name).
        if (viewerResolved && !displayName && pj?.starterName !== true) {
          const customApiName = cleanCustomDisplayName(pj?.displayName, autoStarterName)
          if (customApiName) displayName = customApiName
        }
        if (!avatarId) {
          const apiSlug = extractGalleryAvatarSlug(pj?.avatar_3d_url)
          const explicitlyPickedBody = achSet.has('first-step:avatar-body')
          // Never adopt an untouched seeded/default body (or unverified hosted starter when /api/viewer/me failed).
          if (apiSlug && (explicitlyPickedBody || (viewerResolved && pj?.starterAvatar !== true && !seededAvatarSlugs.has(apiSlug)))) {
            avatarId = apiSlug
          }
        }
      }
    } catch {
      // Offline or static origin without /api/profile: keep localStorage snapshot only.
    }
  }

  const achievements = [...achSet].sort()
  if (xp === 0 && achievements.length === 0 && !displayName && !avatarId) {
    return null
  }
  return { xp, achievements, displayName, avatarId }
}

function snapshotFingerprint(snap: AnonymousLocalSnapshot): string {
  return JSON.stringify({
    xp: snap.xp,
    achievements: snap.achievements,
    displayName: snap.displayName,
    avatarId: snap.avatarId,
  })
}

function readClaimedFingerprints(storage: StorageLike | null): Record<string, string> {
  const raw = readJsonFromStorage(storage, LOCAL_CLAIMED_SNAPSHOT_KEY)
  if (!raw) return {}
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string') out[k] = v
  }
  return out
}

function writeClaimedFingerprint(storage: StorageLike | null, accountId: string, fp: string): void {
  if (!storage || !accountId) return
  try {
    const map = readClaimedFingerprints(storage)
    map[accountId] = fp
    storage.setItem(LOCAL_CLAIMED_SNAPSHOT_KEY, JSON.stringify(map))
  } catch {
    // Private mode / quota full: server-side idempotency still protects against double-credit.
  }
}

/**
 * Automatically claims anonymous local progress into a signed-in Unified Auth account.
 * Idempotent, non-destructive (NEVER clears localStorage), and fail-safe on network errors.
 */
export async function syncAnonymousProgressOnSignIn(opts: {
  me: UnifiedAuthSignedIn
  authOrigin?: string
  storage?: StorageLike | null
  fetchImpl?: typeof fetch
  includeLocalProfileApi?: boolean
  signal?: AbortSignal
  isActive?: () => boolean
}): Promise<UnifiedAuthSignedIn> {
  const stillActive = () => !opts.signal?.aborted && (!opts.isActive || opts.isActive())
  if (!stillActive()) return opts.me

  const accountId = opts.me.accountId?.trim()
  if (!accountId) return opts.me

  const storage = opts.storage === undefined ? defaultStorage() : opts.storage
  // Sequential two-user browser guard (Hacker 1960–1962): if another account already claimed this browser's
  // anonymous local snapshot, never auto-claim it into a different account on the same browser.
  const existingOwner = readClaimedOwner(storage)
  if (isOwnedByDifferentAccount(existingOwner, accountId)) return opts.me

  const snapshot = await collectAnonymousLocalProgress({
    storage,
    fetchImpl: opts.fetchImpl,
    includeLocalProfileApi: opts.includeLocalProfileApi,
    signal: opts.signal,
  })
  if (!snapshot || !stillActive()) return opts.me

  const fp = snapshotFingerprint(snapshot)
  const claimed = readClaimedFingerprints(storage)
  if (claimed[accountId] === fp) return opts.me

  // Require a verified, persisted claimId; skip cleanly when storage is unavailable/full so we never mint
  // ephemeral claimIds that could double-credit XP across reloads (Hacker 1960–1962).
  const claimId = getOrCreateLocalClaimId(storage)
  if (!claimId || !stillActive()) return opts.me

  // Re-read claimedOwner RIGHT BEFORE writing (after awaiting /api/viewer/me and /api/profile) so a concurrent tab
  // claiming for Account B during those waits is never overwritten (Hacker 1970 #2).
  const latestOwner = readClaimedOwner(storage)
  if (isOwnedByDifferentAccount(latestOwner, accountId)) return opts.me

  const wrotePendingOwner = !latestOwner
  if (wrotePendingOwner) {
    if (!tryWriteStorageVerified(storage, LOCAL_CLAIMED_OWNER_KEY, `${CLAIM_OWNER_PENDING_PREFIX}${accountId}`)) {
      return opts.me
    }
  }

  const clearPendingIfMine = () => {
    if (wrotePendingOwner && readClaimedOwner(storage) === `${CLAIM_OWNER_PENDING_PREFIX}${accountId}`) {
      tryWriteStorageVerified(storage, LOCAL_CLAIMED_OWNER_KEY, '')
    }
  }

  const payload: UnifiedLocalClaimPayload = {
    claimId,
    expectedAccountId: accountId,
    xp: snapshot.xp,
    achievements: snapshot.achievements,
    ...(snapshot.displayName ? { displayName: snapshot.displayName } : {}),
    ...(snapshot.avatarId ? { avatarId: snapshot.avatarId } : {}),
  }

  const outcome = await claimLocalProgressDetailed({
    authOrigin: opts.authOrigin,
    payload,
    fetchImpl: opts.fetchImpl,
    signal: opts.signal,
  })
  // Clear pending:<account> ONLY on an explicit 4xx broker refusal (never on network error, abort, 5xx, or unreadable
  // reply, where the server may already have saved the claim — Hacker 1970 #1).
  if (!outcome.ok) {
    if (outcome.refused) clearPendingIfMine()
    return opts.me
  }
  const res = outcome.data
  // Guard ALL side effects (claimedOwner promotion, claimedSnapshot, custom event) with claim lifetime (Merge Kid 5458).
  if (!stillActive() || res.accountId !== accountId) {
    return opts.me
  }

  tryWriteStorageVerified(storage, LOCAL_CLAIMED_OWNER_KEY, accountId)
  writeClaimedFingerprint(storage, accountId, fp)

  const merged: UnifiedAuthSignedIn = {
    signedIn: true,
    accountId,
    handle: res.handle,
    handleCustom: res.handleCustom,
    avatarId: res.avatarId,
    xp: res.xp,
    level: res.level,
    achievements: res.achievements,
    linkedLocalKeys: opts.me.linkedLocalKeys,
  }

  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    try {
      window.dispatchEvent(new CustomEvent('oasis:unified-auth-synced', { detail: merged }))
    } catch {
      // Ignore in non-DOM test doubles.
    }
  }

  return merged
}
