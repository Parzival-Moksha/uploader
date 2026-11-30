// Past Codex sessions on this machine, for the summon menu's "Continue session" on the Codex tile (Anorak, 30 Nov:
// a friend on a Mac mostly on Codex "connects his past"). Server-only (it reads the disk): client files import only
// its types. Codex keeps each session as ~/.codex/sessions/YYYY/MM/DD/rollout-<time>-<id>.jsonl (CODEX_HOME moves
// it); the first line is the session's meta (id, cwd, source), then its messages. Only the start of each file is read
// (to its first typed message, at most 1 MB), and only the id, folder, dates and a title (the first thing the person typed, one line) leave this file.
// The Oasis's Codex bridge resumes a session by its id (ACP session/load); a sub-agent's session cannot be resumed
// on its own, so those are left out.

import fs from 'fs'
import os from 'os'
import path from 'path'

export interface CodexSessionMeta {
  id: string
  cwd: string
  /** The first thing the person typed (one line, at most 120 characters), or '' when the session has none. */
  title: string
  /** When the session started (ISO), from its meta. */
  startedAt: string
  /** When the file last changed (ms). */
  mtime: number
  /** Where it came from: 'cli', 'exec', 'vscode' (the Codex app and the Oasis's bridge say vscode), … */
  source: string
}

const HEAD_BYTES = 64 * 1024
const MAX_HEAD_BYTES = 1024 * 1024
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

export function codexSessionsDir(env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string {
  return path.join(env.CODEX_HOME || path.join(home, '.codex'), 'sessions')
}

/** The first line of a message the person typed: not Codex's own context blocks (<environment_context>, <stdin>). */
function firstLine(text: string): string {
  const own = text.replace(/<stdin>[\s\S]*?(<\/stdin>|$)/g, '').trim()
  // Codex's own blocks, not the person's words: context tags, and the AGENTS.md it pastes in as a user message.
  if (!own || own.startsWith('<') || /^# AGENTS\.md instructions/i.test(own)) return ''
  return own.split(/\r?\n/)[0].trim().slice(0, 120)
}

/** A session's id, folder, start, source and title from the start of its file, or null (not a session, a sub-agent). Pure: tested. */
export function readCodexSessionHead(text: string): Omit<CodexSessionMeta, 'mtime'> | null {
  const lines = text.split('\n')
  type Meta = { id?: string; cwd?: string; timestamp?: string; source?: unknown }
  let meta: Meta | null = null
  let title = ''
  for (const line of lines) {
    if (!line.trim()) continue
    let row: { type?: string; payload?: Record<string, unknown> }
    try { row = JSON.parse(line) } catch { continue } // the last line may be cut at 64 KB
    const p = row.payload || {}
    if (!meta && row.type === 'session_meta') { meta = p as Meta; continue }
    if (!title && row.type === 'response_item' && p.type === 'message' && p.role === 'user' && Array.isArray(p.content)) {
      for (const part of p.content as Array<{ type?: string; text?: string }>) {
        if (part?.type === 'input_text' && typeof part.text === 'string') { title = firstLine(part.text); if (title) break }
      }
    }
    if (meta && title) break
  }
  if (!meta?.id || !UUID.test(String(meta.id)) || typeof meta.cwd !== 'string' || !meta.cwd) return null
  // A sub-agent's thread names its parent in its source; the bridge cannot resume it alone.
  const source = typeof meta.source === 'string' ? meta.source : meta.source && typeof meta.source === 'object' ? Object.keys(meta.source as object)[0] || '' : ''
  if (/sub_?agent/i.test(source) || /sub_?agent/i.test(JSON.stringify(meta.source ?? ''))) return null
  return { id: String(meta.id), cwd: meta.cwd, title, startedAt: String(meta.timestamp || ''), source }
}

/**
 * The start of a session's file, up to its first typed message: Codex's own instructions come first and can run past
 * 100 KB, so it reads on in 64 KB steps until the title is there, at most 1 MB.
 */
function readHead(file: string): string {
  const fd = fs.openSync(file, 'r')
  try {
    const parts: Buffer[] = []
    let at = 0
    for (;;) {
      const buffer = Buffer.alloc(HEAD_BYTES)
      const read = fs.readSync(fd, buffer, 0, HEAD_BYTES, at)
      if (read <= 0) break
      parts.push(buffer.subarray(0, read))
      at += read
      const text = Buffer.concat(parts).toString('utf8')
      if (at >= MAX_HEAD_BYTES || readCodexSessionHead(text)?.title) return text
    }
    return Buffer.concat(parts).toString('utf8')
  } finally {
    fs.closeSync(fd)
  }
}

/** Folders named by numbers (the year, month and day folders), newest first. */
function numberedDirs(dir: string): string[] {
  try { return fs.readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory() && /^\d+$/.test(d.name)).map(d => d.name).sort((a, b) => Number(b) - Number(a)) } catch { return [] }
}

/** The newest sessions, newest first (by when the file last changed), at most `limit`. */
export function listCodexSessions(limit = 40, root = codexSessionsDir()): CodexSessionMeta[] {
  const files: Array<{ file: string; mtime: number }> = []
  // Walk the newest days first and stop once there are plenty: a long Codex history has thousands of files.
  outer: for (const year of numberedDirs(root)) {
    for (const month of numberedDirs(path.join(root, year))) {
      for (const day of numberedDirs(path.join(root, year, month))) {
        const dir = path.join(root, year, month, day)
        let names: string[] = []
        try { names = fs.readdirSync(dir).filter(name => name.startsWith('rollout-') && name.endsWith('.jsonl')) } catch { continue }
        for (const name of names) {
          try { files.push({ file: path.join(dir, name), mtime: fs.statSync(path.join(dir, name)).mtimeMs }) } catch { /* gone */ }
        }
        if (files.length >= limit * 4) break outer
      }
    }
  }
  const out: CodexSessionMeta[] = []
  for (const { file, mtime } of files.sort((a, b) => b.mtime - a.mtime)) {
    if (out.length >= limit) break
    try {
      const head = readCodexSessionHead(readHead(file))
      if (head) out.push({ ...head, mtime })
    } catch { /* unreadable: left out */ }
  }
  return out
}
