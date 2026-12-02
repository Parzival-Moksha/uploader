// /api/studio/file/<clips|results>/<name> — a clip picked at the Studio's shrine, or a video Tyler finished, from the
// studio folder on this machine (lib/studio/studio-server.ts), so the world's screen can play it; in results also
// the thumbnails Tyler made beside it (<job>-thumb.jpg). One plain file name
// of the Studio's shape, never a path outside the folder. This machine only. HEAD, and single byte ranges (206) so the
// video seeks. (The same serving as /api/village/mission-media.)
import fs from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { NextRequest } from 'next/server'

import { guardAgentRoute } from '@/lib/local-request-guard'
import { studioFile } from '@/lib/studio/studio-server'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const TYPES: Record<string, string> = {
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska',
  // Tyler's thumbnails, results only (lib/studio/studio.ts isStudioResultName)
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
}

function notFound(): Response {
  return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } })
}

async function serve(request: NextRequest, kind: string, name: string, head: boolean): Promise<Response> {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  const file = studioFile(kind, name)
  if (!file) return notFound()
  const stat = fs.statSync(file)
  const headers: Record<string, string> = {
    'content-type': TYPES[path.extname(file).slice(1).toLowerCase()] || 'application/octet-stream',
    'accept-ranges': 'bytes',
    'cache-control': 'private, max-age=0, must-revalidate',
    'last-modified': stat.mtime.toUTCString(),
    'x-content-type-options': 'nosniff',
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

export async function GET(request: NextRequest, { params }: { params: { kind: string; name: string } }) {
  return serve(request, params.kind, params.name, false)
}

export async function HEAD(request: NextRequest, { params }: { params: { kind: string; name: string } }) {
  return serve(request, params.kind, params.name, true)
}
