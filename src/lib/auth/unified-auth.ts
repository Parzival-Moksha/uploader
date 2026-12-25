/**
 * Unified Auth (*.04515.xyz) browser client helpers.
 * Gated OFF by default unless NEXT_PUBLIC_OASIS_AUTH_ENABLED === '1' or NEXT_PUBLIC_OASIS_UNIFIED_AUTH === '1'.
 *
 * Security invariants:
 * - Works with host-only __Host-oasis_id on auth.04515.xyz (zero wildcard Domain=.04515.xyz cookies).
 * - Uses literal process.env.NEXT_PUBLIC_* reads so Next.js Webpack DefinePlugin statically inlines them.
 * - Strict origin normalization (https:// only, or loopback http:// for local tests).
 * - Sends X-Oasis-Intent: 1 + application/json on mutating calls (/api/logout, /api/profile/claim-local).
 */

export const DEFAULT_UNIFIED_AUTH_ORIGIN = 'https://auth.04515.xyz'
export const DEFAULT_ONLINE_WORLDS_URL = 'https://collab.04515.xyz'

export interface UnifiedAuthSignedOut {
  readonly signedIn: false
  /** auth.04515.xyz gave this page no answer (it is down, or does not know this site yet): nobody can sign in from here. */
  readonly unanswered?: true
}

export interface UnifiedAuthSignedIn {
  readonly signedIn: true
  readonly accountId: string
  readonly handle: string
  readonly handleCustom?: boolean
  readonly avatarId: string | null
  readonly xp?: number
  readonly level?: number
  readonly achievements?: readonly string[]
  readonly linkedLocalKeys: number
}

export type UnifiedAuthMe = UnifiedAuthSignedOut | UnifiedAuthSignedIn

export interface UnifiedLocalClaimPayload {
  readonly claimId: string
  readonly expectedAccountId?: string
  readonly xp?: number
  readonly achievements?: readonly string[]
  readonly displayName?: string | null
  readonly avatarId?: string | null
}

export interface UnifiedLocalClaimResponse {
  readonly claimed: true
  readonly idempotent: boolean
  readonly accountId: string
  readonly handle: string
  readonly handleCustom: boolean
  readonly avatarId: string | null
  readonly xp: number
  readonly level: number
  readonly xpAdded: number
  readonly achievementsAdded: number
  readonly achievements: readonly string[]
  readonly handleUpdated: boolean
  readonly avatarUpdated: boolean
}

type EnvLike = {
  [key: string]: string | undefined
  NEXT_PUBLIC_OASIS_UNIFIED_AUTH?: string
  NEXT_PUBLIC_OASIS_AUTH_ENABLED?: string
  NEXT_PUBLIC_OASIS_AUTH_ORIGIN?: string
  NEXT_PUBLIC_OASIS_ONLINE_URL?: string
}

/**
 * Gated OFF by default so existing local and hosted pages have zero behavior change until enabled.
 * Reads BOTH literal process.env.NEXT_PUBLIC_OASIS_UNIFIED_AUTH and process.env.NEXT_PUBLIC_OASIS_AUTH_ENABLED
 * when no test env is passed so Next.js DefinePlugin statically inlines either activation flag.
 */
export function isUnifiedAuthEnabled(env?: EnvLike): boolean {
  if (env) {
    return env.NEXT_PUBLIC_OASIS_UNIFIED_AUTH === '1' || env.NEXT_PUBLIC_OASIS_AUTH_ENABLED === '1'
  }
  return (
    process.env.NEXT_PUBLIC_OASIS_UNIFIED_AUTH === '1' ||
    process.env.NEXT_PUBLIC_OASIS_AUTH_ENABLED === '1'
  )
}

export function normalizeAuthOrigin(raw: string | undefined | null, fallback = DEFAULT_UNIFIED_AUTH_ORIGIN): string {
  if (typeof raw !== 'string' || !raw.trim()) return fallback
  try {
    const u = new URL(raw.trim())
    if (u.username || u.password) return fallback
    if (u.protocol === 'https:') return u.origin
    if (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return u.origin
  } catch {
    return fallback
  }
  return fallback
}

export function getUnifiedAuthOrigin(env?: EnvLike): string {
  const value = env ? env.NEXT_PUBLIC_OASIS_AUTH_ORIGIN : process.env.NEXT_PUBLIC_OASIS_AUTH_ORIGIN
  return normalizeAuthOrigin(value, DEFAULT_UNIFIED_AUTH_ORIGIN)
}

export function getOnlineWorldsUrl(env?: EnvLike): string {
  const value = env ? env.NEXT_PUBLIC_OASIS_ONLINE_URL : process.env.NEXT_PUBLIC_OASIS_ONLINE_URL
  return normalizeAuthOrigin(value, DEFAULT_ONLINE_WORLDS_URL)
}

export function buildUnifiedLoginUrl(authOrigin: string, returnTo?: string | null): string {
  const safeOrigin = normalizeAuthOrigin(authOrigin, DEFAULT_UNIFIED_AUTH_ORIGIN)
  let safeReturn = 'https://04515.xyz/'
  if (typeof returnTo === 'string' && returnTo.trim()) {
    try {
      const u = new URL(returnTo.trim())
      if (u.protocol === 'https:' || u.protocol === 'http:') safeReturn = u.toString()
    } catch {
      // Keep fallback.
    }
  }
  return `${safeOrigin}/login?next=${encodeURIComponent(safeReturn)}`
}

export function handleInitial(handle: string): string {
  const clean = handle.trim()
  return clean ? clean.charAt(0).toUpperCase() : 'O'
}

function parseAchievementsList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) out.push(item.trim().slice(0, 64))
    if (out.length >= 128) break
  }
  return out
}

export function parseUnifiedMe(raw: unknown): UnifiedAuthMe {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { signedIn: false }
  const data = raw as Record<string, unknown>
  if (data.signedIn !== true) return { signedIn: false }
  if (typeof data.handle !== 'string' || !data.handle.trim()) return { signedIn: false }
  const out: {
    signedIn: true
    accountId: string
    handle: string
    handleCustom?: boolean
    avatarId: string | null
    xp?: number
    level?: number
    achievements?: readonly string[]
    linkedLocalKeys: number
  } = {
    signedIn: true,
    accountId: typeof data.accountId === 'string' ? data.accountId : '',
    handle: data.handle.trim().slice(0, 24),
    avatarId: typeof data.avatarId === 'string' ? data.avatarId : null,
    linkedLocalKeys: typeof data.linkedLocalKeys === 'number' && data.linkedLocalKeys > 0 ? Math.floor(data.linkedLocalKeys) : 0,
  }
  if (typeof data.handleCustom === 'boolean') out.handleCustom = data.handleCustom
  if (typeof data.xp === 'number' && Number.isFinite(data.xp) && data.xp >= 0) out.xp = Math.floor(data.xp)
  if (typeof data.level === 'number' && Number.isFinite(data.level) && data.level >= 1) out.level = Math.floor(data.level)
  if (Array.isArray(data.achievements)) out.achievements = parseAchievementsList(data.achievements)
  return out
}

export async function fetchUnifiedMe(opts: {
  authOrigin?: string
  fetchImpl?: typeof fetch
  signal?: AbortSignal
} = {}): Promise<UnifiedAuthMe> {
  const origin = normalizeAuthOrigin(opts.authOrigin, getUnifiedAuthOrigin())
  const doFetch = opts.fetchImpl ?? (typeof fetch === 'function' ? fetch : null)
  if (!doFetch) return { signedIn: false }
  try {
    const res = await doFetch(`${origin}/api/me`, {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      signal: opts.signal,
    })
    if (!res.ok) return { signedIn: false, unanswered: true }
    return parseUnifiedMe(await res.json())
  } catch {
    return { signedIn: false, unanswered: true }
  }
}

export type UnifiedLocalClaimOutcome =
  | { readonly ok: true; readonly data: UnifiedLocalClaimResponse }
  | { readonly ok: false; readonly refused: boolean }

export async function claimLocalProgressDetailed(opts: {
  authOrigin?: string
  payload: UnifiedLocalClaimPayload
  fetchImpl?: typeof fetch
  signal?: AbortSignal
}): Promise<UnifiedLocalClaimOutcome> {
  const origin = normalizeAuthOrigin(opts.authOrigin, getUnifiedAuthOrigin())
  const doFetch = opts.fetchImpl ?? (typeof fetch === 'function' ? fetch : null)
  if (!doFetch) return { ok: false, refused: false }
  try {
    const res = await doFetch(`${origin}/api/profile/claim-local`, {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      signal: opts.signal,
      headers: {
        'content-type': 'application/json',
        'x-oasis-intent': '1',
      },
      body: JSON.stringify(opts.payload),
    })
    if (!res) return { ok: false, refused: false }
    if (!res.ok) {
      const status = typeof res.status === 'number' ? res.status : 0
      return { ok: false, refused: status >= 400 && status < 500 }
    }
    const raw = (await res.json()) as Record<string, unknown>
    if (!raw || raw.claimed !== true || typeof raw.handle !== 'string' || !raw.handle.trim()) {
      return { ok: false, refused: false }
    }
    return {
      ok: true,
      data: {
        claimed: true,
        idempotent: raw.idempotent === true,
        accountId: typeof raw.accountId === 'string' ? raw.accountId : '',
        handle: raw.handle.trim().slice(0, 24),
        handleCustom: raw.handleCustom === true,
        avatarId: typeof raw.avatarId === 'string' ? raw.avatarId : null,
        xp: typeof raw.xp === 'number' && Number.isFinite(raw.xp) && raw.xp > 0 ? Math.floor(raw.xp) : 0,
        level: typeof raw.level === 'number' && Number.isFinite(raw.level) && raw.level >= 1 ? Math.floor(raw.level) : 1,
        xpAdded: typeof raw.xpAdded === 'number' && Number.isFinite(raw.xpAdded) && raw.xpAdded > 0 ? Math.floor(raw.xpAdded) : 0,
        achievementsAdded:
          typeof raw.achievementsAdded === 'number' && Number.isFinite(raw.achievementsAdded) && raw.achievementsAdded > 0
            ? Math.floor(raw.achievementsAdded)
            : 0,
        achievements: parseAchievementsList(raw.achievements),
        handleUpdated: raw.handleUpdated === true,
        avatarUpdated: raw.avatarUpdated === true,
      },
    }
  } catch {
    return { ok: false, refused: false }
  }
}

export async function claimLocalProgressToUnifiedAuth(opts: {
  authOrigin?: string
  payload: UnifiedLocalClaimPayload
  fetchImpl?: typeof fetch
  signal?: AbortSignal
}): Promise<UnifiedLocalClaimResponse | null> {
  const outcome = await claimLocalProgressDetailed(opts)
  return outcome.ok ? outcome.data : null
}

export async function logoutUnifiedAuth(opts: {
  authOrigin?: string
  everywhere?: boolean
  fetchImpl?: typeof fetch
} = {}): Promise<boolean> {
  const origin = normalizeAuthOrigin(opts.authOrigin, getUnifiedAuthOrigin())
  const doFetch = opts.fetchImpl ?? (typeof fetch === 'function' ? fetch : null)
  if (!doFetch) return false
  try {
    const res = await doFetch(`${origin}/api/logout`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'content-type': 'application/json',
        'x-oasis-intent': '1',
      },
      body: JSON.stringify({ everywhere: Boolean(opts.everywhere) }),
    })
    return Boolean(res && res.ok)
  } catch {
    return false
  }
}
