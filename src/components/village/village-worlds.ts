// ░▒▓ VILLAGE WORLDS (page) — which world each agent is in, read from what the page knows ▓▒░
// Follow me (village-companion), calls and the village's world and home spots (the homes file, village-homes.ts).
// Each agent's own home world comes from the shared identity store (Citizens', /api/village/identity, field
// homeWorld). The rule itself is lib/village/village-worlds.ts.

import { useSyncExternalStore } from 'react'
import { useOasisStore } from '../../store/oasisStore'
import { useCollabSession } from '../../lib/collab/collab-session'
import { villageAgentKey } from '../../lib/village/village-layout'
import { homeSpotWorlds } from '../../lib/village/village-homes'
import { isOnlineVillageWorld, onlineSeatAgentLimit, onlineVillageWorldId, onlineWorldIdFromVillageKey, selectOnlineAgents, type OnlineAgentSelection } from '../../lib/village/online-agents'
import { VILLAGE_EVERYWHERE, agentWorld, agentWorldWhy, isAgentHere, villageHomeWorldFrom, villageWorldsKey, type AgentWorldWhy } from '../../lib/village/village-worlds'
import { isStageWorldName } from '../../lib/village/village-stage'
import { getVillageFollowVersion, subscribeVillageFollow } from './village-companion'
import { FOLLOW_DEFAULT } from '../../lib/village/village-follow'
import { currentVillageWorld, getVillageHomesFile, getVillageHomesVersion, setVillageWorld, subscribeVillageHomes } from './village-homes'
import { getVillageIdentity, getVillageIdentityVersion, queueVillageIdentity, subscribeVillageIdentity } from '../../lib/village/village-identity-client'
import { getVillageComeVersion, isVillageComing, subscribeVillageCome } from './village-come'
import { isWatchFollowing } from '../../lib/village/watch-video'

/** Its own home world, from the shared identity store (absent: the village's world). */
function homeWorldOf(key: string): string | null {
  return getVillageIdentity()?.agents?.[key]?.homeWorld ?? null
}

/** Sets (or clears, with null) an agent's own home world in the shared store. */
export function setVillageAgentHomeWorld(key: string, world: string | null): void {
  queueVillageIdentity([{ agent: key, set: { homeWorld: world } }])
}

/**
 * "Follow across worlds" (its settings, next to Follow): it is in whatever world the owner is in. The shared
 * identity store's followWorlds; absent: on for Anorak (the owner, 2026-11-20: "I want him to be following me
 * everywhere I go"), off for everyone else.
 */
export function isVillageFollowAcrossWorlds(key: string, name: string | null | undefined): boolean {
  const own = getVillageIdentity()?.agents?.[key]?.followWorlds
  return typeof own === 'boolean' ? own : FOLLOW_DEFAULT.test(name || '')
}

export function setVillageFollowAcrossWorlds(key: string, on: boolean): void {
  queueVillageIdentity([{ agent: key, set: { followWorlds: on } }])
}

/** The world an agent is in (null: every world, while no village world is chosen). */
export function villageAgentWorld(agentId: string): string | null {
  const state = useOasisStore.getState()
  const agent = state.agentEngine.agents[agentId]
  if (!agent) return null
  const key = villageAgentKey({ id: agentId, sessionId: agent.sessionId, identity: agent.identity })
  const file = getVillageHomesFile()
  return agentWorld({
    // Coming to him (come when done), or following him with a video to watch: in whatever world he is.
    follows: isVillageFollowAcrossWorlds(key, agent.name) || isVillageComing(key) || isWatchFollowing(agent),
    calledTo: file.calls[key] ?? null,
    homeWorld: homeWorldOf(key),
    homeSpots: homeSpotWorlds(file, key),
  }, file.villageWorld, currentVillageWorld())
}

/** Which rule placed it (village-check.ts says why an agent is not drawn where he is). */
export function villageAgentWorldWhy(agentId: string): AgentWorldWhy | null {
  const state = useOasisStore.getState()
  const agent = state.agentEngine.agents[agentId]
  if (!agent) return null
  const key = villageAgentKey({ id: agentId, sessionId: agent.sessionId, identity: agent.identity })
  const file = getVillageHomesFile()
  return agentWorldWhy({
    follows: isVillageFollowAcrossWorlds(key, agent.name) || isVillageComing(key) || isWatchFollowing(agent),
    calledTo: file.calls[key] ?? null,
    homeWorld: homeWorldOf(key),
    homeSpots: homeSpotWorlds(file, key),
  }, file.villageWorld)
}

export function isVillageAgentHere(agentId: string): boolean {
  return isAgentHere(villageAgentWorld(agentId), currentVillageWorld())
}

/** A world's name for people ("Zen Workshop"). */
export function villageWorldName(world: string | null): string {
  if (!world || world === VILLAGE_EVERYWHERE) return 'every world'
  const onlineId = onlineWorldIdFromVillageKey(world)
  if (onlineId) {
    const active = useCollabSession.getState().onlineWorld
    return active?.id === onlineId && active.name ? active.name : 'Online world'
  }
  return useOasisStore.getState().worldRegistry.find(entry => entry.id === world)?.name || 'another world'
}

/**
 * Which local agents come along into an Online World, ordered by priority (followers first, then come-when-ready,
 * then called / homed in this online world, then global everywhere) and capped at 8 for the owner or 4 per guest.
 */
export function resolveOnlineAgentsForWorld(
  onlineWorldId: string,
  isOwner: boolean,
  roomCap?: number | null,
): OnlineAgentSelection {
  const engine = useOasisStore.getState().agentEngine
  const file = getVillageHomesFile()
  const worldKey = onlineVillageWorldId(onlineWorldId)
  const everywhere = file.villageWorld === VILLAGE_EVERYWHERE
  const candidates = engine.order
    .map(id => {
      const agent = engine.agents[id]
      if (!agent) return null
      const key = villageAgentKey({ id, sessionId: agent.sessionId, identity: agent.identity })
      const spots = homeSpotWorlds(file, key)
      const home = homeWorldOf(key)
      return {
        id,
        name: agent.name || 'Agent',
        follows: isVillageFollowAcrossWorlds(key, agent.name),
        coming: isVillageComing(key) || isWatchFollowing(agent),
        called: file.calls[key] === worldKey,
        homedHere: home === worldKey || spots.includes(worldKey),
        everywhere,
      }
    })
    .filter((c): c is NonNullable<typeof c> => c !== null)
  return selectOnlineAgents(candidates, onlineSeatAgentLimit(isOwner, roomCap))
}

/**
 * Arrival seam for Gina's online travel hook (`OnlineTravelArrivalHook`): omits unacknowledged arrivals because the
 * current room protocol has no per-seat admission ack (a second owner tab can see an empty roster before the first
 * `players` tick and an advisory `agents-cap` offer can be claimed by another seat first; Merge Kid 5185 & 5190).
 * Still reports agents guaranteed to stay home under the seat limit or active room cap.
 */
export function resolveOnlineTravelArrival(info: {
  worldId: string
  worldName?: string
  visitEpoch?: number
  agentId?: string
}): { arrived: string[]; stayedHome: string[] } {
  const session = useCollabSession.getState()
  if (session.role !== 'online' || !session.onlineWorldIn || session.onlineWorld?.id !== info.worldId) {
    return { arrived: [], stayedHome: [] }
  }
  if (typeof info.visitEpoch === 'number' && session.epoch !== info.visitEpoch) {
    return { arrived: [], stayedHome: [] }
  }
  const selection = resolveOnlineAgentsForWorld(info.worldId, session.onlineIsHost, session.onlineAgentsRoomCap)
  return { arrived: [], stayedHome: selection.stayedHome }
}

/**
 * Re-renders when anything that decides where agents are changes. Returns a key that changes with it (a memo's
 * dependency: VillageWorld's agents-elsewhere list), the world as its id (villageWorldsKey: never its length).
 */
export function useVillageWorldsVersion(): string {
  const homes = useSyncExternalStore(subscribeVillageHomes, getVillageHomesVersion, () => 0)
  const follow = useSyncExternalStore(subscribeVillageFollow, getVillageFollowVersion, () => 0)
  const identity = useSyncExternalStore(subscribeVillageIdentity, getVillageIdentityVersion, () => 0)
  const come = useSyncExternalStore(subscribeVillageCome, getVillageComeVersion, () => 0)
  const localWorld = useOasisStore(s => s.viewingWorldId || s.activeWorldId || '')
  const onlineKey = useCollabSession(s => (
    s.role === 'online' && s.onlineWorld?.id
      ? `${onlineVillageWorldId(s.onlineWorld.id)}:${s.onlineIsHost ? '1' : '0'}:${s.onlineWorldIn ? '1' : '0'}:${s.onlineAgentsRoomCap ?? ''}`
      : ''
  ))
  const world = onlineKey || localWorld
  // Who follows him with a video to watch (the engine chooses): they come into his world.
  const watching = useOasisStore(s => s.agentEngine.order.filter(id => isWatchFollowing(s.agentEngine.agents[id])).join(','))
  return `${villageWorldsKey({ homes, follow, identity, come, world })}|${watching}`
}

function worldIsPlain(world: string | null): world is string {
  if (!world) return false
  if (isOnlineVillageWorld(world)) return false
  const name = useOasisStore.getState().worldRegistry.find(entry => entry.id === world)?.name || ''
  return !isStageWorldName(name)
}

function homeWorldForNewAgent(state: { viewingWorldId?: string | null; activeWorldId?: string | null }): string | null {
  const session = useCollabSession.getState()
  if (session.role === 'online' && session.onlineWorld?.id) {
    // Only an online world the owner hosts can become a new agent's home; while visiting someone else's
    // online world, keep the home in the owner's local world so returning home never orphans the agent (Merge Goat 5182).
    if (session.onlineIsHost) return onlineVillageWorldId(session.onlineWorld.id)
    const local = state.viewingWorldId || state.activeWorldId || null
    return worldIsPlain(local) ? local : null
  }
  const here = currentVillageWorld()
  return worldIsPlain(here) ? here : null
}

/** The world the agents' homes are in (home spots and own home worlds), null when none has a home anywhere. */
export function villageHomeWorld(): string | null {
  const homeWorlds = Object.values(getVillageIdentity()?.agents || {}).map(agent => agent?.homeWorld ?? null)
  return villageHomeWorldFrom(getVillageHomesFile().homes, homeWorlds, worldIsPlain)
}

/**
 * Keeps agents in their worlds (VillageController mounts it):
 * - a village whose world is unset gets the world its agents' homes are in; only a fresh Oasis, where nobody has a
 *   home yet, gets the world it is open in ("Agents live in one world" is the default), never a Council stage. (27 Nov:
 *   it took the world he stood in, a brand-new private world, and the whole village moved in behind him);
 * - an agent that appears while the page is connected (summoned from the circle, the guide, "Move it here", or
 *   started by another agent) gets the world the owner is in as its home, once its session is known (the identity
 *   store is keyed by session). Agents already there when the page connects keep what they have.
 */
export function watchVillageHomeWorlds(): () => void {
  let seeded = false
  let known: Set<string> | null = null
  const fresh = new Map<string, string>() // agent id -> the world it appeared in
  const tick = () => {
    const state = useOasisStore.getState()
    const engine = state.agentEngine
    const here = currentVillageWorld()
    // The identity store too (the agents' own home worlds) before choosing.
    if (!seeded && getVillageHomesVersion() > 0 && getVillageIdentityVersion() > 0 && getVillageHomesFile().villageWorld === null) {
      const world = villageHomeWorld() ?? (worldIsPlain(here) ? here : null)
      if (world) {
        seeded = true
        void setVillageWorld(world).catch(() => { seeded = false })
      }
    }
    if (engine.connection.status !== 'open') { known = null; return }
    if (known === null) { known = new Set(engine.order); return }
    const newHome = homeWorldForNewAgent(state)
    for (const id of engine.order) {
      if (!known.has(id)) {
        known.add(id)
        if (newHome) fresh.set(id, newHome)
      }
    }
    for (const [id, world] of fresh) {
      const agent = engine.agents[id]
      if (!agent) { fresh.delete(id); continue }
      if (!agent.sessionId) continue
      fresh.delete(id)
      const key = villageAgentKey({ id, sessionId: agent.sessionId, identity: agent.identity })
      if (!homeWorldOf(key)) setVillageAgentHomeWorld(key, world)
    }
  }
  tick()
  const unsubscribe = useOasisStore.subscribe(tick)
  const unhomes = subscribeVillageHomes(tick)
  return () => { unsubscribe(); unhomes() }
}
