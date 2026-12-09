// /api/village/valor — Mindcraft: the valor multiplier of a mission (0..3, default 1). GET the book; POST {mission, valor}
// from the owner's page. An agent's own lowering comes through the engine (me.mjs valor, commands.valor), not this route.
import { NextRequest, NextResponse } from 'next/server'
import { guardAgentRoute } from '@/lib/local-request-guard'
import { isAutomationRequest } from '@/lib/village/work-vow'
import { fromOasisPage } from '@/lib/village/own-mission'
import { readValor, setValor } from '@/lib/mission-valor-server'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  const book = await readValor()
  return NextResponse.json({ current: book.current })
}

export async function POST(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  const body = await request.json().catch(() => null) as { mission?: unknown; valor?: unknown; why?: unknown } | null
  if (isAutomationRequest(request.headers.get('user-agent'), body)) return NextResponse.json({ error: 'automated pages cannot set valor' }, { status: 403 })
  // Only the owner's page sets valor here (it sends its own Origin); an agent's own lowering goes through the engine.
  if (!fromOasisPage(request.headers.get('origin'), request.headers.get('host'))) return NextResponse.json({ error: "valor is set from the owner's page" }, { status: 403 })
  if (typeof body?.mission !== 'string' || typeof body.valor !== 'number') return NextResponse.json({ error: 'mission and valor are required' }, { status: 400 })
  const result = await setValor({ mission: body.mission, by: 'owner', target: 'owner', valor: body.valor, why: typeof body.why === 'string' ? body.why : undefined })
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 })
  return NextResponse.json({ ok: true, current: result.book.current })
}
