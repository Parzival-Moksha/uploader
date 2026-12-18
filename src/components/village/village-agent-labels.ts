// Labels for the agents menu: the whole name, and the thinking level in words.

import { RUNTIME_LABEL, type EngineSessionMeta } from '../../lib/agent-engine-types'
import type { EngineAgentState } from '../../store/slices/agentEngineSlice'
import { agentDisplayName } from './village-status'

/** Owned agents used to be named after their session title cut to 32 characters at summon time. */
export const CUT_NAME_LENGTH = 32

const capitalized = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)

/** Prefer an explicit selection to the previous turn's model. Expand Claude aliases from the agent's own list. */
export function agentModelLine(agent: Pick<EngineAgentState, 'runtime' | 'model' | 'resolvedModel' | 'models'>): string {
  const harness = agent.runtime === 'claude' ? 'Claude' : RUNTIME_LABEL[agent.runtime]
  const selected = agent.model === 'default' ? null : agent.model
  const id = selected || agent.resolvedModel || ''
  const alias = /^(opus|sonnet|haiku|fable)$/.test(id)
  const raw = alias && agent.resolvedModel?.startsWith(`claude-${id}-`) ? agent.resolvedModel : id
  const label = agent.models?.find(option => option.value === raw)?.displayName
  const slug = raw.replace(/^openai-codex:/, '').replace(/-\d{8}$/, '')
  const claude = /^claude-(\w+)-(\d+)-(\d+)(?:-(low|medium|high|xhigh))?$/.exec(slug)
  const named = /^(?:gpt|gemini)-(\d+(?:\.\d+)?)-([a-z]+)(?:-(low|medium|high|xhigh))?$/.exec(slug)
  const effort = (value?: string) => value ? ` (${value === 'xhigh' ? 'XHigh' : capitalized(value)})` : ''
  let model = label || (alias ? capitalized(raw) : raw) || 'Default'
  if (claude) model = `${capitalized(claude[1])} ${claude[2]}.${claude[3]}${effort(claude[4])}`
  else if (named) model = `${capitalized(named[2])} ${named[1]}${effort(named[3])}`
  else if (agent.runtime === 'grok') model = model.replace(/^grok[- ]/i, '')
  return `${harness} · ${model}`
}

const titleMaps = new WeakMap<EngineSessionMeta[], Map<string, string>>()

/** sessionId → title, cached per session list (the store keeps the same array until the next load). */
export function sessionTitles(items: EngineSessionMeta[]): Map<string, string> {
  let titles = titleMaps.get(items)
  if (!titles) {
    titles = new Map(items.filter(item => item.sessionId && item.title).map(item => [item.sessionId, String(item.title)]))
    titleMaps.set(items, titles)
  }
  return titles
}

/**
 * The whole name: when the stored name is the start of the session's title (cut at summon time, or
 * at 40 characters for a watched session), the full title. A name the owner chose stays as it is.
 */
export function fullAgentName(agent: Pick<EngineAgentState, 'id' | 'name' | 'title' | 'sessionId'>, titles?: Map<string, string>): string {
  const shown = agentDisplayName(agent)
  const title = (agent.title || (agent.sessionId && titles?.get(agent.sessionId)) || '').trim()
  return title.length > shown.length && title.startsWith(shown.trim()) ? title : shown
}

/** "high", or the default with what it means right now: "default (medium)". Watched sessions: unknown. */
export function thinkingLabel(agent: Pick<EngineAgentState, 'owned' | 'effort' | 'resolvedEffort'>): string {
  if (!agent.owned) return ''
  if (agent.effort) return agent.effort
  return agent.resolvedEffort ? `default (${agent.resolvedEffort})` : 'default'
}
