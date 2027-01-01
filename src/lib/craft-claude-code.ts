// ░▒▓ CRAFT WITH CLAUDE CODE — text-to-3D through the owner's own Claude Code login ▓▒░
// The craft picker's "Claude Code · Opus 5.6 / Sonnet 5.6 / Fable 5.2 / Opus 5.5" run the claude CLI once, like the village's agents
// (the subscription, no API key): no tools, no MCP servers, no settings or hooks, no saved session, in an empty
// folder, with the craft prompt as the whole system prompt. Its text streams out exactly like the OpenRouter
// stream (/api/craft/stream), so every craft UI reads it the same way. Local only (the routes guard it).

import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'

import { resolveClaudeCli } from './claude-bin'
import { localCraftAccess, subscriptionEnv, type ClaudeLogin } from './craft-access.server'
import { CRAFT_MODEL_OPTIONS } from './craft-models'
import { craftDelivery } from './craft-delivery'
import { CRAFT_MAX_MS } from './craft-limits'
import { CRAFT_SYSTEM_PROMPT } from './craft-prompt'

const NO_TOOLS = 'You are a JSON generator. You have no tools. Output ONLY the raw JSON object: no code fences, no markdown, no commentary.'
/** A craft that runs this long is stuck: stop it. */
const CRAFT_TIMEOUT_MS = CRAFT_MAX_MS

export function claudeCodeCraftArgs(cliModel: string): string[] {
  return [
    '-p',
    '--output-format', 'stream-json',
    '--verbose',
    '--include-partial-messages',
    '--model', cliModel,
    '--system-prompt', `${NO_TOOLS}\n\n${CRAFT_SYSTEM_PROMPT}`,
    '--tools', '',
    '--strict-mcp-config',
    '--setting-sources', '',
    '--no-session-persistence',
    '--disable-slash-commands',
    '--max-turns', '1',
  ]
}

/** One stream-json line -> the text it adds ('' for none), or an error the CLI reported. */
export function craftTextFromLine(line: string): { text: string; final?: string; error?: string } {
  let raw: Record<string, unknown>
  try {
    raw = JSON.parse(line)
  } catch {
    return { text: '' }
  }
  if (raw.type === 'rate_limit_event' && (raw.rate_limit_info as { status?: string })?.status === 'rejected') {
    return { text: '', error: 'rate limit' }
  }
  const problem = raw.api_error || (raw.message as { api_error?: string })?.api_error
  if (problem) return { text: '', error: String(problem) }
  if (raw.type === 'stream_event' && raw.event && typeof raw.event === 'object') {
    const event = raw.event as { type?: string; delta?: { type?: string; text?: string } }
    if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta' && typeof event.delta.text === 'string') {
      return { text: event.delta.text }
    }
    return { text: '' }
  }
  if (raw.type === 'result') {
    if (raw.is_error) return { text: '', error: String(raw.result || raw.subtype || 'Claude Code failed').slice(0, 300) }
    return { text: '', final: typeof raw.result === 'string' ? raw.result : '' }
  }
  return { text: '' }
}

export interface ClaudeCodeCraft {
  /** Resolves with the text stream once the first words arrive, or rejects with why Claude Code could not start. */
  ready: Promise<ReadableStream<Uint8Array>>
  cancel: (timedOut?: boolean) => void
}

export class CraftRefusal extends Error {}

const REFUSED = /quota|usage.?limit|hit (?:your|the) limit|model_requires_usage_credits|rate.?limit|limit (?:has been )?(?:reached|exceeded)|out of (?:extra )?usage|credit balance|overloaded|not (?:logged|signed) in|authentication|unauthori[sz]ed|invalid (?:api key|token)|(?:token|login).*expired|\b(?:401|403|429)\b/i

// A subscription command belongs here only if the CLI itself can disable all tools.
// A read-only filesystem, a planning mode or a prompt instruction is insufficient.
function startClaudeCraft(cliModel: string, prompt: string, login: ClaudeLogin, markInterruption: boolean): ClaudeCodeCraft {
  const cli = resolveClaudeCli()
  if (cli.shell) throw new Error('Craft requires a direct executable')
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-craft-'))
  const cleanup = () => fs.rm(cwd, { force: true, recursive: true, maxRetries: 3 }, () => {})
  let child: ChildProcessWithoutNullStreams
  try {
    child = spawn(cli.command, [...cli.prefixArgs, ...claudeCodeCraftArgs(cliModel)], {
      cwd, env: subscriptionEnv(login), shell: false, windowsHide: true,
    })
    child.stdin.on('error', () => {}) // A refused login can close stdin before the write.
    child.stdin.end('Design a 3D scene for: ' + prompt.trim())
  } catch (e) { cleanup(); throw e }
  const encoder = new TextEncoder()
  let controller!: ReadableStreamDefaultController<Uint8Array>
  let accept!: (stream: ReadableStream<Uint8Array>) => void
  let reject!: (error: Error) => void
  let emitted = false, closed = false, buffer = '', stderr = ''
  const ready = new Promise<ReadableStream<Uint8Array>>((yes, no) => { accept = yes; reject = no })
  const stop = () => {
    if (child.exitCode !== null || child.signalCode !== null) return
    if (process.platform === 'win32' && child.pid) {
      execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {})
    } else child.kill()
  }
  const delivery = craftDelivery(markInterruption)
  const stream = new ReadableStream<Uint8Array>({
    start(c) { controller = c },
    pull: delivery.pull,
    cancel() { closed = true; stop() },
  }, delivery.strategy)
  const fail = (why: string, timedOut = false) => {
    if (closed) return
    closed = true
    if (!emitted) reject(REFUSED.test(why + ' ' + stderr) ? new CraftRefusal() : new Error('Craft did not start'))
    else if (timedOut) delivery.finishAtLimit(controller)
    else delivery.interrupt(controller)
    stop()
  }
  const line = (raw: string) => {
    if (closed || !raw.trim()) return
    const part = craftTextFromLine(raw)
    if (part.error) return fail(part.error)
    const text = part.text || (!emitted && part.final)
    if (typeof text !== 'string' || (!emitted && !text.trim())) return
    if (!emitted && !text.includes('{') && REFUSED.test(text)) return fail(text)
    controller.enqueue(encoder.encode(text))
    if (!emitted) { emitted = true; accept(stream) }
  }
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', chunk => {
    if (closed) return
    buffer += chunk
    if (buffer.length > 4_000_000) return fail('Oversized output')
    const lines = buffer.split('\n')
    buffer = lines.pop() || ''
    lines.forEach(line)
  })
  child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-2000) })
  const timer = setTimeout(() => fail('Timeout', true), CRAFT_TIMEOUT_MS)
  child.once('error', () => fail('Start failed'))
  child.once('close', code => {
    clearTimeout(timer)
    cleanup()
    if (closed) return
    line(buffer)
    // Even a complete-looking JSON object is interrupted if the child failed or was killed.
    if (code !== 0 || !emitted) return fail(stderr)
    if (!closed) { closed = true; controller.close() }
  })
  return { ready, cancel: timedOut => fail('Cancelled', timedOut) }
}

export async function claudeCodeCraftResponse(prompt: string, cliModel: string, signal?: AbortSignal, markInterruption = false) {
  const option = CRAFT_MODEL_OPTIONS.find(m => m.provider === 'claude-code' && m.cliModel === cliModel)
  if (!option) return Response.json({ error: 'Unknown subscription model.' }, { status: 400 })
  const { primary, accounts } = await localCraftAccess()
  for (const login of primary ? [{}, ...accounts] : accounts) {
    if (signal?.aborted) return new Response(null, { status: 499 })
    try {
      const craft = startClaudeCraft(cliModel, prompt, login, markInterruption)
      signal?.addEventListener('abort', () => craft.cancel(signal.reason?.name === 'TimeoutError'), { once: true })
      const stream = await craft.ready
      return new Response(stream, { headers: {
        'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff', 'X-Accel-Buffering': 'no',
        'X-Craft-Actual-Model': option.id, 'X-Craft-Provider': option.provider,
      } })
    } catch (error) {
      if (signal?.aborted) return new Response(null, { status: 499 })
      if (!(error instanceof CraftRefusal)) return Response.json({ error: 'Could not start Claude Code. Check its installation or select another model.' }, { status: 503 })
    }
  }
  return Response.json({ error: 'No subscription is ready. Check your login or limit, or choose an API model.' }, { status: 503 })
}
