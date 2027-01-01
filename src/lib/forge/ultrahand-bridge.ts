// The G key lives with the carry (components/forge/CarryObject.tsx: a video in reach, a loading world, a thing already
// in his hands all come first). What is left of it takes hold of a thing with the beam (components/forge/Ultrahand.tsx).
// Mobile touch controls subscribe to the same bridge (components/forge/MobileOasisControls.tsx), and multiplayer peer
// grab locks + live transforms live here so holdObject and Ultrahand share one pure source of truth.

export type UltrahandControl = 'left' | 'right' | 'pull' | 'push' | 'floor'
type Vec3 = [number, number, number]

export interface BeamUiState {
  holding: boolean
  canGrab: boolean
  canTurn: boolean
  heldId: string | null
}

export interface ObjectGrabPayload {
  id: string
  holder: string
  active: boolean
  position?: Vec3
  rotation?: Vec3
  scale?: Vec3 | number
}

export interface PeerGrabState {
  id: string
  holder: string
  position?: Vec3
  rotation?: Vec3
  scale?: Vec3 | number
  expiresAt: number
}

/** How long a remote peer's hold stands without a keepalive/move packet before auto-releasing (matches server 5 s lease). */
export const PEER_GRAB_TTL_MS = 5000

/** Unique per-tab fallback id when offline; rooms stamp the authoritative connection id instead. */
export const LOCAL_GRAB_HOLDER = `grab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

let toggle: (() => void) | null = null
let cancelFn: (() => void) | null = null
let controlHandler: ((control: UltrahandControl, active: boolean) => void) | null = null
let clearControlsHandler: (() => void) | null = null
let localServerHolder: string | null = null
let localRevoker: ((id: string) => void) | null = null

export function setLocalGrabHolder(holder: string | null): void { localServerHolder = holder || null }
export function getLocalGrabHolder(): string | null { return localServerHolder }
export function setLocalGrabRevoker(fn: ((id: string) => void) | null): void { localRevoker = fn }

let state: BeamUiState = { holding: false, canGrab: false, canTurn: false, heldId: null }
const listeners = new Set<() => void>()
const notifyBeam = () => { for (const fn of [...listeners]) fn() }

export function setBeamHolding(next: boolean, heldId: string | null = null, canTurn = false): void {
  const nextId = next ? heldId : null
  const nextTurn = next ? canTurn : false
  if (state.holding === next && state.heldId === nextId && state.canTurn === nextTurn) return
  state = { ...state, holding: next, heldId: nextId, canTurn: nextTurn }
  notifyBeam()
}

export function setBeamCanGrab(next: boolean): void {
  if (state.canGrab === next) return
  state = { ...state, canGrab: next }
  notifyBeam()
}

export const beamHolding = (): boolean => state.holding
export const beamUiState = (): BeamUiState => state
export function subscribeBeam(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

export function setUltrahandToggle(fn: (() => void) | null): void { toggle = fn }
export function toggleUltrahand(): void { toggle?.() }

export function setUltrahandCancel(fn: (() => void) | null): void { cancelFn = fn }
export function cancelUltrahand(): void { cancelFn?.() }

export function setUltrahandControls(
  onControl: ((control: UltrahandControl, active: boolean) => void) | null,
  onClear: (() => void) | null = null,
): void {
  controlHandler = onControl
  clearControlsHandler = onClear
}
export function setUltrahandControl(control: UltrahandControl, active: boolean): void { controlHandler?.(control, active) }
export function clearUltrahandControls(): void { clearControlsHandler?.() }

// ── remote peer holds (nobody can grab what another visitor holds, and peers see it move live) ──

const peerGrabs = new Map<string, PeerGrabState>()
export type PeerGrabFinal = Pick<ObjectGrabPayload, 'position' | 'rotation' | 'scale'>
const peerGrabListeners = new Set<(releasedIds: readonly string[], finals: ReadonlyMap<string, PeerGrabFinal>) => void>()
const notifyPeerGrabs = (releasedIds: readonly string[] = [], finals: ReadonlyMap<string, PeerGrabFinal> = new Map()) => {
  for (const fn of [...peerGrabListeners]) fn(releasedIds, finals)
}

export function pruneExpiredPeerGrabs(now = Date.now()): string[] {
  const expired: string[] = []
  for (const [id, entry] of peerGrabs) {
    if (entry.expiresAt <= now) {
      peerGrabs.delete(id)
      expired.push(id)
    }
  }
  if (expired.length) notifyPeerGrabs(expired)
  return expired
}

export function applyRemoteObjectGrab(payload: ObjectGrabPayload, now = Date.now()): void {
  if (!payload || typeof payload.id !== 'string' || !payload.id || typeof payload.holder !== 'string' || !payload.holder) return
  const ownHolder = localServerHolder ?? LOCAL_GRAB_HOLDER
  if (payload.holder === ownHolder || payload.holder === LOCAL_GRAB_HOLDER) {
    // A server-authored release for our own connection (lease timeout, auto-release on 2nd grab, or deletion): drop locally.
    if (!payload.active) localRevoker?.(payload.id)
    return
  }
  if (!payload.active) {
    const existing = peerGrabs.get(payload.id)
    // Only the peer who holds it may release it (ignore stale release from an older holder).
    if (!existing || existing.holder !== payload.holder) return
    peerGrabs.delete(payload.id)
    const finals = new Map<string, PeerGrabFinal>()
    if (payload.position || payload.rotation || payload.scale !== undefined) {
      finals.set(payload.id, { position: payload.position, rotation: payload.rotation, scale: payload.scale })
    }
    notifyPeerGrabs([payload.id], finals)
    return
  }
  const existing = peerGrabs.get(payload.id)
  // Server is authoritative: an incoming active grab from a peer always wins over any older peer or optimistic local hold.
  peerGrabs.set(payload.id, {
    id: payload.id,
    holder: payload.holder,
    position: payload.position ?? (existing?.holder === payload.holder ? existing.position : undefined),
    rotation: payload.rotation ?? (existing?.holder === payload.holder ? existing.rotation : undefined),
    scale: payload.scale ?? (existing?.holder === payload.holder ? existing.scale : undefined),
    expiresAt: now + PEER_GRAB_TTL_MS,
  })
  notifyPeerGrabs()
}

export function clearPeerGrab(id: string): void {
  if (!peerGrabs.has(id)) return
  peerGrabs.delete(id)
  notifyPeerGrabs([id])
}

export function isHeldByPeer(id: string, now = Date.now()): boolean {
  const entry = peerGrabs.get(id)
  if (!entry) return false
  if (entry.expiresAt <= now) {
    peerGrabs.delete(id)
    notifyPeerGrabs([id])
    return false
  }
  return true
}

/** True when a remote peer also claims `id` and wins the deterministic tie-breaker (lexicographically smaller holder). */
export function peerWinsGrabTie(id: string, localHolder = LOCAL_GRAB_HOLDER, now = Date.now()): boolean {
  const entry = peerGrabs.get(id)
  if (!entry) return false
  if (entry.expiresAt <= now) {
    peerGrabs.delete(id)
    notifyPeerGrabs([id])
    return false
  }
  return entry.holder < localHolder
}

export function getPeerGrabs(now = Date.now()): PeerGrabState[] {
  pruneExpiredPeerGrabs(now)
  return [...peerGrabs.values()]
}

export function clearPeerGrabs(): void {
  if (peerGrabs.size === 0) return
  const ids = [...peerGrabs.keys()]
  peerGrabs.clear()
  notifyPeerGrabs(ids)
}

export function subscribePeerGrabs(fn: (releasedIds: readonly string[], finals: ReadonlyMap<string, PeerGrabFinal>) => void): () => void {
  peerGrabListeners.add(fn)
  return () => { peerGrabListeners.delete(fn) }
}
