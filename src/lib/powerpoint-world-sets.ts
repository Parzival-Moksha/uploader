// Architectural world sets for PowerPoint looks (Architect, 1 Jan 2027, order 1931).
// Pure deterministic geometry — zero Three.js / React imports so unit tests run directly in Node.
// Every preset builds a dense, multi-layered 3D place (near accents, middle architecture, and
// 360-degree horizon enclosure) from shipped GLB/GLTF models (no primitive blocks) around the
// slides in any of the six lineups (places, alley-45, straight-gallery, amphitheater-arc,
// orbital-ring, carousel) and any slide count (1..40+), keeping every sightline, board, stand,
// chase camera, Atlas aerial pullback, and return-portal zone clear.
//
// Frame: y up, yaw 0 faces +z, forward = (sin yaw, 0, cos yaw), right = (cos yaw, 0, -sin yaw).

import { layoutSlide, type AlignmentId, type WorldPresetId } from './powerpoint-presets'
import { SLIDE_PICTURE_ASPECT, standAtScale, STAND_SCALE_MAX } from './slide-place'

export interface WorldSetProp {
  id: string
  glbPath: string
  position: [number, number, number]
  yaw: number
  scale: [number, number, number]
  /** Horizontal footprint radius in metres (after scale) used for keep-out checks. */
  radius: number
  /** Top height above y = 0 in metres (after scale). <= 0.34 is ground-hugging (walkways/water/floor lights). */
  height: number
  /** Optional material hint applied by PresetWorldSet (instanced per material group). */
  materialOverride?:
    | 'reflective-water'
    | 'neon-glow'
    | 'cyber-deck'
    | 'neon-skyline'
    | 'warm-dusk-foliage'
    | 'vault-lit'
}

export interface SetSlidePose {
  board: readonly [number, number, number]
  boardYaw: number
  boardHeight: number
  stand: readonly [number, number, number]
  standYaw: number
}

const MODELS = {
  // Collab & Forms architectural models (minY = 0)
  obsTree: '/models/collab/collab-observatory-tree.glb',
  celestialArch: '/models/collab/collab-celestial-arch.glb',
  lanternPylon: '/models/collab/collab-lantern-pylon.glb',
  astrolabe: '/models/collab/collab-astrolabe.glb',
  hearth: '/models/collab/collab-fireside-hearth.glb',
  pavilion: '/models/collab/collab-cowork-pavilion.glb',
  walkway: '/models/forms/forms-walkway-straight.glb',
  balustrade: '/models/forms/forms-balustrade.glb',
  gateArch: '/models/forms/forms-gate-arch.glb',
  circlePlaza: '/models/forms/forms-circle-plaza.glb',
  orbPedestal: '/models/forms/forms-orb-pedestal.glb',
  // Kenney Medieval water & curbing
  water: '/models/kenney-medieval/water.glb',
  dockSide: '/models/kenney-medieval/dock-side.glb',
  stoneColumn: '/models/kenney-medieval/column.glb',
  // Cyberpunk & Sci-Fi Megakit (Neon Keynote Stage & skyline)
  cyberLight1: '/models/cyberpunk/Cyberpunk Game Kit - Quaternius/Platforms/Light_Street_1.gltf',
  cyberLight2: '/models/cyberpunk/Cyberpunk Game Kit - Quaternius/Platforms/Light_Street_2.gltf',
  cyberSign1: '/models/cyberpunk/Cyberpunk Game Kit - Quaternius/Platforms/Sign_1.gltf',
  cyberSign2: '/models/cyberpunk/Cyberpunk Game Kit - Quaternius/Platforms/Sign_2.gltf',
  cyberSign3: '/models/cyberpunk/Cyberpunk Game Kit - Quaternius/Platforms/Sign_3.gltf',
  cyberSign4: '/models/cyberpunk/Cyberpunk Game Kit - Quaternius/Platforms/Sign_4.gltf',
  cyberSignCorner1: '/models/cyberpunk/Cyberpunk Game Kit - Quaternius/Platforms/Sign_Corner_1.gltf',
  cyberComputer: '/models/cyberpunk/Cyberpunk Game Kit - Quaternius/Platforms/Computer_Large.gltf',
  cyberTV1: '/models/cyberpunk/Cyberpunk Game Kit - Quaternius/Platforms/TV_1.gltf',
  cyberFence: '/models/cyberpunk/Cyberpunk Game Kit - Quaternius/Platforms/Fence.gltf',
  cyberAntenna: '/models/cyberpunk/Cyberpunk Game Kit - Quaternius/Platforms/Antenna_2.gltf',
  scifiColAstra: '/models/scifi-megakit/columns/column_astra.gltf',
  scifiColPipes: '/models/scifi-megakit/columns/column_pipes.gltf',
  scifiColLarge: '/models/scifi-megakit/columns/column_large_straight.gltf',
  scifiWallWindow: '/models/scifi-megakit/walls/wallwindow_straight.gltf',
  scifiWallAstra: '/models/scifi-megakit/walls/wallastra_straight.gltf',
  scifiFloorLight: '/models/scifi-megakit/props/prop_light_floor.gltf',
  scifiDarkPlate: '/models/scifi-megakit/platforms/platform_darkplates.gltf',
  // Stylized Nature & Highlands (Vanilla Procedural, Courtyard dusk canopy, & stone perimeter walls)
  treeCommon1: '/models/stylized-nature/commontree_1.gltf',
  treeCommon2: '/models/stylized-nature/commontree_2.gltf',
  treeCommon3: '/models/stylized-nature/commontree_3.gltf',
  treeCommon4: '/models/stylized-nature/commontree_4.gltf',
  twistedTree1: '/models/stylized-nature/twistedtree_1.gltf',
  pine1: '/models/stylized-nature/pine_1.gltf',
  pine2: '/models/stylized-nature/pine_2.gltf',
  pine3: '/models/stylized-nature/pine_3.gltf',
  flowerBush: '/models/stylized-nature/bush_common_flowers.gltf',
  rock1: '/models/stylized-nature/rock_medium_1.gltf',
  rock2: '/models/stylized-nature/rock_medium_2.gltf',
  rock3: '/models/stylized-nature/rock_medium_3.gltf',
  rockPath: '/models/stylized-nature/rockpath_round_wide.gltf',
  wallMid: '/models/highlands-fantasy/wallmid.glb',
  stoneTower: '/models/highlands-fantasy/tower.glb',
  windmill: '/models/highlands-fantasy/windmill.glb',
  watchtower: '/models/highlands-fantasy/watchtower.glb',
  towncenter: '/models/highlands-fantasy/towncenter.glb',
  barracks: '/models/highlands-fantasy/barracks.glb',
  hut: '/models/highlands-fantasy/hut.glb',
  woodfence: '/models/highlands-fantasy/woodfence.glb',
  bench: '/models/fantasy-props/bench.gltf',
} as const

export const WORLD_SET_MODEL_PATHS: readonly string[] = Object.values(MODELS)

const GROUND_HUGGING_MAX_H = 0.34
const SIGHT_SCALES = [0.2, 0.5, 1.0, STAND_SCALE_MAX] as const

type Vec3 = [number, number, number]

function yawToward(fromX: number, fromZ: number, toX: number, toZ: number): number {
  return Math.atan2(toX - fromX, toZ - fromZ)
}

function segmentHitsAabb(a: readonly number[], b: readonly number[], min: readonly number[], max: readonly number[]): boolean {
  let t0 = 0
  let t1 = 1
  for (let axis = 0; axis < 3; axis += 1) {
    const delta = b[axis] - a[axis]
    if (Math.abs(delta) < 1e-8) {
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

/**
 * True when a raised prop overlaps a slide board, stand, chase camera, or any sightline
 * from the visitor, presenting eye (at zoom 0.2x..2x), or Atlas aerial pullback to the picture.
 * Ground-hugging elements (walkways, water surface, floor light strips, height <= 0.34 m)
 * sit well beneath the boards (y >= 1.15 m) and never block a slide.
 */
export function propBlocksSight(prop: WorldSetProp, pose: SetSlidePose): boolean {
  if (prop.height <= GROUND_HUGGING_MAX_H) return false

  const px = prop.position[0]
  const pz = prop.position[2]
  const padR = prop.radius + 0.35
  const minY = Math.min(0, prop.position[1]) - 0.1
  const maxY = prop.height + 0.35
  const aabbMin: Vec3 = [px - padR, minY, pz - padR]
  const aabbMax: Vec3 = [px + padR, maxY, pz + padR]

  // 1. Keep clear of the board slab itself
  const h = Math.max(0.6, pose.boardHeight)
  const halfW = (h * SLIDE_PICTURE_ASPECT) / 2
  const fx = Math.sin(pose.boardYaw)
  const fz = Math.cos(pose.boardYaw)
  const rx = Math.cos(pose.boardYaw)
  const rz = -Math.sin(pose.boardYaw)
  const bdx = px - pose.board[0]
  const bdz = pz - pose.board[2]
  const depth = Math.abs(bdx * fx + bdz * fz)
  const lateral = Math.abs(bdx * rx + bdz * rz)
  if (lateral < halfW + prop.radius + 0.65 && depth < prop.radius + 0.85) return true

  // 2. Keep clear of stands at all zoom scales + chase camera behind stand
  const sfx = Math.sin(pose.standYaw)
  const sfz = Math.cos(pose.standYaw)
  const corners: Vec3[] = [
    [pose.board[0], pose.board[1] + h / 2, pose.board[2]],
    [pose.board[0] - rx * halfW, pose.board[1], pose.board[2] - rz * halfW],
    [pose.board[0] + rx * halfW, pose.board[1], pose.board[2] + rz * halfW],
    [pose.board[0] - rx * halfW, pose.board[1] + h, pose.board[2] - rz * halfW],
    [pose.board[0] + rx * halfW, pose.board[1] + h, pose.board[2] + rz * halfW],
  ]

  for (const scale of SIGHT_SCALES) {
    const stood = standAtScale(
      pose.board,
      { position: [pose.stand[0], pose.stand[1], pose.stand[2]], yaw: pose.standYaw },
      scale,
    )
    const sx = stood.position[0]
    const sz = stood.position[2]
    if (Math.hypot(px - sx, pz - sz) < prop.radius + 1.45) return true

    const presEye: Vec3 = [sx, pose.board[1] + h / 2, sz]
    const walkEye: Vec3 = [sx, 1.6, sz]
    for (const target of corners) {
      if (segmentHitsAabb(presEye, target, aabbMin, aabbMax)) return true
      if (segmentHitsAabb(walkEye, target, aabbMin, aabbMax)) return true
    }
  }

  // 3. Third-person chase camera behind 1x stand (3.4 m behind, y = 2.6 m)
  const chaseEye: Vec3 = [pose.stand[0] - sfx * 3.4, 2.6, pose.stand[2] - sfz * 3.4]
  if (Math.hypot(px - chaseEye[0], pz - chaseEye[2]) < prop.radius + 1.1) return true
  if (segmentHitsAabb(chaseEye, corners[0], aabbMin, aabbMax)) return true

  // 4. Atlas aerial transition camera (Battlemage 1927): eye lifted up to 5H and backed off 4H..6H from 1x & 2x stands
  const stand2 = standAtScale(
    pose.board,
    { position: [pose.stand[0], pose.stand[1], pose.stand[2]], yaw: pose.standYaw },
    STAND_SCALE_MAX,
  )
  const atlasEyes: Vec3[] = [
    [pose.board[0] + fx * (4 * h), pose.board[1] + 5 * h, pose.board[2] + fz * (4 * h)],
    [pose.board[0] + fx * (4.8 * h), pose.board[1] + 3.2 * h, pose.board[2] + fz * (4.8 * h)],
    [stand2.position[0] + fx * (3.6 * h), pose.board[1] + 5 * h, stand2.position[2] + fz * (3.6 * h)],
    [stand2.position[0] + fx * (2.6 * h), pose.board[1] + 3.0 * h, stand2.position[2] + fz * (2.6 * h)],
  ]
  for (const atlasEye of atlasEyes) {
    for (const target of corners) {
      if (segmentHitsAabb(atlasEye, target, aabbMin, aabbMax)) return true
    }
  }

  return false
}

function propHitsPortalReturnZone(prop: WorldSetProp, first: SetSlidePose | undefined): boolean {
  if (!first || prop.height <= GROUND_HUGGING_MAX_H) return false
  const fx = Math.sin(first.standYaw)
  const fz = Math.cos(first.standYaw)
  // Order 1923 places the return portal about 4.7 m behind slide 1's stand.
  const rx = first.stand[0] - fx * 4.7
  const rz = first.stand[2] - fz * 4.7
  return Math.hypot(prop.position[0] - rx, prop.position[2] - rz) < prop.radius + 3.2
}

interface Builder {
  add: (prop: Omit<WorldSetProp, 'id'>) => boolean
  list: WorldSetProp[]
}

function createBuilder(poses: readonly SetSlidePose[], prefix: string): Builder {
  const list: WorldSetProp[] = []
  let seq = 0
  const first = poses[0]
  return {
    list,
    add(raw) {
      const prop: WorldSetProp = { ...raw, id: `${prefix}-${seq++}` }
      if (prop.height > GROUND_HUGGING_MAX_H) {
        if (propHitsPortalReturnZone(prop, first)) return false
        for (let i = 0; i < poses.length; i += 1) {
          if (propBlocksSight(prop, poses[i])) return false
        }
      }
      list.push(prop)
      return true
    },
  }
}

function sampleSteps(minVal: number, maxVal: number, step: number, maxCount: number): number[] {
  const span = Math.max(0, maxVal - minVal)
  const count = Math.max(1, Math.min(maxCount, Math.floor(span / step) + 1))
  if (count === 1) return [(minVal + maxVal) / 2]
  const actualStep = span / (count - 1)
  return Array.from({ length: count }, (_, i) => minVal + i * actualStep)
}

function sampleAngles(startRad: number, sweepRad: number, count: number, fullCircle: boolean): number[] {
  const n = Math.max(1, count)
  return Array.from({ length: n }, (_, i) =>
    fullCircle ? startRad + (sweepRad * i) / n : startRad + sweepRad * ((i + 0.5) / n),
  )
}

/** Place highlands-fantasy/wallmid.glb (local X in [0..4]) centered cleanly on (x, z) facing (lookX, lookZ). */
function addCenteredWallMid(
  b: Builder,
  x: number,
  z: number,
  lookX: number,
  lookZ: number,
  scaleX: number,
  scaleY: number,
  scaleZ: number,
  materialOverride?: WorldSetProp['materialOverride'],
): void {
  const yaw = yawToward(x, z, lookX, lookZ)
  const tx = Math.cos(yaw)
  const tz = -Math.sin(yaw)
  b.add({
    glbPath: MODELS.wallMid,
    position: [x - tx * 2.0 * scaleX, 0, z - tz * 2.0 * scaleX],
    yaw,
    scale: [scaleX, scaleY, scaleZ],
    radius: Math.max(2.0 * scaleX, 0.9 * scaleZ),
    height: 2.75 * scaleY,
    materialOverride,
  })
}

/** Place scifi-megakit wall (local Z in [-2..2], local X offset ~ -2.08) centered on (x, z) along the tangent. */
function addCenteredSciFiWall(
  b: Builder,
  glbPath: string,
  x: number,
  z: number,
  lookX: number,
  lookZ: number,
  outwardX: number,
  outwardZ: number,
  scaleX: number,
  scaleY: number,
  scaleZ: number,
  materialOverride?: WorldSetProp['materialOverride'],
): void {
  const yaw = yawToward(x, z, lookX, lookZ)
  const offset = glbPath === MODELS.scifiWallWindow ? 2.04 : 2.16
  b.add({
    glbPath,
    position: [x + outwardX * offset * scaleX, 0, z + outwardZ * offset * scaleX],
    yaw: yaw + Math.PI / 2,
    scale: [scaleX, scaleY, scaleZ],
    radius: Math.max(2.0 * scaleZ, 0.8 * scaleX),
    height: 3.2 * scaleY,
    materialOverride,
  })
}

/**
 * Layer 1 (Near): flanking accents tucked right beside/behind board gaps so BOTH left and right
 * 19% strips in Present mode have rich, grounded detail below and around the eye line.
 */
function placeNearAccent(
  b: Builder,
  presetId: WorldPresetId,
  slot: number,
  x: number,
  z: number,
  lookX: number,
  lookZ: number,
  outwardX: number,
  outwardZ: number,
): void {
  const yaw = yawToward(x, z, lookX, lookZ)
  const signCycle = [MODELS.cyberSign1, MODELS.cyberSign2, MODELS.cyberSign3, MODELS.cyberSign4] as const

  if (presetId === 'oasis-courtyard') {
    if (slot % 2 === 0) {
      b.add({ glbPath: MODELS.lanternPylon, position: [x, 0, z], yaw, scale: [0.82, 0.86, 0.82], radius: 1.2, height: 3.85 })
      b.add({ glbPath: MODELS.flowerBush, position: [x + outwardX * 1.1, 0, z + outwardZ * 1.1], yaw: slot * 1.3, scale: [0.75, 0.75, 0.75], radius: 0.78, height: 1.05 })
    } else {
      b.add({ glbPath: MODELS.balustrade, position: [x, 0, z], yaw, scale: [0.78, 0.92, 0.85], radius: 2.25, height: 0.95 })
      b.add({ glbPath: MODELS.orbPedestal, position: [x + outwardX * 1.0, 0, z + outwardZ * 1.0], yaw, scale: [1.05, 1.15, 1.05], radius: 0.85, height: 0.75 })
    }
    return
  }

  if (presetId === 'cyber-stage') {
    // Bright neon street lamps and glowing signs on BOTH sides — never a dark pipe tower next to Slide 1
    if (slot % 2 === 0) {
      b.add({ glbPath: MODELS.cyberLight2, position: [x, 0, z], yaw, scale: [1.55, 1.65, 1.55], radius: 1.05, height: 4.4, materialOverride: 'neon-glow' })
      b.add({ glbPath: signCycle[slot % signCycle.length], position: [x + outwardX * 0.4, 3.25, z + outwardZ * 0.4], yaw, scale: [1.9, 1.9, 1.9], radius: 1.25, height: 3.9, materialOverride: 'neon-glow' })
    } else {
      b.add({ glbPath: MODELS.cyberLight1, position: [x, 0, z], yaw, scale: [1.5, 1.55, 1.5], radius: 0.75, height: 4.45, materialOverride: 'neon-glow' })
      b.add({ glbPath: slot % 4 === 1 ? MODELS.cyberComputer : MODELS.cyberTV1, position: [x + outwardX * 0.9, 0, z + outwardZ * 0.9], yaw, scale: [1.25, 1.25, 1.25], radius: 0.9, height: 3.0, materialOverride: 'neon-glow' })
      b.add({ glbPath: signCycle[(slot + 1) % signCycle.length], position: [x + outwardX * 0.45, 3.1, z + outwardZ * 0.45], yaw, scale: [1.75, 1.75, 1.75], radius: 1.15, height: 3.7, materialOverride: 'neon-glow' })
    }
    return
  }

  if (presetId === 'halliday-vault') {
    if (slot % 2 === 0) {
      b.add({ glbPath: MODELS.lanternPylon, position: [x, 0, z], yaw, scale: [0.88, 0.92, 0.88], radius: 1.25, height: 4.1, materialOverride: 'vault-lit' })
    } else {
      b.add({ glbPath: MODELS.orbPedestal, position: [x, 0, z], yaw, scale: [1.18, 1.25, 1.18], radius: 0.95, height: 0.82, materialOverride: 'vault-lit' })
      b.add({ glbPath: MODELS.balustrade, position: [x + outwardX * 0.9, 0, z + outwardZ * 0.9], yaw, scale: [0.82, 0.95, 0.85], radius: 2.35, height: 0.98, materialOverride: 'vault-lit' })
    }
    return
  }

  if (presetId === 'gallery-hall') {
    if (slot % 2 === 0) {
      b.add({ glbPath: MODELS.lanternPylon, position: [x, 0, z], yaw, scale: [0.84, 0.88, 0.84], radius: 1.2, height: 3.9 })
    } else {
      b.add({ glbPath: MODELS.balustrade, position: [x, 0, z], yaw, scale: [0.82, 0.95, 0.85], radius: 2.35, height: 0.98 })
      b.add({ glbPath: MODELS.bench, position: [x - outwardX * 0.5, 0, z - outwardZ * 0.5], yaw, scale: [0.95, 0.95, 0.95], radius: 1.25, height: 0.65 })
    }
    return
  }

  // vanilla-procedural — wildflowers, sculpted rocks, rustic fencing
  if (slot % 3 === 0) {
    b.add({ glbPath: MODELS.flowerBush, position: [x, 0, z], yaw: slot * 1.1, scale: [0.95, 0.95, 0.95], radius: 0.95, height: 1.35 })
    b.add({ glbPath: MODELS.rock1, position: [x + outwardX * 1.2, 0, z + outwardZ * 1.2], yaw: slot * 0.7, scale: [0.58, 0.52, 0.58], radius: 0.95, height: 1.1 })
  } else if (slot % 3 === 1) {
    b.add({ glbPath: MODELS.rock2, position: [x, 0, z], yaw: slot * 1.6, scale: [0.68, 0.62, 0.68], radius: 1.1, height: 1.2 })
    b.add({ glbPath: MODELS.flowerBush, position: [x + outwardX * 1.1, 0, z + outwardZ * 1.1], yaw: slot * 2.1, scale: [0.85, 0.85, 0.85], radius: 0.85, height: 1.2 })
  } else {
    b.add({ glbPath: MODELS.woodfence, position: [x, 0, z], yaw, scale: [1.35, 1.15, 1.15], radius: 1.45, height: 1.15 })
    b.add({ glbPath: MODELS.flowerBush, position: [x + outwardX * 0.9, 0, z + outwardZ * 0.9], yaw: slot * 0.9, scale: [0.9, 0.9, 0.9], radius: 0.9, height: 1.25 })
  }
}

/**
 * Layer 2 (Middle): dense architectural arches, warm-lit dusk trees, neon gantries, gilded ribs,
 * and Highland village/forest groves framing every direction behind the near layer.
 */
function placePerimeterBay(
  b: Builder,
  presetId: WorldPresetId,
  slot: number,
  x: number,
  z: number,
  lookX: number,
  lookZ: number,
  outwardX: number,
  outwardZ: number,
): void {
  const yaw = yawToward(x, z, lookX, lookZ)
  const signCycle = [MODELS.cyberSign1, MODELS.cyberSign2, MODELS.cyberSign3, MODELS.cyberSign4] as const
  const duskTrees = [MODELS.treeCommon1, MODELS.treeCommon2, MODELS.treeCommon3, MODELS.obsTree] as const
  const natureTrees = [MODELS.pine1, MODELS.treeCommon1, MODELS.pine2, MODELS.treeCommon3, MODELS.pine3, MODELS.treeCommon2] as const

  if (presetId === 'oasis-courtyard') {
    if (slot % 4 === 0) {
      b.add({ glbPath: MODELS.gateArch, position: [x + outwardX * 0.8, 0, z + outwardZ * 0.8], yaw, scale: [0.84, 0.86, 0.84], radius: 3.8, height: 7.5 })
      b.add({ glbPath: MODELS.lanternPylon, position: [x - outwardX * 1.4, 0, z - outwardZ * 1.4], yaw, scale: [0.85, 0.9, 0.85], radius: 1.25, height: 4.1 })
    } else if (slot % 4 === 1) {
      const tree = duskTrees[slot % duskTrees.length]
      const s = tree === MODELS.obsTree ? 0.78 : 0.95 + ((slot % 3) * 0.08)
      b.add({ glbPath: tree, position: [x, 0, z], yaw: yaw + slot * 0.7, scale: [s, s * 1.08, s], radius: 2.6 * s, height: 7.6 * s, materialOverride: 'warm-dusk-foliage' })
      b.add({ glbPath: MODELS.balustrade, position: [x - outwardX * 2.0, 0, z - outwardZ * 2.0], yaw, scale: [0.95, 0.98, 0.95], radius: 2.7, height: 1.05 })
    } else if (slot % 4 === 2) {
      b.add({ glbPath: MODELS.celestialArch, position: [x + outwardX * 1.6, 0, z + outwardZ * 1.6], yaw, scale: [0.76, 0.78, 0.76], radius: 4.4, height: 8.2 })
      b.add({ glbPath: MODELS.flowerBush, position: [x - outwardX * 1.6, 0, z - outwardZ * 1.6], yaw: slot * 1.1, scale: [0.9, 0.9, 0.9], radius: 0.9, height: 1.25 })
    } else {
      const tree = duskTrees[(slot + 1) % duskTrees.length]
      const s = tree === MODELS.obsTree ? 0.76 : 0.98
      b.add({ glbPath: tree, position: [x + outwardX * 0.8, 0, z + outwardZ * 0.8], yaw: yaw + 1.4, scale: [s, s * 1.1, s], radius: 2.6 * s, height: 7.8 * s, materialOverride: 'warm-dusk-foliage' })
      b.add({ glbPath: MODELS.lanternPylon, position: [x - outwardX * 1.2, 0, z - outwardZ * 1.2], yaw, scale: [0.88, 0.92, 0.88], radius: 1.25, height: 4.2 })
    }
    return
  }

  if (presetId === 'cyber-stage') {
    if (slot % 3 === 0) {
      b.add({ glbPath: MODELS.cyberLight2, position: [x - outwardX * 0.8, 0, z - outwardZ * 0.8], yaw, scale: [2.0, 2.15, 2.0], radius: 1.25, height: 5.7, materialOverride: 'neon-glow' })
      b.add({ glbPath: signCycle[slot % signCycle.length], position: [x + outwardX * 0.4, 4.4, z + outwardZ * 0.4], yaw, scale: [2.6, 2.6, 2.6], radius: 1.7, height: 5.4, materialOverride: 'neon-glow' })
      b.add({ glbPath: MODELS.cyberComputer, position: [x + outwardX * 1.9, 0, z + outwardZ * 1.9], yaw, scale: [1.55, 1.55, 1.55], radius: 1.1, height: 3.7, materialOverride: 'neon-glow' })
    } else if (slot % 3 === 1) {
      b.add({ glbPath: MODELS.cyberLight1, position: [x - outwardX * 0.9, 0, z - outwardZ * 0.9], yaw, scale: [2.0, 2.1, 2.0], radius: 0.95, height: 6.0, materialOverride: 'neon-glow' })
      b.add({ glbPath: MODELS.cyberSignCorner1, position: [x + outwardX * 0.6, 4.6, z + outwardZ * 0.6], yaw, scale: [2.3, 2.3, 2.3], radius: 1.55, height: 5.6, materialOverride: 'neon-glow' })
      b.add({ glbPath: MODELS.cyberTV1, position: [x + outwardX * 1.7, 0, z + outwardZ * 1.7], yaw, scale: [1.75, 1.75, 1.75], radius: 1.1, height: 2.5, materialOverride: 'neon-glow' })
    } else {
      b.add({ glbPath: MODELS.cyberLight2, position: [x - outwardX * 0.6, 0, z - outwardZ * 0.6], yaw, scale: [1.95, 2.05, 1.95], radius: 1.2, height: 5.5, materialOverride: 'neon-glow' })
      b.add({ glbPath: MODELS.cyberAntenna, position: [x + outwardX * 1.8, 1.6, z + outwardZ * 1.8], yaw, scale: [2.6, 3.0, 2.6], radius: 1.05, height: 4.4 })
      b.add({ glbPath: signCycle[(slot + 2) % signCycle.length], position: [x + outwardX * 1.0, 4.1, z + outwardZ * 1.0], yaw, scale: [2.4, 2.4, 2.4], radius: 1.55, height: 5.0, materialOverride: 'neon-glow' })
    }
    return
  }

  if (presetId === 'halliday-vault') {
    if (slot % 3 === 0) {
      b.add({ glbPath: MODELS.celestialArch, position: [x + outwardX * 1.8, 0, z + outwardZ * 1.8], yaw, scale: [0.8, 0.84, 0.8], radius: 4.6, height: 8.6, materialOverride: 'vault-lit' })
    } else if (slot % 3 === 1) {
      b.add({ glbPath: MODELS.gateArch, position: [x + outwardX * 1.2, 0, z + outwardZ * 1.2], yaw, scale: [0.86, 0.88, 0.86], radius: 4.0, height: 7.7, materialOverride: 'vault-lit' })
      b.add({ glbPath: MODELS.lanternPylon, position: [x - outwardX * 1.2, 0, z - outwardZ * 1.2], yaw, scale: [0.95, 1.02, 0.95], radius: 1.35, height: 4.6, materialOverride: 'vault-lit' })
    } else {
      b.add({ glbPath: MODELS.stoneTower, position: [x + outwardX * 1.8, 0, z + outwardZ * 1.8], yaw, scale: [1.15, 1.2, 1.15], radius: 1.75, height: 8.0, materialOverride: 'vault-lit' })
      b.add({ glbPath: MODELS.lanternPylon, position: [x - outwardX * 0.9, 0, z - outwardZ * 0.9], yaw, scale: [0.9, 0.96, 0.9], radius: 1.3, height: 4.3, materialOverride: 'vault-lit' })
      b.add({ glbPath: MODELS.orbPedestal, position: [x + outwardX * 0.4, 0, z + outwardZ * 0.4], yaw, scale: [1.2, 1.2, 1.2], radius: 0.95, height: 0.85, materialOverride: 'vault-lit' })
    }
    return
  }

  if (presetId === 'gallery-hall') {
    if (slot % 3 === 0) {
      b.add({ glbPath: MODELS.gateArch, position: [x + outwardX * 1.2, 0, z + outwardZ * 1.2], yaw, scale: [0.86, 0.88, 0.86], radius: 4.0, height: 7.7 })
      b.add({ glbPath: MODELS.bench, position: [x - outwardX * 1.8, 0, z - outwardZ * 1.8], yaw, scale: [1.0, 1.0, 1.0], radius: 1.35, height: 0.65 })
    } else if (slot % 3 === 1) {
      const tree = duskTrees[slot % 3]
      b.add({ glbPath: tree, position: [x + outwardX * 1.4, 0, z + outwardZ * 1.4], yaw: slot * 1.3, scale: [0.92, 1.02, 0.92], radius: 2.3, height: 7.6, materialOverride: 'warm-dusk-foliage' })
      b.add({ glbPath: MODELS.balustrade, position: [x - outwardX * 1.4, 0, z - outwardZ * 1.4], yaw, scale: [0.98, 1.0, 0.98], radius: 2.8, height: 1.05 })
    } else {
      b.add({ glbPath: MODELS.lanternPylon, position: [x - outwardX * 0.9, 0, z - outwardZ * 0.9], yaw, scale: [0.92, 0.96, 0.92], radius: 1.3, height: 4.4 })
      b.add({ glbPath: MODELS.orbPedestal, position: [x + outwardX * 0.9, 0, z + outwardZ * 0.9], yaw, scale: [1.15, 1.15, 1.15], radius: 0.9, height: 0.8 })
      b.add({ glbPath: MODELS.stoneColumn, position: [x + outwardX * 2.2, 0, z + outwardZ * 2.2], yaw, scale: [2.4, 5.0, 2.4], radius: 0.65, height: 5.0 })
    }
    return
  }

  // vanilla-procedural — lush sunlit Highland valley grove & village buildings
  const tree = natureTrees[slot % natureTrees.length]
  const s = 0.96 + ((slot % 3) * 0.14)
  b.add({ glbPath: tree, position: [x + outwardX * 0.6, 0, z + outwardZ * 0.6], yaw: slot * 1.15, scale: [s, s, s], radius: 2.3 * s, height: 7.6 * s })
  if (slot % 5 === 0) {
    b.add({ glbPath: MODELS.hut, position: [x + outwardX * 3.0, 0, z + outwardZ * 3.0], yaw, scale: [1.15, 1.15, 1.15], radius: 2.6, height: 2.8 })
  } else if (slot % 2 === 0) {
    b.add({ glbPath: MODELS.flowerBush, position: [x - outwardX * 1.6, 0, z - outwardZ * 1.6], yaw: slot * 0.8, scale: [1.0, 1.0, 1.0], radius: 1.0, height: 1.4 })
  } else {
    const rock = slot % 4 === 1 ? MODELS.rock1 : MODELS.rock3
    b.add({ glbPath: rock, position: [x - outwardX * 1.5, 0, z - outwardZ * 1.5], yaw: slot * 1.7, scale: [0.85, 0.75, 0.85], radius: 1.45, height: 1.6 })
  }
}

/**
 * Layer 3 (Far Horizon Rim): continuous architectural walls/colonnade (Courtyard & Gallery),
 * glowing cyberpunk city skyline (Neon), gilded stone vault rim (Halliday), or sculpted craggy
 * cliffs/hills + alpine forest rim (Vanilla) so no flat plain ever runs bare into the sky.
 */
function placeHorizonSegment(
  b: Builder,
  presetId: WorldPresetId,
  slot: number,
  x: number,
  z: number,
  lookX: number,
  lookZ: number,
  outwardX: number,
  outwardZ: number,
  spanWidth: number,
): void {
  const yaw = yawToward(x, z, lookX, lookZ)
  const signCycle = [MODELS.cyberSign1, MODELS.cyberSign2, MODELS.cyberSign3, MODELS.cyberSign4] as const
  const rimTrees = [MODELS.treeCommon3, MODELS.treeCommon4, MODELS.twistedTree1, MODELS.treeCommon1] as const
  const pineRim = [MODELS.pine1, MODELS.pine2, MODELS.pine3, MODELS.treeCommon3, MODELS.treeCommon4] as const
  const rocks = [MODELS.rock1, MODELS.rock2, MODELS.rock3] as const

  if (presetId === 'oasis-courtyard') {
    const wallScaleX = Math.max(2.0, (spanWidth * 1.12) / 4.0)
    if (slot % 4 === 0) {
      b.add({ glbPath: MODELS.gateArch, position: [x, 0, z], yaw, scale: [1.05, 1.08, 1.05], radius: 5.1, height: 9.5 })
    } else if (slot % 4 === 2) {
      addCenteredWallMid(b, x, z, lookX, lookZ, wallScaleX, 2.25, 1.55)
      b.add({ glbPath: MODELS.stoneTower, position: [x + outwardX * 2.4, 0, z + outwardZ * 2.4], yaw, scale: [1.35, 1.45, 1.35], radius: 2.0, height: 9.6 })
    } else {
      addCenteredWallMid(b, x, z, lookX, lookZ, wallScaleX, 2.15, 1.5)
    }
    // Tall sunset trees rising behind the courtyard perimeter wall
    const tree = rimTrees[slot % rimTrees.length]
    const ts = tree === MODELS.twistedTree1 ? 0.72 : 1.35 + (slot % 3) * 0.18
    b.add({
      glbPath: tree,
      position: [x + outwardX * 5.2, 0, z + outwardZ * 5.2],
      yaw: slot * 1.23,
      scale: [ts, ts * 1.12, ts],
      radius: 3.4,
      height: 13.5,
      materialOverride: 'warm-dusk-foliage',
    })
    return
  }

  if (presetId === 'cyber-stage') {
    // 2-tier 360-degree glowing cyberpunk city skyline (zero flat horizon)
    const wallScaleZ = Math.max(2.1, (spanWidth * 1.08) / 4.0)
    const heightScale = 3.8 + ((slot * 7) % 5) * 0.85
    const wallModel = slot % 3 === 1 ? MODELS.scifiWallAstra : MODELS.scifiWallWindow
    addCenteredSciFiWall(
      b,
      wallModel,
      x,
      z,
      lookX,
      lookZ,
      outwardX,
      outwardZ,
      1.55,
      heightScale,
      wallScaleZ,
      'neon-skyline',
    )
    if (slot % 2 === 0) {
      // Glowing rooftop billboard high on the skyline
      const signY = Math.min(13.5, 3.0 * heightScale * 0.65)
      b.add({
        glbPath: signCycle[slot % signCycle.length],
        position: [x - outwardX * 0.9, signY, z - outwardZ * 0.9],
        yaw,
        scale: [3.8, 3.8, 3.8],
        radius: 2.5,
        height: signY + 1.8,
        materialOverride: 'neon-glow',
      })
    }
    // Second taller skyscraper tier behind the front skyline
    const backX = x + outwardX * 6.8
    const backZ = z + outwardZ * 6.8
    if (slot % 3 === 0) {
      const colH = 1.7 + (slot % 3) * 0.35
      b.add({ glbPath: MODELS.scifiColLarge, position: [backX, 0, backZ], yaw, scale: [2.4, colH, 2.4], radius: 2.4, height: 10 * colH, materialOverride: 'neon-skyline' })
      b.add({ glbPath: MODELS.cyberAntenna, position: [backX, 10 * colH - 0.5, backZ], yaw, scale: [3.5, 4.5, 3.5], radius: 1.4, height: 10 * colH + 3.0 })
    } else if (slot % 3 === 1) {
      const backH = 5.5 + (slot % 3) * 1.1
      addCenteredSciFiWall(b, MODELS.scifiWallWindow, backX, backZ, lookX, lookZ, outwardX, outwardZ, 1.7, backH, wallScaleZ * 0.95, 'neon-skyline')
    } else {
      b.add({ glbPath: MODELS.scifiColPipes, position: [backX, 0, backZ], yaw, scale: [2.2, 3.4, 2.2], radius: 1.5, height: 17.0, materialOverride: 'neon-skyline' })
    }
    return
  }

  if (presetId === 'halliday-vault') {
    const wallScaleX = Math.max(2.1, (spanWidth * 1.14) / 4.0)
    if (slot % 3 === 0) {
      b.add({ glbPath: MODELS.celestialArch, position: [x, 0, z], yaw, scale: [1.02, 1.08, 1.02], radius: 5.5, height: 11.2, materialOverride: 'vault-lit' })
    } else if (slot % 3 === 1) {
      b.add({ glbPath: MODELS.gateArch, position: [x, 0, z], yaw, scale: [1.08, 1.16, 1.08], radius: 5.2, height: 10.2, materialOverride: 'vault-lit' })
    } else {
      addCenteredWallMid(b, x, z, lookX, lookZ, wallScaleX, 2.65, 1.6, 'vault-lit')
      b.add({ glbPath: MODELS.stoneTower, position: [x + outwardX * 2.2, 0, z + outwardZ * 2.2], yaw, scale: [1.45, 1.65, 1.45], radius: 2.1, height: 11.0, materialOverride: 'vault-lit' })
    }
    return
  }

  if (presetId === 'gallery-hall') {
    const wallScaleX = Math.max(2.0, (spanWidth * 1.12) / 4.0)
    if (slot % 2 === 0) {
      b.add({ glbPath: MODELS.gateArch, position: [x, 0, z], yaw, scale: [1.04, 1.06, 1.04], radius: 5.1, height: 9.3 })
    } else {
      addCenteredWallMid(b, x, z, lookX, lookZ, wallScaleX, 2.2, 1.5)
    }
    if (slot % 3 === 0) {
      const tree = rimTrees[slot % 3]
      b.add({ glbPath: tree, position: [x + outwardX * 5.0, 0, z + outwardZ * 5.0], yaw: slot * 1.4, scale: [1.35, 1.45, 1.35], radius: 3.1, height: 12.8, materialOverride: 'warm-dusk-foliage' })
    }
    return
  }

  // vanilla-procedural — sculpted craggy Highland cliffs/hills + dense alpine pine & oak ridge
  const rock = rocks[slot % rocks.length]
  const rw = Math.max(4.5, (spanWidth * 1.05) / 2.6)
  const rh = 2.6 + ((slot * 5) % 4) * 0.85
  b.add({
    glbPath: rock,
    position: [x, -0.35, z],
    yaw: slot * 1.37,
    scale: [rw, rh, rw * 0.85],
    radius: rw * 1.3,
    height: rh * 2.1,
  })
  // Dense alpine forest along and behind the ridge
  const treeA = pineRim[slot % pineRim.length]
  const tsA = 1.35 + (slot % 3) * 0.25
  b.add({
    glbPath: treeA,
    position: [x - outwardX * 2.6, 0, z - outwardZ * 2.6],
    yaw: slot * 0.91,
    scale: [tsA, tsA, tsA],
    radius: 2.8,
    height: 9.5 * tsA,
  })
  const treeB = pineRim[(slot + 2) % pineRim.length]
  const tsB = 1.55 + ((slot + 1) % 3) * 0.22
  b.add({
    glbPath: treeB,
    position: [x + outwardX * 4.5, 0, z + outwardZ * 4.5],
    yaw: slot * 1.81,
    scale: [tsB, tsB, tsB],
    radius: 3.2,
    height: 9.5 * tsB,
  })
  // Highland ridge landmarks (windmills, watchtowers, village keeps)
  if (slot % 7 === 1) {
    b.add({ glbPath: MODELS.windmill, position: [x - outwardX * 3.8, 0, z - outwardZ * 3.8], yaw, scale: [1.45, 1.45, 1.45], radius: 3.1, height: 7.4 })
  } else if (slot % 7 === 4) {
    b.add({ glbPath: MODELS.watchtower, position: [x - outwardX * 3.4, 0, z - outwardZ * 3.4], yaw, scale: [1.3, 1.3, 1.3], radius: 2.6, height: 10.2 })
  } else if (slot % 7 === 6) {
    b.add({ glbPath: slot % 14 === 6 ? MODELS.towncenter : MODELS.barracks, position: [x + outwardX * 3.5, 0, z + outwardZ * 3.5], yaw, scale: [1.2, 1.2, 1.2], radius: 4.6, height: 7.6 })
  }
}

/** Add a grand centerpiece inside large Ring / Arc / Carousel spaces (R >= 10.5 m) or far-end vista. */
function placeLandmark(
  b: Builder,
  presetId: WorldPresetId,
  x: number,
  z: number,
  lookX: number,
  lookZ: number,
  maxRadius: number,
): void {
  const yaw = yawToward(x, z, lookX, lookZ)
  if (presetId === 'oasis-courtyard') {
    const plazaScale = Math.min(0.54, Math.max(0.24, (maxRadius * 0.92) / 24.4))
    b.add({ glbPath: MODELS.circlePlaza, position: [x, 0.008, z], yaw: 0, scale: [plazaScale, 1, plazaScale], radius: 24.4 * plazaScale, height: 0.06 })
    b.add({ glbPath: MODELS.hearth, position: [x, 0, z], yaw, scale: [0.68, 0.68, 0.68], radius: 3.9, height: 3.0 })
    for (let i = 0; i < 6; i += 1) {
      const a = (Math.PI * 2 * i) / 6 + Math.PI / 6
      const r = Math.min(6.2, maxRadius * 0.52)
      b.add({ glbPath: MODELS.lanternPylon, position: [x + Math.sin(a) * r, 0, z + Math.cos(a) * r], yaw: a + Math.PI, scale: [0.85, 0.9, 0.85], radius: 1.2, height: 4.2 })
    }
    return
  }

  if (presetId === 'cyber-stage') {
    b.add({ glbPath: MODELS.scifiDarkPlate, position: [x, 0.012, z], yaw: 0, scale: [2.8, 1, 2.8], radius: 5.6, height: 0.05, materialOverride: 'cyber-deck' })
    b.add({ glbPath: MODELS.scifiColPipes, position: [x, 0, z], yaw: 0, scale: [1.65, 1.55, 1.65], radius: 1.05, height: 7.8, materialOverride: 'neon-skyline' })
    for (let i = 0; i < 4; i += 1) {
      const a = (Math.PI * 2 * i) / 4
      b.add({ glbPath: MODELS.cyberComputer, position: [x + Math.sin(a) * 3.0, 0, z + Math.cos(a) * 3.0], yaw: a, scale: [1.4, 1.4, 1.4], radius: 1.0, height: 3.4, materialOverride: 'neon-glow' })
      b.add({ glbPath: MODELS.scifiFloorLight, position: [x + Math.sin(a + Math.PI / 4) * 4.8, 0.02, z + Math.cos(a + Math.PI / 4) * 4.8], yaw: a + Math.PI / 4, scale: [1.8, 1, 1.8], radius: 1.2, height: 0.22, materialOverride: 'neon-glow' })
    }
    b.add({ glbPath: MODELS.cyberSign1, position: [x, 5.0, z + 1.2], yaw: 0, scale: [2.6, 2.6, 2.6], radius: 1.7, height: 5.8, materialOverride: 'neon-glow' })
    b.add({ glbPath: MODELS.cyberSign2, position: [x, 5.0, z - 1.2], yaw: Math.PI, scale: [2.6, 2.6, 2.6], radius: 1.7, height: 5.8, materialOverride: 'neon-glow' })
    return
  }

  if (presetId === 'halliday-vault') {
    const plazaScale = Math.min(0.54, Math.max(0.24, (maxRadius * 0.92) / 24.4))
    b.add({ glbPath: MODELS.circlePlaza, position: [x, 0.008, z], yaw: 0, scale: [plazaScale, 1, plazaScale], radius: 24.4 * plazaScale, height: 0.06, materialOverride: 'vault-lit' })
    const astroScale = Math.min(0.75, Math.max(0.45, (maxRadius * 0.44) / 8.7))
    b.add({ glbPath: MODELS.astrolabe, position: [x, 0, z], yaw, scale: [astroScale, astroScale, astroScale], radius: 8.7 * astroScale, height: 8.1 * astroScale, materialOverride: 'vault-lit' })
    return
  }

  if (presetId === 'gallery-hall') {
    const plazaScale = Math.min(0.5, Math.max(0.22, (maxRadius * 0.88) / 24.4))
    b.add({ glbPath: MODELS.circlePlaza, position: [x, 0.008, z], yaw: 0, scale: [plazaScale, 1, plazaScale], radius: 24.4 * plazaScale, height: 0.06 })
    b.add({ glbPath: MODELS.pavilion, position: [x, 0, z], yaw, scale: [0.7, 0.7, 0.7], radius: 4.3, height: 3.3 })
    return
  }

  // vanilla-procedural — Highland rock outcrop, wildflowers, and oak
  b.add({ glbPath: MODELS.rock1, position: [x, 0, z], yaw: 0.4, scale: [1.3, 1.1, 1.3], radius: 2.1, height: 2.3 })
  b.add({ glbPath: MODELS.treeCommon1, position: [x + 2.6, 0, z - 1.5], yaw: 1.2, scale: [1.08, 1.08, 1.08], radius: 2.5, height: 7.8 })
  b.add({ glbPath: MODELS.flowerBush, position: [x - 2.0, 0, z + 1.6], yaw: 0.3, scale: [1.15, 1.15, 1.15], radius: 1.15, height: 1.55 })
  b.add({ glbPath: MODELS.flowerBush, position: [x + 1.4, 0, z + 2.1], yaw: 2.1, scale: [1.0, 1.0, 1.0], radius: 1.0, height: 1.4 })
}

/** Add continuous ground-hugging promenade slabs / canal / floor lights along a straight path from zStart to zEnd. */
function placeLinearSpine(
  b: Builder,
  presetId: WorldPresetId,
  spineX: number,
  zStart: number,
  zEnd: number,
  isAlley: boolean,
): void {
  const zMin = Math.min(zStart, zEnd)
  const zMax = Math.max(zStart, zEnd)
  const span = Math.max(8, zMax - zMin)
  const vaultHint = presetId === 'halliday-vault' ? 'vault-lit' : undefined

  if (presetId === 'oasis-courtyard') {
    if (isAlley) {
      const canalW = 2.6
      b.add({
        glbPath: MODELS.water,
        position: [spineX + canalW / 2, 0.01, zMin - 3],
        yaw: 0,
        scale: [canalW, 0.22, span + 8],
        radius: canalW / 2,
        height: 0.08,
        materialOverride: 'reflective-water',
      })
      const curbZs = sampleSteps(zMin - 2, zMax + 3, 2.2, 28)
      for (const z of curbZs) {
        b.add({ glbPath: MODELS.dockSide, position: [spineX - canalW / 2 - 0.35, 0, z], yaw: Math.PI / 2, scale: [2.5, 0.55, 0.9], radius: 0.5, height: 0.28 })
        b.add({ glbPath: MODELS.dockSide, position: [spineX + canalW / 2 + 0.35, 0, z], yaw: -Math.PI / 2, scale: [2.5, 0.55, 0.9], radius: 0.5, height: 0.28 })
      }
      const walkZs = sampleSteps(zMin - 2, zMax + 2, 6.2, 20)
      for (let i = 0; i < walkZs.length; i += 1) {
        const z = walkZs[i]
        const y = i % 2 === 0 ? 0.012 : 0.016
        b.add({ glbPath: MODELS.walkway, position: [-3.2, y, z], yaw: 0, scale: [0.26, 1, 0.82], radius: 1.2, height: 0.05 })
        b.add({ glbPath: MODELS.walkway, position: [3.2, y, z], yaw: 0, scale: [0.26, 1, 0.82], radius: 1.2, height: 0.05 })
      }
    } else {
      const walkZs = sampleSteps(zMin - 2, zMax + 2, 6.2, 20)
      for (let i = 0; i < walkZs.length; i += 1) {
        const z = walkZs[i]
        const y = i % 2 === 0 ? 0.012 : 0.016
        b.add({ glbPath: MODELS.walkway, position: [spineX, y, z], yaw: 0, scale: [0.36, 1, 0.82], radius: 1.6, height: 0.05 })
      }
      b.add({
        glbPath: MODELS.water,
        position: [spineX + 4.4, 0.01, zMin - 3],
        yaw: 0,
        scale: [2.2, 0.22, span + 8],
        radius: 1.1,
        height: 0.08,
        materialOverride: 'reflective-water',
      })
    }
    return
  }

  if (presetId === 'cyber-stage') {
    const plateZs = sampleSteps(zMin - 2, zMax + 2, 3.6, 28)
    for (let i = 0; i < plateZs.length; i += 1) {
      const z = plateZs[i]
      const y = i % 2 === 0 ? 0.014 : 0.018
      b.add({ glbPath: MODELS.scifiDarkPlate, position: [spineX, y, z], yaw: 0, scale: [1.0, 1, 1.1], radius: 2.0, height: 0.04, materialOverride: 'cyber-deck' })
      if (i % 2 === 0) {
        b.add({ glbPath: MODELS.scifiFloorLight, position: [spineX - 2.0, 0.02, z], yaw: Math.PI / 2, scale: [1.35, 0.9, 0.9], radius: 0.7, height: 0.2, materialOverride: 'neon-glow' })
        b.add({ glbPath: MODELS.scifiFloorLight, position: [spineX + 2.0, 0.02, z], yaw: -Math.PI / 2, scale: [1.35, 0.9, 0.9], radius: 0.7, height: 0.2, materialOverride: 'neon-glow' })
      }
    }
    return
  }

  if (presetId === 'halliday-vault' || presetId === 'gallery-hall') {
    const walkZs = sampleSteps(zMin - 2, zMax + 2, 6.2, 20)
    for (let i = 0; i < walkZs.length; i += 1) {
      const z = walkZs[i]
      const y = i % 2 === 0 ? 0.012 : 0.016
      b.add({ glbPath: MODELS.walkway, position: [spineX, y, z], yaw: 0, scale: [0.38, 1, 0.82], radius: 1.7, height: 0.05, materialOverride: vaultHint })
    }
    return
  }

  // vanilla-procedural — natural stepping stones along the path
  const stoneZs = sampleSteps(zMin - 1, zMax + 2, 2.9, 30)
  for (let i = 0; i < stoneZs.length; i += 1) {
    const z = stoneZs[i]
    const sway = Math.sin(i * 0.85) * 0.4
    b.add({ glbPath: MODELS.rockPath, position: [spineX + sway, 0.01, z], yaw: i * 0.7, scale: [1.0, 1, 1.0], radius: 1.05, height: 0.12 })
  }
}

/** Add a continuous horizon wall/skyline/hill border along all 4 sides of a linear stage bounding box. */
function placeLinearHorizonBox(
  b: Builder,
  presetId: WorldPresetId,
  leftX: number,
  rightX: number,
  farZ: number,
  nearZ: number,
  centerX: number,
  centerZ: number,
): void {
  const step = 9.5
  const sideZs = sampleSteps(farZ, nearZ, step, 18)
  const sideSpan = sideZs.length > 1 ? sideZs[1] - sideZs[0] : step
  for (let i = 0; i < sideZs.length; i += 1) {
    const z = sideZs[i]
    placeHorizonSegment(b, presetId, i * 2, leftX, z, centerX, z, -1, 0, sideSpan)
    placeHorizonSegment(b, presetId, i * 2 + 1, rightX, z, centerX, z, 1, 0, sideSpan)
  }
  const endXs = sampleSteps(leftX + 4, rightX - 4, step, 10)
  const endSpan = endXs.length > 1 ? endXs[1] - endXs[0] : step
  for (let i = 0; i < endXs.length; i += 1) {
    const x = endXs[i]
    placeHorizonSegment(b, presetId, 40 + i, x, farZ, x, centerZ, 0, -1, endSpan)
    placeHorizonSegment(b, presetId, 60 + i, x, nearZ, x, centerZ, 0, 1, endSpan)
  }
}

function buildAlleySet(b: Builder, presetId: WorldPresetId, poses: readonly SetSlidePose[]): void {
  let zMin = Infinity
  let zMax = -Infinity
  for (const pose of poses) {
    zMin = Math.min(zMin, pose.board[2], pose.stand[2])
    zMax = Math.max(zMax, pose.board[2], pose.stand[2])
  }
  placeLinearSpine(b, presetId, 0, zMin, zMax, true)

  // Layer 1 (Near): flanking accents tucked right behind the diagonal boards
  const nearZs = sampleSteps(zMin - 2, zMax + 2, 6.0, 18)
  for (let i = 0; i < nearZs.length; i += 1) {
    const z = nearZs[i]
    placeNearAccent(b, presetId, i * 2, -8.8, z, 0, z, -1, 0)
    placeNearAccent(b, presetId, i * 2 + 1, 8.8, z - 2.4, 0, z - 2.4, 1, 0)
  }

  // Layer 2 (Middle): dense architectural bays along both sides
  const bayZs = sampleSteps(zMin - 5, zMax + 5, 6.4, 18)
  for (let i = 0; i < bayZs.length; i += 1) {
    const z = bayZs[i]
    placePerimeterBay(b, presetId, i * 2, -13.0, z, 0, z, -1, 0)
    placePerimeterBay(b, presetId, i * 2 + 1, 13.0, z - 2.6, 0, z - 2.6, 1, 0)
  }

  // Layer 3 (Far): full horizon walls / skyline / cliffs enclosing the avenue
  placeLinearHorizonBox(b, presetId, -23.5, 23.5, zMin - 20, zMax + 20, 0, (zMin + zMax) / 2)

  // Grand vista landmark framed straight down the far avenue
  const vistaZ = zMin - 12.5
  if (presetId === 'oasis-courtyard') {
    b.add({ glbPath: MODELS.celestialArch, position: [0, 0, vistaZ], yaw: 0, scale: [0.95, 0.95, 0.95], radius: 4.5, height: 9.0 })
    b.add({ glbPath: MODELS.treeCommon3, position: [-8.5, 0, vistaZ - 2], yaw: 0.5, scale: [1.05, 1.12, 1.05], radius: 2.8, height: 8.6, materialOverride: 'warm-dusk-foliage' })
    b.add({ glbPath: MODELS.treeCommon2, position: [8.5, 0, vistaZ - 2], yaw: 2.1, scale: [1.05, 1.12, 1.05], radius: 2.8, height: 8.6, materialOverride: 'warm-dusk-foliage' })
  } else if (presetId === 'cyber-stage') {
    b.add({ glbPath: MODELS.cyberLight2, position: [-5.5, 0, vistaZ], yaw: 0, scale: [2.2, 2.3, 2.2], radius: 1.3, height: 6.2, materialOverride: 'neon-glow' })
    b.add({ glbPath: MODELS.cyberLight2, position: [5.5, 0, vistaZ], yaw: 0, scale: [2.2, 2.3, 2.2], radius: 1.3, height: 6.2, materialOverride: 'neon-glow' })
    b.add({ glbPath: MODELS.cyberSign1, position: [0, 5.4, vistaZ], yaw: 0, scale: [3.4, 3.4, 3.4], radius: 2.2, height: 6.6, materialOverride: 'neon-glow' })
    b.add({ glbPath: MODELS.cyberComputer, position: [0, 0, vistaZ - 1.5], yaw: 0, scale: [1.9, 1.9, 1.9], radius: 1.3, height: 4.5, materialOverride: 'neon-glow' })
  } else if (presetId === 'halliday-vault') {
    b.add({ glbPath: MODELS.astrolabe, position: [0, 0, vistaZ - 2], yaw: 0, scale: [0.72, 0.72, 0.72], radius: 6.3, height: 5.9, materialOverride: 'vault-lit' })
    b.add({ glbPath: MODELS.celestialArch, position: [0, 0, vistaZ + 4.5], yaw: 0, scale: [0.85, 0.85, 0.85], radius: 4.2, height: 8.2, materialOverride: 'vault-lit' })
  } else if (presetId === 'gallery-hall') {
    b.add({ glbPath: MODELS.gateArch, position: [0, 0, vistaZ + 2], yaw: 0, scale: [1.0, 1.0, 1.0], radius: 3.5, height: 8.7 })
    b.add({ glbPath: MODELS.pavilion, position: [0, 0, vistaZ - 6], yaw: 0, scale: [0.85, 0.85, 0.85], radius: 5.2, height: 4.0 })
  } else {
    b.add({ glbPath: MODELS.windmill, position: [-5.5, 0, vistaZ - 3], yaw: 0.35, scale: [1.35, 1.35, 1.35], radius: 2.9, height: 6.9 })
    b.add({ glbPath: MODELS.watchtower, position: [6.5, 0, vistaZ - 5], yaw: -0.4, scale: [1.15, 1.15, 1.15], radius: 2.4, height: 8.9 })
  }
}

function buildCorridorSet(b: Builder, presetId: WorldPresetId, poses: readonly SetSlidePose[]): void {
  let zMin = Infinity
  let zMax = -Infinity
  for (const pose of poses) {
    zMin = Math.min(zMin, pose.board[2], pose.stand[2])
    zMax = Math.max(zMax, pose.board[2], pose.stand[2])
  }
  placeLinearSpine(b, presetId, -0.6, zMin, zMax, false)

  // Layer 1 (Near): flanking accents directly behind the board plane (x = -6.8)
  const nearZs = sampleSteps(zMin - 2, zMax + 2, 5.2, 20)
  for (let i = 0; i < nearZs.length; i += 1) {
    const z = nearZs[i]
    placeNearAccent(b, presetId, i, -6.8, z, -0.6, z, -1, 0)
  }

  // Layer 2 (Middle): lush backdrop behind the boards (x = -11.4) and wide promenade side past 2x Atlas pullback (x = +16.2)
  const bayZs = sampleSteps(zMin - 4, zMax + 4, 6.2, 18)
  for (let i = 0; i < bayZs.length; i += 1) {
    const z = bayZs[i]
    placePerimeterBay(b, presetId, i * 2, -11.4, z, -0.6, z, -1, 0)
    placePerimeterBay(b, presetId, i * 2 + 1, 16.2, z - 2.0, -0.6, z - 2.0, 1, 0)
  }

  // Layer 3 (Far): full horizon walls / skyline / cliffs (opposite side pushed to +27 m past Atlas 2x pullback)
  placeLinearHorizonBox(b, presetId, -21.5, 27.5, zMin - 20, zMax + 20, 0, (zMin + zMax) / 2)

  // Far-end landmark
  placeLandmark(b, presetId, -1.5, zMin - 11.5, -0.6, zMax, 9)
}

function buildCircularSet(
  b: Builder,
  presetId: WorldPresetId,
  alignment: 'orbital-ring' | 'amphitheater-arc' | 'carousel',
  poses: readonly SetSlidePose[],
): void {
  let radiusSum = 0
  let maxBoardR = 8
  for (const pose of poses) {
    const r = Math.hypot(pose.board[0], pose.board[2])
    radiusSum += r
    if (r > maxBoardR) maxBoardR = r
  }
  const ringR = poses.length > 0 ? radiusSum / poses.length : 8
  const fullCircle = alignment !== 'amphitheater-arc'
  const sweep = fullCircle ? Math.PI * 2 : Math.PI * 1.15
  const vaultHint = presetId === 'halliday-vault' ? 'vault-lit' : undefined

  // 0. Continuous, seamless ground-hugging promenade under the visitor stands (zero disconnected rectangles)
  const standR = Math.max(3.5, ringR - (alignment === 'carousel' ? 5.2 : 2.8))
  const arcLen = (fullCircle ? Math.PI * 2 : Math.PI) * standR
  const walkCount = fullCircle
    ? Math.min(44, Math.max(18, 2 * Math.round(arcLen / 7.6)))
    : Math.min(24, Math.max(10, Math.round(arcLen / 3.8)))
  const walkStepRad = (fullCircle ? Math.PI * 2 : Math.PI) / walkCount
  const chordLen = 2 * standR * Math.sin(walkStepRad / 2)
  const walkScaleZ = Math.max(0.42, (chordLen * 1.24) / 9.1)
  const plateScale = Math.max(0.85, (chordLen * 1.18) / 4.0)
  const walkAngles = sampleAngles(fullCircle ? 0 : -Math.PI / 2, fullCircle ? Math.PI * 2 : Math.PI, walkCount, fullCircle)

  for (let i = 0; i < walkAngles.length; i += 1) {
    const a = walkAngles[i]
    const wx = Math.sin(a) * standR
    const wz = Math.cos(a) * standR
    const tangentYaw = a + Math.PI / 2
    const y = i % 2 === 0 ? 0.012 : 0.016
    if (presetId === 'cyber-stage') {
      b.add({ glbPath: MODELS.scifiDarkPlate, position: [wx, y, wz], yaw: a, scale: [plateScale, 1, 0.95], radius: 2.0, height: 0.04, materialOverride: 'cyber-deck' })
      if (i % 2 === 0) {
        b.add({ glbPath: MODELS.scifiFloorLight, position: [Math.sin(a) * (standR + 1.25), 0.02, Math.cos(a) * (standR + 1.25)], yaw: a, scale: [1.35, 0.9, 0.85], radius: 0.7, height: 0.2, materialOverride: 'neon-glow' })
      }
    } else if (presetId === 'vanilla-procedural') {
      b.add({ glbPath: MODELS.rockPath, position: [wx, 0.01, wz], yaw: a, scale: [1.1, 1, 1.1], radius: 1.15, height: 0.12 })
    } else {
      b.add({ glbPath: MODELS.walkway, position: [wx, y, wz], yaw: tangentYaw, scale: [0.34, 1, walkScaleZ], radius: 1.8, height: 0.05, materialOverride: vaultHint })
    }
  }

  // 1. Layer 1 (Near): symmetric accents right behind the gaps between slides (fills BOTH left & right Present strips!)
  const nearR = maxBoardR + 3.4
  const nearCount = fullCircle
    ? Math.min(32, Math.max(16, poses.length))
    : Math.min(18, Math.max(10, poses.length + 2))
  const nearStart = fullCircle ? Math.PI / nearCount : -Math.PI * 0.56
  const nearAngles = sampleAngles(nearStart, sweep, nearCount, fullCircle)
  for (let i = 0; i < nearAngles.length; i += 1) {
    const a = nearAngles[i]
    const ox = Math.sin(a)
    const oz = Math.cos(a)
    placeNearAccent(b, presetId, i, ox * nearR, oz * nearR, 0, 0, ox, oz)
  }

  // 2. Layer 2 (Middle): ~2x denser architectural colonnade, arches, trees, neon gantries, and highland groves
  const midR = maxBoardR + 8.4
  const midCount = fullCircle
    ? Math.min(32, Math.max(16, Math.round((Math.PI * 2 * midR) / 6.2)))
    : Math.min(18, Math.max(10, Math.round((Math.PI * 1.15 * midR) / 6.2)))
  const midStart = fullCircle ? Math.PI / midCount : -Math.PI * 0.58
  const midAngles = sampleAngles(midStart, sweep, midCount, fullCircle)
  for (let i = 0; i < midAngles.length; i += 1) {
    const a = midAngles[i]
    const ox = Math.sin(a)
    const oz = Math.cos(a)
    placePerimeterBay(b, presetId, i, ox * midR, oz * midR, 0, 0, ox, oz)
  }

  // 3. Layer 3 (Far Horizon Enclosure): continuous 360-degree walls/colonnade/skyline/cliffs ending the world cleanly
  const farR = maxBoardR + 18.8
  const horizonCirc = Math.PI * 2 * farR
  const farCount = Math.min(36, Math.max(20, Math.round(horizonCirc / 9.2)))
  const spanWidth = (horizonCirc / farCount) * 1.05
  const farStart = Math.PI / farCount
  const farAngles = sampleAngles(farStart, Math.PI * 2, farCount, true)
  for (let i = 0; i < farAngles.length; i += 1) {
    const a = farAngles[i]
    const ox = Math.sin(a)
    const oz = Math.cos(a)
    placeHorizonSegment(b, presetId, i, ox * farR, oz * farR, 0, 0, ox, oz, spanWidth)
  }

  // 4. Center plaza landmark inside the ring when spacious enough (e.g. 21-slide Ring has R = 17 m)
  if (ringR >= 10.5) {
    placeLandmark(b, presetId, 0, 0, poses[0]?.stand[0] ?? 0, poses[0]?.stand[2] ?? 10, standR - 1.4)
  }
}

function buildPlacesSet(b: Builder, presetId: WorldPresetId, poses: readonly SetSlidePose[]): void {
  const focus = poses[0]
  if (!focus) return
  const vaultHint = presetId === 'halliday-vault' ? 'vault-lit' : undefined

  if (poses.length >= 2) {
    // On the unified stage, all Places boards stand simultaneously (often 5 m apart along X or Z).
    let minX = Infinity
    let maxX = -Infinity
    let minZ = Infinity
    let maxZ = -Infinity
    for (const p of poses) {
      minX = Math.min(minX, p.board[0], p.stand[0])
      maxX = Math.max(maxX, p.board[0], p.stand[0])
      minZ = Math.min(minZ, p.board[2], p.stand[2])
      maxZ = Math.max(maxZ, p.board[2], p.stand[2])
    }
    const spanX = maxX - minX
    const spanZ = maxZ - minZ
    const cx = (minX + maxX) / 2
    const cz = (minZ + maxZ) / 2

    if (spanX >= spanZ) {
      const standZ = poses[0].stand[2]
      const xs = sampleSteps(minX - 2, maxX + 2, 6.0, 22)
      for (let i = 0; i < xs.length; i += 1) {
        const x = xs[i]
        const y = i % 2 === 0 ? 0.012 : 0.016
        if (presetId === 'cyber-stage') {
          b.add({ glbPath: MODELS.scifiDarkPlate, position: [x, y, standZ], yaw: 0, scale: [1.05, 1, 1.0], radius: 2.1, height: 0.04, materialOverride: 'cyber-deck' })
          if (i % 2 === 0) {
            b.add({ glbPath: MODELS.scifiFloorLight, position: [x, 0.02, standZ - 1.9], yaw: 0, scale: [1.3, 0.9, 0.9], radius: 0.7, height: 0.2, materialOverride: 'neon-glow' })
          }
        } else if (presetId === 'vanilla-procedural') {
          b.add({ glbPath: MODELS.rockPath, position: [x, 0.01, standZ], yaw: i * 0.6, scale: [1.05, 1, 1.05], radius: 1.1, height: 0.12 })
        } else {
          b.add({ glbPath: MODELS.walkway, position: [x, y, standZ], yaw: Math.PI / 2, scale: [0.34, 1, 0.82], radius: 1.6, height: 0.05, materialOverride: vaultHint })
        }
      }
      // Layer 1 (Near) behind the boards
      const nearXs = sampleSteps(minX - 3, maxX + 3, 5.5, 22)
      for (let i = 0; i < nearXs.length; i += 1) {
        placeNearAccent(b, presetId, i, nearXs[i], minZ - 4.2, nearXs[i], cz, 0, -1)
      }
      // Layer 2 (Middle) on both sides
      const bayXs = sampleSteps(minX - 5, maxX + 5, 6.8, 18)
      for (let i = 0; i < bayXs.length; i += 1) {
        const x = bayXs[i]
        placePerimeterBay(b, presetId, i * 2, x, minZ - 9.2, x, cz, 0, -1)
        placePerimeterBay(b, presetId, i * 2 + 1, x + 2.4, maxZ + 12.5, x + 2.4, cz, 0, 1)
      }
      // Layer 3 (Far) horizon enclosure around all 4 sides
      const step = 9.5
      const hXs = sampleSteps(minX - 18, maxX + 18, step, 20)
      for (let i = 0; i < hXs.length; i += 1) {
        placeHorizonSegment(b, presetId, i * 2, hXs[i], minZ - 19.5, hXs[i], cz, 0, -1, step)
        placeHorizonSegment(b, presetId, i * 2 + 1, hXs[i], maxZ + 26.5, hXs[i], cz, 0, 1, step)
      }
      const hZs = sampleSteps(minZ - 14, maxZ + 20, step, 8)
      for (let i = 0; i < hZs.length; i += 1) {
        placeHorizonSegment(b, presetId, 50 + i, minX - 18, hZs[i], cx, hZs[i], -1, 0, step)
        placeHorizonSegment(b, presetId, 70 + i, maxX + 18, hZs[i], cx, hZs[i], 1, 0, step)
      }
      placeLandmark(b, presetId, maxX + 12, cz, cx, cz, 9)
      return
    }

    // Spread along Z
    placeLinearSpine(b, presetId, cx, minZ, maxZ, false)
    const nearZs = sampleSteps(minZ - 3, maxZ + 3, 5.5, 22)
    for (let i = 0; i < nearZs.length; i += 1) {
      placeNearAccent(b, presetId, i, minX - 4.2, nearZs[i], cx, nearZs[i], -1, 0)
    }
    const bayZs = sampleSteps(minZ - 5, maxZ + 5, 6.8, 18)
    for (let i = 0; i < bayZs.length; i += 1) {
      const z = bayZs[i]
      placePerimeterBay(b, presetId, i * 2, minX - 9.2, z, cx, z, -1, 0)
      placePerimeterBay(b, presetId, i * 2 + 1, maxX + 12.5, z - 2.4, cx, z - 2.4, 1, 0)
    }
    placeLinearHorizonBox(b, presetId, minX - 19.5, maxX + 26.5, minZ - 18, maxZ + 18, cx, cz)
    placeLandmark(b, presetId, cx, minZ - 12, cx, maxZ, 9)
    return
  }

  const fx = Math.sin(focus.boardYaw)
  const fz = Math.cos(focus.boardYaw)
  const rx = Math.cos(focus.boardYaw)
  const rz = -Math.sin(focus.boardYaw)
  const bx = focus.board[0]
  const bz = focus.board[2]

  // Ground-hugging approach under the stand toward the board
  const midX = (focus.stand[0] + bx) / 2
  const midZ = (focus.stand[2] + bz) / 2
  if (presetId === 'cyber-stage') {
    b.add({ glbPath: MODELS.scifiDarkPlate, position: [midX, 0.015, midZ], yaw: focus.standYaw, scale: [1.1, 1, 1.2], radius: 2.2, height: 0.04, materialOverride: 'cyber-deck' })
    b.add({ glbPath: MODELS.scifiFloorLight, position: [midX - rx * 2.1, 0.02, midZ - rz * 2.1], yaw: focus.standYaw + Math.PI / 2, scale: [1.3, 0.9, 0.9], radius: 0.7, height: 0.2, materialOverride: 'neon-glow' })
    b.add({ glbPath: MODELS.scifiFloorLight, position: [midX + rx * 2.1, 0.02, midZ + rz * 2.1], yaw: focus.standYaw - Math.PI / 2, scale: [1.3, 0.9, 0.9], radius: 0.7, height: 0.2, materialOverride: 'neon-glow' })
  } else if (presetId === 'vanilla-procedural') {
    b.add({ glbPath: MODELS.rockPath, position: [midX, 0.01, midZ], yaw: focus.standYaw, scale: [1.1, 1, 1.1], radius: 1.1, height: 0.12 })
  } else {
    b.add({ glbPath: MODELS.walkway, position: [midX, 0.012, midZ], yaw: focus.standYaw, scale: [0.35, 1, 0.72], radius: 1.6, height: 0.05, materialOverride: vaultHint })
  }

  // Layer 1 (Near): symmetric left & right accents beside the single board
  placeNearAccent(b, presetId, 0, bx - rx * 4.4 - fx * 2.6, bz - rz * 4.4 - fz * 2.6, focus.stand[0], focus.stand[2], -rx, -rz)
  placeNearAccent(b, presetId, 1, bx + rx * 4.4 - fx * 2.6, bz + rz * 4.4 - fz * 2.6, focus.stand[0], focus.stand[2], rx, rz)

  // Layer 2 (Middle): rich semicircular framing arc behind & beside the board
  const offsets: Array<[number, number]> = [
    [-7.8, -4.8],
    [7.8, -4.8],
    [-12.0, -9.8],
    [12.0, -9.8],
    [-6.2, -13.5],
    [6.2, -13.5],
  ]
  offsets.forEach(([lat, back], idx) => {
    const px = bx + rx * lat + fx * back
    const pz = bz + rz * lat + fz * back
    const dist = Math.hypot(px - bx, pz - bz) || 1
    placePerimeterBay(b, presetId, idx, px, pz, focus.stand[0], focus.stand[2], (px - bx) / dist, (pz - bz) / dist)
  })

  // Layer 3 (Far): full 360-degree horizon ring enclosing the single-slide sanctuary
  const farR = 23
  const farCount = 18
  const spanWidth = ((Math.PI * 2 * farR) / farCount) * 1.05
  for (let i = 0; i < farCount; i += 1) {
    const a = (Math.PI * 2 * i) / farCount + Math.PI / farCount
    const ox = Math.sin(a)
    const oz = Math.cos(a)
    placeHorizonSegment(b, presetId, i, bx + ox * farR, bz + oz * farR, bx, bz, ox, oz, spanWidth)
  }
}

/**
 * Compute the complete, sightline-safe 3D architectural prop set for a PowerPoint preset and lineup.
 * Every prop is a real shipped GLB/GLTF model positioned flush on y = 0 (or mounted on a gantry/skyline).
 */
export function buildPresetWorldSet(
  presetId: WorldPresetId,
  alignment: AlignmentId,
  poses: readonly SetSlidePose[],
): WorldSetProp[] {
  if (poses.length === 0) return []
  const b = createBuilder(poses, `${presetId}-${alignment}`)

  if (alignment === 'alley-45') {
    buildAlleySet(b, presetId, poses)
  } else if (alignment === 'straight-gallery') {
    buildCorridorSet(b, presetId, poses)
  } else if (alignment === 'orbital-ring' || alignment === 'amphitheater-arc' || alignment === 'carousel') {
    buildCircularSet(b, presetId, alignment, poses)
  } else {
    buildPlacesSet(b, presetId, poses)
  }

  return b.list
}

/** Convenience helper for tests and previews: build poses for a fixed lineup of N slides. */
export function lineupSetPoses(alignment: Exclude<AlignmentId, 'places'>, count: number, boardHeight = 2.4): SetSlidePose[] {
  const n = Math.max(1, Math.floor(count))
  const out: SetSlidePose[] = []
  for (let i = 0; i < n; i += 1) {
    const pose = layoutSlide(alignment, i, n)
    if (!pose) continue
    out.push({
      board: pose.board,
      boardYaw: pose.boardYaw,
      boardHeight,
      stand: pose.stand,
      standYaw: pose.standYaw,
    })
  }
  return out
}
