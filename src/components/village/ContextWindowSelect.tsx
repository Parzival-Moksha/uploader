'use client'

// Per-agent context size picker in the agent panel's Settings tab.
// Shows ONLY proven sizes for that app and model (Claude, Codex, Grok); hidden where the app has none (Gemini).
// Always displays the size actually reported back by the app plus one plain cost line.

import { useMemo, useState } from 'react'
import { KitSelectField } from '@/components/ui-kit'
import { getAgentEngineClient } from '../../lib/agent-engine-client'
import {
  CONTEXT_WINDOW_COST_LINE,
  contextWindowInUseLine,
  contextWindowOptionsFor,
  contextWindowSelectValue,
  formatContextSize,
  parseContextWindowSelect,
} from '../../lib/village/village-context-window'
import { useOasisStore } from '../../store/oasisStore'
import type { EngineAgentState } from '../../store/slices/agentEngineSlice'
import { showNotice } from '../forge/GlobalNotice'

export function ContextWindowSelect({ agent }: { agent: EngineAgentState }) {
  const [busy, setBusy] = useState(false)
  const peerModelsKey = useOasisStore(s =>
    agent.runtime === 'grok'
      ? JSON.stringify(
          Object.values(s.agentEngine.agents)
            .filter(a => a.runtime === 'grok' && a.models?.length)
            .map(a => a.models),
        )
      : '',
  )
  const options = useMemo(() => {
    const peerAgents = peerModelsKey
      ? (JSON.parse(peerModelsKey) as EngineAgentState['models'][]).map(models => ({ runtime: 'grok' as const, models }))
      : []
    return contextWindowOptionsFor(agent, peerAgents)
  }, [agent, peerModelsKey])

  if (!agent.owned || options.length === 0) return null

  const current = contextWindowSelectValue(agent, options)
  const inUse = contextWindowInUseLine(agent)
  const isCustomCurrent = Boolean(current && !options.some(o => o.value === current))

  return (
    <div className="flex flex-col gap-1" data-agent-context-window-section="">
      <KitSelectField
        label="Context size"
        data-agent-context-window={current || 'default'}
        title="How much this agent keeps in its head before compacting. Keeps the same thread and waits for any running turn."
        value={current}
        disabled={busy}
        onChange={event => {
          const raw = event.target.value
          const tokens = parseContextWindowSelect(raw)
          setBusy(true)
          getAgentEngineClient()
            .setContextWindow(agent.id, tokens)
            .then(reply => {
              const applied = (reply as { applied?: string } | null)?.applied
              if (applied === 'after this turn') {
                showNotice(`${agent.name}: context size will switch to ${formatContextSize(tokens)} after this turn (same thread).`, 'info')
              }
            })
            .catch(error => {
              const message = error instanceof Error ? error.message : String(error)
              showNotice(
                /unknown command/i.test(message)
                  ? 'This agent engine is older than the context size switch: restart it to change context size.'
                  : `Context size change failed: ${message}`,
                'error',
              )
            })
            .finally(() => setBusy(false))
        }}
        onKeyDown={event => event.stopPropagation()}
      >
        {options.map(opt => (
          <option key={opt.value || '__default'} value={opt.value}>{opt.label}</option>
        ))}
        {isCustomCurrent && (
          <option value={current}>{formatContextSize(parseContextWindowSelect(current))}</option>
        )}
      </KitSelectField>
      <div className="kit-hint" data-context-in-use="">{inUse}</div>
      <div className="kit-hint opacity-80" data-context-cost-note="">{CONTEXT_WINDOW_COST_LINE}</div>
    </div>
  )
}
