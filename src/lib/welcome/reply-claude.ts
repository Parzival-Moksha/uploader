// One Claude process for the welcome check. Nothing here runs at import. The ACP harnesses never reach this file's spawn.
// Flags match the account tiny turn: stream-json, --tools '', no session kept, a temp folder, then kill.
// The login is the CLI's own. An inherited token is dropped. No model is forced.

import type { ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { spawnClaude } from '../../../packages/oasis-agent-engine/src/claude.js'
import { authFailureFrom } from '../../../packages/oasis-agent-engine/src/signin.js'

import { VERIFY_PROMPT } from './connections'
import { type ReplyPlan, type SpawnResult } from './reply-plan'

let running = false

/** A stream line, using the engine's own sign-in words. A normal result stays a result. */
export function resultFromLine(msg: unknown): SpawnResult | null {
  if (authFailureFrom(msg)) return { kind: 'auth' }
  if (!msg || typeof msg !== 'object' || (msg as { type?: string }).type !== 'result') return null
  const row = msg as { result?: unknown; is_error?: boolean }
  const text = typeof row.result === 'string' ? row.result.slice(0, 500) : ''
  return { kind: 'result', text, error: row.is_error === true }
}

function spawnKind(code: string | undefined): SpawnResult {
  if (code === 'ENOENT') return { kind: 'missing' }
  if (code === 'ENOTFOUND' || code === 'ECONNREFUSED') return { kind: 'unreachable' }
  return { kind: 'exit' }
}

/** The one process. Refuses a second while the first is alive, and refuses any prompt but the check words. */
export function claudeReply(plan: ReplyPlan): Promise<SpawnResult> {
  const argv = plan.argv
  if (plan.prompt !== VERIFY_PROMPT || plan.tools !== false || !plan.spawn || !argv) {
    return Promise.resolve({ kind: 'exit' })
  }
  if (running) return Promise.reject(Object.assign(new Error('busy'), { code: 'BUSY' }))
  running = true
  const cwd = mkdtempSync(join(tmpdir(), 'oasis-welcome-reply-'))
  // null drops the inherited login inside cleanEnv. Its declared env type only names strings.
  const env = { CLAUDE_CODE_OAUTH_TOKEN: null, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' } as unknown as Record<string, string>
  return new Promise((resolve) => {
    const proc = spawnClaude([...argv], { cwd, env }) as ChildProcess
    let done = false
    const finish = (value: SpawnResult) => {
      if (done) return
      done = true
      running = false
      clearTimeout(timer)
      try { proc.stdin?.end() } catch { /* gone */ }
      setTimeout(() => { try { proc.kill() } catch { /* gone */ } }, 1500)
      resolve(value)
    }
    const timer = setTimeout(() => {
      try { proc.kill() } catch { /* gone */ }
      finish({ kind: 'timeout' })
    }, plan.timeoutMs)
    let buf = ''
    proc.stdout?.setEncoding('utf8')
    proc.stdout?.on('data', (chunk: string) => {
      buf += chunk
      let i = buf.indexOf('\n')
      while (i >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, '')
        buf = buf.slice(i + 1)
        if (line) {
          try {
            const found = resultFromLine(JSON.parse(line))
            if (found) finish(found)
          } catch { /* not a stream line */ }
        }
        i = buf.indexOf('\n')
      }
    })
    proc.on('error', (err: NodeJS.ErrnoException) => finish(spawnKind(err.code)))
    proc.on('exit', () => {
      finish({ kind: 'exit' })
      setTimeout(() => { try { rmSync(cwd, { recursive: true, force: true }) } catch { /* the temp folder stays */ } }, 500)
    })
    const body = JSON.stringify({
      type: 'user',
      message: { role: 'user', content: plan.prompt },
      parent_tool_use_id: null,
      session_id: '',
    })
    try { proc.stdin?.write(`${body}\n`) } catch { finish({ kind: 'exit' }) }
  })
}
