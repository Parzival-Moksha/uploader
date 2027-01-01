import {
  WELCOME_HUB_WORLD_ID,
  type PortalGate,
} from './portal-gates'
import { SLIDE_PICTURE_ASPECT } from './slide-place'

export const PORTAL_ZERO_RETURN_GATE_ID = 'portal-return-to-portal-zero'

/** The old spot, outside an 8 m ring. A grown ring reaches past it. */
const CANONICAL_FAR: [number, number, number] = [0, 0, 16]

/**
 * Crystal cavern rocks (PortalGateVisual StoneCaveMouth, scale 1.55, crown about 4.6 m).
 * The gate's position is its base. Local +z is the face, the same forward as yaw 0.
 */
const ROCK_HALF_WIDTH = 2.8
const ROCK_HALF_DEPTH = 0.8
const ROCK_HEIGHT = 4.8
const ROCK_MARGIN = 0.45

export interface ReturnSight {
  /** Feet of the visitor. */
  stand: readonly [number, number, number]
  /** Bottom centre of the picture. */
  board: readonly [number, number, number]
  /** Presenting eye: the stand's x/z, level with the picture centre. */
  eye: readonly [number, number, number]
}

type Vec3 = [number, number, number]

export function createPortalZeroReturnGate(sourceWorldId: string): PortalGate {
  return {
    id: PORTAL_ZERO_RETURN_GATE_ID,
    variant: 'crystal-cavern',
    label: 'Portal Zero',
    position: [...CANONICAL_FAR],
    rotationY: Math.PI,
    scale: 1,
    width: 2.65,
    height: 3.35,
    direction: 'one-way',
    sourceWorldId,
    targetWorldId: WELCOME_HUB_WORLD_ID,
    targetWorldName: 'Portal Zero',
    action: {
      type: 'load_world',
      worldId: WELCOME_HUB_WORLD_ID,
      worldName: 'Portal Zero',
    },
  }
}

function near(a: number, b: number): boolean {
  return Math.abs(a - b) < 0.001
}

function isLegacyFrontReturnGate(gate: PortalGate): boolean {
  const position = gate.position
  return Array.isArray(position)
    && near(Number(position[0]), 0)
    && near(Number(position[1]), 0)
    && near(Number(position[2]), -6)
}

function isCanonicalFarReturn(gate: PortalGate): boolean {
  const position = gate.position
  return Array.isArray(position)
    && near(Number(position[0]), CANONICAL_FAR[0])
    && near(Number(position[1]), CANONICAL_FAR[1])
    && near(Number(position[2]), CANONICAL_FAR[2])
}

function toLocal(point: readonly number[], origin: readonly number[], yaw: number): Vec3 {
  const dx = point[0] - origin[0]
  const dy = point[1] - origin[1]
  const dz = point[2] - origin[2]
  const faceX = Math.sin(yaw)
  const faceZ = Math.cos(yaw)
  // yaw 0: local +x is world +x. rotation.y sends local +x to (cos yaw, 0, -sin yaw).
  const rightX = Math.cos(yaw)
  const rightZ = -Math.sin(yaw)
  return [dx * rightX + dz * rightZ, dy, dx * faceX + dz * faceZ]
}

function segmentHitsAabb(a: Vec3, b: Vec3, min: Vec3, max: Vec3): boolean {
  let t0 = 0
  let t1 = 1
  for (let axis = 0; axis < 3; axis += 1) {
    const delta = b[axis] - a[axis]
    if (Math.abs(delta) < 1e-9) {
      if (a[axis] < min[axis] || a[axis] > max[axis]) return false
      continue
    }
    let nearT = (min[axis] - a[axis]) / delta
    let farT = (max[axis] - a[axis]) / delta
    if (nearT > farT) {
      const swap = nearT
      nearT = farT
      farT = swap
    }
    if (nearT > t0) t0 = nearT
    if (farT < t1) t1 = farT
    if (t0 > t1) return false
  }
  return true
}

/** True when the cavern rocks cut a sightline from the visitor or the presenting eye to the picture. */
export function returnPortalBlocks(
  position: readonly [number, number, number],
  rotationY: number,
  sights: readonly ReturnSight[],
): boolean {
  const min: Vec3 = [-ROCK_HALF_WIDTH - ROCK_MARGIN, -ROCK_MARGIN, -ROCK_HALF_DEPTH - ROCK_MARGIN]
  const max: Vec3 = [ROCK_HALF_WIDTH + ROCK_MARGIN, ROCK_HEIGHT + ROCK_MARGIN, ROCK_HALF_DEPTH + ROCK_MARGIN]
  for (const sight of sights) {
    const height = Math.max(0.4, (sight.eye[1] - sight.board[1]) * 2)
    const halfW = (height * SLIDE_PICTURE_ASPECT) / 2
    const faceX = sight.stand[0] - sight.board[0]
    const faceZ = sight.stand[2] - sight.board[2]
    const face = Math.hypot(faceX, faceZ) || 1
    const rightX = faceZ / face
    const rightZ = -faceX / face
    const centre: Vec3 = [sight.board[0], sight.eye[1], sight.board[2]]
    const corners: Vec3[] = []
    for (const side of [-1, 1]) {
      for (const up of [0, 1]) {
        corners.push([
          sight.board[0] + rightX * halfW * side,
          sight.board[1] + height * up,
          sight.board[2] + rightZ * halfW * side,
        ])
      }
    }
    for (const origin of [sight.eye, sight.stand]) {
      const from = toLocal(origin, position, rotationY)
      if (segmentHitsAabb(from, toLocal(centre, position, rotationY), min, max)) return true
      for (const corner of corners) {
        if (segmentHitsAabb(from, toLocal(corner, position, rotationY), min, max)) return true
      }
    }
  }
  return false
}

function yawToward(from: readonly [number, number, number], to: readonly [number, number, number]): number {
  return Math.atan2(to[0] - from[0], to[2] - from[2])
}

/**
 * Behind the visitor of the first slide, far enough that the rocks miss every
 * sightline. A spot that never clears steps aside, then out past the deck.
 * One rule for every layout and every count. Nothing here is special for 21.
 */
export function clearReturnPortalPose(sights: readonly ReturnSight[]): { position: Vec3; rotationY: number } | null {
  if (sights.length === 0) return null
  const board = sights[0].board
  let far = sights[0].stand
  let best = Math.hypot(far[0] - board[0], far[2] - board[2])
  for (const sight of sights) {
    if (Math.hypot(sight.board[0] - board[0], sight.board[2] - board[2]) > 0.2) continue
    const distance = Math.hypot(sight.stand[0] - board[0], sight.stand[2] - board[2])
    if (distance >= best) {
      best = distance
      far = sight.stand
    }
  }
  let backX = far[0] - board[0]
  let backZ = far[2] - board[2]
  const back = Math.hypot(backX, backZ)
  if (back < 0.05) {
    backX = 0
    backZ = 1
  } else {
    backX /= back
    backZ /= back
  }
  const sideX = -backZ
  const sideZ = backX
  const candidates: Vec3[] = []
  for (let step = 0; step < 220; step += 1) {
    const dist = ROCK_HALF_DEPTH + ROCK_MARGIN + 0.6 + step * 0.5
    candidates.push([far[0] + backX * dist, 0, far[2] + backZ * dist])
  }
  for (const lateral of [3.4, 7, 12]) {
    for (const sign of [-1, 1]) {
      for (let step = 0; step < 30; step += 1) {
        const dist = 2 + step
        candidates.push([
          far[0] + backX * dist + sideX * sign * lateral,
          0,
          far[2] + backZ * dist + sideZ * sign * lateral,
        ])
      }
    }
  }
  for (const position of candidates) {
    const rotationY = yawToward(position, board)
    if (!returnPortalBlocks(position, rotationY, sights)) return { position, rotationY }
  }
  return null
}

function poseGate(gate: PortalGate, sourceWorldId: string, sights: readonly ReturnSight[]): PortalGate {
  const canonical = createPortalZeroReturnGate(sourceWorldId)
  const pose = clearReturnPortalPose(sights)
  const position = pose?.position ?? canonical.position
  const rotationY = pose?.rotationY ?? canonical.rotationY
  return {
    ...gate,
    id: canonical.id,
    direction: canonical.direction,
    sourceWorldId: canonical.sourceWorldId,
    targetWorldId: canonical.targetWorldId,
    targetWorldName: canonical.targetWorldName,
    action: canonical.action,
    label: canonical.label,
    variant: gate.variant || canonical.variant,
    position: [position[0], position[1], position[2]],
    rotationY,
    scale: gate.scale ?? canonical.scale,
    width: gate.width || canonical.width,
    height: gate.height || canonical.height,
  }
}

function normalizePortalZeroReturnGate(
  gate: PortalGate,
  sourceWorldId: string,
  sights: readonly ReturnSight[],
): PortalGate {
  const canonical = createPortalZeroReturnGate(sourceWorldId)
  const position = gate.position
  const blocking = sights.length > 0 && returnPortalBlocks(
    position ?? canonical.position,
    gate.rotationY ?? canonical.rotationY ?? 0,
    sights,
  )
  const stale = !position || isLegacyFrontReturnGate(gate) || (sights.length > 0 && isCanonicalFarReturn(gate))
  if (!stale && !blocking) {
    return {
      ...gate,
      id: canonical.id,
      direction: canonical.direction,
      sourceWorldId: canonical.sourceWorldId,
      targetWorldId: canonical.targetWorldId,
      targetWorldName: canonical.targetWorldName,
      action: canonical.action,
      label: canonical.label,
      variant: gate.variant || canonical.variant,
      position,
      rotationY: gate.rotationY ?? canonical.rotationY,
      scale: gate.scale ?? canonical.scale,
      width: gate.width || canonical.width,
      height: gate.height || canonical.height,
    }
  }
  if (sights.length === 0) {
    return {
      ...gate,
      id: canonical.id,
      direction: canonical.direction,
      sourceWorldId: canonical.sourceWorldId,
      targetWorldId: canonical.targetWorldId,
      targetWorldName: canonical.targetWorldName,
      action: canonical.action,
      label: canonical.label,
      variant: gate.variant || canonical.variant,
      position: canonical.position,
      rotationY: canonical.rotationY,
      scale: gate.scale ?? canonical.scale,
      width: gate.width || canonical.width,
      height: gate.height || canonical.height,
    }
  }
  return poseGate(gate, sourceWorldId, sights)
}

type GateTransform = {
  position?: [number, number, number]
  rotation?: [number, number, number]
  scale?: [number, number, number] | number
}

function generatedReturnGateOf(gates: readonly PortalGate[]): PortalGate | undefined {
  return gates.find(gate => gate.id === PORTAL_ZERO_RETURN_GATE_ID)
}

function stripMovedTransform<T extends GateTransform>(entry: T): T | undefined {
  const rest: Record<string, unknown> = { ...entry }
  delete rest.position
  delete rest.rotation
  return Object.keys(rest).length > 0 ? (rest as T) : undefined
}

/**
 * Settle the generated return portal on a slide deck without adding, removing,
 * or renaming any other portal. Only `PORTAL_ZERO_RETURN_GATE_ID` is touched,
 * only if it is already present, and only when it sits at a legacy/canonical
 * spot or its rocks cut a slide sightline. Authored scale in `transforms` is kept.
 */
export function settleReturnPortal<T extends GateTransform>(
  portalGates: PortalGate[] | undefined,
  transforms: Record<string, T> | undefined,
  sourceWorldId: string,
  sights: readonly ReturnSight[],
): { gates: PortalGate[]; transforms: Record<string, T> | undefined; changed: boolean } {
  const gates = portalGates || []
  if (sourceWorldId === WELCOME_HUB_WORLD_ID || sights.length === 0) {
    return { gates, transforms, changed: false }
  }
  const existing = generatedReturnGateOf(gates)
  if (!existing) {
    return { gates, transforms, changed: false }
  }

  const pinned = transforms?.[existing.id]
  const pinnedPos = pinned?.position
  const effectivePos = pinnedPos ?? existing.position
  const effectiveYaw = typeof pinned?.rotation?.[1] === 'number'
    ? pinned.rotation[1]
    : (existing.rotationY ?? Math.PI)

  const stale = !effectivePos
    || isLegacyFrontReturnGate({ ...existing, position: effectivePos })
    || isCanonicalFarReturn({ ...existing, position: effectivePos })
  const blocking = effectivePos != null && returnPortalBlocks(effectivePos, effectiveYaw, sights)

  if (!stale && !blocking) {
    return { gates, transforms, changed: false }
  }

  let nextTransforms = transforms
  if (pinned && nextTransforms) {
    nextTransforms = { ...nextTransforms }
    const kept = stripMovedTransform(pinned)
    if (kept) nextTransforms[existing.id] = kept
    else delete nextTransforms[existing.id]
  }

  const moved = poseGate(existing, sourceWorldId, sights)
  const nextGates = gates.map(gate => (gate.id === existing.id ? moved : gate))
  return { gates: nextGates, transforms: nextTransforms, changed: true }
}

export function upsertPortalZeroReturnGate(
  portalGates: PortalGate[] | undefined,
  sourceWorldId: string,
  sights: readonly ReturnSight[] = [],
): PortalGate[] {
  const gates = portalGates || []
  if (sourceWorldId === WELCOME_HUB_WORLD_ID) return gates

  let normalizedReturnGate = false
  const nextGates: PortalGate[] = []
  for (const gate of gates) {
    const isReturnGate = gate.id === PORTAL_ZERO_RETURN_GATE_ID
      || gate.targetWorldId === WELCOME_HUB_WORLD_ID
      || (gate.action?.type === 'load_world' && gate.action.worldId === WELCOME_HUB_WORLD_ID)
    if (!isReturnGate) {
      nextGates.push(gate)
      continue
    }
    if (normalizedReturnGate) continue
    normalizedReturnGate = true
    nextGates.push(normalizePortalZeroReturnGate(gate, sourceWorldId, sights))
  }

  if (normalizedReturnGate) return nextGates
  return [...gates, normalizePortalZeroReturnGate(createPortalZeroReturnGate(sourceWorldId), sourceWorldId, sights)]
}
