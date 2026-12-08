// PUT /api/studio/clip — the Studio's shrine: the clip he picked, copied into the studio folder on this machine
// (lib/studio/studio-server.ts), never anywhere else. The body is the file itself, streamed to disk (no size cap but the
// disk's: a phone clip is hundreds of MB, the media upload stops at 20 MB and holds it in memory). This machine only
// (guardAgentRoute and the page server's key), video files only, the name made safe, and it stops with a plain line
// when the disk would keep under 5 GB free (Anorak, 1 Dec). Answers { ok, path, name, size, url }.
//
// IN PIECES (Hustler 8 Dec, the eighth's 30-minute take: 4.8 GB never got in, the button hung at 100%): the page server's
// middleware (the local key, the origin check) runs on this route, and a request body that passes through it reaches the
// route as ONE buffer, which cannot pass 2 GB (ERR_OUT_OF_RANGE in the write; 2 GB is about 12 minutes of his recording).
// So the page sends the clip in pieces (studio-client.ts, STUDIO_PIECE_BYTES), each its own request through the same
// middleware, appended to the same .part:
//   the first:  x-upload-total (the whole file's bytes), x-upload-offset 0: the name and its .part reserved, the room
//               checked against the whole file; answers { ok, more: true, id, received } until the last piece
//   the others: x-upload-id (the name the first one answered), x-upload-offset = the bytes the .part holds already
//               (anything else: 409 with what it holds); the room checked against what is still to come
//   the last:   the .part becomes the clip; the usual answer
// A piece over STUDIO_PIECE_MAX is refused. A piece that fails drops the .part (the page shows the line and starts again).
// DELETE with x-upload-id: the page dropping a copy it stopped (only that .part, never a kept clip).
// A request with no x-upload-total is the whole file in one body, as before (under 2 GB).
import fs from 'node:fs'
import path from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { NextRequest, NextResponse } from 'next/server'

import { guardAgentRoute } from '@/lib/local-request-guard'
import { STUDIO_MIN_FREE_BYTES, STUDIO_PIECE_MAX, isStudioFileName, studioClipName } from '@/lib/studio/studio'
import { freeBytes, studioDirs } from '@/lib/studio/studio-server'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const fail = (status: number, error: string, extra: Record<string, unknown> = {}) => NextResponse.json({ ok: false, error, ...extra }, { status })
const STOPPED = 'The copy stopped before the end; pick the clip again.'

/** A whole number of bytes from a header, or null (absent, negative, not a number). */
function bytesHeader(request: NextRequest, name: string): number | null {
  const raw = request.headers.get(name)
  if (raw === null || !/^\d{1,16}$/.test(raw.trim())) return null
  return Number(raw.trim())
}

/** The body into `file` (flags 'w' or 'a'), counted: at most `cap` bytes, else STUDIO_NO_ROOM / STUDIO_TOO_BIG. */
async function writeBody(request: NextRequest, file: string, flags: 'w' | 'a', cap: number, capCode: string): Promise<number> {
  let written = 0
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      written += chunk.length
      if (written > cap) done(Object.assign(new Error(capCode), { code: capCode }))
      else done(null, chunk)
    },
  })
  await pipeline(Readable.fromWeb(request.body as import('node:stream/web').ReadableStream), meter, fs.createWriteStream(file, { flags }))
  return written
}

/** A copy untouched this long was left behind (a 128 MiB piece takes seconds; a stalled one ends at 10 minutes). */
const STALE_PART_MS = 6 * 60 * 60 * 1000

/** Removes `<clip name>.part` files in the clips folder untouched for STALE_PART_MS; only that shape, only files. */
async function sweepStaleParts(clips: string, now = Date.now()): Promise<number> {
  let removed = 0
  const entries = await fs.promises.readdir(clips, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.part') || !isStudioFileName(entry.name.slice(0, -5))) continue
    const full = path.join(clips, entry.name)
    const stat = await fs.promises.lstat(full).catch(() => null)
    if (!stat?.isFile() || now - stat.mtimeMs < STALE_PART_MS) continue
    await fs.promises.rm(full, { force: true }).then(() => { removed++ }, () => {})
  }
  return removed
}

function kept(clips: string, name: string, size: number) {
  return NextResponse.json({ ok: true, path: path.join(clips, name), name, size, url: `/api/studio/file/clips/${encodeURIComponent(name)}` })
}

export async function PUT(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied

  let original = ''
  try { original = decodeURIComponent(request.headers.get('x-file-name') || '') } catch { /* not a name */ }
  const type = (request.headers.get('content-type') || '').toLowerCase()
  if (type && !type.startsWith('video/') && type !== 'application/octet-stream') {
    return fail(415, 'Only a video file goes on the shrine (mp4, mov, m4v, webm or mkv).')
  }
  if (!request.body) return fail(400, 'No file came with the request.')

  const { clips } = studioDirs()
  await fs.promises.mkdir(clips, { recursive: true })
  // A new copy (the whole file or its first piece) first clears the copies left behind: a browser closed mid-copy leaves
  // its .part, and a 4.8 GB one would count against the 5 GB floor and refuse his next pick for room he cannot see
  // (Merge Goat on 6fade9d2). Before the room is measured, so what it frees counts.
  if (!(Number(request.headers.get('x-upload-offset')) > 0)) await sweepStaleParts(clips)
  const declared = Math.max(0, Number(request.headers.get('content-length')) || 0)
  const free = await freeBytes(clips).catch(() => Infinity)
  const gb = (Math.max(0, free) / 1024 ** 3).toFixed(1)
  const noRoom = () => fail(507, `Only ${gb} GB free on the disk with the Studio folder (${clips}); the Studio keeps 5 GB free. Free some space, then pick the clip again.`)
  const budget = free - STUDIO_MIN_FREE_BYTES

  const total = bytesHeader(request, 'x-upload-total')
  const offset = bytesHeader(request, 'x-upload-offset')
  const id = request.headers.get('x-upload-id') || ''
  const pieces = total !== null

  if (pieces) {
    if (offset === null || offset > total) return fail(400, 'A piece of the clip came without its place in the file.')
    if (declared > STUDIO_PIECE_MAX) return fail(413, 'A piece of the clip was too big; reload the page and pick the clip again.')
    if (total - offset > budget) return noRoom()
  } else if (declared > budget) {
    return noRoom()
  }

  // A LATER PIECE: appended to the .part the first one reserved, only where it ends
  if (pieces && offset! > 0) {
    if (!isStudioFileName(id)) return fail(400, 'A piece of the clip came without its copy.')
    const target = path.join(clips, id)
    const part = `${target}.part`
    const held = await fs.promises.stat(part).then((s) => s.size, () => -1)
    if (held < 0) return fail(409, STOPPED)
    if (held !== offset) return fail(409, STOPPED, { received: held })
    try {
      await writeBody(request, part, 'a', Math.min(STUDIO_PIECE_MAX, total - offset!, budget), 'STUDIO_PIECE')
    } catch (error) {
      await fs.promises.rm(part, { force: true }).catch(() => {})
      if ((error as NodeJS.ErrnoException)?.code === 'STUDIO_PIECE' && total - offset! > budget) return noRoom()
      return fail(500, STOPPED)
    }
    const size = (await fs.promises.stat(part)).size
    if (size < total) return NextResponse.json({ ok: true, more: true, id, received: size })
    if (size > total) { await fs.promises.rm(part, { force: true }).catch(() => {}); return fail(500, STOPPED) }
    await fs.promises.rename(part, target)
    return kept(clips, id, size)
  }

  // THE WHOLE FILE, OR ITS FIRST PIECE: a free name (the same clip picked twice in one second gets -2, -3…), reserved by
  // creating its .part file: only a .part this request made is ever removed.
  const name = studioClipName(original)
  if (!name) return fail(415, 'Only a video file goes on the shrine (mp4, mov, m4v, webm or mkv).')
  const ext = path.extname(name)
  const stem = name.slice(0, name.length - ext.length)
  let chosen = ''
  for (let n = 1; n <= 20 && !chosen; n++) {
    const candidate = n === 1 ? name : `${stem}-${n}${ext}`
    if (fs.existsSync(path.join(clips, candidate))) continue
    try {
      await (await fs.promises.open(path.join(clips, `${candidate}.part`), 'wx')).close()
      chosen = candidate
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'EEXIST') return fail(500, 'The Studio folder cannot be written; check its place in settings (studioDir).')
    }
  }
  if (!chosen) return fail(409, 'Too many clips with that name at once; pick it again in a second.')
  const target = path.join(clips, chosen)
  const part = `${target}.part`
  // What may be written: checked against the declared length above, and counted as it comes (a body sent in chunks
  // declares none; Merge Goat on bf554b8c); a first piece also at most a piece and at most the whole file.
  const cap = pieces ? Math.min(STUDIO_PIECE_MAX, total!, budget) : budget
  try {
    await writeBody(request, part, 'w', cap, pieces ? 'STUDIO_PIECE' : 'STUDIO_NO_ROOM')
  } catch (error) {
    await fs.promises.rm(part, { force: true }).catch(() => {})
    const code = (error as NodeJS.ErrnoException)?.code
    if (code === 'STUDIO_NO_ROOM' || (code === 'STUDIO_PIECE' && total! > budget)) return noRoom()
    return fail(500, STOPPED)
  }
  const size = (await fs.promises.stat(part)).size
  if (pieces && size < total!) return NextResponse.json({ ok: true, more: true, id: chosen, received: size })
  if (pieces && size > total!) { await fs.promises.rm(part, { force: true }).catch(() => {}); return fail(500, STOPPED) }
  await fs.promises.rename(part, target)
  return kept(clips, chosen, size)
}

/** The page dropping a copy it stopped: only `<id>.part`, never a kept clip. */
export async function DELETE(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  const id = request.headers.get('x-upload-id') || ''
  if (!isStudioFileName(id)) return fail(400, 'No copy named.')
  const { clips } = studioDirs()
  await fs.promises.rm(path.join(clips, `${id}.part`), { force: true }).catch(() => {})
  return NextResponse.json({ ok: true })
}
