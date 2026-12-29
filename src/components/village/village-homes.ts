// ░▒▓ VILLAGE HOMES (page) — this page's copy of where every agent lives, and its answers to agents' requests ▓▒░
// The file is on the page server (/api/village/homes, lib/village/village-homes.ts). This page reads it, looks for
// news every few seconds (a few bytes when nothing changed), sets and clears homes for the owner, and answers what
// agents asked with `me.mjs home …`: only a page knows the world the owner is in and where an agent stands.

import { useEffect } from 'react'
import { useOasisStore } from '../../store/oasisStore'
import { useCollabSession } from '../../lib/collab/collab-session'
import { isOnlineVillageWorld, onlineVillageWorldId, onlineWorldIdFromVillageKey } from '../../lib/village/online-agents'
import { villageAgentKey } from '../../lib/village/village-layout'
import { isStageWorldName } from '../../lib/village/village-stage'
import { EMPTY_HOMES, homeOf, parseHomesFile, withHome, yawToward, type HomeRequest, type HomesFile, type VillageHome } from '../../lib/village/village-homes'
import { getVillagePlaza, getVillageStation } from './village-actions'

const HOMES_URL = `${process.env.NEXT_PUBLIC_BASE_PATH || ''}/api/village/homes`
const EVERY_MS = 4000

let file: HomesFile = EMPTY_HOMES
let version = 0
let serverVersion = 0
let inFlightWrites = 0
let resyncNeeded = false
let pendingServerFile: HomesFile | null = null
let homesSynced = false
const callSeq = new Map<string, number>()
const pendingCallCount = new Map<string, number>()
const listeners = new Set<() => void>()
const answering = new Set<string>()

export interface TemporaryCallSpot {
  x: number
  z: number
  yaw: number
  y?: number
  /** Timestamp (ms) when the temporary call spot was recorded; any newer saved home (`home.at > spot.at`) supersedes it. */
  at?: number
}

const CALL_SPOTS_STORAGE_KEY = 'oasis.village.callSpots.v1'
let callSpotsCache: Record<string, TemporaryCallSpot> | null = null

function readCallSpots(): Record<string, TemporaryCallSpot> {
  if (callSpotsCache) return callSpotsCache
  callSpotsCache = {}
  try {
    const raw = typeof window !== 'undefined' ? window.sessionStorage?.getItem(CALL_SPOTS_STORAGE_KEY) : null
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, TemporaryCallSpot>
      if (parsed && typeof parsed === 'object') callSpotsCache = parsed
    }
  } catch {
    // sessionStorage unavailable (tests/private mode) — keep in-memory map
  }
  return callSpotsCache
}

function writeCallSpots(next: Record<string, TemporaryCallSpot>): void {
  callSpotsCache = next
  try {
    if (typeof window !== 'undefined') window.sessionStorage?.setItem(CALL_SPOTS_STORAGE_KEY, JSON.stringify(next))
  } catch {
    // ignore storage errors
  }
}

function isTempSpotSuperseded(world: string, key: string, spot: TemporaryCallSpot): boolean {
  const home = homeOf(file, world, key)
  return Boolean(home && typeof spot.at === 'number' && Number.isFinite(spot.at) && home.at > spot.at)
}

/** Remember a temporary "Call here" standing spot (separate from saved homes in village-homes.local.json). */
export function setTemporaryCallSpot(world: string, key: string, spot: TemporaryCallSpot): void {
  const all = { ...readCallSpots() }
  const at = typeof spot.at === 'number' && Number.isFinite(spot.at) ? spot.at : Date.now()
  all[`${world}|${key}`] = { ...spot, at }
  writeCallSpots(all)
}

/** Read a temporary "Call here" spot for `(world, key)`, if any (null if superseded by a newer saved home). */
export function getTemporaryCallSpot(world: string, key: string): TemporaryCallSpot | null {
  const spot = readCallSpots()[`${world}|${key}`] ?? null
  if (!spot || isTempSpotSuperseded(world, key, spot)) return null
  return spot
}

/** Clear a temporary "Call here" spot (e.g. on "Send home", "Live in this world", or an explicit home save). */
export function clearTemporaryCallSpot(world: string, key: string): void {
  const all = { ...readCallSpots() }
  const k = `${world}|${key}`
  if (!(k in all)) return
  delete all[k]
  writeCallSpots(all)
}

/** All active temporary "Call here" spots currently recorded in `world` (excluding any superseded by newer homes). */
export function getWorldTemporaryCallSpots(world: string): Array<{ key: string; spot: TemporaryCallSpot }> {
  const prefix = `${world}|`
  const out: Array<{ key: string; spot: TemporaryCallSpot }> = []
  for (const [k, spot] of Object.entries(readCallSpots())) {
    if (!k.startsWith(prefix)) continue
    const key = k.slice(prefix.length)
    if (isTempSpotSuperseded(world, key, spot)) continue
    out.push({ key, spot })
  }
  return out
}

function changed(next: HomesFile): void {
  file = next
  version += 1
  listeners.forEach(listener => listener())
}

export function subscribeVillageHomes(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function getVillageHomesVersion(): number {
  return version
}

/** Monotonic per-agent counter bumped on each local callVillageAgent call (detects Send home / Call elsewhere immediately). */
export function getVillageCallSeq(key: string): number {
  return callSeq.get(key) ?? 0
}

/** True while a local callVillageAgent request for `key` has not yet answered. */
export function hasPendingVillageCall(key: string): boolean {
  return (pendingCallCount.get(key) ?? 0) > 0
}

/** True once the page has received and applied an authoritative homes snapshot from the server. */
export function hasVillageHomesLoaded(): boolean {
  return homesSynced || serverVersion > 0
}

function flushServerHomes(): void {
  if (inFlightWrites > 0 || !pendingServerFile) return
  const next = pendingServerFile
  pendingServerFile = null
  resyncNeeded = false
  changed(next)
}

function recordServerHomes(saved: HomesFile | null): void {
  if (!saved) {
    if (!resyncNeeded) flushServerHomes()
    return
  }
  homesSynced = true
  if (saved.version > serverVersion || (saved.version === serverVersion && inFlightWrites === 0)) {
    serverVersion = saved.version
    if (!pendingServerFile || saved.version >= pendingServerFile.version) {
      pendingServerFile = saved
    }
  }
  flushServerHomes()
}

/** The world the owner is in (the one the village shows). Online Worlds use a stable `online:<id>` key. */
export function currentVillageWorld(): string | null {
  const collab = useCollabSession.getState()
  if (collab.role === 'online' && collab.onlineWorld?.id) return onlineVillageWorldId(collab.onlineWorld.id)
  const state = useOasisStore.getState()
  return state.viewingWorldId || state.activeWorldId || null
}

/** This agent's home in this world, if it has one. */
export function getVillageHome(world: string | null | undefined, key: string | null | undefined): VillageHome | null {
  return homeOf(file, world, key)
}

async function post(body: Record<string, unknown>): Promise<HomesFile | null> {
  inFlightWrites += 1
  try {
    const response = await fetch(HOMES_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const data = await response.json().catch(() => ({})) as { file?: unknown; error?: string }
    if (!response.ok) {
      pendingServerFile = null
      resyncNeeded = true
      throw new Error(data.error || `homes answered ${response.status}`)
    }
    return data.file ? parseHomesFile(data.file) : null
  } catch (error) {
    pendingServerFile = null
    resyncNeeded = true
    throw error
  } finally {
    inFlightWrites = Math.max(0, inFlightWrites - 1)
  }
}

/** The owner's choice: this agent lives here now (`at`, facing `yaw`). Shown at once, saved on the server. */
export async function setVillageHome(world: string, key: string, at: Pick<VillageHome, 'x' | 'z' | 'yaw' | 'y' | 'greeting'>): Promise<void> {
  // An explicit home save supersedes any temporary "Call here" spot in this world so the agent moves there immediately.
  clearTemporaryCallSpot(world, key)
  const y = typeof at.y === 'number' && Number.isFinite(at.y) ? at.y : undefined
  const home = {
    x: at.x, z: at.z, ...(y !== undefined ? { y } : {}), yaw: at.yaw, by: 'owner' as const,
    ...(at.greeting !== undefined ? { greeting: at.greeting } : {}),
  }
  changed(withHome(file, world, key, { ...home, at: Date.now() }))
  const saved = await post({ action: 'set', world, agent: key, home })
  recordServerHomes(saved)
}

/** Back to its seat on the ring (its desk) in this world. */
export async function clearVillageHome(world: string, key: string): Promise<void> {
  changed(withHome(file, world, key, null))
  const saved = await post({ action: 'clear', world, agent: key })
  recordServerHomes(saved)
}

/** The whole file as this page has it (village-worlds: the village's world, calls, home spots). */
export function getVillageHomesFile(): HomesFile {
  return file
}

/** "Move the village here": agents with no other place live in this world (null: in every world, as before). */
export async function setVillageWorld(world: string | null): Promise<void> {
  changed({ ...file, villageWorld: world, version: file.version })
  const saved = await post({ action: 'village', world })
  recordServerHomes(saved)
}

/** "Call here" (a world) or "Send home" (null). */
export async function callVillageAgent(key: string, world: string | null): Promise<void> {
  callSeq.set(key, (callSeq.get(key) ?? 0) + 1)
  pendingCallCount.set(key, (pendingCallCount.get(key) ?? 0) + 1)
  const calls = { ...file.calls }
  if (world) calls[key] = world
  else delete calls[key]
  changed({ ...file, calls })
  let saved: HomesFile | null = null
  try {
    saved = await post({ action: 'call', agent: key, world })
  } finally {
    const rem = (pendingCallCount.get(key) ?? 1) - 1
    if (rem <= 0) pendingCallCount.delete(key)
    else pendingCallCount.set(key, rem)
  }
  recordServerHomes(saved)
}

/** Which agent of this page a request is for, if any. */
function agentFor(request: HomeRequest): string | null {
  const engine = useOasisStore.getState().agentEngine
  if (request.agentId && engine.agents[request.agentId]) return request.agentId
  return engine.order.find(id => villageAgentKey({ id, sessionId: engine.agents[id]?.sessionId, identity: engine.agents[id]?.identity }) === request.agentKey) || null
}

/** Answers what agents asked (`me.mjs home here | x z | clear`) for the world this page shows. */
async function answerRequests(): Promise<void> {
  const world = currentVillageWorld()
  if (!world) return
  const state = useOasisStore.getState()
  const onlineWorld = useCollabSession.getState().onlineWorld
  const onlineId = onlineWorldIdFromVillageKey(world)
  const worldName = (onlineId && onlineWorld?.id === onlineId ? onlineWorld.name : null)
    || (isOnlineVillageWorld(world) ? 'Online world' : state.worldRegistry.find(entry => entry.id === world)?.name || world)
  for (const request of file.requests) {
    if (answering.has(request.id)) continue
    const agentId = agentFor(request)
    // Not an agent this page knows: another page may.
    if (!agentId) continue
    answering.add(request.id)
    let answer: Record<string, unknown>
    if (isStageWorldName(worldName)) {
      answer = { id: request.id, ok: false, note: `the owner is in "${worldName}", a stage for the Council: no homes there. Ask again when they are back in the village.` }
    } else if (request.kind === 'clear') {
      answer = { id: request.id, ok: true, world, agent: request.agentKey, home: null, note: `back to your seat on the ring in "${worldName}"` }
    } else {
      const live = request.kind === 'here' ? getVillageStation(agentId) : null
      const x = request.kind === 'here' ? live?.anchor[0] : request.x
      const z = request.kind === 'here' ? live?.anchor[2] : request.z
      if (typeof x !== 'number' || typeof z !== 'number') {
        answer = { id: request.id, ok: false, note: 'your body is not in the world this page shows' }
      } else {
        // Facing the plaza, so it looks into the village; without a plaza, the way it faces now.
        const plaza = getVillagePlaza()
        const yaw = plaza ? yawToward({ x, z }, { x: plaza[0], z: plaza[2] }) : live?.rotationY ?? 0
        const y = request.kind === 'here' && typeof live?.anchor[1] === 'number' && Number.isFinite(live.anchor[1]) ? live.anchor[1] : undefined
        answer = { id: request.id, ok: true, world, agent: request.agentKey, home: { x, z, ...(y !== undefined ? { y } : {}), yaw }, note: `your home in "${worldName}" is at x ${x.toFixed(1)}, z ${z.toFixed(1)}, facing the plaza` }
      }
    }
    try {
      const saved = await post({ action: 'answer', ...answer })
      if (answer.ok && answer.home) clearTemporaryCallSpot(world, request.agentKey)
      recordServerHomes(saved)
    } catch {
      answering.delete(request.id)
    }
  }
}

export async function refreshVillageHomes(): Promise<void> {
  const since = resyncNeeded && inFlightWrites === 0 ? -1 : serverVersion
  const response = await fetch(`${HOMES_URL}?since=${since}`, { cache: 'no-store' })
  if (!response.ok) return
  const data = await response.json() as { unchanged?: boolean }
  if (!data.unchanged) {
    recordServerHomes(parseHomesFile(data))
  } else if (!homesSynced) {
    homesSynced = true
    if (inFlightWrites === 0) {
      version += 1
      listeners.forEach(listener => listener())
    }
  }
  if (file.requests.length) await answerRequests()
}

/** Mounted once with the village: loads the homes and keeps them fresh. */
export function useVillageHomesSync(): void {
  useEffect(() => {
    let alive = true
    let busy = false
    const tick = () => {
      if (!alive || busy) return
      busy = true
      refreshVillageHomes().catch(() => {}).finally(() => { busy = false })
    }
    tick()
    const timer = window.setInterval(tick, EVERY_MS)
    return () => { alive = false; window.clearInterval(timer) }
  }, [])
}
