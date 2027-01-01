// Server-only cached git lookup for finished mission files that have no explicit `done-at:` header.
// Records ONLY commits where the file's `state:` line transitioned from a non-done state (or creation)
// into a done state — never arbitrary later prose/sweep edits. Cached by (gitRoot, relDir, HEAD SHA)
// so paginated DONE requests pay the scan at most once per commit, and never called when opening Mindcraft.

import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { doneKey, type DoneAt } from './mission-done'
import { isDoneState } from './mission-list'
import { headOf } from './mission-status'

const execFileAsync = promisify(execFile)
const GIT_TIMEOUT_MS = 10_000
const GIT_MAX_BUFFER = 32 * 1024 * 1024
const HEADER_SNIPPET_BYTES = 2048
const MAX_DIFF_HEADER_LINE = 25

/** Lightweight fingerprint of an ordered DONE list so multi-chunk client refreshes detect any mid-refresh shift. */
export function doneListVersion(items: ReadonlyArray<{ file: string; doneAt?: DoneAt | null }>): string {
  const hash = createHash('sha1')
  for (const item of items) {
    hash.update(item.file)
    hash.update('\0')
    hash.update(doneKey(item.doneAt ?? null))
    hash.update('\n')
  }
  return hash.digest('hex').slice(0, 16)
}

/**
 * Read only the leading header slice of a mission file so `?scope=open` can skip reading and parsing
 * full bodies of DONE files. Returns `fullText` when the entire file fit inside the snippet.
 */
export async function readMissionHeaderSnippet(filePath: string): Promise<{ snippet: string; fullText: string | null; headerComplete: boolean }> {
  const fh = await fs.open(filePath, 'r')
  try {
    const buf = Buffer.allocUnsafe(HEADER_SNIPPET_BYTES)
    const { bytesRead } = await fh.read(buf, 0, HEADER_SNIPPET_BYTES, 0)
    const text = buf.toString('utf8', 0, bytesRead)
    if (bytesRead < HEADER_SNIPPET_BYTES) {
      return { snippet: text, fullText: text, headerComplete: true }
    }
    const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
    const lines = normalized.split('\n')
    let i = 0
    if (lines[0]?.startsWith('# ')) {
      i = 1
      while (i < lines.length && !lines[i].trim()) i += 1
    }
    let headerComplete = false
    for (; i < lines.length - 1; i += 1) {
      const line = lines[i]
      if (!line.trim() || line.startsWith('#') || !line.includes(':')) {
        headerComplete = true
        break
      }
    }
    return { snippet: text, fullText: null, headerComplete }
  } finally {
    await fh.close()
  }
}

interface CacheEntry {
  head: string
  dates: Map<string, DoneAt>
}

const cache = new Map<string, CacheEntry>()
const inFlight = new Map<string, Promise<Map<string, DoneAt>>>()

async function runGit(cwd: string, args: string[]): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('git', ['-C', cwd, '-c', 'core.quotepath=false', ...args], {
      encoding: 'utf8',
      maxBuffer: GIT_MAX_BUFFER,
      timeout: GIT_TIMEOUT_MS,
      windowsHide: true,
    })
    return stdout
  } catch {
    return null
  }
}

/**
 * Batch-read leading header snippets for `<rev>:<path>` specs in a single `git cat-file --batch` call.
 * Missing specs (e.g. a file before its creation commit) resolve to `null`.
 */
async function readGitHeaderSnippetsBatch(cwd: string, specs: string[]): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>()
  if (specs.length === 0) return out
  const uniqueSpecs = Array.from(new Set(specs))
  const stdout = await new Promise<Buffer | null>(resolve => {
    const child = spawn('git', ['-C', cwd, 'cat-file', '--batch'], { windowsHide: true })
    const chunks: Buffer[] = []
    let settled = false
    const finish = (value: Buffer | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(value)
    }
    const timer = setTimeout(() => {
      try { child.kill() } catch {}
      finish(null)
    }, GIT_TIMEOUT_MS)
    child.stdout.on('data', chunk => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)))
    child.on('error', () => finish(null))
    child.on('close', code => finish(code === 0 ? Buffer.concat(chunks) : null))
    child.stdin.on('error', () => {})
    child.stdin.end(`${uniqueSpecs.join('\n')}\n`)
  })
  if (!stdout) return out

  let cursor = 0
  for (const spec of uniqueSpecs) {
    if (cursor >= stdout.length) break
    const nl = stdout.indexOf(0x0a, cursor)
    if (nl < 0) break
    const header = stdout.subarray(cursor, nl).toString('utf8').replace(/\r$/, '')
    cursor = nl + 1
    if (header.endsWith(' missing') || header.endsWith(' ambiguous')) {
      out.set(spec, null)
      continue
    }
    const parts = header.split(' ')
    const objType = parts[1]
    const size = Number(parts[parts.length - 1])
    if (!Number.isFinite(size) || size < 0 || cursor + size > stdout.length) break
    if (objType === 'blob') {
      const sliceEnd = cursor + Math.min(size, HEADER_SNIPPET_BYTES * 2)
      out.set(spec, stdout.subarray(cursor, sliceEnd).toString('utf8'))
    } else {
      out.set(spec, null)
    }
    cursor += size
    if (cursor < stdout.length && stdout[cursor] === 0x0a) cursor += 1
  }
  return out
}

interface GitStateCandidate {
  commitHash: string
  parentHash: string
  commitAt: DoneAt
  relFile: string
}

/** Extract candidate commits touching any `state:` line in a direct `.md` file inside `relDirPosix`. */
function extractGitStateCandidates(stdout: string, relDirPosix: string): GitStateCandidate[] {
  const candidates: GitStateCandidate[] = []
  const prefix = relDirPosix ? `+++ b/${relDirPosix.replace(/\/+$/, '')}/` : '+++ b/'
  const lines = stdout.split(/\r?\n/)
  let commitHash = ''
  let parentHash = ''
  let commitAt: DoneAt | null = null

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (line.startsWith('COMMIT ')) {
      const m = /^COMMIT ([0-9a-f]{7,40}) ([^|]*)\|(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})/.exec(line)
      if (m) {
        commitHash = m[1]
        parentHash = m[2].trim().split(/\s+/)[0] || ''
        commitAt = { date: m[3], time: m[4] }
      } else {
        commitHash = ''
        parentHash = ''
        commitAt = null
      }
      continue
    }
    if (!commitHash || !commitAt || !line.startsWith(prefix)) continue
    const relFile = line.slice(prefix.length).trim()
    if (!relFile || relFile.includes('/') || !/\.md$/i.test(relFile)) continue
    let touchedState = false
    let j = i + 1
    while (j < lines.length && !lines[j].startsWith('diff --git ') && !lines[j].startsWith('COMMIT ')) {
      if (/^[+-]state:\s*/i.test(lines[j])) touchedState = true
      j += 1
    }
    if (touchedState) {
      candidates.push({ commitHash, parentHash, commitAt, relFile })
    }
    i = j - 1
  }
  return candidates
}

/** Pure parser for `git log --format=COMMIT %ai -p -U0 -- <relDir>` output (exported for unit tests). */
export function parseGitStateDoneLog(stdout: string, relDirPosix: string): Map<string, DoneAt> {
  const result = new Map<string, DoneAt>()
  // Files where a newer commit reopened a done state (done -> non-done) must not inherit an earlier done commit.
  const reopened = new Set<string>()
  const prefix = relDirPosix ? `+++ b/${relDirPosix.replace(/\/+$/, '')}/` : '+++ b/'
  const lines = stdout.split(/\r?\n/)
  let commitAt: DoneAt | null = null

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (line.startsWith('COMMIT ')) {
      const m = /^COMMIT (?:[0-9a-f]{7,40} [^|]*\|)?(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})/.exec(line)
      commitAt = m ? { date: m[1], time: m[2] } : null
      continue
    }
    if (!commitAt || !line.startsWith(prefix)) continue
    const relFile = line.slice(prefix.length).trim()
    // Only direct .md files in the mission folder (skip nested subfolders).
    if (!relFile || relFile.includes('/') || !/\.md$/i.test(relFile)) continue
    let oldState = ''
    let newState = ''
    let seenHunkHeader = false
    let oldLine = 0
    let newLine = 0
    let fenceOld = false
    let fenceNew = false
    let j = i + 1
    while (j < lines.length && !lines[j].startsWith('diff --git ') && !lines[j].startsWith('COMMIT ')) {
      const hunk = lines[j]
      const h = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(hunk)
      if (h) {
        seenHunkHeader = true
        oldLine = Number(h[1])
        newLine = Number(h[2])
        fenceOld = false
        fenceNew = false
      } else if (hunk.startsWith('-') && !hunk.startsWith('---')) {
        if (/^-\s*```/.test(hunk)) fenceOld = !fenceOld
        else if (/^-state:\s*/i.test(hunk) && (!seenHunkHeader || (oldLine <= MAX_DIFF_HEADER_LINE && !fenceOld)) && !oldState) {
          oldState = hunk.replace(/^-state:\s*/i, '').trim()
        }
        oldLine += 1
      } else if (hunk.startsWith('+') && !hunk.startsWith('+++')) {
        if (/^\+\s*```/.test(hunk)) fenceNew = !fenceNew
        else if (/^\+state:\s*/i.test(hunk) && (!seenHunkHeader || (newLine <= MAX_DIFF_HEADER_LINE && !fenceNew)) && !newState) {
          newState = hunk.replace(/^\+state:\s*/i, '').trim()
        }
        newLine += 1
      } else if (hunk.startsWith(' ')) {
        oldLine += 1
        newLine += 1
      }
      j += 1
    }
    // Newest-first walk: record the latest non-done -> done completion unless a newer commit reopened the file.
    if (!result.has(relFile) && !reopened.has(relFile)) {
      if (oldState && isDoneState(oldState) && (!newState || !isDoneState(newState))) {
        reopened.add(relFile)
      } else if (newState && isDoneState(newState) && (!oldState || !isDoneState(oldState))) {
        result.set(relFile, commitAt)
      }
    }
    i = j - 1
  }
  return result
}

export async function readGitDoneDates(dir: string): Promise<Map<string, DoneAt>> {
  const topOut = await runGit(dir, ['rev-parse', '--show-toplevel'])
  if (!topOut) return new Map()
  const topLevel = topOut.trim()
  const headOut = await runGit(topLevel, ['rev-parse', 'HEAD'])
  if (!headOut) return new Map()
  const head = headOut.trim()
  const relDir = path.relative(topLevel, path.resolve(dir)).replace(/\\/g, '/')
  if (relDir.startsWith('..')) return new Map()

  const cacheKey = `${topLevel.toLowerCase()}|${relDir.toLowerCase()}`
  const hit = cache.get(cacheKey)
  if (hit && hit.head === head) return hit.dates

  const inflightKey = `${cacheKey}|${head}`
  const existing = inFlight.get(inflightKey)
  if (existing) return existing

  const promise = (async () => {
    const cleanRel = relDir === '.' ? '' : relDir.replace(/\/+$/, '')
    const args = ['log', '--format=COMMIT %H %P|%ai', '-p', '-U0', '--', cleanRel || '.']
    const stdout = await runGit(topLevel, args)
    if (!stdout) {
      const empty = new Map<string, DoneAt>()
      cache.set(cacheKey, { head, dates: empty })
      return empty
    }
    // Inspect the actual file header before and after each candidate commit via a single batched
    // `git cat-file --batch` call so body prose / fenced YAML examples can never spoof completion or reopen.
    const candidates = extractGitStateCandidates(stdout, cleanRel)
    const specs: string[] = []
    for (const c of candidates) {
      const gitPath = cleanRel ? `${cleanRel}/${c.relFile}` : c.relFile
      specs.push(`${c.commitHash}:${gitPath}`)
      if (c.parentHash) specs.push(`${c.parentHash}:${gitPath}`)
    }
    const blobs = await readGitHeaderSnippetsBatch(topLevel, specs)
    const dates = new Map<string, DoneAt>()
    const reopened = new Set<string>()
    for (const c of candidates) {
      if (dates.has(c.relFile) || reopened.has(c.relFile)) continue
      const gitPath = cleanRel ? `${cleanRel}/${c.relFile}` : c.relFile
      const afterText = blobs.get(`${c.commitHash}:${gitPath}`)
      if (afterText == null) continue
      const beforeText = c.parentHash ? (blobs.get(`${c.parentHash}:${gitPath}`) ?? null) : null
      const afterState = headOf(afterText).state || ''
      const beforeState = beforeText !== null ? (headOf(beforeText).state || '') : ''
      const afterDone = Boolean(afterState) && isDoneState(afterState)
      const beforeDone = Boolean(beforeState) && isDoneState(beforeState)
      if (beforeDone && !afterDone) {
        reopened.add(c.relFile)
      } else if (!beforeDone && afterDone) {
        dates.set(c.relFile, c.commitAt)
      }
    }
    cache.set(cacheKey, { head, dates })
    return dates
  })().finally(() => {
    inFlight.delete(inflightKey)
  })
  inFlight.set(inflightKey, promise)
  return promise
}

export function clearGitDoneDatesCacheForTest(): void {
  cache.clear()
  inFlight.clear()
}
