'use client'

// The agent engine's one WebSocket for the whole page, on every local Oasis (One Oasis, 19 Dec): mounted by Scene
// whenever the page is not hosted, apart from the village HUD, so Summon, Mindcraft and Mazed never wait on a profile.
// Offline is a normal state, not an error.

import { useEffect } from 'react'
import { getAgentEngineClient } from '../../lib/agent-engine-client'

export function AgentEngineMount() {
  useEffect(() => {
    const client = getAgentEngineClient()
    client.start()
    return () => client.stop()
  }, [])
  return null
}
