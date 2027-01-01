import 'server-only'
import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import path from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import { type ClaudeCli } from './claude-bin'
import { PROF_SYSTEM_PROMPT, profStepFromLine, profVerdict, redactProfText, type ProfVerdict } from './village/academy-prof'

export function claudeCheckArgs(transcript: string): string[] {
  return [
    '-p', '--output-format', 'stream-json', '--verbose', '--model', 'sonnet',
    '--system-prompt', PROF_SYSTEM_PROMPT,
    '--tools', 'Read,Glob,Grep', '--permission-mode', 'dontAsk',
    '--add-dir', path.dirname(transcript), '--strict-mcp-config', '--setting-sources', '',
    '--settings', '{"disableAllHooks":true}', '--no-session-persistence', '--disable-slash-commands',
    '--max-turns', '30',
  ]
}

export type CheckResult =
  | { verdict: ProfVerdict }
  | { retry: 'limit' | 'login' | 'unavailable' }
  | { error: string }

function refusal(text: string): 'limit' | 'login' | null {
  if (/usage[_ -]?limit|rate[_ -]?limit|quota|model_requires_usage_credits|too many requests|\b429\b|(?:weekly|five.hour|5\s*h(?:our)?|seven.day|session|plan|spending|credit).{0,30}(?:limit|exhausted|used up)|(?:hit|reached|exceeded).{0,25}limit|out of (?:usage|credits)/i.test(text)) return 'limit'
  if (/authentication|\bauth[_ -]?(?:error|failed|required)|not (?:logged|signed) in|unauthori[sz]ed|please (?:run )?\/?login|please sign in|(?:invalid|expired|revoked).{0,25}(?:token|credential|api.?key|session)|(?:oauth|token|credential).{0,32}(?:invalid|expired|revoked|failed)|\b40[13]\b/i.test(text)) return 'login'
  return null
}

type Invocation = {
  cli: ClaudeCli; args: string[]; env: NodeJS.ProcessEnv; cwd: string
  prompt: string; timeoutMs: number; onStep: (step: string) => void
  onModel?: (model: string) => void
}

// An npm CLI can have a child of its own. Stop that whole invocation and
// wait for its pipes to close before deleting evidence or trying another login.
function stopChecker(child: ChildProcessWithoutNullStreams) {
  const pid = child.pid
  if (pid && process.platform === 'win32') {
    const taskkill = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe')
    execFile(taskkill, ['/pid', String(pid), '/T', '/F'], { windowsHide: true }, error => {
      if (error && child.exitCode === null) child.kill()
    })
    return
  }
  if (pid) {
    try { process.kill(-pid, 'SIGKILL'); return } catch { /* Already exited or no group. */ }
  }
  child.kill('SIGKILL')
}

export function startCheckCli(call: Invocation): Promise<CheckResult> | null {
  if (call.cli.shell) return null
  let child: ChildProcessWithoutNullStreams
  try {
    child = spawn(call.cli.command, [...call.cli.prefixArgs, ...call.args], {
      cwd: call.cwd, shell: false, windowsHide: true, detached: process.platform !== 'win32', env: call.env, stdio: 'pipe',
    })
  } catch { return null }

  return new Promise(resolve => {
    let done = false
    let stopped: CheckResult | undefined
    const finish = (result: CheckResult) => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve(result)
    }
    function stop(result: CheckResult) {
      if (done || stopped) return
      stopped = result
      if (child.exitCode == null) stopChecker(child)
    }
    const timer = setTimeout(() => stop({ error: 'Academy took too long. Try again.' }), call.timeoutMs)
    const decoder = new StringDecoder('utf8')
    let buffer = ''
    let answer = ''
    let stderr = ''
    let errors = ''
    let complete = false
    let failure = false
    let maxTurns = false
    let rejected = false
    const record = (line: string) => {
      if (!line || done || stopped) return
      let raw
      try { raw = JSON.parse(line) } catch { return }
      if (!raw || typeof raw !== 'object') return
      if (raw.type === 'assistant' && Array.isArray(raw.message?.content) && raw.message.content.some(
        (block: { type?: string; name?: string }) => block?.type === 'tool_use' && !['Read', 'Grep', 'Glob'].includes(block.name || '')
      )) {
        stop({ error: 'Academy stopped an unexpected tool request. Nothing was marked.' })
        return
      }
      const model = raw.type === 'assistant' ? raw.message?.model : raw.type === 'system' ? raw.model : null
      if (typeof model === 'string' && /^claude-(sonnet|haiku|opus)-[a-z0-9.-]{1,36}$/i.test(model)) call.onModel?.(model)
      const step = profStepFromLine(line)
      if (step) call.onStep(redactProfText(step, 95))
      if (raw.type === 'rate_limit_event' && raw.rate_limit_info?.status === 'rejected') rejected = true
      const kind = raw.api_error || raw.message?.api_error || (['assistant', 'error'].includes(raw.type) && raw.error)
      if (kind) errors = (errors + ' ' + JSON.stringify(kind)).slice(-4096)
      if (raw.type === 'result') {
        failure = Boolean(raw.is_error) || String(raw.subtype || '').startsWith('error')
        maxTurns = raw.subtype === 'error_max_turns'
        complete = true
        if (failure) errors = (errors + ' ' + String(raw.result || '') + ' ' + JSON.stringify(raw.errors || [])).slice(-4096)
        else answer = String(raw.result || '')
      }
    }
    child.stdout.on('data', chunk => {
      if (done || stopped) return
      buffer += typeof chunk === 'string' ? chunk : decoder.write(chunk)
      if (buffer.length > 2_000_000) return stop({ error: 'Academy received too much output. Nothing was marked.' })
      let at: number
      while ((at = buffer.indexOf('\n')) >= 0) {
        record(buffer.slice(0, at).trim())
        buffer = buffer.slice(at + 1)
      }
    })
    child.stderr.on('data', chunk => { stderr = (stderr + String(chunk)).slice(-4096) })
    child.once('error', () => {
      if (!child.pid) finish({ retry: 'unavailable' })
      else stop({ error: 'Academy could not complete this check. Try again.' })
    })
    child.once('close', code => {
      if (done) return
      record((buffer + decoder.end()).trim())
      if (stopped) return finish(stopped)
      // A genuine answer, including a negative one, wins over earlier warnings.
      // Never extract a quoted example or interpret learner prose as an API error.
      if (code === 0 && complete && !failure && answer) {
        try {
          const value = JSON.parse(answer)
          if (typeof value?.pass === 'boolean' && typeof value.line === 'string' && value.line.trim()
            && (value.missing === undefined || typeof value.missing === 'string')) {
            return finish({ verdict: profVerdict(answer) })
          }
        } catch { /* No parseable verdict. */ }
      }
      const reason = rejected ? 'limit' : refusal(errors + ' ' + (failure || code !== 0 || !complete ? stderr : ''))
      if (reason) return finish({ retry: reason })
      finish({ error: maxTurns ? 'Academy ran out of steps before answering.' : 'Academy received no valid answer. Nothing was marked.' })
    })
    // When a CLI exits immediately the pipe can close before its diagnostic.
    child.stdin.on?.('error', () => {})
    try { child.stdin.end(call.prompt) } catch { stop({ retry: 'unavailable' }) }
  })
}
