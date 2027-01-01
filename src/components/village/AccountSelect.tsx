'use client'

// The Claude account of one agent, next to its model, mode and thinking pickers in the session panel (engine
// accounts.js). "auto" follows the village (Settings > Agents > Claude accounts); a pick pins this agent. It moves at
// once when idle, else before its next turn. The label shows which account its process runs on right now.

import { useOasisStore } from '../../store/oasisStore'
import type { EngineAgentState } from '../../store/slices/agentEngineSlice'
import { getAgentEngineClient } from '../../lib/agent-engine-client'
import { isAcpRuntime, runtimeWord } from '../../lib/agent-engine-types'
import { accountChoices, shownAccounts } from '../../lib/village/village-accounts'
import { showNotice } from '../forge/GlobalNotice'
import { KitSelectField } from '@/components/ui-kit'

export function AccountSelect({ agent }: { agent: Pick<EngineAgentState, 'id' | 'owned' | 'account' | 'accountPin' | 'parked' | 'runtime'> }) {
  const view = useOasisStore(s => s.agentEngine.connection.server?.accounts || null)
  // Claude accounts are for a Claude Code agent only: a Gemini, Codex, Grok, Hermes, Pi, OpenCode or Mazed agent
  // never runs on one, so the picker is not shown there (the owner, 19 Dec).
  if (!agent.owned || isAcpRuntime(agent.runtime) || !view || shownAccounts(view).length < 2) return null
  const choices = accountChoices(view)
  const running = agent.account?.label || 'none yet'
  const title = agent.parked
    ? agent.parked.movingTo
      ? `Moving to ${runtimeWord(agent.parked.movingTo)} with the queued messages.`
      : `No Claude login can run this model right now.${agent.parked.until ? ` Claude is expected back at ${new Date(agent.parked.until).toTimeString().slice(0, 5)}.` : ''} You can choose another runtime above.`
    : `Its process runs on ${running}. "auto" follows the village; a pick pins this agent (it moves to another account only when that one is out).`
  return (
    <KitSelectField
      label="Account"
      hint={title}
      data-agent-account={agent.account?.id || ''}
        value={agent.accountPin || 'auto'}
        onChange={event => {
          const value = event.target.value
          getAgentEngineClient().setAccount(agent.id, value === 'auto' ? null : value).catch(error => showNotice(`Account switch failed: ${error instanceof Error ? error.message : String(error)}`, 'error'))
        }}
        onKeyDown={event => event.stopPropagation()}
      >
        {choices.map(choice => <option key={choice.value} value={choice.value}>{choice.value === 'auto' ? `auto · ${running}` : choice.label}</option>)}
    </KitSelectField>
  )
}
