// POST /api/xp/online-mission — verifies one batch of landed Online Mission PR awards directly against the
// pinned Online Oasis server using this machine's local Ed25519 identity key (one short-lived session per
// batch, always revoked on exit) and books the verified awards into the local work book, separate from
// counted work time, under hard local per-mission/daily/weekly caps.
//
// Local Oasis only: checkAgentRequest (404 on hosted, loopback Host/Origin only), exact same-origin Origin,
// Sec-Fetch-Site same-origin when sent, application/json only, 30/min + 300/hr rate limit, no-store, and
// NOT in scripts/demo/make-tree.mjs KEEP_API (stripped from hosted/demo trees).
// Never logs keys, nonces, assertions, or session tokens. Never stores stranger-authored text.

import { NextRequest, NextResponse } from 'next/server'
import { checkAgentRequest } from '@/lib/local-request-guard'
import {
  AuthRate,
  COLLAB_DEFAULT_SERVER_ORIGIN,
  NONCE_SHAPE,
  loadOrCreateIdentityKey,
  serverOriginAllowed,
  signCollabAssertion,
} from '@/lib/collab/collab-identity-key'
import { profileFollowsMindcraft } from '@/lib/profile-xp'
import {
  ONLINE_MISSION_XP_ID_SHAPE,
  ONLINE_MISSION_XP_PER_MISSION_MAX,
  type OnlineMissionXpStatus,
} from '@/lib/village/work-vow'
import { awardOnlineMissionXpEntries } from '@/lib/work-vow-server'
import { levelFromXp } from '@/lib/xp'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const MAX_BATCH = 50
const MAX_BODY_BYTES = 8192
const UPSTREAM_TIMEOUT_MS = 10_000

const rate = new AuthRate()
const NO_STORE = { 'cache-control': 'no-store' }
const answer = (status: number, body: Record<string, unknown>) => NextResponse.json(body, { status, headers: NO_STORE })

/** The page's own origin: an Origin header whose host is exactly this request's Host. */
function fromOwnPage(request: NextRequest): boolean {
  const origin = request.headers.get('origin')
  const host = request.headers.get('host')
  if (!origin || !host) return false
  try {
    const url = new URL(origin)
    return url.origin === origin && url.host === host && (url.protocol === 'http:' || url.protocol === 'https:')
  } catch {
    return false
  }
}

interface UpstreamMission {
  id?: unknown
  num?: unknown
  claimedByMe?: unknown
  prNumber?: unknown
  xpAwarded?: unknown
  xpAwardedAt?: unknown
}

async function fetchJson(url: string, init: RequestInit): Promise<{ ok: boolean; status: number; data: Record<string, unknown> | null }> {
  const res = await fetch(url, {
    ...init,
    redirect: 'error',
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  })
  const data = await res.json().catch(() => null)
  return { ok: res.ok, status: res.status, data: data && typeof data === 'object' && !Array.isArray(data) ? data as Record<string, unknown> : null }
}

export async function POST(request: NextRequest) {
  const denial = checkAgentRequest(request)
  if (denial) return answer(denial.status, { error: denial.status === 404 ? 'Not found' : 'forbidden' })
  if (!fromOwnPage(request)) return answer(403, { error: 'forbidden' })
  const fetchSite = request.headers.get('sec-fetch-site')
  if (fetchSite && fetchSite.toLowerCase() !== 'same-origin') return answer(403, { error: 'forbidden' })
  const contentType = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
  if (contentType !== 'application/json') return answer(400, { error: 'bad request' })
  if (!rate.take()) return answer(429, { error: 'slow down' })
  if (!profileFollowsMindcraft()) return answer(409, { error: 'local book inactive' })

  let body: unknown
  try {
    const text = await request.text()
    if (text.length > MAX_BODY_BYTES) return answer(400, { error: 'bad request' })
    body = JSON.parse(text)
  } catch {
    return answer(400, { error: 'bad request' })
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return answer(400, { error: 'bad request' })
  const rawOrigin = (body as { origin?: unknown }).origin
  const origin = rawOrigin === undefined ? COLLAB_DEFAULT_SERVER_ORIGIN : rawOrigin
  if (typeof origin !== 'string' || !serverOriginAllowed(origin)) return answer(403, { error: 'origin' })

  const rawIds = (body as { missionIds?: unknown }).missionIds
  if (!Array.isArray(rawIds) || rawIds.length < 1 || rawIds.length > MAX_BATCH) return answer(400, { error: 'bad request' })
  const missionIds: string[] = []
  const seen = new Set<string>()
  for (const raw of rawIds) {
    if (typeof raw !== 'string' || !ONLINE_MISSION_XP_ID_SHAPE.test(raw)) return answer(400, { error: 'bad request' })
    if (!seen.has(raw)) {
      seen.add(raw)
      missionIds.push(raw)
    }
  }

  let identity: ReturnType<typeof loadOrCreateIdentityKey>
  try {
    identity = loadOrCreateIdentityKey()
  } catch {
    console.error('[online-mission-xp] identity key unavailable')
    return answer(500, { error: 'identity key unavailable' })
  }

  // One short-lived session for the whole batch; always revoked before returning.
  let session: string | null = null
  let upstreamMissions: UpstreamMission[] = []
  try {
    const nonceRes = await fetchJson(`${origin}/rooms/collab/nonce`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    })
    const nonce = nonceRes.data?.nonce
    if (!nonceRes.ok || typeof nonce !== 'string' || !NONCE_SHAPE.test(nonce)) {
      return answer(502, { error: 'online server unavailable' })
    }
    const { assertion } = signCollabAssertion({ nonce, origin }, identity)
    const sessionRes = await fetchJson(`${origin}/rooms/collab/session`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ assertion }),
    })
    const tok = sessionRes.data?.session
    if (!sessionRes.ok || typeof tok !== 'string' || tok.length < 16) {
      return answer(502, { error: 'online session failed' })
    }
    session = tok

    const listRes = await fetchJson(`${origin}/rooms/collab/missions`, {
      method: 'GET',
      headers: { 'x-collab-session': session },
    })
    if (!listRes.ok || !Array.isArray(listRes.data?.missions)) {
      return answer(502, { error: 'online missions unavailable' })
    }
    upstreamMissions = listRes.data.missions as UpstreamMission[]
  } catch {
    return answer(502, { error: 'online server unreachable' })
  } finally {
    if (session) {
      await fetch(`${origin}/rooms/collab/session`, {
        method: 'DELETE',
        headers: { 'x-collab-session': session },
        redirect: 'error',
        signal: AbortSignal.timeout(5_000),
      }).catch(() => {})
    }
  }

  const byId = new Map<string, UpstreamMission>()
  for (const m of upstreamMissions) {
    if (m && typeof m === 'object' && typeof m.id === 'string') byId.set(m.id, m)
  }

  const verified: Array<{ id: string; num: number; prNumber: number; xp: number; awardedAt: number }> = []
  const preStatus = new Map<string, 'unconfirmed' | 'invalid'>()
  for (const id of missionIds) {
    const m = byId.get(id)
    if (!m || m.claimedByMe !== true) {
      preStatus.set(id, 'unconfirmed')
      continue
    }
    const mNum = m.num
    const prNumber = m.prNumber
    const xp = m.xpAwarded
    const awardedAt = m.xpAwardedAt
    if (typeof awardedAt !== 'number' || !Number.isFinite(awardedAt) || awardedAt <= 0 || typeof prNumber !== 'number' || !Number.isSafeInteger(prNumber) || prNumber < 1) {
      preStatus.set(id, 'unconfirmed')
      continue
    }
    if (
      typeof mNum !== 'number' || !Number.isSafeInteger(mNum) || mNum < 1
      || typeof xp !== 'number' || !Number.isSafeInteger(xp) || xp < 1 || xp > ONLINE_MISSION_XP_PER_MISSION_MAX
    ) {
      preStatus.set(id, 'invalid')
      continue
    }
    verified.push({ id, num: mNum, prNumber, xp, awardedAt })
  }

  const booked = await awardOnlineMissionXpEntries(verified)
  const outcomeById = new Map<string, { status: OnlineMissionXpStatus; xp: number }>()
  for (const r of booked.results) outcomeById.set(r.id, { status: r.status, xp: r.xp })

  const results: Array<{ id: string; status: OnlineMissionXpStatus | 'unconfirmed'; xp: number }> = []
  const bookedIds: string[] = []
  const cappedIds: string[] = []
  let capped = false
  for (const id of missionIds) {
    const pre = preStatus.get(id)
    if (pre) {
      results.push({ id, status: pre, xp: 0 })
      continue
    }
    const out = outcomeById.get(id) || { status: 'invalid' as const, xp: 0 }
    results.push({ id, status: out.status, xp: out.xp })
    // Only IDs genuinely present in the local book (newly awarded or already booked earlier) are marked booked.
    // Unconfirmed, invalid, or daily/weekly-capped entries are NEVER marked booked.
    if (out.status === 'awarded' || out.status === 'duplicate') bookedIds.push(id)
    if (out.status === 'capped-day' || out.status === 'capped-week') {
      capped = true
      cappedIds.push(id)
    }
  }

  return answer(200, {
    ok: true,
    bookedIds,
    cappedIds,
    results,
    capped,
    xpAwarded: booked.xpAwarded,
    totalXp: booked.totalXp,
    level: levelFromXp(booked.totalXp),
    onlineMissionXp: booked.onlineMissionXp,
    onlineMissionCount: booked.onlineMissionCount,
  })
}
