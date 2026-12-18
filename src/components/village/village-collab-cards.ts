'use client'

/**
 * A village page's agents as a Collab Room shows them (Peer-Join, 18 Dec): a name, a body that is a static path,
 * where the agent stands, and one fixed status word. Nothing else of an agent leaves the page: no prompt, no chat,
 * no session, no free text of any kind (the server rebuilds the cards from scratch too).
 */
import { useOasisStore } from '../../store/oasisStore'
import type { EngineAgentStatus } from '../../lib/agent-engine-types'
import { isSafeStaticPath } from '../../../packages/oasis-room-server/src/collab-sanitize'
import type { CollabAgentCard } from '../../lib/collab/collab-world'
import { getVillageAnchors, getVillageAvatar } from './village-actions'

const STATUS_WORD: Record<EngineAgentStatus, string> = {
  working: 'working',
  waiting: 'waiting',
  'needs-decision': 'waiting',
  error: 'idle',
  idle: 'idle',
}

export function villageCollabCards(max: number): CollabAgentCard[] {
  const engine = useOasisStore.getState().agentEngine
  const anchors = getVillageAnchors()
  const cards: CollabAgentCard[] = []
  for (const id of engine.order) {
    if (cards.length >= max) break
    const agent = engine.agents[id]
    if (!agent) continue
    const name = String(agent.name || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40) || `Agent ${cards.length + 1}`
    const body = getVillageAvatar(id)
    // An agent with no place in this village is not shown (it would stand at the origin and take a card).
    const at = anchors[id]
    if (!at) continue
    cards.push({
      name,
      avatar: body && isSafeStaticPath(body) ? body : '',
      p: [Number(at[0]) || 0, Number(at[1]) || 0, Number(at[2]) || 0],
      yaw: 0,
      status: STATUS_WORD[agent.status] || 'idle',
    })
  }
  return cards
}
