// What the summon circle may offer: Claude Code, Codex and Hermes, each live or with the one line that says what to
// install. The engine's `runtimes` command (Hermes builder, 28 Nov) is the answer; an engine without it falls back to
// the page server's own look at the disk (src/lib/village/runtime-check.ts via /api/local/summon-defaults).

import { useEffect, useState } from 'react'
import { getAgentEngineClient } from '../../lib/agent-engine-client'
import type { EngineHermesProfileState, EngineRuntimeReport, EngineRuntimeState } from '../../lib/agent-engine-types'
import type { RuntimeReport } from '../../lib/village/runtime-check'

export type SummonRuntime = 'claude' | 'codex' | 'hermes' | 'grok' | 'gemini' | 'pi' | 'opencode' | 'mazed'

/** A Codex villager's own look (CC0, its VRM says so), so it reads apart from a Claude one at a glance. */
export const CODEX_BODY = '/avatars/gallery/CosmicBot.vrm'
/** A Grok villager's own look (EYE Cleric, CC0: black and gold), for the same reason. */
export const GROK_BODY = '/avatars/gallery/EYECleric.vrm'
/** Grok Build signs in with the person's own Grok account (xAI); this is the line to type. */
export const GROK_LOGIN = 'grok login'

export interface KindState {
  /** null while nobody has answered yet. */
  ready: boolean | null
  /** The tile's second line. */
  line: string
  /** When not ready: the one line saying what to install or do. */
  missing: string
  /** Shown above the Summon button when ready (e.g. Codex's one-time setup on the first summon). */
  hint: string
  models: Array<{ value: string; displayName?: string }>
  /** Its own permission modes, [id, label], when the engine named them (Codex). */
  modes: Array<[string, string]>
  defaultMode: string
  /** Hermes: which of its homes can start (engine `runtimes`, from 'hermes status'); [] until it has read them. */
  profiles: EngineHermesProfileState[]
  /** The one line to paste, shown with a Copy button (never run by itself; Anorak 4 Dec). */
  copy?: string
}

const LINES: Record<SummonRuntime, string> = {
  claude: 'Codes in a folder, on your Claude plan',
  codex: 'Codes in a folder, on your ChatGPT plan',
  hermes: 'Its own model, soul and memory',
  grok: 'Codes in a folder, on your Grok plan',
  gemini: "Runs on Google's Antigravity, on your Google plan",
  pi: 'Your own model, on Pi: Ollama, LM Studio, OpenRouter or any address',
  opencode: 'Codes in a folder, on the providers you set up in OpenCode',
  mazed: 'A live voice character you talk with',
}
/**
 * An engine without `runtimes` is older than 155648f0: it also lacks the fixed world gate (e1b91dab) and Codex's
 * one-time setup, so Codex is never offered on it (Hermes builder, 28 Nov 01:35).
 */
export const OLD_ENGINE_CODEX: Pick<KindState, 'line' | 'missing'> = {
  line: 'Restart the agent engine',
  missing: 'This engine is older than Codex support: restart it (Menu > Settings > Misc, Restart next to the agent engine), then summon Codex.',
}
const CODEX_SETUP_HINT = 'The first Codex summon sets Codex up for the Oasis once (a 540 MB download, a few minutes); it shows as starting until then.'

/** A runtime's models for the form: Codex's { current, list } or Grok's plain list ([{ id, default }]). */
function modelOptions(models: EngineRuntimeState['models']): Array<{ value: string; displayName?: string }> {
  const list = Array.isArray(models) ? models : models?.list || []
  return list.map(model => ({ value: model.id, displayName: model.name }))
}

/**
 * Windows PowerShell refuses npm.ps1 by its execution policy (the owner's first install, 4 Dec: 'npm install -g' x3,
 * PSSecurityException); npm.cmd is no script to the policy (Tyler, d22a0229). On a Windows browser an npm line shown to
 * paste says npm.cmd; elsewhere it stays npm. Pure: the platform test is passed in for tests.
 */
export function npmForShell(text: string, windows = typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent)): string {
  return windows ? text.replace(/(^|`|\s)npm install /g, '$1npm.cmd install ') : text
}

const checking = (kind: SummonRuntime): KindState => ({ ready: null, line: LINES[kind], missing: '', hint: '', models: [], modes: [], defaultMode: '', profiles: [] })

/**
 * The three tiles from the engine's report, else the page's own, else "checking". Codex comes from the page's own
 * report only once the engine has refused `runtimes` (an old engine); while its first answer is on the way, Codex
 * says "checking" (a new engine's first read takes a few seconds). Pure: tested.
 */
export function kindStates(engine: EngineRuntimeReport | null, page: RuntimeReport | null | undefined, engineRefused = true): Record<SummonRuntime, KindState> {
  const out = { claude: checking('claude'), codex: checking('codex'), hermes: checking('hermes'), grok: checking('grok'), gemini: checking('gemini'), pi: checking('pi'), opencode: checking('opencode'), mazed: checking('mazed') }
  if (engine && (engine.claude || engine.codex || engine.hermes || engine.grok || engine.gemini || engine.pi || engine.opencode)) {
    const c = engine.claude
    // The owner's first install (4 Dec): the Claude app only, and the circle's npm line failed for him. A newer engine
    // says it in its own sentence (installText) with the native installer line to copy, and says a missing sign-in
    // before he presses (signIn); an older engine's words stay as they were. Ready: who pays, in one line, when the
    // engine says it (pays.line, Anorak's yes via Citizens: 'Claude agents run on your API key.' or '... subscription.').
    if (c) {
      out.claude = !c.found
        ? (c.installText
          ? { ...out.claude, ready: false, line: 'Not installed', missing: c.installText, copy: c.install || undefined }
          : { ...out.claude, ready: false, line: 'Not installed', missing: c.install || 'Install Claude Code, then run `claude` once to sign in.' })
        : c.signIn ? { ...out.claude, ready: false, line: 'Sign in first', missing: c.signIn } : { ...out.claude, ready: true, ...(c.pays?.line ? { line: c.pays.line } : {}) }
    }
    const x = engine.codex
    if (x) {
      if (x.loggedIn) {
        out.codex = {
          ...out.codex,
          ready: true,
          hint: x.adapter && !x.adapter.found ? (x.adapter.installing || x.adapter.error ? codexSetupLine(x.adapter) : x.setup || CODEX_SETUP_HINT) : '',
          line: x.adapter?.installing ? codexSetupLine(x.adapter, true) : LINES.codex,
          models: modelOptions(x.models),
          modes: (x.modes || []).map(mode => [mode.id, mode.name || mode.id] as [string, string]),
          defaultMode: x.modes?.find(mode => mode.default)?.id || '',
        }
      }
      else out.codex = { ...out.codex, ready: false, line: x.found ? 'Sign in first' : 'Not installed', missing: npmForShell((x.found ? x.login : x.install) || x.install || 'Install Codex (`npm install -g @openai/codex`), then run `codex login` once.') }
    }
    // Grok Build (xAI's CLI, ACP 'grok agent stdio'): live once found and signed in; an engine that does not say whether it
    // is signed in yet: live, with the sign-in line as a hint (the summon would answer with Grok's own sign-in error).
    const k = engine.grok
    if (k) {
      if (!k.found) out.grok = { ...out.grok, ready: false, line: 'Not installed', missing: k.install || "Install Grok Build, xAI's command-line agent, then run `grok login` once." }
      else if (k.loggedIn === false) out.grok = { ...out.grok, ready: false, line: 'Sign in first', missing: `Sign in to Grok once: run \`${k.login || GROK_LOGIN}\` in a terminal (it needs a Grok plan that includes Grok Build).` }
      else out.grok = { ...out.grok, ready: true, hint: k.loggedIn == null ? `If it says it is not signed in: run \`${GROK_LOGIN}\` in a terminal once.` : '', models: modelOptions(k.models), modes: (k.modes || []).map(mode => [mode.id, mode.name || mode.id] as [string, string]), defaultMode: k.modes?.find(mode => mode.default)?.id || '' }
    }
    // Gemini = Google's own Antigravity CLI (agy) over ACP, on his own Google sign-in. The engine cannot tell whether he
    // signed in (agy keeps it in its keyring), so once installed it is live, with the sign-in steps as a hint; a summon
    // before signing in answers with those same steps (hermes.js GEMINI_SIGN_IN), never a browser opened for him.
    const gm = engine.gemini
    if (gm) out.gemini = gm.found ? { ...out.gemini, ready: true, hint: gm.login ? `Signed in to Gemini yet? If not: ${gm.login}.` : '', models: modelOptions(gm.models) } : { ...out.gemini, ready: false, line: 'Not installed', missing: "Install Google's Antigravity CLI (agy): paste this line in PowerShell, then run agy once and sign in with Google.", copy: gm.install || undefined }
    // OpenCode (sst/opencode) over ACP, `opencode acp`: live once found (it has free models with no sign-in); its own
    // providers are signed in with `opencode auth login`, said as a hint. Older engines do not report it: not offered.
    const oc = engine.opencode
    if (!oc) out.opencode = { ...out.opencode, ready: false, line: OLD_ENGINE_CODEX.line, missing: OLD_ENGINE_CODEX.missing.replace('summon Codex', 'summon OpenCode').replace('Codex support', 'OpenCode support') }
    else out.opencode = oc.found
      ? { ...out.opencode, ready: true, hint: `Runs on the models OpenCode offers you. To add your own providers: \`${oc.login || 'opencode auth login'}\` in a terminal, once.`, models: modelOptions(oc.models) }
      : { ...out.opencode, ready: false, line: 'Not installed', missing: 'Install OpenCode, then summon again. Its own installer line:', copy: npmForShell(oc.install || 'npm install -g opencode-ai') }
    // Any model (Pi, Hermes builder): the engine sets Pi up once at the first summon, so it is live wherever this Node runs
    // it; an engine that answers runtimes without pi is older than it (restart).
    const pi = engine.pi
    if (!pi) out.pi = { ...out.pi, ready: false, line: OLD_ENGINE_CODEX.line, missing: OLD_ENGINE_CODEX.missing.replace('summon Codex', 'summon Any model').replace('Codex support', 'Any model') }
    else if (pi.nodeOk === false) out.pi = { ...out.pi, ready: false, line: 'Needs a newer Node.js', missing: pi.nodeLine || `Any model needs Node.js ${pi.nodeNeeds || '22.19'} or newer: install the current LTS from nodejs.org, then restart the Oasis.` }
    else out.pi = { ...out.pi, ready: true, hint: pi.installing || pi.error ? (pi.error ? `Getting Pi ready failed: ${pi.error}` : piProgressLine(pi.bytes, pi.expected, pi.download)) : pi.found ? '' : pi.setup || 'The first summon gets Pi ready for the Oasis, once (about 150 MB).' }
    const h = engine.hermes
    if (h) out.hermes = h.found ? { ...out.hermes, ready: true, profiles: h.profiles || [] } : { ...out.hermes, ready: false, line: 'Not installed', missing: h.install || 'Install Hermes Agent, then run `hermes setup` once.' }
    return out
  }
  if (page) {
    out.claude = page.claude.ready ? { ...out.claude, ready: true } : { ...out.claude, ready: false, line: 'Not installed', missing: page.claude.missing }
    // The engine did not answer `runtimes`: never Codex (see OLD_ENGINE_CODEX). What is missing on this computer
    // still comes first, so a newcomer learns the install line before the restart one.
    const x = page.codex
    if (!engineRefused) out.codex = out.codex
    else out.codex = x.ready || x.setup
      ? { ...out.codex, ready: false, ...OLD_ENGINE_CODEX }
      : { ...out.codex, ready: false, line: /sign in/i.test(x.missing) ? 'Sign in first' : 'Not installed', missing: x.missing }
    out.hermes = page.hermes.ready ? { ...out.hermes, ready: true } : { ...out.hermes, ready: false, line: 'Not installed', missing: page.hermes.missing }
    if (engineRefused) out.grok = { ...out.grok, ready: false, ...OLD_ENGINE_CODEX, missing: OLD_ENGINE_CODEX.missing.replace('summon Codex', 'summon Grok').replace('Codex support', 'Grok support') }
    if (engineRefused) out.pi = { ...out.pi, ready: false, ...OLD_ENGINE_CODEX, missing: OLD_ENGINE_CODEX.missing.replace('summon Codex', 'summon Any model').replace('Codex support', 'Any model') }
    if (engineRefused) out.opencode = { ...out.opencode, ready: false, ...OLD_ENGINE_CODEX, missing: OLD_ENGINE_CODEX.missing.replace('summon Codex', 'summon OpenCode').replace('Codex support', 'OpenCode support') }
    if (engineRefused) out.gemini = { ...out.gemini, ready: false, ...OLD_ENGINE_CODEX, missing: OLD_ENGINE_CODEX.missing.replace('summon Codex', 'summon Gemini').replace('Codex support', 'Gemini support') }
  }
  return out
}

export interface EngineRuntimesView {
  /** The engine's last answer (kept across the polls), null until it answers. */
  report: EngineRuntimeReport | null
  /** The engine said it has no `runtimes` command: an engine older than Codex support. */
  refused: boolean
}

/** Any model's one-time download while it runs (Pi and, on an older Node, its own Node.js; Hermes builder 9ede3a02).
 * bytes and expected are the unpacked size on disk, download the size off the internet: a share, never "120 of 249 MB"
 * beside a setup line that said about 64 MB. */
export function piProgressLine(bytes: number | null | undefined, expected: number | null | undefined, download?: number | null): string {
  if (expected && bytes != null) return `Getting Pi ready for the Oasis, once: ${Math.min(99, Math.floor((bytes / expected) * 100))}%…`
  return `Getting Pi ready for the Oasis, once${download ? ` (about ${Math.max(1, Math.round(download / 1e6))} MB)` : ''}…`
}

/** An engine's answer to a command it does not have (index.js: `unknown command <name>`). */
export function isUnknownCommand(error: unknown): boolean {
  return /unknown command/i.test(error instanceof Error ? error.message : String(error))
}

/** The engine's report while the menu is open, asked again every few seconds (a login or an install shows up by itself). */
export function useEngineRuntimes(open: boolean, connected: boolean, nonce = 0): EngineRuntimesView {
  const [view, setView] = useState<EngineRuntimesView>({ report: null, refused: false })
  useEffect(() => {
    if (!open || !connected) return
    let live = true
    let timer: number | undefined
    const ask = () => {
      getAgentEngineClient().cmd('runtimes', {}, { timeoutMs: 30_000 })
        .then(result => { if (live && result && typeof result === 'object') setView({ report: result, refused: false }) })
        // An old engine refuses the command; a slow first answer (a timeout) keeps "checking".
        .catch(error => { if (live && isUnknownCommand(error)) setView(current => ({ ...current, refused: true })) })
        .finally(() => { if (live) timer = window.setTimeout(ask, 5000) })
    }
    ask()
    return () => { live = false; window.clearTimeout(timer) }
  }, [open, connected, nonce])
  return view
}

/**
 * The runtime a newcomer's first agent (the Guide) runs on from the page server's own report: Claude Code when it is
 * there, else Codex, else none. (Here, not in runtime-check.ts: that file reads the disk and is server-only.)
 */
export function guideRuntime(report: Pick<RuntimeReport, 'claude' | 'codex'> | null | undefined): 'claude' | 'codex' | null {
  if (!report) return 'claude'
  if (report.claude.ready) return 'claude'
  if (report.codex.ready) return 'codex'
  return null
}

/** The same folder, whatever its slashes and case (Windows paths). */
const samePath = (a: string, b: string) => a.replace(/[\\/]+/g, '/').replace(/\/$/, '').toLowerCase() === b.replace(/[\\/]+/g, '/').replace(/\/$/, '').toLowerCase()

/** A Hermes home's state from the engine's list: by its folder, or main by its name. */
export function hermesProfileState(value: string, mainPath: string, states: EngineHermesProfileState[]): EngineHermesProfileState | null {
  const folder = value || mainPath
  return states.find(state => (folder && samePath(state.path, folder)) || (!value && state.name === 'main')) || null
}

/**
 * Which profile the Hermes form starts on (Hermes builder, 29 Nov: main preselected but not signed in): the saved
 * one unless it cannot start, else the first that can (true), else the first that cannot be judged (null), never one
 * that cannot start. options: '' (main, the Hermes's own home) and each other home's folder. Pure: tested.
 */
export function pickHermesProfile(saved: string, options: string[], mainPath: string, states: EngineHermesProfileState[]): string {
  if (!states.length) return saved
  const state = (value: string) => hermesProfileState(value, mainPath, states)?.ready
  if (options.includes(saved) && state(saved) !== false) return saved
  return options.find(value => state(value) === true) ?? options.find(value => state(value) == null) ?? saved
}

/** Its line in the menu: "main · gpt-5", or "main · not signed in (run hermes model)" when it cannot start. */
export function hermesProfileLabel(name: string, model: string | null | undefined, state: EngineHermesProfileState | null): string {
  if (state?.ready === false) return `${name} · can't start yet${state.fix ? ` (run ${state.fix})` : ''}`
  return `${name}${model ? ` · ${model}` : ''}${state?.ready === true ? ' ✓' : ''}`
}

/**
 * Codex's first summon downloads its bridge once (about 540 MB): how far it is, in words, from the engine's
 * runtimes.codex.adapter (Hermes builder's b2dae574). '' when there is nothing to say. short: for the tile's one line.
 * For the first quests too (quest 4's hint reads the same field).
 */
export function codexSetupLine(adapter: { found?: boolean; installing?: boolean; bytes?: number | null; expected?: number | null; error?: string | null } | null | undefined, short = false): string {
  if (!adapter || adapter.found) return ''
  const mb = (n: number) => Math.round(n / 1e6)
  const expected = adapter.expected || 540e6
  if (adapter.installing) {
    const so = typeof adapter.bytes === 'number' && adapter.bytes > 0 ? `${mb(adapter.bytes)} of about ${mb(expected)} MB` : `about ${mb(expected)} MB`
    return short ? `Getting ready: ${so}` : `Getting Codex ready for the Oasis, once: ${so}. It starts by itself when that is done.`
  }
  if (adapter.error) return short ? 'Setup failed: see below' : `Setting Codex up failed: ${adapter.error}`
  return short ? '' : CODEX_SETUP_HINT
}
