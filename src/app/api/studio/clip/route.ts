// PUT /api/studio/clip — the Studio's shrine: the clip he picked, copied into the studio folder on this machine
// (lib/studio/studio-server.ts), never anywhere else. The body is the file itself, streamed to disk (no size cap but the
// disk's: a phone clip is hundreds of MB, the media upload stops at 20 MB and holds it in memory). This machine only
// (guardAgentRoute and the page server's key), video files only, the name made safe, and it stops with a plain line
// when the disk would keep under 5 GB free (Anorak, 1 Dec). Answers { ok, path, name, size, url }.
import fs from 'node:fs'
import path from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { NextRequest, NextResponse } from 'next/server'

import { guardAgentRoute } from '@/lib/local-request-guard'
import { STUDIO_MIN_FREE_BYTES, studioClipName } from '@/lib/studio/studio'
import { freeBytes, studioDirs } from '@/lib/studio/studio-server'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })

export async function PUT(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied

  let original = ''
  try { original = decodeURIComponent(request.headers.get('x-file-name') || '') } catch { /* not a name */ }
  const type = (request.headers.get('content-type') || '').toLowerCase()
  const name = studioClipName(original)
  if (!name || (type && !type.startsWith('video/') && type !== 'application/octet-stream')) {
    return fail(415, 'Only a video file goes on the shrine (mp4, mov, m4v, webm or mkv).')
  }
  if (!request.body) return fail(400, 'No file came with the request.')

  const { clips } = studioDirs()
  await fs.promises.mkdir(clips, { recursive: true })
  const declared = Math.max(0, Number(request.headers.get('content-length')) || 0)
  const free = await freeBytes(clips).catch(() => Infinity)
  const gb = (Math.max(0, free) / 1024 ** 3).toFixed(1)
  const noRoom = () => fail(507, `Only ${gb} GB free on the disk with the Studio folder (${clips}); the Studio keeps 5 GB free. Free some space, then pick the clip again.`)
  // What may be written: checked against the declared length now, and counted as it comes (a body sent in chunks
  // declares none; Merge Goat on bf554b8c).
  const budget = free - STUDIO_MIN_FREE_BYTES
  if (declared > budget) return noRoom()

  // A free name (the same clip picked twice in one second gets -2, -3…), reserved by creating its .part file: only a
  // .part this request made is ever removed.
  const ext = path.extname(name)
  const stem = name.slice(0, name.length - ext.length)
  let kept = ''
  for (let n = 1; n <= 20 && !kept; n++) {
    const candidate = n === 1 ? name : `${stem}-${n}${ext}`
    if (fs.existsSync(path.join(clips, candidate))) continue
    try {
      await (await fs.promises.open(path.join(clips, `${candidate}.part`), 'wx')).close()
      kept = candidate
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'EEXIST') return fail(500, 'The Studio folder cannot be written; check its place in settings (studioDir).')
    }
  }
  if (!kept) return fail(409, 'Too many clips with that name at once; pick it again in a second.')
  const target = path.join(clips, kept)
  const part = `${target}.part`
  let written = 0
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      written += chunk.length
      if (written > budget) done(Object.assign(new Error('the Studio keeps 5 GB free'), { code: 'STUDIO_NO_ROOM' }))
      else done(null, chunk)
    },
  })
  try {
    await pipeline(Readable.fromWeb(request.body as import('node:stream/web').ReadableStream), meter, fs.createWriteStream(part, { flags: 'w' }))
    await fs.promises.rename(part, target)
  } catch (error) {
    await fs.promises.rm(part, { force: true }).catch(() => {})
    if ((error as NodeJS.ErrnoException)?.code === 'STUDIO_NO_ROOM') return noRoom()
    return fail(500, 'The copy stopped before the end; pick the clip again.')
  }
  const size = (await fs.promises.stat(target)).size
  return NextResponse.json({ ok: true, path: target, name: kept, size, url: `/api/studio/file/clips/${encodeURIComponent(kept)}` })
}
