// /api/village/ledger — folded mission credit ledger stats (Days -> Agents -> Missions, Hours -> Agents -> Missions).
//   GET                     last 30 Mindcraft days folded from data/work-ledger/YYYY-MM-DD.jsonl
//   GET ?days=7             limit to the newest N Mindcraft days (1..365)
//   GET ?day=YYYY-MM-DD     single Mindcraft day fold (04:20 local boundary)
//   GET ?hour=YYYY-MM-DDTHH single local clock hour fold
//   GET ?view=silicon-net   today's booked model time and sample counts only
// Local requests only (guardAgentRoute). Read-only.

import { NextRequest, NextResponse } from 'next/server'

import { guardAgentRoute } from '@/lib/local-request-guard'
import { readLedgerStats, readSiliconNet } from '@/lib/village/ledger-stats-server'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

function isValidDayKey(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false
  const ms = Date.parse(`${day}T00:00:00Z`)
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === day
}

function isValidHourKey(hour: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}$/.test(hour)) return false
  const hh = Number(hour.slice(11, 13))
  return hh >= 0 && hh <= 23 && isValidDayKey(hour.slice(0, 10))
}

export async function GET(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  try {
    const params = new URL(request.url).searchParams
    const day = params.get('day')
    if (day && !isValidDayKey(day)) {
      return NextResponse.json({ error: 'day must be a valid YYYY-MM-DD' }, { status: 400 })
    }
    const hour = params.get('hour')
    if (hour && !isValidHourKey(hour)) {
      return NextResponse.json({ error: 'hour must be a valid YYYY-MM-DDTHH' }, { status: 400 })
    }
    const rawDays = params.get('days')
    const limitDays = rawDays ? Number(rawDays) : undefined
    if (rawDays && (!Number.isFinite(limitDays) || (limitDays as number) <= 0)) {
      return NextResponse.json({ error: 'days must be a positive number' }, { status: 400 })
    }
    if (params.get('view') === 'silicon-net') {
      return NextResponse.json(await readSiliconNet(), { headers: { 'cache-control': 'no-store' } })
    }
    const stats = await readLedgerStats({
      ...(day ? { day } : {}),
      ...(hour ? { hour } : {}),
      ...(limitDays ? { limitDays } : {}),
    })
    return NextResponse.json(stats, { headers: { 'cache-control': 'no-store' } })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 })
  }
}
