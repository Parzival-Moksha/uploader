import { NextResponse } from 'next/server'

import { isHostedOasis } from '@/lib/oasis-profile'
import { getRealtimeCallConfig } from '@/lib/realtime/realtime-call-server'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** Which realtime providers this Oasis can call, with their models, voices and avatars. Never a key. */
export async function GET() {
  if (isHostedOasis()) return NextResponse.json({ error: 'Realtime calls are not offered on this Oasis.' }, { status: 403 })
  return NextResponse.json(getRealtimeCallConfig())
}
