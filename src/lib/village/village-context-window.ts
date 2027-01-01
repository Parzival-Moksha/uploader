// ░▒▓ VILLAGE CONTEXT WINDOW — proven per-app context sizes & real reported size ▓▒░
// Rules (31 Dec 2026 live proofs):
// - Claude Code: --autocompact (default, 100k..1M, auto). Read back from get_context_usage.maxTokens.
// - Codex: CODEX_CONFIG model_context_window (default: 272k Astra / 500k Sol, overrides 128k..872k max; >872k capped at 872k).
//   Codex reports effective usable window (95%: e.g. 258.4k for 272k, 475k for 500k, 828.4k for 872k).
// - Grok: ACP session/set_model _meta.contextWindow — ONLY sizes listed in availableModels[model]._meta.contextWindows (e.g. 256k, 500k).
// - Gemini (agy 1.6.7): NO proven context size setting — return [] so no fake control is shown.

import type { EngineContextUsage, EngineModelInfo, EngineRuntime } from '../agent-engine-types'

export const CONTEXT_WINDOW_COST_LINE =
  'A bigger head makes every step cost more, and waking up after an hour idle costs much more.'

export interface ContextWindowChoice {
  /** Serialized select value ('' = app/model default, 'auto', or integer token string). */
  value: string
  /** Wire value sent to engine setContextWindow. */
  tokens: number | 'auto' | null
  label: string
}

export interface ContextWindowAgentLike {
  runtime?: EngineRuntime | string | null
  model?: string | null
  resolvedModel?: string | null
  models?: EngineModelInfo[] | null
  context?: EngineContextUsage | null
  contextWindow?: number | 'auto' | null
  resolvedContextWindow?: number | null
  contextWindowPending?: boolean
  pendingContextWindow?: number | 'auto' | 'default' | null
}

const CLAUDE_SIZES = [100_000, 200_000, 300_000, 400_000, 500_000, 800_000, 1_000_000] as const
const CODEX_SIZES = [128_000, 200_000, 272_000, 400_000, 500_000, 872_000] as const

const baseId = (id: string | null | undefined) => (id || '').replace(/\[[^\]]*\]$/, '').trim().toLowerCase()

export function formatContextSize(tokens: number | 'auto' | null | undefined): string {
  if (tokens === null || tokens === undefined) return 'default'
  if (tokens === 'auto') return 'auto'
  if (!Number.isFinite(tokens) || tokens <= 0) return String(tokens)
  if (tokens >= 1_000_000 && tokens % 1_000_000 === 0) return `${tokens / 1_000_000}M`
  if (tokens >= 1_000_000) return `${Math.round(tokens / 100_000) / 10}M`
  if (tokens >= 1_000 && tokens % 1_000 === 0) return `${tokens / 1_000}k`
  if (tokens >= 1_000) return `${Math.round(tokens / 100) / 10}k`
  return String(tokens)
}

/** Codex built-in model default window (from models_cache.json, 31 Dec 2026), when known. */
export function codexModelDefaultWindow(model: string | null | undefined): number | null {
  const id = baseId(model)
  if (!id) return null
  if (/^gpt-6\.[12]-sol$|^gpt-6\.1-terra$/.test(id)) return 500_000
  if (/^gpt-6(\.[0-9])?-(astra|luna|sol)$|^gpt-5\.6-luna$|^gpt-reserve$/.test(id)) return 272_000
  return null
}

/** Proven selectable context sizes for this agent's app and model. Empty array = show no picker. */
export function contextWindowOptionsFor(
  agent: ContextWindowAgentLike,
  peerAgents: readonly ContextWindowAgentLike[] = [],
): ContextWindowChoice[] {
  const runtime = agent.runtime || 'claude'
  if (runtime === 'claude') {
    return [
      { value: '', tokens: null, label: 'Default (Claude decides)' },
      ...CLAUDE_SIZES.map(n => ({ value: String(n), tokens: n, label: formatContextSize(n) })),
      { value: 'auto', tokens: 'auto', label: 'Auto (model max · 1M)' },
    ]
  }
  if (runtime === 'codex') {
    const def = codexModelDefaultWindow(agent.model || agent.resolvedModel)
    return [
      { value: '', tokens: null, label: def ? `Default (${formatContextSize(def)})` : 'Default (model default)' },
      ...CODEX_SIZES.map(n => ({
        value: String(n),
        tokens: n,
        label: n === 872_000 ? `${formatContextSize(n)} (max)` : formatContextSize(n),
      })),
    ]
  }
  if (runtime === 'grok') {
    const wanted = baseId(agent.model || agent.resolvedModel)
    if (!wanted) return []
    // Resolve capabilities for the selected model ONLY: never borrow another model's windows.
    const ownList = agent.models || []
    const ownMatch = ownList.find(m => baseId(m.value) === wanted)
    let matched: EngineModelInfo | undefined
    if (ownMatch) {
      matched = ownMatch.contextWindows?.length ? ownMatch : undefined
    } else {
      for (const peer of peerAgents) {
        if (peer.runtime !== 'grok') continue
        const found = (peer.models || []).find(m => baseId(m.value) === wanted && m.contextWindows?.length)
        if (found) { matched = found; break }
      }
    }
    const windows = (matched?.contextWindows || []).filter(n => Number.isInteger(n) && n > 0)
    if (windows.length < 2) return []
    const def = matched?.defaultContextWindow && windows.includes(matched.defaultContextWindow)
      ? matched.defaultContextWindow
      : windows[0]
    return windows.map(n => ({
      value: String(n),
      tokens: n,
      label: n === def ? `${formatContextSize(n)} (default)` : formatContextSize(n),
    }))
  }
  // Gemini (agy), Hermes, Pi, OpenCode, Mazed: no proven per-agent context size control.
  return []
}

function grokDefaultOptionValue(agent: ContextWindowAgentLike, options: readonly ContextWindowChoice[]): string {
  const wanted = baseId(agent.model || agent.resolvedModel)
  const matched = wanted ? (agent.models || []).find(m => baseId(m.value) === wanted) : undefined
  const declaredDefault = matched?.defaultContextWindow
  if (typeof declaredDefault === 'number' && options.some(o => o.value === String(declaredDefault))) {
    return String(declaredDefault)
  }
  const labeledDefault = options.find(o => o.label.endsWith('(default)'))
  if (labeledDefault) return labeledDefault.value
  return options[0]?.value ?? ''
}

/** Current select value matching contextWindowOptionsFor(agent). */
export function contextWindowSelectValue(
  agent: ContextWindowAgentLike,
  options: readonly ContextWindowChoice[],
): string {
  // While a mid-turn change or post-turn apply is in flight, show the desired target without claiming it is already live.
  if (agent.contextWindowPending && agent.pendingContextWindow !== undefined && agent.pendingContextWindow !== null) {
    if (agent.pendingContextWindow === 'default') {
      return (agent.runtime || 'claude') === 'grok' ? grokDefaultOptionValue(agent, options) : ''
    }
    if (agent.pendingContextWindow === 'auto') return 'auto'
    if (typeof agent.pendingContextWindow === 'number' && agent.pendingContextWindow > 0) {
      const queued = String(agent.pendingContextWindow)
      if (!options.length || options.some(o => o.value === queued)) return queued
    }
  }
  if (agent.contextWindow === 'auto') return 'auto'
  if (typeof agent.contextWindow === 'number' && agent.contextWindow > 0) return String(agent.contextWindow)
  if ((agent.runtime || 'claude') === 'grok') {
    // Grok uses explicit reported sizes (e.g. 256000 / 500000); highlight the real size in use or declared model default.
    const live = agent.resolvedContextWindow || agent.context?.maxTokens || null
    if (live && options.some(o => o.value === String(live))) return String(live)
    return grokDefaultOptionValue(agent, options)
  }
  return ''
}

/** Parse a select value back into the wire token value sent to setContextWindow. */
export function parseContextWindowSelect(value: string): number | 'auto' | null {
  if (!value) return null
  if (value === 'auto') return 'auto'
  const n = Number(value)
  return Number.isInteger(n) && n > 0 ? n : null
}

/** Honest line showing the context size actually reported back by the app (never fabricates from the dropdown). */
export function contextWindowInUseLine(agent: ContextWindowAgentLike): string {
  const reported = agent.context?.maxTokens && agent.context.maxTokens > 0
    ? agent.context.maxTokens
    : agent.resolvedContextWindow && agent.resolvedContextWindow > 0
      ? agent.resolvedContextWindow
      : null
  const pending = agent.contextWindowPending ? ' · updates after this turn' : ''
  if (!reported) {
    return `In use: waiting for app report${pending}`
  }
  if (agent.runtime === 'codex') {
    return `In use: ${formatContextSize(reported)} usable (Codex 95% cap)${pending}`
  }
  return `In use: ${formatContextSize(reported)}${pending}`
}
