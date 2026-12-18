// /api/village/company — Company Mindcraft: this Oasis's card and the team's day (Debugger, 18 Dec, IMPLOA).
//   GET   { me, day, card, teammates, board: { day, users, agents, leaderboard } }
//         card: { v: 1, user, day, carbonMin, agents: [{ name, owner, grossSec, netSec, tokens }] }; names and numbers only.
//   POST  { me: "Levi" }  this Oasis's person
//         { card: <a teammate's card, JSON text or object> }  add or replace that person's card for its day
//         { remove: { user, day } }  drop a teammate's card
// Local requests only (like /api/village/work): 404 on the hosted Oasis, refused from other machines.

import { NextRequest, NextResponse } from 'next/server'

import { guardAgentRoute } from '@/lib/local-request-guard'
import { companyState, editCompany, type CompanyEdit } from '@/lib/company-mindcraft-server'
import { COMPANY_CARD_MAX_CHARS } from '@/lib/village/company-mindcraft'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  try {
    return NextResponse.json(await companyState())
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  const text = await request.text().catch(() => '')
  if (text.length > COMPANY_CARD_MAX_CHARS + 1000) return NextResponse.json({ error: 'Too long.' }, { status: 413 })
  let body: unknown
  try { body = JSON.parse(text) } catch { return NextResponse.json({ error: 'Send JSON.' }, { status: 400 }) }
  if (!body || typeof body !== 'object' || !(('me' in body) || ('card' in body) || ('remove' in body))) {
    return NextResponse.json({ error: 'Send { me }, { card } or { remove: { user, day } }.' }, { status: 400 })
  }
  try {
    const result = await editCompany(body as CompanyEdit)
    if (result.error) return NextResponse.json({ error: result.error }, { status: 400 })
    return NextResponse.json(result.state)
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 })
  }
}
