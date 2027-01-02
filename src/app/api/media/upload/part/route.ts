// /api/media/upload/part: a big video on his own Oasis, piece by piece, each put behind the last in public/images.
// The whole-file route (../route.ts) holds a file in memory twice, which is why it stops at 20 MB.

import { appendFile, mkdir, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { NextRequest, NextResponse } from 'next/server'

import { isHostedBuild } from '@/lib/hosted-build'
import { OWN_VIDEO_MAX_BYTES, UPLOAD_PIECE_BYTES } from '@/lib/media/upload-limits'

export const runtime = 'nodejs'

const VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.mov', '.m4v', '.ogv'])
/** An unfinished upload this old was given up: the page was closed in the middle. */
const STALE_MS = 24 * 60 * 60 * 1000
const PART = /^\.upload-[0-9a-f]{32}\.part$/

const refuse = (error: string, status: number) => NextResponse.json({ error }, { status })

async function clearStale(dir: string): Promise<void> {
  for (const name of await readdir(dir)) {
    if (!PART.test(name)) continue
    const file = path.join(dir, name)
    const info = await stat(file).catch(() => null)
    if (info && Date.now() - info.mtimeMs > STALE_MS) await unlink(file).catch(() => undefined)
  }
}

export async function POST(request: NextRequest) {
  // The deployed Oasis takes uploads at its doorman only (scripts/demo/uploads.mjs).
  if (isHostedBuild() || process.env.OASIS_MODE === 'hosted') return refuse('Not found', 404)
  const id = request.headers.get('x-upload-id') ?? ''
  const at = Number(request.headers.get('x-upload-at'))
  const size = Number(request.headers.get('x-upload-size'))
  if (!/^[0-9a-f]{32}$/.test(id) || !Number.isSafeInteger(at) || at < 0 || !Number.isSafeInteger(size) || size <= 0) return refuse('Upload failed', 400)
  if (size > OWN_VIDEO_MAX_BYTES) return refuse(`A video can be up to ${OWN_VIDEO_MAX_BYTES / 1024 / 1024} MB.`, 413)
  let name = ''
  try { name = decodeURIComponent(request.headers.get('x-upload-name') ?? '') } catch { /* a name that does not read has no extension */ }
  const extension = path.extname(name).toLowerCase() || '.mp4'
  if (!VIDEO_EXTENSIONS.has(extension)) return refuse(`Unsupported type: ${extension}`, 400)
  try {
    const piece = Buffer.from(await request.arrayBuffer())
    if (piece.length === 0 || piece.length > UPLOAD_PIECE_BYTES || at + piece.length > size) return refuse('Upload failed', 400)
    const dir = path.join(process.cwd(), 'public', 'images')
    const part = path.join(dir, `.upload-${id}.part`)
    if (at === 0) {
      await mkdir(dir, { recursive: true })
      await clearStale(dir)
      await writeFile(part, piece, { flag: 'wx' })
    } else {
      const soFar = await stat(part).catch(() => null)
      if (!soFar || soFar.size !== at) return refuse('The upload lost its place. Try it again.', 409)
      await appendFile(part, piece)
    }
    if (at + piece.length < size) return NextResponse.json({ at: at + piece.length })
    const saved = `vid-${Date.now()}-${id.slice(0, 6)}${extension}`
    await rename(part, path.join(dir, saved))
    return NextResponse.json({ url: `/images/${saved}`, name, size, mediaType: 'video' })
  } catch (error) {
    console.error('[Media:Upload] A piece of a video failed:', error)
    return refuse((error as NodeJS.ErrnoException)?.code === 'ENOSPC' ? 'The disk is full.' : 'Upload failed', 500)
  }
}
