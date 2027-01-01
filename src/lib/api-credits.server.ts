import { createHash } from 'node:crypto'

type Result<T> = { state: 'ok'; value: T } | { state: 'no-key' | 'denied' | 'unavailable' }

// One short-lived entry per service, including failed lookups. A rotated key
// never inherits another account's result. Keep credentials out of the cache.
function reader<T>(url: string, auth: (key: string) => Record<string, string>, parse: (body: unknown) => T | null) {
  let cached: { fingerprint: string; until: number; pending: Promise<Result<T>> } | undefined
  async function read(key: string): Promise<Result<T>> {
    try {
      const response = await fetch(url, {
        headers: auth(key), cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(4000),
      })
      if (response.status === 401 || response.status === 403) return { state: 'denied' }
      if (!response.ok) return { state: 'unavailable' }
      const value = parse(await response.json())
      if (value !== null) return { state: 'ok', value }
    } catch { /* Never surface upstream bodies, request headers or exception text. */ }
    return { state: 'unavailable' }
  }
  return (raw?: string): Promise<Result<T>> => {
    const key = raw?.trim()
    if (!key) {
      cached = undefined
      return Promise.resolve({ state: 'no-key' })
    }
    const fingerprint = createHash('sha256').update(key).digest('hex')
    const now = Date.now()
    if (!cached || cached.fingerprint !== fingerprint || now >= cached.until) {
      cached = { fingerprint, until: now + 60_000, pending: read(key) }
    }
    return cached.pending
  }
}

function finite(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n)
}

// Account credit, not the spending limit of one key. https://openrouter.ai/docs/api-reference/limits
const openRouter = reader('https://openrouter.ai/api/v1/credits', key => ({ Authorization: 'Bearer ' + key }), body => {
  const data = (body as { data?: { total_credits?: number; total_usage?: number } })?.data
  if (!finite(data?.total_credits) || !finite(data.total_usage) || data.total_usage < 0) return null
  const usd = data.total_credits - data.total_usage
  return finite(usd) ? usd : null
})

// https://fal.ai/docs/platform-apis/v1/account/billing requires billing:usage:read.
const fal = reader('https://api.fal.ai/v1/account/billing?expand=credits', key => ({ Authorization: 'Key ' + key }), body => {
  const credits = (body as { credits?: { current_balance?: number; currency?: string } })?.credits
  return credits?.currency === 'USD' && finite(credits.current_balance) ? credits.current_balance : null
})

const subscription = reader('https://api.elevenlabs.io/v1/user/subscription', key => ({ 'xi-api-key': key }), body => {
  const sub = body as { character_count?: number; character_limit?: number; next_character_count_reset_unix?: number; tier?: string }
  const used = sub?.character_count
  const limit = sub?.character_limit
  if (!finite(used) || !finite(limit) || used < 0 || limit < 0) return null
  return {
    used, limit,
    resetAt: finite(sub.next_character_count_reset_unix) ? sub.next_character_count_reset_unix * 1000 : null,
    tier: typeof sub.tier === 'string' ? sub.tier : null,
  }
})

export function elevenLabsSubscription() {
  return subscription(process.env.ELEVENLABS_API_KEY)
}

export async function apiCredits() {
  const [openrouter, voice, video] = await Promise.all([
    openRouter(process.env.OPENROUTER_API_KEY), elevenLabsSubscription(), fal(process.env.FAL_KEY),
  ])
  const elevenlabs = voice.state === 'ok'
    ? { state: 'ok' as const, value: Math.max(0, voice.value.limit - voice.value.used) }
    : voice
  // Neither provider documents a prepaid balance lookup with a standard inference key.
  return { openrouter, elevenlabs, fal: video, openai: { state: 'billing' }, google: { state: 'billing' } } as const
}
