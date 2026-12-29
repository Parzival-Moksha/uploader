// What the owner writes in Mindcraft reaches the agent over this page's own socket to the engine, as his chat does: that
// socket is how the engine knows him (engine origin.js), and "the owner, in Mindcraft" is what the agent then reads. The
// server has already saved the words and says to whom they go. Without an open socket the server sends them as before.
import { getAgentEngineClient } from '../../lib/agent-engine-client'
import type { PageNote } from '../../lib/village/carbon-server'

/** As long as the server waits for the engine (carbon-server.ts send). */
const TAKE_MS = 6000

/** `{ deliver: 'page' }` for the request while the socket is open, else nothing. */
export const pageDelivers = (): { deliver?: 'page' } => (getAgentEngineClient().isOpen ? { deliver: 'page' } : {})

/** Hands each note to the engine once: true when the engine took it. */
export function deliverNotes(notes: PageNote[]): Promise<boolean[]> {
  const client = getAgentEngineClient()
  return Promise.all(notes.map(({ agentId, text, mission }) =>
    client.cmd('send', { agentId, text, mission, priority: 'later', source: 'Mindcraft' }, { timeoutMs: TAKE_MS }).then(() => true, () => false)))
}
