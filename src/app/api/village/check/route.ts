// /api/village/check — the village's start-up check (components/village/village-check.ts): which villagers the owner's
// page draws in the world he is in, and why the others are not there. GET -> the last report (or {}); POST -> keep it.
// Kept in data/village-check.local.json (git-ignored; OASIS_VILLAGE_CHECK_FILE overrides), so agents can read it.
// Local requests only.

import { promises as fs } from 'node:fs'
import path from 'node:path'
import { NextRequest, NextResponse } from 'next/server'

import { guardAgentRoute } from '@/lib/local-request-guard'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const file = () => process.env.OASIS_VILLAGE_CHECK_FILE || path.join(process.cwd(), 'data', 'village-check.local.json')

export async function GET(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  try {
    return NextResponse.json(JSON.parse(await fs.readFile(file(), 'utf8')))
  } catch {
    return NextResponse.json({})
  }
}

export async function POST(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  const text = await request.text()
  if (text.length > 64_000) return NextResponse.json({ error: 'too large' }, { status: 413 })
  let report: unknown
  try { report = JSON.parse(text) } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 }) }
  if (!report || typeof report !== 'object' || !Array.isArray((report as { villagers?: unknown }).villagers)) {
    return NextResponse.json({ error: 'a report has villagers' }, { status: 400 })
  }
  const target = file()
  await fs.mkdir(path.dirname(target), { recursive: true })
  const temp = `${target}.${process.pid}.${Date.now()}.tmp`
  await fs.writeFile(temp, `${JSON.stringify(report, null, 1)}\n`, 'utf8')
  await fs.rename(temp, target)
  return NextResponse.json({ ok: true })
}
