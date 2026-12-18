// POST /api/profile/avatar3d — save 3D avatar selection
// Accepts: { url: string, urlType: 'localPath' | 'dataURL' | 'httpURL' }
// localPath → store the path directly (gallery VRMs in public/)
// dataURL → decode base64, save to disk
// httpURL → store the URL directly

import { NextResponse } from 'next/server'
import { getRequiredOasisUserId } from '@/lib/session'
import { prisma } from '@/lib/db'
import { DEFAULT_PROFILE_AVATAR_3D_URL } from '@/lib/profile-defaults'
import { isAllowedLocalAvatarPath } from '@/lib/forge/conjured-avatar-list'
import crypto from 'crypto'
import path from 'path'
import fs from 'fs/promises'

const MAX_GLB_SIZE = 10 * 1024 * 1024 // 10MB

// Per-user in-process serializer so profile upserts, localPath custom-GLB reselections, and
// exact prior-file unlinks for the same user never interleave and leave Prisma pointing at a deleted file.
const userAvatarLocks = new Map<string, Promise<void>>()

async function withUserAvatarLock<T>(userId: string, task: () => Promise<T>): Promise<T> {
  const prev = userAvatarLocks.get(userId) ?? Promise.resolve()
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const next = prev.then(() => gate, () => gate)
  userAvatarLocks.set(userId, next)
  await prev.catch(() => {})
  try {
    return await task()
  } finally {
    release()
    if (userAvatarLocks.get(userId) === next) userAvatarLocks.delete(userId)
  }
}

function safeAvatarUserPrefix(userId: string): string {
  return userId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'user'
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Return the filename under `public/avatars/` if `avatarUrl` is this user's own custom GLB, else null. */
function ownCustomAvatarFilename(avatarUrl: string | null | undefined, userPrefix: string): string | null {
  if (typeof avatarUrl !== 'string') return null
  const clean = avatarUrl.trim().split(/[?#]/, 1)[0]
  const re = new RegExp(`^/avatars/(${escapeRegExp(userPrefix)}_3d(?:_\\d+_[a-f0-9]{8})?\\.glb)$`, 'i')
  const m = re.exec(clean)
  return m ? m[1] : null
}

const UPLOADED_AVATAR_FILENAME_RE = /_3d(?:_\d+_[a-f0-9]{8})?\.glb/i

/**
 * Normalize a pathname the same way static serving resolves it (URL dot-segment collapse,
 * slash collapse, decodeURIComponent, case-insensitive check) and classify whether its last
 * path segment names a server-managed uploaded avatar file (`*_3d*.glb`, unanchored at the end
 * so `.glb.`, `.glb `, `.glb::$DATA`, `.glb.tmp`, and any `/api/public-file/` alias are caught).
 */
function classifyUploadedAvatarPathname(rawPath: string): 'ok' | 'uploaded' | 'invalid' {
  if (!rawPath || rawPath.startsWith('//')) return 'invalid'
  let normalized: string
  try {
    normalized = new URL(rawPath, 'http://x').pathname
  } catch {
    return 'invalid'
  }
  let decoded: string
  try {
    decoded = decodeURIComponent(normalized)
  } catch {
    return 'invalid'
  }
  if (decoded.includes('\0') || decoded.includes('\\') || decoded.includes('..')) return 'invalid'
  let canonical: string
  try {
    canonical = new URL(decoded.replace(/\/+/g, '/'), 'http://x').pathname.replace(/\/+/g, '/')
  } catch {
    return 'invalid'
  }
  const lastSegment = canonical.split('/').filter(Boolean).pop() ?? ''
  return UPLOADED_AVATAR_FILENAME_RE.test(lastSegment) ? 'uploaded' : 'ok'
}

export async function POST(request: Request) {
  try {
    const userId = getRequiredOasisUserId(request)
    if (!userId) {
      return NextResponse.json({ error: 'oasis_session cookie required' }, { status: 401 })
    }

    const body = await request.json()
    const { url, urlType } = body
    const userPrefix = safeAvatarUserPrefix(userId)
    const avatarDir = path.resolve(process.cwd(), 'public', 'avatars')

    // Remove avatar — reset to the default playable body (serialized per user).
    if (urlType === 'remove') {
      return await withUserAvatarLock(userId, async () => {
        try {
          await prisma.profile.upsert({
            where: { userId: userId },
            create: { userId: userId, avatar3dUrl: DEFAULT_PROFILE_AVATAR_3D_URL },
            update: { avatar3dUrl: DEFAULT_PROFILE_AVATAR_3D_URL },
          })
        } catch (e) {
          console.error('[Avatar3D] Profile reset failed:', e)
          return NextResponse.json({ error: 'Failed to persist avatar reset' }, { status: 503 })
        }
        console.log(`[Avatar3D] Reset avatar to default`)
        return NextResponse.json({ avatar_3d_url: DEFAULT_PROFILE_AVATAR_3D_URL })
      })
    }

    if (!url || typeof url !== 'string') {
      return NextResponse.json({ error: 'Missing avatar URL' }, { status: 400 })
    }

    let avatar3dUrl: string
    let publishedFile: { avatarDir: string; finalPath: string; filename: string; userPrefix: string; byteLength: number } | null = null

    if (urlType === 'localPath') {
      // Gallery or rigged conjured selection — validate safe path and refuse server-managed upload filenames
      if (!isAllowedLocalAvatarPath(url)) {
        return NextResponse.json({ error: 'Invalid avatar path' }, { status: 400 })
      }
      if (classifyUploadedAvatarPathname(url) !== 'ok') {
        return NextResponse.json({ error: 'Uploaded avatar files cannot be selected via localPath' }, { status: 400 })
      }
      avatar3dUrl = url
      console.log(`[Avatar3D] Gallery selection: ${url} for user ${userId}`)
    } else if (urlType === 'dataURL' && url.startsWith('data:')) {
      const matches = url.match(/^data:([^;]+);base64,(.+)$/)
      if (!matches) {
        return NextResponse.json({ error: 'Invalid data URL format' }, { status: 400 })
      }

      const buffer = Buffer.from(matches[2], 'base64')
      if (buffer.length > MAX_GLB_SIZE) {
        return NextResponse.json({ error: 'Avatar too large (max 10MB)' }, { status: 400 })
      }

      await fs.mkdir(avatarDir, { recursive: true })

      // Publish under a fresh immutable filename BEFORE changing Prisma so:
      // 1) A publish/rename failure never mutates Prisma or overwrites the user's previous GLB.
      // 2) A subsequent Prisma failure unlinks only this unpublished fresh file, leaving prior disk + DB intact.
      // 3) Repeat saves get unique URLs that never collide with 1-year immutable HTTP caching.
      const nonce = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`
      const filename = `${userPrefix}_3d_${nonce}.glb`
      const finalPath = path.resolve(avatarDir, filename)
      const tmpPath = path.resolve(avatarDir, `${filename}.tmp`)
      if (!finalPath.startsWith(avatarDir + path.sep) || !tmpPath.startsWith(avatarDir + path.sep)) {
        return NextResponse.json({ error: 'Invalid avatar target path' }, { status: 400 })
      }

      try {
        await fs.writeFile(tmpPath, buffer)
        await fs.rename(tmpPath, finalPath)
      } catch (e) {
        await fs.unlink(tmpPath).catch(() => {})
        await fs.unlink(finalPath).catch(() => {})
        console.error('[Avatar3D] Failed to publish avatar GLB:', e)
        return NextResponse.json({ error: 'Failed to write avatar file' }, { status: 503 })
      }

      publishedFile = { avatarDir, finalPath, filename, userPrefix, byteLength: buffer.length }
      avatar3dUrl = `/avatars/${filename}`
    } else if (url.startsWith('https://')) {
      let parsedUrl: URL
      try {
        parsedUrl = new URL(url)
      } catch {
        return NextResponse.json({ error: 'Invalid https avatar URL' }, { status: 400 })
      }
      if (parsedUrl.protocol !== 'https:' || classifyUploadedAvatarPathname(parsedUrl.pathname) !== 'ok') {
        return NextResponse.json({ error: 'Uploaded avatar paths cannot be selected via https URL' }, { status: 400 })
      }
      avatar3dUrl = url.slice(0, 2000)
    } else {
      return NextResponse.json({ error: 'Invalid avatar URL type' }, { status: 400 })
    }

    // Serialize DB commit + exact prior-file cleanup per user so overlapping mutations never interleave.
    return await withUserAvatarLock(userId, async () => {
      const prevProfile = publishedFile
        ? await prisma.profile.findUnique({ where: { userId }, select: { avatar3dUrl: true } }).catch(() => null)
        : null

      // Persist to Profile; on DB failure unlink the freshly published unpublished GLB and return 503.
      try {
        await prisma.profile.upsert({
          where: { userId: userId },
          create: { userId: userId, avatar3dUrl },
          update: { avatar3dUrl },
        })
      } catch (e) {
        if (publishedFile) {
          await fs.unlink(publishedFile.finalPath).catch(() => {})
        }
        console.error('[Avatar3D] Profile update failed:', e)
        return NextResponse.json({ error: 'Failed to persist avatar selection' }, { status: 503 })
      }

      if (publishedFile) {
        // Unlink ONLY the exact earlier file read from this user's profile (while still holding the
        // per-user lock so no concurrent localPath reselection can race this unlink).
        const prevFilename = ownCustomAvatarFilename(prevProfile?.avatar3dUrl, publishedFile.userPrefix)
        if (prevFilename && prevFilename !== publishedFile.filename) {
          const prevPath = path.resolve(publishedFile.avatarDir, prevFilename)
          if (prevPath.startsWith(publishedFile.avatarDir + path.sep)) {
            await fs.unlink(prevPath).catch(() => {})
          }
        }
        console.log(`[Avatar3D] Saved ${publishedFile.filename} (${(publishedFile.byteLength / 1024).toFixed(0)}KB)`)
      }

      return NextResponse.json({ avatar_3d_url: avatar3dUrl })
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error('[Avatar3D] Error:', msg)
    return NextResponse.json({ error: 'Failed to save 3D avatar' }, { status: 500 })
  }
}
