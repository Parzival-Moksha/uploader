// ░▒▓ ONE AGENT PER VIDEO — where a build agent stands, in whose body (lib/village/build-agents.ts) ▓▒░
// A build agent (buildFor = its show agent) gets, once, a home spot beside its show agent in the show agent's world,
// or for a Studio build beside the Make Video station in the Studio, and the show agent's own body (already loaded).
// Through the page's own homes and identity stores, so the village draws it like any other agent. Its spot is cleared
// when it is dismissed (dismissBuildAgent).

import { useOasisStore } from '../../store/oasisStore'
import type { EngineAgentState } from '../../store/slices/agentEngineSlice'
import { getAgentEngineClient } from '../../lib/agent-engine-client'
import { getVillageIdentity, isVillageIdentityReady, queueVillageIdentity } from '../../lib/village/village-identity-client'
import { buildSpot, freeBuildSlot, isStudioBuild, studioSpot, type Spot } from '../../lib/village/build-agents'
import { getVillageLeaving, leaveVillageThen } from './village-leave'
import { clearVillageHome, getVillageHomesFile, setVillageHome } from './village-homes'
import { STUDIO_IDS } from '../../lib/studio/studio-ids'

const placed = new Set<string>()
const keyOf = (agent: Pick<EngineAgentState, 'id' | 'sessionId' | 'identity'>) => agent.identity || agent.sessionId || agent.id

/** Where an agent's home is: its world and spot (the first world that has one; its home world first). */
function homeOf(key: string): { world: string; spot: Spot } | null {
  const homes = getVillageHomesFile().homes as Record<string, Record<string, { x: number; z: number; yaw: number } | undefined>>
  const preferred = getVillageIdentity()?.agents?.[key]?.homeWorld
  const worlds = preferred ? [preferred, ...Object.keys(homes).filter(w => w !== preferred)] : Object.keys(homes)
  for (const world of worlds) {
    const h = homes[world]?.[key]
    if (h && Number.isFinite(h.x) && Number.isFinite(h.z)) return { world, spot: { x: h.x, z: h.z, yaw: Number(h.yaw) || 0 } }
  }
  return null
}

let studioStation: Promise<{ world: string; x: number; z: number } | null> | null = null
/** The Make Video station's place: the world named Studio (or the seeded one), its 'studio-make' object. Once. */
function findStudioStation(): Promise<{ world: string; x: number; z: number } | null> {
  studioStation ??= (async () => {
    try {
      const list = await (await fetch('/api/worlds', { cache: 'no-store' })).json() as { worlds?: Array<{ id: string; name?: string }> } | Array<{ id: string; name?: string }>
      const worlds = Array.isArray(list) ? list : list.worlds || []
      const studio = worlds.find(w => w.id === 'world-studio-system') || worlds.find(w => /^studio$/i.test(w.name || ''))
      if (!studio) return null
      const w = await (await fetch(`/api/worlds/${encodeURIComponent(studio.id)}`, { cache: 'no-store' })).json() as Record<string, unknown>
      const state = (w.state || w.data || w) as { spatialWebObjects?: Array<{ id: string; position?: number[] }>; transforms?: Record<string, { position?: number[] }> }
      const make = (state.spatialWebObjects || []).find(o => o.id === STUDIO_IDS.make)
      const p = state.transforms?.[STUDIO_IDS.make]?.position || make?.position
      return p ? { world: studio.id, x: p[0], z: p[2] } : null
    } catch {
      studioStation = null
      return null
    }
  })()
  return studioStation
}

/** Place every build agent that has no home yet. Runs when the agents change. */
export async function placeBuildAgents(): Promise<void> {
  if (!isVillageIdentityReady()) return
  const engine = useOasisStore.getState().agentEngine
  const agents = engine.order.map(id => engine.agents[id]).filter((a): a is EngineAgentState => Boolean(a))
  for (const agent of agents) {
    if (!agent.buildFor || !agent.sessionId) continue
    const key = keyOf(agent)
    if (placed.has(key) || homeOf(key)) { placed.add(key); continue }
    placed.add(key)
    const show = engine.agents[agent.buildFor]
    if (!show) continue
    const siblings = agents.filter(a => a.buildFor === agent.buildFor && a.id !== agent.id)
    let world: string
    let spot: Spot
    if (isStudioBuild(agent, show)) {
      const station = await findStudioStation()
      if (!station) { placed.delete(key); continue }
      world = station.world
      const taken = siblings.map(a => homeOf(keyOf(a))).filter(Boolean).map(h => h!.spot)
      const index = [0, 1, 2, 3, 4, 5].find(i => !taken.some(t => Math.hypot(t.x - studioSpot(station, i).x, t.z - studioSpot(station, i).z) < 0.6)) ?? 0
      spot = studioSpot(station, index)
    } else {
      const home = homeOf(keyOf(show))
      if (!home) continue // a show agent on the ring: its build takes a ring seat like anyone
      world = home.world
      const taken = siblings.map(a => homeOf(keyOf(a))).filter(h => h && h.world === world).map(h => h!.spot)
      spot = buildSpot(home.spot, freeBuildSlot(home.spot, taken))
    }
    const showSkin = getVillageIdentity()?.agents?.[keyOf(show)]?.skin
    queueVillageIdentity([{ agent: key, set: { homeWorld: world, ...(showSkin ? { skin: showSkin } : {}) } }])
    await setVillageHome(world, key, spot).catch(() => { placed.delete(key) })
  }
}

/** He dismisses a build agent that has ended: it leaves (its session goes to its show agent's past builds), its spot cleared. */
export async function dismissBuildAgent(agent: Pick<EngineAgentState, 'id' | 'sessionId' | 'identity'>): Promise<void> {
  const key = keyOf(agent)
  if (getVillageLeaving(agent.id)) return // already on its way out (a second press)
  // It plays the same leaving effect as any dismissed agent before it goes (it used to just vanish).
  await leaveVillageThen(agent.id, () => getAgentEngineClient().cmd('dismissBuild', { agentId: agent.id }))
  // Where it stands NOW: the effect takes seconds, and its home may have been set or moved meanwhile.
  const home = homeOf(key)
  if (home) await clearVillageHome(home.world, key).catch(() => {})
  placed.delete(key)
}
