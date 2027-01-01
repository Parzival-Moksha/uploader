// Server only. The engine's public view tells us which logins can run Sonnet.
// Only the local accounts file can supply a folder or subscription token.
import 'server-only'
import fs from 'node:fs'
import path from 'node:path'
import { clientToken } from '../../packages/oasis-agent-engine/src/token.js'
import { engineHttpBase } from './agent-engine-http'
import { buildClaudeCliEnv } from './claude-cli-env'

interface WindowState { status?: string; utilization?: number; resetsAt?: number }
interface LoginState {
  id: string
  login?: string
  signedOut?: { at?: number; retryAt?: number }
  exhaustedUntil?: number
  modelsOut?: Record<string, number>
  windows?: Record<string, WindowState>
  sameAs?: string
  duplicateOf?: string
}
interface Account { id: string; configDir?: string; token?: string; priority?: number }
interface Runtime {
  found?: boolean; ready?: boolean; loggedIn?: boolean; problem?: string
  adapter?: { found?: boolean }
  version?: string
  models?: { current?: string; list?: { id?: string }[] }
}
interface Health {
  accounts?: { accounts?: LoginState[]; allExhausted?: boolean; villageDefault?: string }
  runtimes?: { codex?: Runtime; claude?: Runtime }
}

export function checkerRosterPath(): string {
  return process.env.OASIS_ROSTER || path.join(process.cwd(), 'data', 'agent-engine.local.json')
}

function localFile<T>(name: string, override?: string): T | null {
  try {
    const file = override || path.join(path.dirname(checkerRosterPath()), name)
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as T
  } catch { return null }
}

// No page-supplied host, redirects or plan changes. The no-argument planMove
// query reports each runtime's remaining usage and whether it bills per token.
async function engineRead<T>(plan = false): Promise<T | null> {
  const local = engineHttpBase('local')
  if (!local) return null
  try {
    const token = clientToken()
    const response = await fetch(new URL(plan ? '/api/cmd' : '/health', local), {
      ...(plan ? { method: 'POST', body: JSON.stringify({ cmd: 'planMove' }) } : {}),
      headers: { ...(token ? { 'x-oasis-token': token } : {}), ...(plan ? { 'content-type': 'application/json' } : {}) },
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(plan ? 3000 : 1500),
    })
    if (!response.ok) return null
    const result = await response.json()
    // Both the HTTP handler and the planMove command return an { ok, data } envelope.
    if (result?.ok !== true) return null
    if (plan) return result.data?.ok === true ? result.data.data as T : null
    return result as T
  } catch { return null }
}

const ms = (value: number | undefined) => value && value < 1e12 ? value * 1000 : value || 0

function quotaBlocked(login: LoginState | undefined, now: number): boolean {
  if (!login) return false
  if (ms(login.exhaustedUntil) > now || ms(login.modelsOut?.sonnet) > now) return true
  return Object.entries(login.windows || {}).some(([name, window]) => {
    if (!window || !/^(five_hour|seven_day|seven_day_sonnet)$/.test(name)) return false
    if (window.resetsAt && ms(window.resetsAt) <= now) return false
    return window.status === 'rejected' || (window.utilization ?? 0) >= 1
  })
}

// Read only. Constructing the engine's Accounts class here would also migrate
// its state and link login folders, which belong to the running engine.
export async function checkerAccounts() {
  const health = await engineRead<Health>()
  const live = health?.accounts
  const rows = Array.isArray(live?.accounts) ? live.accounts : []
  const saved = localFile<{ accounts: Record<string, LoginState>; villageDefault?: string }>('claude-accounts.state.local.json', process.env.OASIS_ACCOUNTS_STATE)
  const configured = localFile<{ accounts: Account[] }>('claude-accounts.local.json', process.env.OASIS_ACCOUNTS)
  const byId = new Map<string, Account>()
  byId.set('cli', { id: 'cli', priority: 1000 })
  for (const raw of Array.isArray(configured?.accounts) ? configured.accounts : []) {
    if (typeof raw?.id !== 'string') continue
    const id = raw.id.trim().slice(0, 40).toLowerCase().replace(/[^a-z0-9_-]+/g, '-')
    if (!id || byId.has(id)) continue
    const configDir = typeof raw.configDir === 'string' ? raw.configDir.trim() : ''
    const token = typeof raw.token === 'string' ? raw.token.trim() : ''
    const priority = Number.isFinite(Number(raw.priority)) ? Number(raw.priority) : 100
    if (configDir && path.isAbsolute(configDir)) byId.set(id, { id, priority, configDir })
    else if (token) byId.set(id, { id, priority, token })
  }
  const now = Date.now()
  const state = (id: string) => rows.length ? rows.find(row => row?.id === id) : saved?.accounts?.[id]
  const selected = live?.villageDefault ?? saved?.villageDefault ?? 'cli'
  const preferred = state(selected)?.sameAs || selected
  const group = (id: string) => rows.length ? state(id)?.sameAs || id : saved?.accounts?.[id]?.login || id
  const quotasOut = new Set([...byId.keys()].filter(id => quotaBlocked(state(id), now)).map(group))
  for (const row of rows) if (row?.sameAs && quotaBlocked(row, now)) quotasOut.add(row.sameAs)
  // Match Accounts.chooseAmong for automatic selection. Prefer room to finish
  // a check, then the earliest weekly reset and the configured priority.
  const rank = ({ id }: Account) => {
    if (id === preferred) return -1
    const windows = state(id)?.windows
    const full = (w: WindowState | undefined, threshold: number) =>
      (w?.utilization || 0) >= threshold && (!w?.resetsAt || ms(w.resetsAt) > now)
    return full(windows?.five_hour, 0.8) || full(windows?.seven_day, 0.95) ? 1 : 0
  }
  const reset = (a: Account) => {
    const at = ms(state(a.id)?.windows?.seven_day?.resetsAt)
    return at > now ? at : Infinity
  }
  const seen = new Set<string>()
  const claude = [...byId.values()].filter(account => {
    if (live?.allExhausted || health?.runtimes?.claude?.found === false) return false
    const row = state(account.id)
    if (row?.sameAs || row?.duplicateOf || (rows.length && !row)) return false
    if (account.id === 'cli' && health?.runtimes?.claude?.loggedIn === false) return false
    // Quotas are shared. A failed sign-in belongs only to that login folder.
    if (row?.signedOut) {
      const savedOut = saved?.accounts?.[account.id]?.signedOut
      const retry = row.signedOut.retryAt ?? (savedOut?.at === row.signedOut.at ? savedOut?.retryAt : undefined)
      if (!retry || ms(retry) > now) return false
    }
    return !quotasOut.has(group(account.id))
  }).sort((a, b) => rank(a) - rank(b) || reset(a) - reset(b) || (a.priority ?? 100) - (b.priority ?? 100))
    .filter(({ id }) => {
      const key = group(id)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  return { claude, exhausted: Boolean(live?.allExhausted || quotasOut.size), codex: () => codexModel(health) }
}

async function codexModel(health: Health | null): Promise<string | null> {
  const runtime = health?.runtimes?.codex
  if (!runtime || runtime.found === false || runtime.loggedIn === false || runtime.problem) return null
  // A direct exec needs the signed-in CLI, not the engine's optional ACP adapter.
  const direct = runtime.found && runtime.loggedIn && runtime.version && runtime.adapter?.found === false
  if (!runtime.ready && !direct) return null
  const held = localFile<{ apps?: { codex?: { until?: number } } }>('agent-engine.apps-out.local.json')
  if (ms(held?.apps?.codex?.until) > Date.now()) return null
  type App = { id: string; problem: string | null; perToken: boolean; left: number | null }
  const plan = await engineRead<{ apps: App[] }>(true)
  const app = Array.isArray(plan?.apps) ? plan.apps.find(item => item?.id === 'codex') : null
  if (!app || app.perToken !== false) return null
  if (app.left !== null && !(typeof app.left === 'number' && app.left > 0 && app.left <= 1)) return null
  if (app.problem !== null && !(direct && app.problem === 'not set up and signed in on this computer')) return null
  // Ask the CLI for an explicit model so status is meaningful even without a model event.
  const available = Array.isArray(runtime?.models?.list) ? runtime.models.list.map(m => m?.id) : []
  const valid = (id: unknown): id is string => typeof id === 'string' && /^gpt-[a-z0-9.-]{1,48}$/i.test(id)
  return available.find(id => valid(id) && /mini/i.test(id)) || (valid(runtime?.models?.current) ? runtime.models.current : available.find(valid)) || 'gpt-5.4-mini'
}

// A checker gets the standard OS paths, proxy/CA setup and exactly one login.
// No agent sockets, API keys, alternate billing providers, CLI flags or engine token.
export function checkerEnv(account?: Account): NodeJS.ProcessEnv {
  const base = account ? buildClaudeCliEnv() : process.env
  const env = Object.fromEntries(Object.entries(base).filter(([name]) =>
    /^(path|pathext|systemroot|windir|comspec|home|userprofile|homedrive|homepath|appdata|localappdata|temp|tmp|tmpdir|lang|lc_all|username|user|shell|https?_proxy|all_proxy|no_proxy|node_extra_ca_certs|ssl_cert_file|ssl_cert_dir)$/i.test(name)
  )) as NodeJS.ProcessEnv
  if (account) {
    env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = '1'
    env.DISABLE_AUTOUPDATER = '1'
    if (base.CLAUDE_CODE_GIT_BASH_PATH) env.CLAUDE_CODE_GIT_BASH_PATH = base.CLAUDE_CODE_GIT_BASH_PATH
    if (account.configDir) env.CLAUDE_CONFIG_DIR = account.configDir
    else if (account.token) env.CLAUDE_CODE_OAUTH_TOKEN = account.token
    else if (base.CLAUDE_CONFIG_DIR) env.CLAUDE_CONFIG_DIR = base.CLAUDE_CONFIG_DIR
  } else {
    if (base.CODEX_HOME) env.CODEX_HOME = base.CODEX_HOME
    env.NO_BROWSER = '1'
  }
  return env
}

export function accountName(account: Account): string {
  return account.id === 'cli' ? 'default login' : account.id
}
