// ░▒▓ VILLAGE WORLDS (page) — which world each agent is in, read from what the page knows ▓▒░
// Follow me (village-companion), calls and the village's world and home spots (the homes file, village-homes.ts).
// Each agent's own home world comes from the shared identity store (Citizens', /api/village/identity, field
// homeWorld). The rule itself is lib/village/village-worlds.ts.

import { useSyncExternalStore } from 'react'
import { useOasisStore } from '../../store/oasisStore'
import { villageAgentKey } from '../../lib/village/village-layout'
import { homeSpotWorlds } from '../../lib/village/village-homes'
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
  return useOasisStore.getState().worldRegistry.find(entry => entry.id === world)?.name || 'another world'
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
  const world = useOasisStore(s => s.viewingWorldId || s.activeWorldId || '')
  // Who follows him with a video to watch (the engine chooses): they come into his world.
  const watching = useOasisStore(s => s.agentEngine.order.filter(id => isWatchFollowing(s.agentEngine.agents[id])).join(','))
  return `${villageWorldsKey({ homes, follow, identity, come, world })}|${watching}`
}

function worldIsPlain(world: string | null): world is string {
  if (!world) return false
  const name = useOasisStore.getState().worldRegistry.find(entry => entry.id === world)?.name || ''
  return !isStageWorldName(name)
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
    for (const id of engine.order) {
      if (!known.has(id)) {
        known.add(id)
        if (worldIsPlain(here)) fresh.set(id, here)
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
