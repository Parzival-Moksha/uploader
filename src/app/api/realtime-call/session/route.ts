import { NextRequest, NextResponse } from 'next/server'

import { isHostedOasis } from '@/lib/oasis-profile'
import { isRealtimeProviderId } from '@/lib/realtime/providers'
import { createRealtimeCallSession, getProviderForSession, sanitizeCallSettings } from '@/lib/realtime/realtime-call-server'
import { getOasisUserId } from '@/lib/session'
import { publishWorldPlayerContext, type RuntimePlayerContext } from '@/lib/world-runtime-context'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

function readVec3(value: unknown): [number, number, number] | undefined {
  if (!Array.isArray(value) || value.length < 3) return undefined
  const [x, y, z] = value.slice(0, 3).map(Number)
  return [x, y, z].every(Number.isFinite) ? [x, y, z] : undefined
}

function parsePlayerContext(value: unknown): RuntimePlayerContext | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  const avatar = record.avatar && typeof record.avatar === 'object' ? readVec3((record.avatar as Record<string, unknown>).position) : undefined
  const camera = record.camera && typeof record.camera === 'object' ? readVec3((record.camera as Record<string, unknown>).position) : undefined
  if (!avatar && !camera) return null
  return { avatar: avatar ? { position: avatar } : null, camera: camera ? { position: camera } : null }
}

/** One short-lived credential for one call, with the shared tool list and instructions baked in. */
export async function POST(request: NextRequest) {
  // The call panel never mounts on a hosted Oasis; without this anyone reaching a hosted page server could mint
  // provider credentials on our keys.
  if (isHostedOasis()) return NextResponse.json({ error: 'Realtime calls are not offered on this Oasis.' }, { status: 403 })
  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON.' }, { status: 400 })
  }
  if (!isRealtimeProviderId(body.provider)) {
    return NextResponse.json({ error: 'Unknown provider.' }, { status: 400 })
  }
  const provider = getProviderForSession(body.provider)
  if (!provider.configured) {
    return NextResponse.json({ error: provider.blocker }, { status: 503 })
  }
  const worldId = typeof body.worldId === 'string' ? body.worldId.trim() : ''
  const settings = sanitizeCallSettings(body.provider, (body.settings && typeof body.settings === 'object' ? body.settings : {}) as Record<string, unknown>)
  const playerContext = parsePlayerContext(body.playerContext)
  if (worldId && playerContext) await publishWorldPlayerContext(worldId, playerContext).catch(() => {})
  try {
    const userId = await getOasisUserId(request)
    const session = await createRealtimeCallSession({ provider: body.provider, settings, worldId, userId: userId || undefined })
    return NextResponse.json({ settings, session })
  } catch (error) {
    const detail = error instanceof Error ? error.message : ''
    return NextResponse.json({ error: !isHostedOasis() && detail ? detail : 'Could not open the call.' }, { status: 502 })
  }
}
