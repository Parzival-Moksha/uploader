// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// CONSOLE RING BUFFER — captures ALL server-side output for live streaming
// ─═̷─═̷─ॐ─═̷─═̷─ Persists across HMR via globalThis ─═̷─═̷─ॐ─═̷─═̷─
// Intercepts: console.log/warn/error/info + process.stdout + process.stderr
// This catches Next.js internal logs, compilation messages, 404s, route timing
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

import { format } from 'node:util'

export interface ConsoleLine {
  ts: number
  level: 'log' | 'warn' | 'error' | 'info'
  text: string
}

const MAX_LINES = 800
const SYMBOL = Symbol.for('oasis-console-buffer')

interface ConsoleBuffer {
  lines: ConsoleLine[]
  listeners: Set<(line: ConsoleLine) => void>
  patched: boolean
  stdioPatched: boolean
}

function getBuffer(): ConsoleBuffer {
  const g = globalThis as Record<symbol, ConsoleBuffer>
  if (!g[SYMBOL]) {
    g[SYMBOL] = { lines: [], listeners: new Set(), patched: false, stdioPatched: false }
  }
  return g[SYMBOL]
}

function push(line: ConsoleLine) {
  const buf = getBuffer()
  buf.lines.push(line)
  if (buf.lines.length > MAX_LINES * 1.25) buf.lines = buf.lines.slice(-MAX_LINES)
  for (const fn of buf.listeners) fn(line)
}

// Strip ANSI for dedup matching but preserve it for display
function stripAnsi(s: string): string {
  return s.replace(/\x1b\[[0-9;]*m/g, '')
}

/** Dedup window: skip stdout lines that are exact copies of recent console.log output */
const DEDUP_WINDOW = 20
const _recentConsoleTexts: string[] = []

// True while a patched console method is running its original function.
// The stdio wrappers then capture what the console writes instead of storing
// it, so one console.log is one line — the text the console itself printed;
// the text dedup below stays for raw stdout writes.
let inConsoleCall = false

// What the patched stdio wrappers saw while a console method was running,
// in order. The stored line is built from this text, so the console's own
// formatting is the only formatting: an object's custom inspect and toJSON
// run once, exactly as they did for the printed line (a %j word goes through
// toJSON too). Nothing here runs a second format() pass of its own.
let consoleCapture: string[] = []

// Node's console methods end each write with one line ending. Drop exactly
// that one ending and keep the rest verbatim — trailing spaces are part of
// the printed line when a hook or argument ends with them, and an empty
// captured chunk (a hook that printed only its newline) is a real line,
// not a reason to format the arguments again.
function stripConsoleLineEnding(text: string): string {
  if (text.endsWith('\r\n')) return text.slice(0, -2)
  if (text.endsWith('\n') || text.endsWith('\r')) return text.slice(0, -1)
  return text
}

function addRecentConsoleText(text: string) {
  _recentConsoleTexts.push(stripAnsi(text))
  if (_recentConsoleTexts.length > DEDUP_WINDOW) _recentConsoleTexts.shift()
}

function isDuplicate(text: string): boolean {
  const stripped = stripAnsi(text)
  return _recentConsoleTexts.includes(stripped)
}

export function patchConsole() {
  const buf = getBuffer()
  if (buf.patched) return
  buf.patched = true

  const orig = {
    log: console.log.bind(console),
    warn: console.warn.bind(console),
    error: console.error.bind(console),
    info: console.info.bind(console),
  }

  function wrap(level: ConsoleLine['level'], origFn: (...args: unknown[]) => void) {
    return (...args: unknown[]) => {
      const was = inConsoleCall
      inConsoleCall = true
      // Everything the original console writes from here on belongs to this
      // call; the patched stdio wrappers capture it into consoleCapture.
      const mark = consoleCapture.length
      try {
        origFn(...args)
      } catch (err) {
        // A throw leaves nothing stored, so the text this call had written
        // before it threw is dropped with it, and its text must not be
        // remembered for dedup either.
        consoleCapture.length = mark
        throw err
      } finally {
        inConsoleCall = was
      }
      // The line is the text Node's console itself wrote while origFn ran,
      // captured by the stdio wrappers above: printf words, Error stacks,
      // causes, codes, Maps and cycles all survive because this IS the text
      // Node printed, not a re-serialization of the arguments. Only its
      // line ending is dropped, never other trailing characters.
      const captured = consoleCapture.splice(mark)
      let text: string
      if (captured.length > 0) {
        text = stripConsoleLineEnding(captured.join(''))
      } else {
        // The console wrote nothing through stdio during this call — stdio
        // was never patched — so format() builds the line here, once, the
        // way Node's console does. Whether the captured text would trim to
        // empty is NOT a signal to do that: Node prints a bare newline for
        // an inspect hook that returns empty, and that line is stored
        // empty, not rebuilt from a second inspection. A hook that throws
        // in this one pass is caught, so console.log never throws into the
        // caller after printing; the fallback (a string as-is, or [typeof
        // x] per argument) cannot throw, so a line is always stored.
        try {
          text = format(...args)
        } catch {
          text = args.map(a => (typeof a === 'string' ? a : `[${typeof a}]`)).join(' ')
        }
      }
      // Only a call that came back without an error has a line to remember;
      // a throw leaves nothing stored, so its text must not be deduped away.
      addRecentConsoleText(text)
      push({ ts: Date.now(), level, text })
    }
  }

  console.log = wrap('log', orig.log)
  console.warn = wrap('warn', orig.warn)
  console.error = wrap('error', orig.error)
  console.info = wrap('info', orig.info)
}

/**
 * Patch process.stdout.write and process.stderr.write to capture ALL server output
 * including Next.js internal logs, compilation messages, route timing, 404s, etc.
 * Safe to call multiple times — idempotent via stdioPatched flag.
 */
export function patchStdio() {
  const buf = getBuffer()
  if (buf.stdioPatched) return
  // Only patch in Node.js environment (not browser)
  if (typeof process === 'undefined' || !process.stdout || !process.stderr) return
  buf.stdioPatched = true

  const origStdoutWrite = process.stdout.write.bind(process.stdout) as typeof process.stdout.write
  const origStderrWrite = process.stderr.write.bind(process.stderr) as typeof process.stderr.write

  process.stdout.write = function (chunk: unknown, ...args: unknown[]): boolean {
    if (inConsoleCall) {
      // A patched console method is running: this is the text it printed.
      // Capture it for the stored line; the console call itself stores one
      // line from it, so nothing is pushed here and dedup stays untouched.
      consoleCapture.push(String(chunk))
    } else {
      const text = String(chunk).trimEnd()
      // Push non-empty, non-duplicate lines
      if (text && !isDuplicate(text)) {
        // Split multi-line output into individual lines
        const lines = text.split('\n')
        for (const line of lines) {
          const trimmed = line.trimEnd()
          if (trimmed) {
            push({ ts: Date.now(), level: 'log', text: trimmed })
          }
        }
      }
    }
    return (origStdoutWrite as Function).call(process.stdout, chunk, ...args)
  } as typeof process.stdout.write

  process.stderr.write = function (chunk: unknown, ...args: unknown[]): boolean {
    if (inConsoleCall) {
      // A patched console method is running (warn/error/info write here):
      // capture the printed text for its stored line; nothing is pushed here.
      consoleCapture.push(String(chunk))
    } else {
      const text = String(chunk).trimEnd()
      if (text && !isDuplicate(text)) {
        const lines = text.split('\n')
        for (const line of lines) {
          const trimmed = line.trimEnd()
          if (trimmed) {
            push({ ts: Date.now(), level: 'error', text: trimmed })
          }
        }
      }
    }
    return (origStderrWrite as Function).call(process.stderr, chunk, ...args)
  } as typeof process.stderr.write
}

export function getLines(): ConsoleLine[] {
  return getBuffer().lines
}

export function subscribe(fn: (line: ConsoleLine) => void): () => void {
  const buf = getBuffer()
  buf.listeners.add(fn)
  return () => { buf.listeners.delete(fn) }
}

export function clearBuffer() {
  getBuffer().lines = []
}
