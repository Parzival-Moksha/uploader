'use client'

/**
 * A village page's agents as a Collab Room shows them: a name, a body that is a static path, where the agent stands,
 * and its facing. Nothing else of an agent leaves the page: no status / work word, no prompt, no chat, no session,
 * no free text of any kind (the server rebuilds the cards from scratch too).
 */
import { useOasisStore } from '../../store/oasisStore'
import { useCollabSession } from '../../lib/collab/collab-session'
import { isSafeStaticPath } from '../../../packages/oasis-room-server/src/collab-sanitize'
import type { CollabAgentCard } from '../../lib/collab/collab-world'
import { cleanOnlineAgentName } from '../../lib/village/online-agents'
import { getVillageAvatar, getVillageStation } from './village-actions'
import { resolveOnlineAgentsForWorld } from './village-worlds'

export function villageCollabCards(max: number): CollabAgentCard[] {
  const cap = Math.max(0, Math.floor(max))
  if (cap === 0) return []
  const session = useCollabSession.getState()
  if (session.role === 'online' && session.switches.cards === 'hidden') return []
  const engine = useOasisStore.getState().agentEngine
  const ids = session.role === 'online' && session.onlineWorld?.id
    ? (session.onlineWorldIn
        ? resolveOnlineAgentsForWorld(session.onlineWorld.id, session.onlineIsHost, session.onlineAgentsRoomCap).arrivedIds
        : [])
    : engine.order
  const cards: CollabAgentCard[] = []
  for (const id of ids) {
    if (cards.length >= cap) break
    const agent = engine.agents[id]
    if (!agent) continue
    // Live station (following / coming / homed / seated): an agent not placed in this world is not sent.
    const station = getVillageStation(id)
    if (!station) continue
    const at = station.anchor
    const name = cleanOnlineAgentName(agent.name, `Agent ${cards.length + 1}`)
    const body = getVillageAvatar(id)
    cards.push({
      name,
      avatar: body && isSafeStaticPath(body) ? body : '',
      p: [Number(at[0]) || 0, Number(at[1]) || 0, Number(at[2]) || 0],
      yaw: Number(station.rotationY) || 0,
    })
  }
  return cards
}
