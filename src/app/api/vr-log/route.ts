// POST /api/vr-log — the page's VR-entry log lines, appended to logs/vr-session.log (Perf, 5 Dec: the owner's first real VR
// entries went black and Chrome called the page dead; Meta's log shows ~23 s before Chrome's first XR frame, and he asked
// "let's find the error... start some logging"). Local Oasis only: the deployed Oasis refuses it.
// Body: { lines: Array<{ t: number; wall: string; step: string; data?: unknown }> } (src/lib/vr-log.ts batches them).

import { NextResponse } from 'next/server'
import fs from 'node:fs'
import path from 'node:path'

import { isHostedOasis } from '@/lib/oasis-profile'

export const runtime = 'nodejs'

const LOG_FILE = path.join(process.cwd(), 'logs', 'vr-session.log')
/** The file is cut back to its newest half past this size. */
const MAX_BYTES = 4 * 1024 * 1024
const MAX_LINES = 500

export async function POST(request: Request) {
  if (isHostedOasis()) return NextResponse.json({ error: 'local Oasis only' }, { status: 404 })
  // Only the Oasis page itself (Merge Goat, 5 Dec): any site he visits could POST text/plain here cross-site with no
  // preflight. A JSON content type forces a preflight on a cross-site fetch, and the Origin must be this host or absent.
  if (!sameOrigin(request)) return NextResponse.json({ error: 'origin' }, { status: 403 })
  if (!(request.headers.get('content-type') || '').toLowerCase().startsWith('application/json')) {
    return NextResponse.json({ error: 'application/json only' }, { status: 415 })
  }
  let body: { lines?: unknown }
  try { body = await request.json() } catch { return NextResponse.json({ error: 'json' }, { status: 400 }) }
  const lines = Array.isArray(body.lines) ? body.lines.slice(0, MAX_LINES) : []
  if (!lines.length) return NextResponse.json({ ok: true, written: 0 })
  const text = lines.map(line => {
    const l = (line && typeof line === 'object' ? line : {}) as { t?: unknown; wall?: unknown; step?: unknown; data?: unknown }
    const t = typeof l.t === 'number' ? l.t.toFixed(0).padStart(7) : '      ?'
    const wall = typeof l.wall === 'string' ? oneLine(l.wall).slice(0, 30) : new Date().toISOString()
    const step = oneLine(String(l.step ?? '?')).slice(0, 80)
    const data = l.data === undefined ? '' : ' ' + JSON.stringify(l.data).slice(0, 2000)
    return `${wall} +${t} ms ${step}${data}\n`
  }).join('')
  try {
    fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true })
    try {
      if (fs.statSync(LOG_FILE).size > MAX_BYTES) {
        const old = fs.readFileSync(LOG_FILE, 'utf8')
        fs.writeFileSync(LOG_FILE, old.slice(Math.floor(old.length / 2)))
      }
    } catch { /* no file yet */ }
    fs.appendFileSync(LOG_FILE, text)
  } catch (error) {
    return NextResponse.json({ error: String((error as Error)?.message || error) }, { status: 500 })
  }
  return NextResponse.json({ ok: true, written: lines.length })
}

/** No line breaks in a field: a step cannot forge a second line (JSON.stringify already escapes them in data). */
function oneLine(text: string): string {
  return text.replace(/[\r\n\u2028\u2029]+/g, ' ')
}

/** The request comes from this host's own page (or from no page at all, e.g. curl). */
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin')
  if (!origin) return true
  try { return new URL(origin).host === (request.headers.get('host') || new URL(request.url).host) } catch { return false }
}
