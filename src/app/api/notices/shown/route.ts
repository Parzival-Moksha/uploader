// /api/notices/shown — the last fifty notices the owner's page showed him, newest first, each with its time, tone,
// sender and words (Anorak, 3 Dec: so that when he says 'I got a weird notice', an agent can look). The page posts each
// notice as it shows it (components/forge/GlobalNotice.tsx); hints are not notices and never come here.
// GET -> { notices: [...] }; POST { message, tone, from, at } -> kept. In data/notices-shown.local.json (git-ignored;
// OASIS_NOTICES_SHOWN_FILE overrides): agents may read the file or the route. Local requests only.

import { promises as fs } from 'node:fs'
import path from 'node:path'
import { NextRequest, NextResponse } from 'next/server'

import { guardAgentRoute } from '@/lib/local-request-guard'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const MAX = 50
const file = () => process.env.OASIS_NOTICES_SHOWN_FILE || path.join(process.cwd(), 'data', 'notices-shown.local.json')

interface Shown { at: number; tone: 'info' | 'warn' | 'error'; from: string; message: string; sticky?: boolean }

async function read(): Promise<Shown[]> {
  try {
    const data = JSON.parse(await fs.readFile(file(), 'utf8')) as { notices?: unknown }
    return Array.isArray(data.notices) ? (data.notices as Shown[]) : []
  } catch {
    return []
  }
}

export async function GET(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  return NextResponse.json({ notices: await read() })
}

export async function POST(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  const text = await request.text()
  if (text.length > 8_000) return NextResponse.json({ error: 'too large' }, { status: 413 })
  let body: Record<string, unknown>
  try { body = JSON.parse(text) } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 }) }
  const message = typeof body.message === 'string' ? body.message.trim().slice(0, 2000) : ''
  if (!message) return NextResponse.json({ error: 'a notice has words' }, { status: 400 })
  const tone = body.tone === 'error' || body.tone === 'info' ? body.tone : 'warn'
  const entry: Shown = {
    at: typeof body.at === 'number' && Number.isFinite(body.at) ? body.at : Date.now(),
    tone,
    from: typeof body.from === 'string' ? body.from.slice(0, 80) : '',
    message,
    ...(body.sticky === true ? { sticky: true } : {}),
  }
  const notices = [entry, ...(await read())].slice(0, MAX)
  const target = file()
  await fs.mkdir(path.dirname(target), { recursive: true })
  const temp = `${target}.${process.pid}.${Date.now()}.tmp`
  await fs.writeFile(temp, `${JSON.stringify({ notices }, null, 1)}\n`, 'utf8')
  await fs.rename(temp, target)
  return NextResponse.json({ ok: true })
}
