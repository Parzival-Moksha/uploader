// Which agent runtimes this machine can summon, read from disk (no process started): the summon menu's Claude Code,
// Codex and Hermes tiles go live from this, and say in one line what to install when one is missing.
//
// It mirrors where the agent engine looks (packages/oasis-agent-engine/src/claude.js resolveClaude, hermes.js
// ACP_RUNTIMES and hermesCommand); keep the two in step. Codex runs through the Apache-2.0 adapter
// @agentclientprotocol/codex-acp (it carries its own Codex CLI) on the person's own Codex login (~/.codex/auth.json,
// written by `codex login`) or an API key; the engine hides the adapter's browser sign-in, so a login must exist.

import fs from 'fs'
import os from 'os'
import path from 'path'
import { installGuide, signInGuide, systemOf, type Guide } from './install-guides'

export type RuntimeId = 'claude' | 'codex' | 'hermes'

export interface RuntimeState {
  /** Ready to summon from the circle. */
  ready: boolean
  /** One line for the tile when it is not ready (what to install or do), '' when ready. */
  missing: string
  /** A step the Oasis can do itself (POST /api/local/runtime-setup), when that is all that is missing. */
  setup?: 'codex-adapter'
  /** Shown under the name when ready: where it signs in, for example. */
  detail?: string
}

export type RuntimeReport = Record<RuntimeId, RuntimeState>

/** The adapter version the Oasis installs (the one checked against the engine, 28 Nov 2026). */
export const CODEX_ADAPTER = '@agentclientprotocol/codex-acp@2.12.1'
/** Where the Oasis installs it (the engine looks here first). */
export function codexAdapterHome(home = os.homedir()): string {
  return path.join(home, '.oasis', 'runtimes', 'codex-acp')
}

interface Env { platform: NodeJS.Platform; home: string; env: NodeJS.ProcessEnv; exists: (file: string) => boolean; read: (file: string) => string }

const realEnv = (): Env => ({
  platform: process.platform,
  home: os.homedir(),
  env: process.env,
  exists: (file) => { try { return fs.existsSync(file) } catch { return false } },
  read: (file) => { try { return fs.readFileSync(file, 'utf8') } catch { return '' } },
})

/** Matches packages/oasis-agent-engine/src/signin.js isDesktopAppClaude so desktop claude.exe is never counted as the CLI. */
export function isDesktopClaudeBinary(file: string): boolean {
  const normalized = String(file || '').replace(/\//g, '\\')
  return /\\WindowsApps\\Claude_|\\Claude-Data\\|\\Claude\.app\\|\\AnthropicClaude\\/i.test(normalized)
}

function onPath(e: Env, names: string[], skip?: (file: string) => boolean): string {
  const dirs = (e.env.PATH || e.env.Path || '').split(e.platform === 'win32' ? ';' : ':').filter(Boolean)
  for (const dir of dirs) for (const name of names) {
    const file = path.join(dir, name)
    if (e.exists(file) && !(skip && skip(file))) return file
  }
  return ''
}

function appData(e: Env): string {
  return e.env.APPDATA || path.join(e.home, 'AppData', 'Roaming')
}

/** The sentence and its line together, for a place that has no Copy button. */
const inOneLine = (guide: Guide) => `${guide.say} \`${guide.line}\``

export function claudeState(e: Env = realEnv()): RuntimeState {
  const names = e.platform === 'win32' ? ['claude.exe', 'claude.cmd'] : ['claude']
  const found = Boolean(e.env.OASIS_CLAUDE_BIN) || Boolean(onPath(e, names, isDesktopClaudeBinary))
    || e.exists(path.join(e.home, '.local', 'bin', e.platform === 'win32' ? 'claude.exe' : 'claude'))
  if (!found) return { ready: false, missing: inOneLine(installGuide('claude', systemOf(e.platform))) }
  return { ready: true, missing: '' }
}

function codexAdapterFound(e: Env): boolean {
  if (e.env.OASIS_CODEX_BIN) return true
  const inside = ['node_modules', '@agentclientprotocol', 'codex-acp', 'dist', 'index.js']
  return e.exists(path.join(codexAdapterHome(e.home), ...inside)) || e.exists(path.join(appData(e), 'npm', ...inside))
}

const CODEX_TOKEN_FIELDS = ['access_token', 'refresh_token', 'id_token'] as const

function hasNonEmptyTokenField(tokens: unknown): boolean {
  if (!tokens || typeof tokens !== 'object' || Array.isArray(tokens)) return false
  const record = tokens as Record<string, unknown>
  return CODEX_TOKEN_FIELDS.some(field => typeof record[field] === 'string' && (record[field] as string).trim().length > 0)
}

/** The Codex login the adapter will use: ChatGPT (~/.codex/auth.json) or an API key, '' when there is none. */
export function codexLogin(e: Env = realEnv()): string {
  if ((e.env.CODEX_API_KEY && e.env.CODEX_API_KEY.trim()) || (e.env.OPENAI_API_KEY && e.env.OPENAI_API_KEY.trim())) return 'an OpenAI API key'
  const codexHome = e.env.CODEX_HOME || path.join(e.home, '.codex')
  const text = e.read(path.join(codexHome, 'auth.json'))
  if (!text) return ''
  try {
    const auth = JSON.parse(text) as { auth_mode?: string; OPENAI_API_KEY?: unknown; tokens?: unknown }
    if (hasNonEmptyTokenField(auth?.tokens)) return 'your ChatGPT login'
    if (typeof auth?.OPENAI_API_KEY === 'string' && auth.OPENAI_API_KEY.trim()) return 'an OpenAI API key'
  } catch { /* not JSON: no usable login */ }
  return ''
}

export function codexState(e: Env = realEnv()): RuntimeState {
  const login = codexLogin(e)
  const local = e.env.LOCALAPPDATA || path.join(e.home, 'AppData', 'Local')
  const knownCodex = e.platform === 'win32'
    ? path.join(local, 'Programs', 'OpenAI', 'Codex', 'bin', 'codex.exe')
    : path.join(e.home, '.local', 'bin', 'codex')
  const cli = Boolean(onPath(e, e.platform === 'win32' ? ['codex.cmd', 'codex.exe', 'codex'] : ['codex']))
    || e.exists(knownCodex)
  if (!login) {
    return { ready: false, missing: cli ? `Sign in to Codex once: \`${signInGuide('codex', systemOf(e.platform)).line}\` in a terminal.` : inOneLine(installGuide('codex', systemOf(e.platform))) }
  }
  if (!codexAdapterFound(e)) {
    return { ready: false, missing: 'One step left: the Oasis installs its Codex bridge (about 540 MB, a few minutes).', setup: 'codex-adapter', detail: login }
  }
  return { ready: true, missing: '', detail: `on ${login}` }
}

export function hermesState(e: Env = realEnv()): RuntimeState {
  if (e.env.OASIS_HERMES_BIN) return { ready: true, missing: '' }
  const local = e.env.LOCALAPPDATA || path.join(e.home, 'AppData', 'Local')
  const candidates = e.platform === 'win32'
    ? [path.join(local, 'hermes', 'bin', 'hermes.exe'), path.join(local, 'hermes', 'hermes-agent', 'venv', 'Scripts', 'hermes.exe')]
    : [path.join(e.home, '.hermes', 'bin', 'hermes'), path.join(e.home, '.hermes', 'hermes-agent', 'venv', 'bin', 'hermes')]
  const found = candidates.some(e.exists) || Boolean(onPath(e, e.platform === 'win32' ? ['hermes.exe', 'hermes.cmd'] : ['hermes']))
  if (!found) return { ready: false, missing: inOneLine(installGuide('hermes', systemOf(e.platform))) }
  return { ready: true, missing: '' }
}

export function runtimeReport(e: Env = realEnv()): RuntimeReport {
  return { claude: claudeState(e), codex: codexState(e), hermes: hermesState(e) }
}
