// What the summon circle may offer: Claude Code, Codex and Hermes, each live or with the one line that says what to
// install. The engine's `runtimes` command (Hermes builder, 28 Nov) is the answer; an engine without it falls back to
// the page server's own look at the disk (src/lib/village/runtime-check.ts via /api/local/summon-defaults).

import { useEffect, useState } from 'react'
import { getAgentEngineClient } from '../../lib/agent-engine-client'
import type { EngineHermesProfileState, EngineRuntimeReport, EngineRuntimeState } from '../../lib/agent-engine-types'
import type { RuntimeReport } from '../../lib/village/runtime-check'
import { agyLogin, grokLogin, installGuide, openCodeLogin, LINE_COMING, SET_UP_THERE, signInGuide, type Guide, type KnownSystem, type System } from '../../lib/village/install-guides'
import { desktopDetectedLine, type DesktopAppReport, type InstallableCliId } from '../../lib/village/cli-install-spec'

export type SummonRuntime = 'claude' | 'codex' | 'hermes' | 'grok' | 'gemini' | 'pi' | 'opencode' | 'mazed'

/** A Codex villager's own look (CC0, its VRM says so), so it reads apart from a Claude one at a glance. */
export const CODEX_BODY = '/avatars/gallery/CosmicBot.vrm'
/** A Grok villager's own look (EYE Cleric, CC0: black and gold), for the same reason. */
export const GROK_BODY = '/avatars/gallery/EYECleric.vrm'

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
  /** Detected desktop app label (e.g. 'Claude desktop app') when its standalone CLI is not installed yet. */
  desktopApp?: string
}

const LINES: Record<SummonRuntime, string> = {
  claude: 'Codes in a folder, on your Claude plan',
  codex: 'Codes in a folder, on your ChatGPT plan',
  hermes: 'Its own model, soul and memory',
  grok: 'Codes in a folder, on your Grok plan',
  gemini: 'Gemini models, on your Google plan',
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

const checking = (kind: SummonRuntime): KindState => ({ ready: null, line: LINES[kind], missing: '', hint: '', models: [], modes: [], defaultMode: '', profiles: [] })

const notInstalled = (guide: Guide) => ({ ready: false, line: 'Not installed', missing: guide.say, copy: guide.line })
const notSignedIn = (guide: Guide) => ({ ready: false, line: 'Sign in first', missing: guide.say, copy: guide.line })

/**
 * The three tiles from the engine's report, else the page's own, else "checking". Codex comes from the page's own
 * report only once the engine has refused `runtimes` (an old engine); while its first answer is on the way, Codex
 * says "checking" (a new engine's first read takes a few seconds). Pure: tested.
 * What to paste comes from lib/village/install-guides.ts for `system` (the page server's platform), never from the
 * engine's own words: those were half sentences for some runtimes and held no line for others. While the system is not
 * known (null), only the line waits: a wrong system's line is worse than none, but the program is as missing as before,
 * so ready stays false and the summon form stays shut (Merge Kid, 26 Dec). 'unknown': nobody can say, so it says where to
 * go instead. `away`: read on a phone or a headset.
 */
export function kindStates(engine: EngineRuntimeReport | null, page: RuntimeReport | null | undefined, engineRefused: boolean, system: KnownSystem | null, away = false, desktopApps?: DesktopAppReport | null): Record<SummonRuntime, KindState> {
  if (system && system !== 'unknown') return statesFor(engine, page, engineRefused, system, away, desktopApps)
  const states = statesFor(engine, page, engineRefused, 'linux', away, desktopApps)
  for (const kind of Object.keys(states) as SummonRuntime[]) {
    if (states[kind].copy) states[kind] = { ...states[kind], missing: system ? SET_UP_THERE : LINE_COMING, copy: undefined }
  }
  // What to type there depends on the system too.
  states.opencode = { ...states.opencode, hint: '' }
  states.gemini = { ...states.gemini, hint: '' }
  return states
}

function withDesktopNote(
  id: InstallableCliId,
  base: KindState,
  desktopApps: DesktopAppReport | null | undefined,
): KindState {
  const desktop = desktopApps?.[id]
  if (!desktop?.found) return base
  return { ...base, desktopApp: desktop.label, missing: `${desktopDetectedLine(id)} ${base.missing}` }
}

function statesFor(engine: EngineRuntimeReport | null, page: RuntimeReport | null | undefined, engineRefused: boolean, system: System, away: boolean, desktopApps?: DesktopAppReport | null): Record<SummonRuntime, KindState> {
  const out = { claude: checking('claude'), codex: checking('codex'), hermes: checking('hermes'), grok: checking('grok'), gemini: checking('gemini'), pi: checking('pi'), opencode: checking('opencode'), mazed: checking('mazed') }
  if (engine && (engine.claude || engine.codex || engine.hermes || engine.grok || engine.gemini || engine.pi || engine.opencode)) {
    const c = engine.claude
    // A missing sign-in is said before the press (signIn). Ready: who pays, in one line, when the engine says it
    // (pays.line, Anorak's yes via Citizens: 'Claude agents run on your API key.' or '... subscription.').
    if (c) {
      out.claude = !c.found ? withDesktopNote('claude', { ...out.claude, ...notInstalled(installGuide('claude', system, away)) }, desktopApps)
        : c.signIn ? { ...out.claude, ...notSignedIn(signInGuide('claude', system, away)) }
          : { ...out.claude, ready: true, ...(c.pays?.line ? { line: c.pays.line } : {}) }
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
      else out.codex = x.found
        ? { ...out.codex, ...notSignedIn(signInGuide('codex', system, away)) }
        : withDesktopNote('codex', { ...out.codex, ...notInstalled(installGuide('codex', system, away)) }, desktopApps)
    }
    // Grok Build (xAI's CLI, ACP 'grok agent stdio'): live once found and signed in; an engine that does not say whether it
    // is signed in yet: live, with the sign-in line as a hint (the summon would answer with Grok's own sign-in error).
    const k = engine.grok
    if (k) {
      if (!k.found) out.grok = { ...out.grok, ...notInstalled(installGuide('grok', system, away)) }
      else if (k.checking) out.grok = { ...out.grok, hint: 'Asking Grok whether you are signed in…' }
      else if (k.loggedIn === false) out.grok = { ...out.grok, ...notSignedIn(signInGuide('grok', system, away)) }
      else out.grok = { ...out.grok, ready: true, hint: k.loggedIn == null ? `If it says it is not signed in: run \`${grokLogin(system)}\` in a terminal once.` : '', models: modelOptions(k.models), modes: (k.modes || []).map(mode => [mode.id, mode.name || mode.id] as [string, string]), defaultMode: k.modes?.find(mode => mode.default)?.id || '' }
    }
    // Gemini = Google's own Antigravity CLI (agy) over ACP, on his own Google sign-in. The engine cannot tell whether he
    // signed in (agy keeps it in its keyring), so once installed it is live, with the sign-in steps as a hint; a summon
    // before signing in answers with those same steps (hermes.js GEMINI_SIGN_IN), never a browser opened for him.
    const gm = engine.gemini
    if (gm) out.gemini = gm.found
      ? { ...out.gemini, ready: true, hint: gm.login ? `Signed in to Antigravity yet? If not: run \`${agyLogin(system)}\` once in a terminal, choose 'Google OAuth' and sign in on the page it opens.` : '', models: modelOptions(gm.models) }
      : withDesktopNote('gemini', { ...out.gemini, ...notInstalled(installGuide('gemini', system, away)) }, desktopApps)
    // OpenCode (sst/opencode) over ACP, `opencode acp`: live once found (it has free models with no sign-in); its own
    // providers are signed in with `opencode auth login`, said as a hint. Older engines do not report it: not offered.
    const oc = engine.opencode
    if (!oc) out.opencode = { ...out.opencode, ready: false, line: OLD_ENGINE_CODEX.line, missing: OLD_ENGINE_CODEX.missing.replace('summon Codex', 'summon OpenCode').replace('Codex support', 'OpenCode support') }
    else out.opencode = oc.found
      ? { ...out.opencode, ready: true, hint: `Runs on the models OpenCode offers you. To add your own providers: \`${openCodeLogin(system)}\` in a terminal, once.`, models: modelOptions(oc.models) }
      : { ...out.opencode, ...notInstalled(installGuide('opencode', system, away)) }
    // Any model (Pi, Hermes builder): the engine sets Pi up once at the first summon, so it is live wherever this Node runs
    // it; an engine that answers runtimes without pi is older than it (restart).
    const pi = engine.pi
    if (!pi) out.pi = { ...out.pi, ready: false, line: OLD_ENGINE_CODEX.line, missing: OLD_ENGINE_CODEX.missing.replace('summon Codex', 'summon Any model').replace('Codex support', 'Any model') }
    else if (pi.nodeOk === false) out.pi = { ...out.pi, ready: false, line: 'Needs a newer Node.js', missing: pi.nodeLine || `Any model needs Node.js ${pi.nodeNeeds || '22.19'} or newer: install the current LTS from nodejs.org, then restart the Oasis.` }
    else out.pi = { ...out.pi, ready: true, hint: pi.installing || pi.error ? (pi.error ? `Getting Pi ready failed: ${pi.error}` : piProgressLine(pi.bytes, pi.expected, pi.download)) : pi.found ? '' : pi.setup || 'The first summon gets Pi ready for the Oasis, once (about 150 MB).' }
    const h = engine.hermes
    if (h) out.hermes = h.found ? { ...out.hermes, ready: true, profiles: h.profiles || [] } : { ...out.hermes, ...notInstalled(installGuide('hermes', system, away)) }
    return out
  }
  if (page) {
    out.claude = page.claude.ready ? { ...out.claude, ready: true } : withDesktopNote('claude', { ...out.claude, ...notInstalled(installGuide('claude', system, away)) }, desktopApps)
    // The engine did not answer `runtimes`: never Codex (see OLD_ENGINE_CODEX). What is missing on this computer
    // still comes first, so a newcomer learns the install line before the restart one.
    const x = page.codex
    if (!engineRefused) out.codex = out.codex
    else out.codex = x.ready || x.setup
      ? { ...out.codex, ready: false, ...OLD_ENGINE_CODEX }
      : /^sign in/i.test(x.missing)
        ? { ...out.codex, ...notSignedIn(signInGuide('codex', system, away)) }
        : withDesktopNote('codex', { ...out.codex, ...notInstalled(installGuide('codex', system, away)) }, desktopApps)
    out.hermes = page.hermes.ready ? { ...out.hermes, ready: true } : { ...out.hermes, ...notInstalled(installGuide('hermes', system, away)) }
    if (engineRefused) out.grok = { ...out.grok, ready: false, ...OLD_ENGINE_CODEX, missing: OLD_ENGINE_CODEX.missing.replace('summon Codex', 'summon Grok').replace('Codex support', 'Grok support') }
    if (engineRefused) out.pi = { ...out.pi, ready: false, ...OLD_ENGINE_CODEX, missing: OLD_ENGINE_CODEX.missing.replace('summon Codex', 'summon Any model').replace('Codex support', 'Any model') }
    if (engineRefused) out.opencode = { ...out.opencode, ready: false, ...OLD_ENGINE_CODEX, missing: OLD_ENGINE_CODEX.missing.replace('summon Codex', 'summon OpenCode').replace('Codex support', 'OpenCode support') }
    if (engineRefused) out.gemini = { ...out.gemini, ready: false, ...OLD_ENGINE_CODEX, missing: OLD_ENGINE_CODEX.missing.replace('summon Codex', 'summon Antigravity').replace('Codex support', 'Antigravity support') }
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
