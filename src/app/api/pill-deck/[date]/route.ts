// ░▒▓ THE 3D PILL DECK — the cards of one Daily Pill issue, for the world "ASI Pill <date>" ▓▒░
// Local only (checkAgentRequest: this machine's own page, never the hosted Oasis or another site): the cards carry the
// full scraped texts of the day's articles, which are never published. lib/pill-deck/deck-server.ts reads the files.

import { NextResponse } from 'next/server'
import { checkAgentRequest } from '@/lib/local-request-guard'
import { readPillDeck } from '@/lib/pill-deck/deck-server'

export const dynamic = 'force-dynamic'

export async function GET(request: Request, { params }: { params: { date: string } }) {
  const denied = checkAgentRequest(request)
  if (denied) return NextResponse.json({ error: denied.error }, { status: denied.status })
  const deck = await readPillDeck(params.date)
  if (!deck) return NextResponse.json({ error: 'No Daily Pill issue for that date on this machine.' }, { status: 404 })
  return NextResponse.json(deck, { headers: { 'Cache-Control': 'no-store' } })
}
