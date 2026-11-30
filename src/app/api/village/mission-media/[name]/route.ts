// /api/village/mission-media/<name> — the media a mission file embeds by ../media/<name> (src/lib/village/mission-media.ts):
// pictures, sounds, videos and listening pages from the brain's docs/media, next to the questions folder
// (OASIS_MISSION_MEDIA_DIR overrides). Local requests only, like the questions route. One plain file name, never a
// folder or a path outside it. An HTML page opens sandboxed (scripts run, never with the Oasis's origin and key: the
// same header as /api/public-file), and the card frames it with a sandbox of its own. HEAD, and single byte ranges
// (206) so a long track seeks.
import fs from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { NextRequest } from 'next/server'
import { guardAgentRoute } from '@/lib/local-request-guard'
import { PUBLIC_FILE_CSP } from '@/lib/public-file'
import { questionsDir } from '@/lib/village/carbon-server'
import { isMissionMediaName } from '@/lib/village/mission-media'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const TYPES: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', avif: 'image/avif',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', m4a: 'audio/mp4', opus: 'audio/ogg', flac: 'audio/flac',
  mp4: 'video/mp4', webm: 'video/webm', m4v: 'video/mp4', mov: 'video/quicktime',
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', pdf: 'application/pdf', txt: 'text/plain; charset=utf-8', md: 'text/markdown; charset=utf-8', json: 'application/json',
}

function missionMediaDir(): string {
  return process.env.OASIS_MISSION_MEDIA_DIR || path.join(path.dirname(questionsDir()), 'media')
}

function notFound(): Response {
  return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } })
}

function fileFor(raw: string): string | null {
  let name = raw
  try { name = decodeURIComponent(raw) } catch { return null }
  if (!isMissionMediaName(name)) return null
  const base = path.resolve(missionMediaDir())
  const target = path.resolve(base, name)
  if (path.dirname(target) !== base) return null
  try { return fs.statSync(target).isFile() ? target : null } catch { return null }
}

async function serve(request: NextRequest, name: string, head: boolean): Promise<Response> {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  const file = fileFor(name)
  if (!file) return notFound()
  const stat = fs.statSync(file)
  const headers: Record<string, string> = {
    'content-type': TYPES[path.extname(file).slice(1).toLowerCase()] || 'application/octet-stream',
    'accept-ranges': 'bytes',
    'cache-control': 'private, max-age=0, must-revalidate',
    'last-modified': stat.mtime.toUTCString(),
    'x-content-type-options': 'nosniff',
    'content-security-policy': PUBLIC_FILE_CSP,
  }
  const range = request.headers.get('range')
  const m = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null
  if (range && m && (m[1] || m[2])) {
    const start = m[1] ? Number(m[1]) : Math.max(0, stat.size - Number(m[2]))
    const end = m[1] && m[2] ? Math.min(Number(m[2]), stat.size - 1) : stat.size - 1
    if (start >= stat.size || start > end) return new Response(null, { status: 416, headers: { ...headers, 'content-range': `bytes */${stat.size}` } })
    const body = head ? null : (Readable.toWeb(fs.createReadStream(file, { start, end })) as unknown as ReadableStream)
    return new Response(body, { status: 206, headers: { ...headers, 'content-range': `bytes ${start}-${end}/${stat.size}`, 'content-length': String(end - start + 1) } })
  }
  const body = head ? null : (Readable.toWeb(fs.createReadStream(file)) as unknown as ReadableStream)
  return new Response(body, { status: 200, headers: { ...headers, 'content-length': String(stat.size) } })
}

export async function GET(request: NextRequest, { params }: { params: { name: string } }) {
  return serve(request, params.name, false)
}

export async function HEAD(request: NextRequest, { params }: { params: { name: string } }) {
  return serve(request, params.name, true)
}
