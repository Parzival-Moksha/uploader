// ░▒▓ CRASH-SAFE ATOMIC WRITE — write temp, flush to disk (fsync), then rename ▓▒░
// Power loss during a plain `writeFile(temp) + rename(temp, target)` on NTFS/ext4 can leave the
// renamed file at its full length filled with 0x00 bytes because the directory metadata committed
// before the file's data blocks reached the disk (29 Dec 2026: data/work-vow.local.json).
// Opening a unique sibling temp file, writing all bytes, calling `fh.sync()` before `fh.close()`,
// and then renaming with Windows transient-lock retries guarantees the old file stays intact until
// the new bytes are durable on disk.

import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'

export interface AtomicWriteFs {
  mkdir: typeof fs.mkdir
  open?: typeof fs.open
  writeFile?: typeof fs.writeFile
  rename: typeof fs.rename
  unlink: typeof fs.unlink
}

export interface AtomicWriteOptions {
  /** File mode applied to the temp file before rename (e.g. 0o600 for secrets). */
  mode?: number
  /** Maximum retries on transient Windows rename locks (EPERM / EBUSY / EACCES). Default 4. */
  retries?: number
  /** Base retry delay in ms (multiplied by attempt + 1). Default 40. */
  retryDelayMs?: number
  /** Optional fs/promises adapter (used when a caller shares a module-level fs/promises mock). */
  ops?: AtomicWriteFs
}

const TRANSIENT_RENAME_CODES = new Set(['EPERM', 'EBUSY', 'EACCES'])

function resolveOpen(io: AtomicWriteFs): typeof fs.open | null {
  try {
    return typeof io.open === 'function' ? io.open : null
  } catch {
    return null
  }
}

/** Rename `from` onto `to`, retrying transient Windows reader locks before giving up. */
export async function renameWithRetry(
  from: string,
  to: string,
  retries = 4,
  retryDelayMs = 40,
  io: Pick<AtomicWriteFs, 'rename'> = fs,
): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await io.rename(from, to)
      return
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (attempt >= retries || !code || !TRANSIENT_RENAME_CODES.has(code)) {
        throw error
      }
      await new Promise(resolve => setTimeout(resolve, retryDelayMs * (attempt + 1)))
    }
  }
}

/**
 * Write `content` to a unique sibling temp file, flush it to disk (`fsync`), and close it,
 * returning the durable temp file path without renaming it yet.
 */
export async function writeDurableTempFile(
  target: string,
  content: string | Uint8Array,
  options: Pick<AtomicWriteOptions, 'mode' | 'ops'> = {},
): Promise<string> {
  const io: AtomicWriteFs = options.ops ?? fs
  const dir = path.dirname(target)
  await io.mkdir(dir, { recursive: true })
  const temp = `${target}.${process.pid}.${randomUUID()}.tmp`
  const openFn = resolveOpen(io)
  let fh: fs.FileHandle | null = null
  try {
    if (openFn) {
      fh = await openFn(temp, 'wx', options.mode)
      if (typeof content === 'string') {
        await fh.writeFile(content, 'utf8')
      } else {
        await fh.writeFile(content)
      }
      await fh.sync()
      await fh.close()
      fh = null
    } else if (io.writeFile) {
      await io.writeFile(temp, content, typeof content === 'string' ? { encoding: 'utf8', mode: options.mode } : { mode: options.mode })
    } else {
      throw new Error('atomic-write: neither open nor writeFile is available')
    }
    return temp
  } catch (error) {
    if (fh) {
      await fh.close().catch(() => {})
      fh = null
    }
    await io.unlink(temp).catch(() => {})
    throw error
  }
}

/**
 * Write `content` to a unique sibling temp file, flush it to disk (`fsync`), close it, and rename it
 * atomically over `target`. On any error, removes the temp file and leaves `target` untouched.
 */
export async function writeFileCrashSafe(
  target: string,
  content: string | Uint8Array,
  options: AtomicWriteOptions = {},
): Promise<void> {
  const io: AtomicWriteFs = options.ops ?? fs
  const dir = path.dirname(target)
  const openFn = resolveOpen(io)
  const temp = await writeDurableTempFile(target, content, options)

  try {
    await renameWithRetry(temp, target, options.retries ?? 4, options.retryDelayMs ?? 40, io)
  } catch (error) {
    await io.unlink(temp).catch(() => {})
    throw error
  }

  // On POSIX filesystems, fsync the parent directory so the rename entry itself is durable.
  // Windows rejects opening directories for fsync (EISDIR/EPERM); NTFS journals the rename after fh.sync().
  if (process.platform !== 'win32' && openFn) {
    let dirFh: fs.FileHandle | null = null
    try {
      dirFh = await openFn(dir, 'r')
      await dirFh.sync()
    } catch {
      // Best-effort: some virtual/container filesystems disallow directory fsync.
    } finally {
      if (dirFh) await dirFh.close().catch(() => {})
    }
  }
}

/** Copy `src` to `target` crash-safely (read full bytes, write temp + fsync + rename). */
export async function copyFileCrashSafe(
  src: string,
  target: string,
  options: AtomicWriteOptions = {},
): Promise<void> {
  const bytes = await fs.readFile(src)
  await writeFileCrashSafe(target, bytes, options)
}
