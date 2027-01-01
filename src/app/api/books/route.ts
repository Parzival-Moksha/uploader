// The receipts and the books: this PC's own page and agents only (local-request-guard), never a hosted Oasis.
import path from 'node:path'
import { NextResponse } from 'next/server'
import { guardAgentRoute } from '@/lib/local-request-guard'
import { SCREEN_SIDES, type ScreenSide } from '@/lib/books/books'
import { addEntry, PICTURE_MAX_BYTES, readBooks, setScreen } from '@/lib/books/books-server'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const failed = (error: unknown) => NextResponse.json({ error: error instanceof Error ? error.message : 'The book could not be read.' }, { status: 500 })
const tooLarge = (request: Request) => Number(request.headers.get('content-length') || 0) > PICTURE_MAX_BYTES * 4 / 3 + 10_000

/** What an agent runs to write one down; the page puts it into the line for the agent. */
const script = () => path.join(/*turbopackIgnore: true*/ process.cwd(), 'packages', 'oasis-agent-engine', 'scripts', 'receipt.mjs').replace(/\\/g, '/')

/** ?rev=<the one you have>: a short "nothing new" when the book has not changed. */
export async function GET(request: Request) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  try {
    const book = await readBooks()
    const same = new URL(request.url).searchParams.get('rev') === book.rev
    return NextResponse.json(same ? { rev: book.rev, same: true } : { ...book, script: script() }, { headers: { 'cache-control': 'no-store' } })
  } catch (error) { return failed(error) }
}

/** Adds one: { shop, amount, date?, vat?, category?, note?, by?, kind?: 'out' | 'in', picture?: data URL, again?: true }. */
export async function POST(request: Request) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  if (tooLarge(request)) return NextResponse.json({ error: 'The picture is larger than 8 MB.' }, { status: 413 })
  try {
    const answer = await addEntry(await request.json().catch(() => null))
    return answer.ok ? NextResponse.json(answer, { status: 201 }) : NextResponse.json(answer, { status: answer.status })
  } catch (error) { return failed(error) }
}

/** { screenAgentId?, screenSide? }: beside whom the screen in the world stands, and on which side. */
export async function PATCH(request: Request) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  const body = await request.json().catch(() => null) as { screenAgentId?: unknown; screenSide?: unknown } | null
  const id = body?.screenAgentId, side = body?.screenSide
  if (id !== undefined && id !== null && (typeof id !== 'string' || !/^[\w-]{1,80}$/.test(id))) return NextResponse.json({ error: 'screenAgentId is an agent, or null.' }, { status: 400 })
  if (side !== undefined && !SCREEN_SIDES.includes(side as ScreenSide) || id === undefined && side === undefined) return NextResponse.json({ error: 'screenSide is right, left or behind.' }, { status: 400 })
  try { await setScreen({ agentId: id as string | null | undefined, side: side as ScreenSide | undefined }); return NextResponse.json({ ok: true }) } catch (error) { return failed(error) }
}
