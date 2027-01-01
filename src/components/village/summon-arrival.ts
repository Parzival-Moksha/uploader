// ░▒▓ SUMMON ARRIVAL — what the summon menu's choices do once the agent exists ▓▒░
// The body picked in the menu (village memory, the same as Settings > Avatar), the "who it is" line (the role on its
// card, engine character.js), and, for a spell, its place: two metres in front of the caster, facing them, in the
// world they stand in (a home spot there and a call into that world, village-homes.ts). Everything keys on the
// agent's session (villageAgentKey), so it waits for that when a runtime gives it later (Hermes).

import { useOasisStore } from '../../store/oasisStore'
import { playSoundMoment } from '../../lib/sound-moments'
import { getAgentEngineClient } from '../../lib/agent-engine-client'
import { assignVillageAvatars, villageAgentKey, type VillageMemory, type VillageRosterAgent } from '../../lib/village/village-layout'
import { getVillageMemory, setVillageAgentSkin } from '../../lib/village/village-memory'
import { spotInFront } from '../../lib/village/summon-defaults'
import { AGENT_SPOT_MIN_GAP, findFreeStandingSpot, getVillageSolidsSnapshot, subscribeVillageSolidsSnapshot, type OccupiedSpot } from '../../lib/village/agent-solids'
import { effectiveWorldSceneKey, useCollabSession } from '../../lib/collab/collab-session'
import { bodySolids } from '../../lib/forge/body-solids'
import { hasCarryingBaseTerrain, type SolidQuery } from '../../lib/forge/solids'
import { sampleTerrainHeightAt } from '../../lib/forge/terrain-brush'
import { getPlayerAvatarPose } from '../../lib/player-avatar-runtime'
import { showNotice } from '../forge/GlobalNotice'
import { getVillageAnchors, getVillageAvatar } from './village-actions'
import { agentBodyRadius, bodyPairGap, DEFAULT_BODY_RADIUS, villageBodyPool } from './village-body-heights'
import type { VillageHome } from '../../lib/village/village-homes'
import {
  callVillageAgent,
  clearTemporaryCallSpot,
  currentVillageWorld,
  getTemporaryCallSpot,
  getVillageCallSeq,
  getVillageHome,
  getVillageHomesFile,
  getWorldTemporaryCallSpots,
  setTemporaryCallSpot,
  setVillageHome,
  subscribeVillageHomes,
  type TemporaryCallSpot,
} from './village-homes'
import { showNow, startSummonShow } from './summon-cast'
import { watchWorldVisit, type WorldVisit } from '../../lib/forge/place-media-here'

export {
  clearTemporaryCallSpot,
  getTemporaryCallSpot,
  getWorldTemporaryCallSpots,
  setTemporaryCallSpot,
  type TemporaryCallSpot,
}

function seedForKey(key: string): number {
  let h = 2166136261
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619)
  return h >>> 0
}

interface PendingSummonEntry {
  spot: TemporaryCallSpot
  bodyRadius: number
}

/** Spots already claimed by in-flight summons waiting for their call/home write, so rapid casts never stack. */
const pendingSummonSpots = new Map<string, Map<string, PendingSummonEntry>>()

function reservePendingSummonSpot(world: string, key: string, spot: TemporaryCallSpot, bodyRadius: number): void {
  let byWorld = pendingSummonSpots.get(world)
  if (!byWorld) {
    byWorld = new Map()
    pendingSummonSpots.set(world, byWorld)
  }
  byWorld.set(key, { spot, bodyRadius })
}

function clearPendingSummonSpot(world: string, key: string, expected?: TemporaryCallSpot): void {
  const byWorld = pendingSummonSpots.get(world)
  if (!byWorld) return
  if (expected && byWorld.get(key)?.spot !== expected) return
  byWorld.delete(key)
  if (byWorld.size === 0) pendingSummonSpots.delete(world)
}

export interface FreeSpotNearPlayerResult {
  spot: TemporaryCallSpot | null
  /** True when solids are settled and no supported, unobstructed, unoccupied spot exists near the player. */
  noRoom: boolean
  /** True when world surfaces are still loading and no verified spot is ready near the player yet. */
  loading: boolean
}

function predictVillageAvatar(
  storeNow: ReturnType<typeof useOasisStore.getState>,
  agentId: string | null | undefined,
  memory: VillageMemory,
): string | null {
  if (!agentId || !storeNow.agentEngine.agents[agentId]) return null
  const order = storeNow.agentEngine.order.length > 0
    ? storeNow.agentEngine.order
    : Object.keys(storeNow.agentEngine.agents)
  const roster: VillageRosterAgent[] = []
  for (const id of order) {
    const agent = storeNow.agentEngine.agents[id]
    if (agent) roster.push({ id: agent.id, name: agent.name, sessionId: agent.sessionId || null, identity: agent.identity || null })
  }
  if (!roster.some(a => a.id === agentId)) {
    const agent = storeNow.agentEngine.agents[agentId]
    roster.push({ id: agent.id, name: agent.name, sessionId: agent.sessionId || null, identity: agent.identity || null })
  }
  const exclude = [storeNow.avatar3dUrl || '', ...storeNow.placedAgentAvatars.map(a => a.avatar3dUrl || '')]
    .filter((p): p is string => Boolean(p))
    .map(p => p.replace(/[?#].*$/, ''))
  return assignVillageAvatars(roster, villageBodyPool(), exclude, memory, 0).avatars[agentId] || null
}

/**
 * Resolve a free standing spot near the player (in front of them, clear of solid stone, walls,
 * roofs, live avatars, temporary call spots, and already-saved homes in this world so rapid
 * calls/summons fan out). Shared by spell summons (`afterSummon`) and UI "Call here" (`AgentWhereBar`).
 */
export function resolveFreeSpotNearPlayer(
  world: string,
  key: string,
  poseOverride?: { position: readonly [number, number, number]; forward: readonly [number, number, number] } | null,
  excludeAgentId?: string | null,
  incomingAvatarUrl?: string | null,
): FreeSpotNearPlayerResult {
  const pose = poseOverride === undefined ? getPlayerAvatarPose() : poseOverride
  if (!pose) return { spot: null, noRoom: false, loading: false }
  const pos: [number, number, number] = [pose.position[0], pose.position[1], pose.position[2]]
  const fwd: [number, number, number] = [pose.forward[0], pose.forward[1], pose.forward[2]]
  const rawSpot: TemporaryCallSpot = {
    ...spotInFront(pos, fwd),
    ...(Number.isFinite(pos[1]) ? { y: pos[1] } : {}),
  }
  const solids = getVillageSolidsSnapshot()
  if (!solids) {
    return { spot: null, noRoom: false, loading: true }
  }
  if (solids.loading && solids.groundless && !solids.surfaces && !hasCarryingBaseTerrain(solids)) {
    return { spot: null, noRoom: false, loading: true }
  }
  const storeNow = useOasisStore.getState()
  const heights = storeNow.terrainHeights
  const anchors = getVillageAnchors()
  const memory = getVillageMemory()
  const agentIdByKey = new Map<string, string>()
  for (const agent of Object.values(storeNow.agentEngine.agents)) {
    agentIdByKey.set(villageAgentKey(agent), agent.id)
  }
  const radiusForKey = (agentKey: string, agentId?: string | null): number => {
    const id = agentId ?? agentIdByKey.get(agentKey) ?? null
    const skin = (id ? getVillageAvatar(id) : null) ?? memory[agentKey]?.skin ?? predictVillageAvatar(storeNow, id, memory)
    return agentBodyRadius(id, skin)
  }
  const incomingRadius = incomingAvatarUrl
    ? agentBodyRadius(excludeAgentId, incomingAvatarUrl)
    : radiusForKey(key, excludeAgentId)
  const gapTo = (otherRadius: number) => bodyPairGap(otherRadius, incomingRadius, AGENT_SPOT_MIN_GAP)
  const occupied: OccupiedSpot[] = []
  for (const [id, a] of Object.entries(anchors)) {
    if (excludeAgentId && id === excludeAgentId) continue
    const otherRadius = agentBodyRadius(id, getVillageAvatar(id))
    occupied.push({ x: a[0], z: a[2], minGap: gapTo(otherRadius), bodyRadius: otherRadius })
  }
  const worldHomes = getVillageHomesFile().homes[world]
  if (worldHomes) {
    for (const [homeKey, home] of Object.entries(worldHomes)) {
      if (homeKey === key) continue
      const otherRadius = radiusForKey(homeKey)
      occupied.push({ x: home.x, z: home.z, minGap: gapTo(otherRadius), bodyRadius: otherRadius })
    }
  }
  for (const entry of getWorldTemporaryCallSpots(world)) {
    if (entry.key === key) continue
    const otherRadius = radiusForKey(entry.key)
    occupied.push({ x: entry.spot.x, z: entry.spot.z, minGap: gapTo(otherRadius), bodyRadius: otherRadius })
  }
  const pendingWorld = pendingSummonSpots.get(world)
  if (pendingWorld) {
    for (const [pendingKey, pending] of pendingWorld) {
      if (pendingKey === key) continue
      occupied.push({ x: pending.spot.x, z: pending.spot.z, minGap: gapTo(pending.bodyRadius), bodyRadius: pending.bodyRadius })
    }
  }
  const excludeAnchor = excludeAgentId ? anchors[excludeAgentId] : undefined
  const sceneWorldKey = effectiveWorldSceneKey(storeNow.activeWorldId, useCollabSession.getState())
  const bodyWorlds = sceneWorldKey && sceneWorldKey !== world ? [sceneWorldKey, world] : [world]
  for (const bodyWorld of bodyWorlds) {
    for (const body of bodySolids(bodyWorld)) {
      if (excludeAnchor && Math.hypot(body.cx - excludeAnchor[0], body.cz - excludeAnchor[2]) < 0.2) continue
      occupied.push({ x: body.cx, z: body.cz, minGap: gapTo(DEFAULT_BODY_RADIUS), bodyRadius: DEFAULT_BODY_RADIUS })
    }
  }
  occupied.push({ x: pos[0], z: pos[2], minGap: gapTo(DEFAULT_BODY_RADIUS) })
  const querySolids: SolidQuery = solids.loading && !solids.groundless
    // Visible-terrain world with a slow pending model: search loaded ground/solids with loading:false on a local
    // view (never mutating the shared index) so flat ground and gentle slopes work immediately while missing
    // elevated decks still fail the drop tolerance and stay pending while solids.loading is true.
    ? {
        at: (x, z) => solids.at(x, z),
        surfaces: solids.surfaces,
        groundless: false,
        loading: false,
        groundTiles: solids.groundTiles,
        terrainRelief: solids.terrainRelief,
        renderedGroundPresets: solids.renderedGroundPresets,
      }
    : solids
  const free = findFreeStandingSpot({
    solids: querySolids,
    x: rawSpot.x,
    z: rawSpot.z,
    refY: pos[1],
    terrainYAt: (x, z) => sampleTerrainHeightAt(heights, x, z),
    anchor: { x: pos[0], z: pos[2], y: pos[1] },
    forward: [fwd[0], fwd[2]],
    requireClearPath: true,
    incomingRadius,
    occupied,
    minGap: gapTo(DEFAULT_BODY_RADIUS),
    angleBias: (seedForKey(key) % 16) * (Math.PI / 8),
  })
  if (!free.found) {
    return solids.loading
      ? { spot: null, noRoom: false, loading: true }
      : { spot: null, noRoom: true, loading: false }
  }
  return {
    spot: {
      x: Math.round(free.x * 100) / 100,
      z: Math.round(free.z * 100) / 100,
      y: Math.round(free.y * 1000) / 1000,
      yaw: Math.atan2(pos[0] - free.x, pos[2] - free.z),
    },
    noRoom: false,
    loading: false,
  }
}

export interface ArrivalChoices {
  /** /avatars/gallery/….vrm, or '' to let the village pick. */
  avatar?: string
  /** One sentence for its card's role; '' leaves it empty. */
  role?: string
  /** Cast as a spell: it stands in front of the caster. */
  here?: boolean
}

function sameVillageHome(a: VillageHome | null, b: VillageHome | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return a.at === b.at && a.x === b.x && a.z === b.z && a.y === b.y && a.yaw === b.yaw
}

function whenSession(agentId: string, run: (key: string) => void, onCancel?: () => void): void {
  const now = useOasisStore.getState().agentEngine.agents[agentId]
  if (now?.sessionId) { run(villageAgentKey(now)); return }
  const stopAt = Date.now() + 5 * 60_000
  const unsubscribe = useOasisStore.subscribe(state => {
    const agent = state.agentEngine.agents[agentId]
    if (agent?.sessionId) { unsubscribe(); run(villageAgentKey(agent)) }
    else if (!agent || Date.now() > stopAt) { unsubscribe(); onCancel?.() }
  })
}

/** `dropped`: the summon ends without a show. */
function watchSummonVisit(world: string | null, showVisit: WorldVisit, dropped: () => void) {
  let left = !world
  let stopped = false
  const leavers: Array<() => void> = []
  const markLeft = () => {
    if (left) return
    left = true
    if (!stopped) leavers.splice(0).forEach(fn => fn())
  }
  const offStore = world
    ? useOasisStore.subscribe(() => {
        if (currentVillageWorld() !== world) markLeft()
      })
    : () => {}
  if (showVisit.world && showVisit.world === world) {
    showVisit.onLeave(markLeft)
  }
  return {
    here: () => Boolean(world) && !left && currentVillageWorld() === world && (showVisit.world === world ? showVisit.here() : true),
    onLeave: (fn: () => void) => { if (stopped) return; if (left) fn(); else leavers.push(fn) },
    stop: (stopShow = true) => {
      stopped = true
      leavers.length = 0
      offStore()
      if (stopShow) { showVisit.stop(); dropped() }
    },
  }
}

export function afterSummon(agentId: string, choices: ArrivalChoices): void {
  // The summoning's sound (the shipped 'summon' pick).
  playSoundMoment('summon')
  // Taken now, while the caster still stands where the spell was cast.
  const pose = choices.here ? getPlayerAvatarPose() : null
  const world = choices.here ? currentVillageWorld() : null
  const fileAtCast = getVillageHomesFile()
  const callsAtCast = { ...fileAtCast.calls }
  const homesAtCast = world ? { ...fileAtCast.homes[world] } : null
  // One visit watcher for the whole summon lifecycle (session wait, placement retries, and show).
  // Keep it alive until the last placement attempt so A -> B -> A is always detected as a departure.
  const visit = watchWorldVisit()
  const summonVisit = watchSummonVisit(world, visit, () => showNow(agentId))
  const waitStopTimer = globalThis.setTimeout(() => summonVisit.stop(), SHOW_WAIT_MS)
  whenSession(agentId, key => {
    clearTimeout(waitStopTimer)
    if (choices.avatar) setVillageAgentSkin(key, choices.avatar)
    const role = choices.role?.trim()
    if (role) getAgentEngineClient().setCharacter(agentId, { role }).catch(() => { /* it can be written in its settings */ })
    if (pose && world) {
      // "Superseded" means the agent's call changed AFTER this summon was cast (not an older call from before
      // continuing a session here). Issue the call to the cast world once when key is known, never repeated.
      const callAtCast = callsAtCast[key]
      const callNow = getVillageHomesFile().calls[key]
      if (callNow !== callAtCast && callNow !== world) {
        summonVisit.stop()
        return
      }
      const homeAtStart = homesAtCast?.[key] ?? null
      let callSettled = callNow === world
      let callFailed = false
      const callPromise = callSettled
        ? Promise.resolve()
        : callVillageAgent(key, world)
            .then(() => { callSettled = true })
            .catch(() => { callSettled = true; callFailed = true })
      const myCallSeq = getVillageCallSeq(key)

      // After leaving the cast visit (including A -> B -> A): no floor lookups, no saved home, no show.
      if (!summonVisit.here()) {
        summonVisit.stop()
        return
      }

      // Do not treat our own in-flight call as missing before its request answers (an earlier concurrent
      // summon's response may not include this call yet). A local Send home / Call elsewhere bumps callSeq.
      const stillEligible = (): boolean =>
        !callFailed
        && summonVisit.here()
        && getVillageCallSeq(key) === myCallSeq
        && (!callSettled || getVillageHomesFile().calls[key] === world)
        && sameVillageHome(getVillageHome(world, key), homeAtStart)

      const incomingAvatar = choices.avatar || getVillageAvatar(agentId) || getVillageMemory()[key]?.skin || predictVillageAvatar(useOasisStore.getState(), agentId, getVillageMemory())
      const incomingRadius = agentBodyRadius(agentId, incomingAvatar)

      const saveHomeAndShow = (spot: TemporaryCallSpot) => {
        reservePendingSummonSpot(world, key, spot, incomingRadius)
        summonVisit.onLeave(() => clearPendingSummonSpot(world, key, spot))
        void callPromise
          .then(() => {
            if (!stillEligible()) { summonVisit.stop(); return }
            return setVillageHome(world, key, spot)
              // Its circle opens where it stands and it steps out of nothing inside it (summon-cast.ts).
              .then(() => {
                if (summonVisit.here()) {
                  summonVisit.stop(false)
                  startSummonShow(agentId, spot, visit)
                } else {
                  summonVisit.stop()
                }
              })
          })
          .catch(() => { summonVisit.stop() /* it stands on the ring instead */ })
          .finally(() => { clearPendingSummonSpot(world, key, spot) })
      }

      const tryPlace = (): 'placed' | 'stop' | 'wait' => {
        if (!stillEligible()) return 'stop'
        const { spot, noRoom, loading } = resolveFreeSpotNearPlayer(world, key, pose, agentId, incomingAvatar)
        if (loading) return 'wait'
        if (noRoom || !spot) {
          const agentName = useOasisStore.getState().agentEngine.agents[agentId]?.name || 'this agent'
          showNotice(`No free standing room here for ${agentName}.`, 'info', { hint: true })
          return 'stop'
        }
        saveHomeAndShow(spot)
        return 'placed'
      }

      const first = tryPlace()
      if (first === 'stop') {
        summonVisit.stop()
      } else if (first === 'wait') {
        // World surfaces are still loading: keep listening until solids settle, the visit ends, or
        // placement intent is superseded (never report "no room" early while still loading).
        let done = false
        let unsubSolids = () => {}
        let unsubHomes = () => {}
        const cleanup = () => {
          if (done) return
          done = true
          unsubSolids()
          unsubHomes()
        }
        const cancelAndStop = () => {
          if (done) return
          cleanup()
          summonVisit.stop()
        }
        const retry = () => {
          if (done) return
          const outcome = tryPlace()
          if (outcome === 'placed') cleanup()
          else if (outcome === 'stop') cancelAndStop()
        }
        unsubSolids = subscribeVillageSolidsSnapshot(retry)
        unsubHomes = subscribeVillageHomes(() => {
          if (!done && !stillEligible()) cancelAndStop()
        })
        summonVisit.onLeave(cancelAndStop)
      }
    } else {
      summonVisit.stop(false)
      startSummonShow(agentId, null, visit)
    }
  }, () => {
    clearTimeout(waitStopTimer)
    summonVisit.stop()
  })
}

/** An agent that never gets a session: its show's watch ends with whenSession's own wait. */
const SHOW_WAIT_MS = 5 * 60_000 + 1000

/** The circle's show for a summon that has no afterSummon of its own (a continued session): at the agent's own place. */
export function showSummonCircle(agentId: string): void {
  startSummonShow(agentId, null, watchWorldVisit())
}
