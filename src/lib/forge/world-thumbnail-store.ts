import 'server-only'

import fs from 'node:fs/promises'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { isJpegBytes, isSafeWorldThumbId, LOCAL_WORLD_THUMB_MAX_BYTES } from './world-thumbnail-file'

export function worldThumbsDir(rootDir = process.cwd()): string {
  return path.resolve(rootDir, 'data', 'world-thumbs')
}

export function worldThumbPath(worldId: string, rootDir = process.cwd()): string | null {
  if (!isSafeWorldThumbId(worldId)) return null
  const dir = worldThumbsDir(rootDir)
  const filePath = path.resolve(dir, `${worldId}.jpg`)
  if (path.dirname(filePath) !== dir) return null
  return filePath
}

async function assertNotSymlinkIfPresent(target: string): Promise<boolean> {
  try {
    const st = await fs.lstat(target)
    return !st.isSymbolicLink()
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return true
    return false
  }
}

export async function readLocalWorldThumbnail(worldId: string, rootDir = process.cwd()): Promise<Buffer | null> {
  const filePath = worldThumbPath(worldId, rootDir)
  if (!filePath) return null
  try {
    const st = await fs.lstat(filePath)
    if (!st.isFile() || st.isSymbolicLink() || st.size === 0 || st.size > LOCAL_WORLD_THUMB_MAX_BYTES) return null
    const buf = await fs.readFile(filePath)
    if (buf.byteLength > LOCAL_WORLD_THUMB_MAX_BYTES || !isJpegBytes(buf)) return null
    return buf
  } catch {
    return null
  }
}

/** Removes the picture of this one world, never another file: the exact name, a plain file, in the real folder. */
export async function deleteLocalWorldThumbnail(worldId: string, rootDir = process.cwd()): Promise<boolean> {
  const filePath = worldThumbPath(worldId, rootDir)
  if (!filePath) return false
  const dir = worldThumbsDir(rootDir)
  try {
    if (!(await assertNotSymlinkIfPresent(dir))) return false
    // Windows takes "World-A.jpg" and "world-a.jpg" for the same file; two world ids may differ only in that.
    if (!(await fs.readdir(dir)).includes(path.basename(filePath))) return false
    if (!(await fs.lstat(filePath)).isFile()) return false
    await fs.unlink(filePath)
    return true
  } catch {
    return false
  }
}

export async function writeLocalWorldThumbnail(
  worldId: string,
  bytes: Uint8Array,
  rootDir = process.cwd(),
): Promise<boolean> {
  const filePath = worldThumbPath(worldId, rootDir)
  if (!filePath) return false
  if (bytes.byteLength === 0 || bytes.byteLength > LOCAL_WORLD_THUMB_MAX_BYTES || !isJpegBytes(bytes)) return false
  const dir = worldThumbsDir(rootDir)
  if (!(await assertNotSymlinkIfPresent(dir))) return false
  if (!(await assertNotSymlinkIfPresent(filePath))) return false
  await fs.mkdir(dir, { recursive: true })
  const tmpPath = path.join(dir, `.${worldId}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`)
  try {
    await fs.writeFile(tmpPath, bytes, { mode: 0o600 })
    await fs.rename(tmpPath, filePath)
    return true
  } catch {
    await fs.unlink(tmpPath).catch(() => {})
    return false
  }
}
